// The panel for one building: what it is doing, what limits it, how fast it really runs, and its settings.
import { BUILDINGS, RECIPES, ITEMS, FLUIDS } from '../data.js';
import {
  h,
  svg,
  fill,
  gameIcon,
  keyIcon,
  setText,
  setHidden,
  setClass,
  setVar,
  fmt,
  rate,
  kw,
  bonusText,
  mj,
} from './dom.js';
import { nameOf, productOf, beltPerMin, knownItems } from './ratios.js';
import { Watch, verdict, ratesOf, beltState } from './diagnose.js';
import { settingsOf } from './clipboard.js';
import { SWITCHED } from '../sim/constants.js';
import { MISSIONS, missionDone } from './missions.js';

const HAS_FILTER = new Set(['sorter', 'unloader']);
const BELTISH = new Set(['belt', 'bridge', 'splitter', 'sorter', 'overflow']);
const MAX_ROUTES = 8;
const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const compass = (dx, dy) => COMPASS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8];

export class Inspector {
  constructor(ui) {
    this.ui = ui;
    this.id = 0;
    this.el = h('aside.inspector', { hidden: true, 'aria-label': 'Building' });
    ui.root.append(this.el);
  }
  /** The building on show, or null. */
  get current() {
    return this.id ? this.ref : null;
  }
  selection() {
    return new Set(this.id ? [this.id] : []);
  }

  close() {
    if (!this.id) return false;
    this.id = 0;
    setHidden(this.el, true);
    this.mark();
    return true;
  }
  show(id) {
    const g = this.ui.game;
    const e = g.ents[id];
    if (!e) return;
    if (id === g.core.id) {
      this.ui.windows.toggle('stock');
      return;
    }
    this.ui.relics.close();
    this.id = id;
    this.ref = e;
    this.type = e.type;
    this.picking = false;
    this.watch = new Watch();
    this.flow = undefined;
    setHidden(this.el, false);
    this.build();
    this.mark();
    this.ui.sound('open');
    this.bringIntoView(e);
  }
  /** Shows on the map which building the panel is about. */
  mark() {
    this.ui.tools.key = '';
    this.ui.tools.refresh();
    this.ui.onWindow();
  }
  /** The panel may have opened right over the building. */
  bringIntoView(e) {
    this.ui.camera.bringIn(e.x + e.size / 2, e.y + e.size / 2, 50);
  }

  config(cfg) {
    const e = this.ref;
    this.ui.tools.apply([{ op: 'config', x: e.x, y: e.y, cfg }], 'click');
    this.picking = false;
    this.watch = new Watch();
    this.build();
  }

  // ---------------------------------------------------------------- building the panel

  /** Changes when the panel has to be laid out again. */
  signature() {
    const e = this.ref;
    const { game, clipboard } = this.ui;
    return [e.recipe, e.auto, e.filter, e.keep, e.off, e.link, e.boost || 0, game.missions?.size, clipboard.suits(e)].join(
      '|',
    );
  }

  build() {
    const { ui } = this;
    const { game, tools } = ui;
    const e = this.ref;
    const d = BUILDINGS[e.type];
    this.sig = this.signature();
    this.state = h('strong');
    this.help = h('p');
    this.bar = h('i.bar');
    this.info = h('p.dim');
    this.flows = [];
    this.contents = h('div.chips');
    this.upgrade = tools.upgradeFor(e);

    const parts = [];
    if (e.boost)
      parts.push(h('p.good', `Boosted: ${Math.round(e.boost * 100)}% faster, and it draws more power.`));
    if (d.cat) parts.push(...this.recipePart(e, d));
    else parts.push(this.flowPart(e));
    if (d.kind === 'unloader') parts.push(this.keepPart(e));
    if (HAS_FILTER.has(d.kind)) parts.push(...this.filterPart(e, d));
    if (d.kind === 'launcher') parts.push(this.targetPart(e));
    parts.push(this.settingsPart(e));

    const close = h('button.round', { 'aria-label': 'Close', onclick: () => this.close() }, svg('close'));
    fill(
      this.el,
      h('header', h('span.face.small', gameIcon(ui, 'building', d.id, 30)), h('h2', d.name), close),
      h(
        'div.ins-body',
        h(
          'div.status',
          this.state,
          this.help,
          d.cat || d.kind === 'drill' || d.kind === 'battery' ? this.bar : null,
        ),
        parts,
        this.info,
        this.contents,
      ),
      this.footer(e),
    );
    this.contents.sig = null;
    if (game.ents[this.id] === e) this.refresh();
    this.ui.free = null;
  }

