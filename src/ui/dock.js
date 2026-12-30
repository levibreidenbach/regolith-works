// The build console: category tabs, building slots, box tools, the card for what you hold, and thumb buttons on touch.
import { BUILDINGS, ITEMS, I, TECHS, GOALS } from '../data.js';
import {
  h,
  svg,
  fill,
  gameIcon,
  keyIcon,
  lower,
  setClass,
  setHidden,
  setVar,
  fmt,
  kw,
  plural,
  countOf,
} from './dom.js';
import { settings, remember } from './settings.js';
import { knownItems, recipesFor, productOf, nameOf } from './ratios.js';

export const MENUS = [
  { id: 'logistics', name: 'Belts', icon: 'belt' },
  { id: 'production', name: 'Machines', icon: 'factory' },
  { id: 'fluids', name: 'Fluids', icon: 'drop' },
  { id: 'power', name: 'Power', icon: 'bolt' },
  { id: 'tools', name: 'Tools', icon: 'tools' },
];
const TOOLS = [
  {
    kind: 'select',
    name: 'Select',
    icon: 'select',
    key: 'E',
    desc: 'Drag a box, then move, rotate, copy, upgrade or delete the lot. Drag the selection to move it.',
  },
  {
    kind: 'remove',
    name: 'Remove',
    icon: 'trash',
    key: 'X',
    desc: 'Click a building or drag a box. The Core gets the materials back.',
  },
  {
    kind: 'copy',
    name: 'Copy',
    icon: 'copy',
    key: 'Ctrl C',
    desc: 'Drag a box, then place the copy anywhere.',
  },
  { kind: 'cut', name: 'Cut', icon: 'cut', key: 'Ctrl X', desc: 'Like copy, but takes the original away.' },
  {
    kind: 'upgrade',
    name: 'Upgrade',
    icon: 'upgrade',
    key: 'U',
    desc: 'Drag a box to swap everything for the best version you have.',
  },
];
const EMPTY_NOTE = {
  fluids: 'Research fluid handling to pump and pipe liquids.',
  power: 'Research electric power to build generators and pylons.',
};
const FIRST_RESEARCH = GOALS.findIndex((g) => g.type === 'research'); // before this goal the dot would only distract
const HOLD_MS = 380; // press this long on a touch screen for the card

/** Later additions stand next to the machines they improve on. */
const place = (b) => (b.family ? BUILDINGS.findIndex((o) => o.family === b.family) : b.id);

export class Dock {
  constructor(ui) {
    this.ui = ui;
    this.slotEls = [];
    this.nudges = 0;
    this.menu = MENUS.some((m) => m.id === settings.category) ? settings.category : 'production';
    this.slots = h('div.slots');
    this.actions = h('div.slots.actions', { hidden: true, 'aria-label': 'Selection' });
    this.tabs = MENUS.map((m) =>
      h(
        'button.tab',
        { 'data-menu': m.id, 'aria-label': m.name, onclick: () => this.show(m.id) },
        svg(m.icon),
        h('span', m.name),
      ),
    );
    const go = (name, icon, text) =>
      h(
        'button.tab',
        { 'data-open': name, 'aria-label': text, onclick: () => ui.windows.toggle(name) },
        svg(icon),
        h('span', text),
        h('i.bar'),
      );
    this.researchBtn = go('research', 'flask', 'Research');
    this.el = h(
      'section.dock',
      { 'aria-label': 'Build' },
      h('nav.tabs', this.tabs, h('span.gap'), this.researchBtn, go('production', 'chart', 'Stats')),
      this.slots,
      this.actions,
    );
    this.held = h('div.held', { hidden: true });
    this.card = h('div.card', { hidden: true });
    this.buildTray();
    ui.root.append(this.held, this.tray, this.el, this.card);
    for (const row of [this.slots, this.actions]) {
      row.addEventListener('wheel', (e) => (row.scrollLeft += e.deltaY), { passive: true });
    }
  }