  footer(e) {
    const { ui } = this;
    const { tools } = ui;
    const button = (icon, text, run) => h('button.btn', { onclick: run }, svg(icon, 18), text);
    const better = this.upgrade;
    const swap = () => {
      const { type, x, y, rot } = better;
      tools.apply([{ op: 'place', type, x, y, rot }], 'place');
      const now = ui.game.ents[ui.game.grid[y * ui.game.W + x]];
      if (now?.type === type) this.show(now.id);
      else this.close();
    };
    const remove = () => {
      const id = e.id;
      this.close();
      tools.removeIds(new Set([id]));
    };
    return h(
      'footer',
      SWITCHED.has(BUILDINGS[e.type].kind)
        ? button(e.off ? 'play' : 'pause', e.off ? 'Turn on' : 'Turn off', () => this.config({ off: !e.off }))
        : null,
      button('rotate', 'Rotate', () => ui.rotate(1)),
      button('copy', 'More', () => tools.pickEntity(e)),
      better ? button('upgrade', 'Upgrade', swap) : null,
      button('trash', 'Remove', remove),
    );
  }

  /** One line per item or fluid: its rate now against the most this machine could do. Opens the item's page. */
  flowRow([key, max]) {
    const now = h('b');
    const el = h(
      'button.flow',
      {
        onclick: () => this.ui.windows.show('items', key),
        title: `${nameOf(key)}: how it is made, and the figures`,
      },
      keyIcon(this.ui, key, 26),
      h('span', nameOf(key)),
      h('span.flow-rate', now, h('small', `of ${rate(max)}/min`)),
    );
    this.flows.push({ now, max, el, key });
    return el;
  }
  flowPart(e) {
    const r = ratesOf(this.ui.game, e);
    return r
      ? h(
          'div.flows',
          [...r.ins, ...r.outs].map((x) => this.flowRow(x)),
        )
      : null;
  }

  recipePart(e, d) {
    const out = [];
    const r = RECIPES[e.recipe];
    if (r) {
      const { ins, outs } = ratesOf(this.ui.game, e);
      const used = ins.map((x) => this.flowRow(x));
      const made = r.mission
        ? h('p', h('strong', r.mission.name), h('br'), r.mission.desc)
        : outs.map((x) => this.flowRow(x));
      out.push(h('div.flows', h('small', 'Uses'), used, h('small', r.mission ? 'Mission' : 'Makes'), made));
      const change = () => {
        this.picking = !this.picking;
        this.build();
      };
      out.push(h('button.btn', { onclick: change }, this.picking ? 'Keep this' : 'Change recipe'));
    }
    if (!r || this.picking) out.push(h('h3', d.cat === 'launch' ? 'Launch' : 'Make'), this.recipeGrid(e, d));
    if (d.cat === 'launch' && MISSIONS.length) {
      out.push(
        h('button.btn', { onclick: () => this.ui.windows.show('missions') }, svg('rocket', 18), 'Missions'),
      );
    }
    return out;
  }
  recipeGrid(e, d) {
    const { ui } = this;
    const { game } = ui;
    const pick = (on, attrs, picture, name) =>
      h('button.pick' + (on ? '.on' : ''), attrs, picture, h('span', name));
    const list = RECIPES.filter(
      (x) => x.cat === d.cat && game.recipesUnlocked.has(x.id) && !missionDone(game, x),
    );
    const auto =
      d.cat === 'smelt'
        ? pick(e.auto, { onclick: () => this.config({ recipe: null }) }, svg('rotate', 26), 'Automatic')
        : null;
    return h(
      'div.grid',
      auto,
      list.map((x) => {
        const key = productOf(x);
        const attrs = { 'data-recipe': x.key, onclick: () => this.config({ recipe: x.key }) };
        const picture = key && d.cat !== 'launch' ? keyIcon(ui, key, 30) : svg('rocket', 30);
        return pick(
          e.recipe === x.id && !e.auto,
          attrs,
          picture,
          x.mission?.name || (d.cat === 'launch' ? 'Supply launch' : nameOf(key)),
        );
      }),
    );
  }

  filterPart(e, d) {
    const { ui } = this;
    const pick = (it) => {
      const on = e.filter === it.id;
      return h(
        'button.pick' + (on ? '.on' : ''),
        { onclick: () => this.config({ filter: on ? 0 : it.id }) },
        gameIcon(ui, 'item', it.id, 30),
        h('span', it.name),
      );
    };
    const title = d.kind === 'sorter' ? 'Goes straight on' : 'Item to pull out';
    return [h('h3', title), h('div.grid', knownItems(ui.game).map(pick))];
  }
  /** How many the store always keeps, so that one use of an item cannot starve the others. */
  keepPart(e) {
    return h(
      'label.calc.keep',
      h('span', 'Keep at least'),
      h('input', {
        type: 'number',
        min: 0,
        max: 1000000,
        value: e.keep,
        inputmode: 'numeric',
        onchange: (ev) => this.config({ keep: Math.min(1e6, Math.max(0, Math.floor(+ev.target.value || 0))) }),
      }),
      h('span', 'in store'),
    );
  }
  targetPart(e) {
    const aim = () => this.ui.tools.select({ kind: 'link', id: e.id });
    const pick = h(
      'button.btn',
      { onclick: aim },
      svg('target', 18),
      e.link ? 'Change target' : 'Choose a target',
    );
    return BUILDINGS[e.type].flies ? h('div.routes', pick, this.routes(e)) : pick;
  }
  /** Airfields can be far apart, so offer the others as a list too, nearest first. */
  routes(e) {
    const { ui } = this;
    const { game, tools } = ui;
    const far = (o) => Math.hypot(o.x - e.x, o.y - e.y);
    const others = game.ents.filter((o) => o && o !== e && o.type === e.type).sort((a, b) => far(a) - far(b));
    const fly = (o) => {
      const cfg = { linkDx: o.x - e.x, linkDy: o.y - e.y };
      tools.apply([{ op: 'config', x: e.x, y: e.y, cfg }], 'click');
      this.show(e.id);
    };
    const name = (o) => `${Math.round(far(o))} tiles ${compass(o.x - e.x, o.y - e.y)}`;
    return others
      .slice(0, MAX_ROUTES)
      .map((o) =>
        h(
          `button.btn.slim${o.id === e.link ? '.on' : ''}`,
          { onclick: () => fly(o), 'aria-pressed': String(o.id === e.link) },
          svg('plane', 16),
          name(o),
        ),
      );
  }
  settingsPart(e) {
    const { clipboard, game } = this.ui;
    const can = settingsOf(game, e);
    const suits = clipboard.suits(e);
    if (!can && !suits) return null;
    const button = (icon, text, key, run) =>
      h('button.btn.slim', { onclick: run, title: `${text} (${key})` }, svg(icon, 16), text);
    return h(
      'div.buttons',
      can
        ? button('copy', 'Copy settings', 'C', () => {
            clipboard.copy(e);
            this.build();
          })
        : null,
      suits ? button('check', 'Paste settings', 'V', () => clipboard.paste([e])) : null,
    );
  }

  // ---------------------------------------------------------------- five times a second

  refresh() {
    if (!this.id) return;
    const g = this.ui.game;
    const e = this.ref;
    if (g.ents[this.id] !== e || e.type !== this.type) {
      this.close();
      return;
    }
    if (this.sig !== this.signature()) {
      this.watch = new Watch();
      this.build();
      return;
    }
    if (this.ui.actions.getSpeed()) this.watch.add(e);
    const v = verdict(g, e, this.watch, this.upgrade && BUILDINGS[this.upgrade.type].name);
    if (BELTISH.has(BUILDINGS[e.type].kind)) {
      const belt = beltState(g, e, this.measureFlow(e));
      if (belt) [v.title, v.help] = belt;
    }
    setText(this.state, v.title);
    setText(this.help, v.help);
    setHidden(this.help, !v.help);
    setClass(this.state, 'bad', v.bad);
    setVar(this.bar, '--p', Math.min(1, e.progress).toFixed(2));
    for (const f of this.flows) {
      setText(f.now, rate(f.max * v.busy));
      setClass(f.el, 'short', v.short.includes(f.key));
    }
    const facts = this.facts(e).join('. ');
    setText(this.info, facts);
    setHidden(this.info, !facts);
    this.refreshContents(e);
  }