  /** Thumb buttons for touch screens. sync() decides which of them show. */
  buildTray() {
    const { ui } = this;
    const button = (icon, name, run, cls = '') =>
      h('button.round.big' + cls, { onclick: run }, svg(icon, 24), h('span', name));
    const tools = () => ui.tools;
    this.t = {
      undo: button('undo', 'Undo', () => ui.history.undo()),
      select: button('select', 'Select', () => tools().toggle({ kind: 'select' })),
      remove: button('trash', 'Remove', () => tools().toggle({ kind: 'remove' })),
      flip: button('flip', 'Flip', () => tools().flip()),
      rotate: button('rotate', 'Rotate', () => ui.rotate(1)),
      cancel: button('close', 'Cancel', () => tools().select(null)),
      place: button('check', 'Place', () => tools().placePaste(), '.teal'),
      done: button('check', 'Done', () => tools().select(null), '.teal'),
    };
    this.tray = h('div.tray', Object.values(this.t));
  }

  show(id) {
    if (this.menu === id || !MENUS.some((m) => m.id === id)) return;
    this.menu = id;
    remember({ category: id });
    this.render();
    this.slots.scrollLeft = 0;
  }

  // ---------------------------------------------------------------- slots

  render() {
    setHidden(this.card, true);
    for (const b of this.tabs) {
      setClass(b, 'on', b.dataset.menu === this.menu);
      b.setAttribute('aria-pressed', b.dataset.menu === this.menu);
    }
    this.slotEls = this.menu === 'tools' ? this.toolSlots() : this.buildSlots();
    fill(this.slots, this.slotEls);
    this.sync();
    this.refresh();
  }
  slot(attrs, picture, card, extra) {
    const b = h('button.slot', attrs, h('span.face', picture), extra);
    this.explain(b, card);
    return b;
  }
  toolSlots() {
    const { ui } = this;
    const card = (name, key, desc) => () => [h('h3', name, h('kbd', key)), h('p', desc)];
    const window = (name, icon, key, desc, run) =>
      this.slot({ onclick: run, 'aria-label': name }, svg(icon, 26), card(name, key, desc), h('span', name));
    return [
      ...TOOLS.map((t) =>
        this.slot(
          { 'data-tool': t.kind, 'aria-label': t.name, onclick: () => ui.tools.toggle({ kind: t.kind }) },
          svg(t.icon, 26),
          card(t.name, t.key, t.desc),
          h('span', t.name),
        ),
      ),
      window('Blueprints', 'library', 'B', 'Ready-made layouts, your own, and codes from other people.', () =>
        ui.windows.toggle('blueprints'),
      ),
      window('Planner', 'plan', 'L', 'Pick an item and a rate, and see every machine it takes.', () =>
        ui.windows.toggle('planner'),
      ),
      window('Search', 'search', '/', 'Find any building, item or tech by name.', () => ui.search.show()),
    ];
  }
  buildSlots() {
    const { ui } = this;
    const list = BUILDINGS.filter((b) => b.menu === this.menu && ui.game.unlocked.has(b.id)).sort(
      (a, b) => place(a) - place(b) || a.id - b.id,
    );
    if (!list.length) return [h('p.dim', EMPTY_NOTE[this.menu] || 'Nothing here yet.')];
    return list.map((d, i) => {
      const card = () => [
        h('h3', d.name, i < 9 ? h('kbd', i + 1) : null),
        h('p', d.desc),
        d.power ? h('p.dim', `Uses ${kw(d.power)}`) : null,
        this.costRows(d.cost),
        ui.census.counts[d.id] ? h('p.dim', `${plural(ui.census.counts[d.id], 'built', 'built')}`) : null,
      ];
      const press = () => {
        if (ui.tools.def === d) ui.tools.select(null);
        else ui.tools.build(d.id);
      };
      return this.slot(
        { 'data-build': d.key, 'aria-label': d.name, onclick: press },
        gameIcon(ui, 'building', d.id, 42),
        card,
        i < 9 ? h('span.num', String(i + 1)) : null,
      );
    });
  }
  pickSlot(i) {
    this.slotEls[i]?.click();
  }