  /** Figures that only some kinds of building have. */
  facts(e) {
    const g = this.ui.game;
    const d = BUILDINGS[e.type];
    const out = [];
    if (d.kind === 'belt') out.push(`${rate(this.flow)} items a minute, up to ${rate(beltPerMin(d))}`);
    if (d.gen) {
      const max = d.gen * (1 + (g.bonus.power || 0));
      out.push(`Making ${kw(max * e.active)} of ${kw(max)}`);
    }
    if (d.kind === 'battery') out.push(`Holds ${mj(d.store * e.progress)} of ${mj(d.store)}`);
    if (d.kind === 'pylon' || d.kind === 'battery' || d.power) {
      const p = g.powerNets.get(e.pnet);
      if (d.power) out.push(`Uses ${kw(d.power * (1 + 1.4 * (e.boost || 0)))} at full speed`);
      if (p) out.push(`The network makes ${kw(p.made)} and wants ${kw(p.wanted)}`);
    }
    if (d.kind === 'booster') out.push(`Speeds up machines within ${d.cover} tiles`);
    const net = d.kind === 'pipe' && g.nets.get(e.net);
    if (net)
      out.push(net.fluid ? `${FLUIDS[net.fluid].name}: ${fmt(net.amount)} of ${fmt(net.volume)}` : 'Empty');
    const to = d.kind === 'launcher' && g.ents[e.link];
    if (to) {
      const far = Math.round(Math.hypot(to.x - e.x, to.y - e.y));
      out.push(
        d.flies
          ? `Flies to an airfield ${far} tiles away. Up to ${fmt((d.batch * 60) / (2 * (far / d.flies + 3)))} ${d.liquid ? 'units' : 'items'} a minute`
          : `Throws to a launcher ${far} tiles away`,
      );
    }
    const m = RECIPES[e.recipe]?.mission;
    if (m)
      out.push(
        `Gives ${Object.entries(m.bonus || {})
          .map(([k, n]) => bonusText(k, n))
          .join(' and ')}`,
      );
    return out;
  }
  /** Items a minute passing over a belt tile, averaged over a few seconds. */
  measureFlow(e) {
    const g = this.ui.game;
    let moved = 0;
    if (this.ui.actions.getSpeed()) for (let k = 0; k < g.beltN[e.id]; k++) moved += g.beltMove[e.id * 4 + k];
    const now = moved * 60 * 30;
    this.flow = this.flow === undefined ? now : this.flow + (now - this.flow) * 0.08;
    return this.flow;
  }
  refreshContents(e) {
    const g = this.ui.game;
    const have = [];
    for (const store of [e.inv, e.out]) {
      if (store) for (let i = 1; i < store.length; i++) if (store[i] > 0) have.push([i, store[i]]);
    }
    const onBelt = {};
    for (let k = 0; !e.inv && k < g.beltN[e.id]; k++) {
      const i = g.beltItem[e.id * 4 + k];
      onBelt[i] = (onBelt[i] || 0) + 1;
    }
    for (const i in onBelt) have.push([+i, onBelt[i]]);
    const wet = [];
    if (BUILDINGS[e.type].liquid)
      for (const store of [e.fluidIn, e.fluidOut]) for (const f in store) if (store[f] >= 1) wet.push([+f, Math.round(store[f])]);
    const sig = have.join(';') + '|' + wet.join(';');
    if (this.contents.sig === sig) return;
    this.contents.sig = sig;
    const chip = ([i, n]) =>
      h(
        'button.cost.tap',
        { title: ITEMS[i].name, onclick: () => this.ui.windows.show('items', ITEMS[i].key) },
        gameIcon(this.ui, 'item', i, 22),
        fmt(n),
      );
    const drop = ([f, n]) => h('span.cost', { title: FLUIDS[f].name }, gameIcon(this.ui, 'fluid', f, 22), fmt(n));
    const any = have.length + wet.length > 0;
    fill(this.contents, any ? h('small', 'Holds') : null, have.map(chip), wet.map(drop));
    setHidden(this.contents, !any);
  }
}