  /** A card above a slot on hover, or while it is held down on a touch screen. */
  explain(el, content) {
    let timer;
    let held = false;
    const open = () => {
      fill(this.card, content());
      setHidden(this.card, false);
      const s = this.ui.scale;
      const r = el.getBoundingClientRect();
      const w = this.card.offsetWidth;
      const left = (r.left + r.width / 2) / s - w / 2;
      this.card.style.left = Math.max(8, Math.min(this.ui.innerWidth - w - 8, left)) + 'px';
      this.card.style.bottom = this.ui.innerHeight - this.el.getBoundingClientRect().top / s + 10 + 'px';
    };
    const shut = () => {
      clearTimeout(timer);
      setHidden(this.card, true);
    };
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') open();
    });
    el.addEventListener('pointerdown', (e) => {
      held = false;
      if (e.pointerType === 'mouse') return;
      timer = setTimeout(() => {
        held = true;
        open();
      }, HOLD_MS);
    });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(t, shut);
    // Reading the card must not also pick the building up.
    const swallow = (e) => {
      if (!held) return;
      held = false;
      e.stopImmediatePropagation();
    };
    el.addEventListener('click', swallow, true);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** What a building costs, against what the Core has. */
  costRows(cost) {
    const g = this.ui.game;
    if (this.ui.sandbox) return h('p.dim', 'Free in sandbox');
    const row = ([k, n]) => {
      const have = g.stock[I[k]];
      return h(
        have < n ? 'li.short' : 'li',
        gameIcon(this.ui, 'item', I[k], 20),
        h('span', countOf(n, k)),
        h('small', `${fmt(have)} in stock`),
      );
    };
    return h('ul.cost-rows', Object.entries(cost).map(row));
  }
  costs(cost) {
    const g = this.ui.game;
    if (this.ui.sandbox) return h('p.dim', 'Free in sandbox');
    const chip = ([k, n]) =>
      h(
        g.stock[I[k]] < n ? 'span.cost.short' : 'span.cost',
        { title: ITEMS[I[k]].name },
        gameIcon(this.ui, 'item', I[k], 20),
        String(n),
      );
    return h('div.costs', Object.entries(cost).map(chip));
  }

  // ---------------------------------------------------------------- the tool in hand

  /** Fades the card out while the mouse works underneath it. One with buttons on it stays, unless a drag passes under it. */
  dodge(x, y, dragging) {
    if (this.held.hidden) return;
    if (!dragging && this.held.querySelector('button')) {
      setClass(this.held, 'dodge', false);
      return;
    }
    const r = (this.heldBox ||= this.held.getBoundingClientRect());
    setClass(this.held, 'dodge', x > r.left - 8 && x < r.right + 8 && y > r.top - 8 && y < r.bottom + 8);
  }

  /** Call when the tool changes. */
  sync() {
    const tools = this.ui.tools;
    if (!tools) return;
    const t = tools.active;
    const kind = t?.kind;
    for (const el of this.slotEls) {
      const on =
        kind === 'build' ? el.dataset?.build === BUILDINGS[t.type].key : !!t && el.dataset?.tool === kind;
      setClass(el, 'on', on);
    }
    this.syncTray(kind);

    const group = kind === 'select' && tools.sel.size > 0;
    const inDock = group && this.ui.compact; // on a small screen the actions take the place of the slots
    setHidden(this.actions, !inDock);
    setHidden(this.slots, inDock);
    if (inDock) fill(this.actions, this.groupButtons(tools.sel, true));

    setClass(this.held, 'selecting', group && !inDock);
    setHidden(this.held, !t);
    this.heldCost = null;
    this.heldBox = null;
    if (t) this.fillHeld(t);
  }
  syncTray(kind) {
    const idle = !kind;
    const show = {
      undo: true,
      select: idle,
      remove: idle,
      flip: kind === 'paste',
      rotate: kind === 'build' || kind === 'paste',
      cancel: kind === 'paste',
      place: kind === 'paste',
      done: !idle && kind !== 'paste',
    };
    for (const k in show) setHidden(this.t[k], !show[k]);
  }

  fillHeld(t) {
    const { ui } = this;
    const { tools } = ui;
    const turns = t.kind === 'build' || t.kind === 'paste';
    const key = (k, text) => h('span', h('kbd', k), text);
    const keys = h('div.keys', turns ? key('R', 'Rotate') : null, key('Esc', 'Done'));
    if (t.kind === 'build') {
      const { def } = tools;
      this.heldCost = h('div');
      const guide = tools.entrance ? `Now place the exit, up to ${def.range - 1} tiles under` : null;
      const twoFingers = ui.touch && !settings.pinched && !guide;
      fill(
        this.held,
        h('span.face.small', gameIcon(ui, 'building', t.type, 30)),
        h(
          'div.held-main',
          h('strong', def.name),
          guide ? h('p.guide', guide) : this.heldCost,
          twoFingers ? h('p', 'Two fingers move the map') : null,
        ),
        keys,
        this.setupRow(def, t),
      );
      this.refreshHeld();
    } else if (t.kind === 'paste') {
      fill(
        this.held,
        h(
          'div.held-main',
          h('strong', t.bp.name),
          h(t.bp.note ? 'p.note' : 'p', t.bp.note || plural(t.bp.items.length, 'building')),
        ),
        h('button.btn.wide-only', { onclick: () => tools.flip() }, svg('flip', 18), 'Flip'),
        t.bp.builtin
          ? null
          : h('button.btn', { onclick: () => ui.saveBlueprint(t.bp) }, svg('library', 18), 'Save'),
        keys,
      );
    } else if (t.kind === 'select') this.fillSelection(tools.sel, keys);
    else {
      const link = { name: 'Choose a target', desc: 'Tap another cargo launcher within range.' };
      const d = TOOLS.find((x) => x.kind === t.kind) || link;
      fill(this.held, h('div.held-main', h('strong', d.name), h('p', d.desc)), keys);
    }
  }

  /** Choose what a machine makes, or which item a sorter works on, before it is even placed. Null if there is no choice. */
  setupRow(def, tool) {
    const { ui } = this;
    const choices = this.setupChoices(def);
    if (!choices.length) return null;
    const pick = ({ cfg, name, icon }) => {
      const now = tool.cfg || {};
      const on = now.recipe === cfg.recipe && now.filter === cfg.filter;
      const press = () => {
        tool.cfg = on ? undefined : cfg;
        ui.sound('click');
        ui.tools.key = '';
        ui.tools.refresh();
        this.sync();
      };
      const attrs = { title: name, 'aria-label': name, 'aria-pressed': String(on), onclick: press };
      return h('button.set' + (on ? '.on' : ''), attrs, icon());
    };
    const chosen = choices.find(
      ({ cfg }) => tool.cfg && cfg.recipe === tool.cfg.recipe && cfg.filter === tool.cfg.filter,
    );
    const title = def.kind === 'machine' ? 'Makes' : def.kind === 'sorter' ? 'Goes straight on' : 'Pulls out';
    const free = def.cat === 'smelt' ? 'whatever arrives' : 'nothing yet';
    return h(
      'div.setup',
      h('p', `${title}: `, h('b', chosen ? lower(chosen.name) : free)),
      h('div.setup-row', choices.map(pick)),
    );
  }
  setupChoices(def) {
    const { ui } = this;
    const { game } = ui;
    if (def.kind === 'sorter' || def.kind === 'unloader') {
      const choice = (it) => ({
        cfg: { filter: it.id },
        name: it.name,
        icon: () => gameIcon(ui, 'item', it.id, 28),
      });
      return knownItems(game).map(choice);
    }
    if (def.kind !== 'machine') return [];
    const list = recipesFor(game, def).map((r) => {
      const key = productOf(r);
      return { cfg: { recipe: r.key }, name: nameOf(key), icon: () => keyIcon(ui, key, 28) };
    });
    // Smelters work it out by themselves until there is steel, which has to be asked for.
    return def.cat === 'smelt' && !list.some((c) => c.cfg.recipe === 'steel') ? [] : list;
  }

  fillSelection(sel, keys) {
    const n = sel.size;
    const { touch, compact } = this.ui;
    let text = 'Drag a box over buildings.';
    if (sel.carry) text = touch ? 'Drag it to where it should go.' : 'Click where it should go. R turns it.';
    else if (n && touch) text = 'Drag it to move it.';
    else if (n) text = 'Drag it or use the arrow keys to move it. Shift adds, Ctrl takes away.';
    const main = h('div.held-main', h('strong', n ? `${n} selected` : 'Select'), h('p', text));
    fill(this.held, main, n && !compact ? h('div.sel-actions', this.groupButtons(sel, false)) : keys);
  }
  /** What can be done with the selected group. */
  groupButtons(sel, asSlots) {
    const moving = !!sel.carry;
    const make = (icon, name, key, run, cls = '') => {
      const press = () => {
        run();
        this.ui.tools.refresh();
      };
      const attrs = { title: `${name} (${key})`, 'aria-label': name, onclick: press };
      return asSlots
        ? h('button.action' + cls, attrs, svg(icon, 24), h('span', name))
        : h('button.btn' + cls, attrs, svg(icon, 20), h('span', name));
    };
    const always = [
      make('hand', moving ? 'Moving' : 'Move', 'G', () => sel.move(), moving ? '.on' : ''),
      make('rotate', 'Rotate', 'R', () => sel.rotate(1)),
      make('flip', 'Flip', 'F', () => sel.flip()),
    ];
    if (moving) return always;
    return [
      ...always,
      make('copy', 'Copy', 'Ctrl+C', () => sel.copy()),
      make('trash', 'Delete', 'Del', () => sel.remove(), '.danger'),
      make('upgrade', 'Upgrade', 'U', () => sel.upgrade()),
      make('sweep', 'Clear', 'C', () => sel.clearItems()),
      make('pause', 'On or off', 'O', () => sel.toggleOff()),
      make('cut', 'Cut', 'Ctrl+X', () => sel.cut()),
      make('library', 'Save', 'to your blueprints', () => sel.save()),
    ];
  }

  // ---------------------------------------------------------------- five times a second

  /** A dot on Research while nothing is being researched and the Core could pay for something. */
  nudgeResearch(game) {
    if (this.nudges++ % 10) return; // looking through the tree every 2 s is enough
    const payable = (t) => {
      if (game.techState(t.id) !== 'available') return false;
      const cost = game.techCost(t.id);
      return Object.keys(cost).every((id) => game.stock[id] >= cost[id]);
    };
    const quiet = this.ui.sandbox || game.goal < FIRST_RESEARCH || game.research.queue.length;
    setClass(this.researchBtn, 'idle', !quiet && TECHS.some(payable));
  }

  refreshHeld() {
    const d = this.ui.tools?.def;
    if (!d || !this.heldCost) return;
    const sig = Object.keys(d.cost)
      .map((k) => this.ui.game.stock[I[k]] >= d.cost[k])
      .join();
    if (this.heldCost.sig === sig) return;
    this.heldCost.sig = sig;
    fill(this.heldCost, this.costs(d.cost));
  }
  refresh() {
    const { game, sandbox, history } = this.ui;
    if (this.menu !== 'tools') {
      for (const el of this.slotEls) {
        const cost = BUILDINGS.find((d) => d.key === el.dataset.build)?.cost;
        if (cost) setClass(el, 'poor', !sandbox && Object.keys(cost).some((i) => game.stock[I[i]] < cost[i]));
      }
    }
    this.refreshHeld();
    this.t.undo.disabled = !history.past.length;
    setVar(this.researchBtn.lastChild, '--p', this.ui.researchProgress().toFixed(2));
    this.nudgeResearch(game);
  }
}
