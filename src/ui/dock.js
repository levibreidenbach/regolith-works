// The build console: category tabs, building slots, box tools, the card for what you hold, and thumb buttons on touch.
import { BUILDINGS, ITEMS, I } from '../data.js';
import { h, svg, fill, gameIcon, setClass, setHidden, setVar, fmt, kw } from './dom.js';
import { settings, remember } from './settings.js';

export const MENUS = [
  { id: 'logistics', name: 'Belts', icon: 'belt' }, { id: 'production', name: 'Machines', icon: 'factory' }, { id: 'fluids', name: 'Fluids', icon: 'drop' },
  { id: 'power', name: 'Power', icon: 'bolt' }, { id: 'tools', name: 'Tools', icon: 'tools' },
];
const TOOLS = [
  { kind: 'select', name: 'Select', icon: 'select', key: 'E', desc: 'Drag a box, then move, rotate, copy, upgrade or delete the lot. Drag the selection to move it.' },
  { kind: 'remove', name: 'Remove', icon: 'trash', key: 'X', desc: 'Tap a building or drag a box. The Core gets the materials back.' },
  { kind: 'copy', name: 'Copy', icon: 'copy', key: 'Ctrl C', desc: 'Drag a box, then place the copy anywhere.' },
  { kind: 'cut', name: 'Cut', icon: 'cut', key: 'Ctrl X', desc: 'Like copy, but takes the original away.' },
  { kind: 'upgrade', name: 'Upgrade', icon: 'upgrade', key: 'U', desc: 'Drag a box to swap everything for the best version you have.' },
];

export class Dock {
  constructor(ui) {
    this.ui = ui; this.slotEls = []; this.menu = settings.category;
    this.slots = h('div.slots');
    this.tabs = MENUS.map((m) => h('button.tab', { 'data-menu': m.id, onclick: () => this.show(m.id) }, svg(m.icon), h('span', m.name)));
    const go = (name, icon, text) => h('button.tab', { 'data-open': name, onclick: () => ui.windows.toggle(name) }, svg(icon), h('span', text), h('i.bar'));
    this.researchBtn = go('research', 'flask', 'Research');
    this.el = h('section.dock', { 'aria-label': 'Build' }, h('nav.tabs', this.tabs, h('span.gap'), this.researchBtn, go('production', 'chart', 'Output')), this.slots);
    this.held = h('div.held', { hidden: true });
    this.card = h('div.card', { hidden: true });
    const b = (icon, name, run) => h('button.round.big', { onclick: run }, svg(icon, 24), h('span', name)), t = () => ui.tools;
    this.t = {
      undo: b('undo', 'Undo', () => ui.history.undo()), copy: b('copy', 'Copy', () => t().toggle({ kind: 'copy' })), remove: b('trash', 'Remove', () => t().toggle({ kind: 'remove' })),
      rotate: b('rotate', 'Rotate', () => ui.rotate(1)), cancel: b('close', 'Cancel', () => t().select(null)), place: b('check', 'Place', () => t().placePaste()), done: b('check', 'Done', () => t().select(null)),
    };
    this.t.place.classList.add('teal'); this.t.done.classList.add('teal');
    this.tray = h('div.tray', Object.values(this.t));
    ui.root.append(this.held, this.tray, this.el, this.card);
    this.slots.addEventListener('wheel', (e) => { this.slots.scrollLeft += e.deltaY; }, { passive: true });
  }
  show(id) { if (this.menu !== id && MENUS.some((m) => m.id === id)) { this.menu = id; remember({ category: id }); this.render(); this.slots.scrollLeft = 0; } }
  render() {
    setHidden(this.card, true);
    this.tabs.forEach((b) => { setClass(b, 'on', b.dataset.menu === this.menu); b.setAttribute('aria-pressed', b.dataset.menu === this.menu); });
    const slot = (attrs, pic, info, extra) => { const b = h('button.slot', attrs, h('span.face', pic), extra); this.explain(b, info); return b; };
    if (this.menu === 'tools') {
      this.slotEls = TOOLS.map((t) => slot({ 'data-tool': t.kind, onclick: () => this.ui.tools.toggle({ kind: t.kind }) }, svg(t.icon, 26), () => [h('h3', t.name, h('kbd', t.key)), h('p', t.desc)], h('span', t.name)));
      this.slotEls.push(slot({ onclick: () => this.ui.windows.toggle('blueprints') }, svg('library', 26), () => [h('h3', 'Blueprints', h('kbd', 'B')), h('p', 'Saved layouts, and codes from other people.')], h('span', 'Saved')));
    } else {
      const list = BUILDINGS.filter((b) => b.menu === this.menu && this.ui.game.unlocked.has(b.id));
      this.slotEls = list.map((d, i) => slot({ 'data-build': d.key, 'aria-label': d.name, onclick: () => { const t = this.ui.tools; if (t.def === d) t.select(null); else t.build(d.id); } },
        gameIcon(this.ui, 'building', d.id, 42), () => [h('h3', d.name), h('p', d.desc), d.power ? h('p.dim', `Uses ${kw(d.power)}`) : null, this.costs(d.cost, true)], i < 9 ? h('span.num', String(i + 1)) : null));
      if (!list.length) this.slotEls = [h('p.dim', this.menu === 'fluids' ? 'Research fluid handling to pump and pipe liquids.' : 'Research electric power to build generators and pylons.')];
    }
    fill(this.slots, this.slotEls);
    this.sync(); this.refresh();
  }
  pickSlot(i) { this.slotEls[i]?.click(); }
  /** A card above a slot on hover, or while it is held down on a touch screen. */
  explain(el, content) {
    let timer, held = false;
    const open = () => {
      fill(this.card, content()); setHidden(this.card, false);
      const r = el.getBoundingClientRect(), w = this.card.offsetWidth;
      this.card.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
      this.card.style.bottom = innerHeight - this.el.getBoundingClientRect().top + 10 + 'px';
    };
    const shut = () => { clearTimeout(timer); setHidden(this.card, true); };
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') open(); });
    el.addEventListener('pointerdown', (e) => { held = false; if (e.pointerType !== 'mouse') timer = setTimeout(() => { held = true; open(); }, 380); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(t, shut);
    el.addEventListener('click', (e) => { if (held) { held = false; e.stopImmediatePropagation(); } }, true);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  costs(cost, names) {
    const g = this.ui.game;
    if (this.ui.sandbox) return h('p.dim', 'Free in sandbox');
    return h('div.costs', Object.entries(cost).map(([k, n]) => { const short = g.stock[I[k]] < n; return h(short ? 'span.cost.short' : 'span.cost', { title: ITEMS[I[k]].name }, gameIcon(this.ui, 'item', I[k], 20), names && short ? `${fmt(g.stock[I[k]])} of ${n}` : String(n), names ? ' ' + ITEMS[I[k]].name : null); }));
  }
  /** Call when the tool changes. */
  sync() {
    const tools = this.ui.tools, t = tools?.active, k = t?.kind;
    for (const el of this.slotEls) setClass(el, 'on', !!t && (k === 'build' ? el.dataset.build === BUILDINGS[t.type].key : el.dataset.tool === k));
    setHidden(this.t.done, !t || k === 'paste'); setHidden(this.t.place, k !== 'paste'); setHidden(this.t.cancel, k !== 'paste');
    setHidden(this.t.rotate, k !== 'build' && k !== 'paste'); setHidden(this.t.copy, k === 'paste' || k === 'select'); setHidden(this.t.remove, k === 'select'); setClass(this.held, 'selecting', k === 'select');
    setClass(this.t.remove, 'on', k === 'remove'); setClass(this.t.copy, 'on', k === 'copy');
    setHidden(this.held, !t); this.heldCost = null;
    if (!t) return;
    const keys = h('div.keys', [k === 'build' || k === 'paste' ? ['R', 'Rotate'] : null, ['Esc', 'Done']].filter(Boolean).map(([a, b]) => h('span', h('kbd', a), b)));
    if (k === 'build') {
      this.heldCost = h('div');
      fill(this.held, h('span.face.small', gameIcon(this.ui, 'building', t.type, 30)), h('div.held-main', h('strong', tools.def.name), tools.entrance ? h('p.guide', `Now place the exit, up to ${tools.def.range - 1} tiles under`) : this.heldCost), keys);
      this.refreshHeld();
    } else if (k === 'paste') fill(this.held, h('div.held-main', h('strong', t.bp.name), h('p', `${t.bp.items.length} buildings`)), h('button.btn', { onclick: () => tools.flip() }, 'Flip'), h('button.btn', { onclick: () => this.ui.saveBlueprint(t.bp) }, 'Save'), keys);
    else if (k === 'select') this.selectBar(tools.sel, keys);
    else { const d = TOOLS.find((x) => x.kind === k) || { name: 'Choose a target', desc: 'Tap another cargo launcher within range.' }; fill(this.held, h('div.held-main', h('strong', d.name), h('p', d.desc)), keys); }
  }
  /** What you can do with the selected group. */
  selectBar(sel, keys) {
    const n = sel.size, moving = !!sel.carry;
    const b = (icon, name, key, run, cls = '') => h('button.btn' + cls, { title: `${name} (${key})`, 'aria-label': name, onclick: () => { run(); this.ui.tools.refresh(); } }, svg(icon, 20), h('span', name));
    const text = moving ? 'Click where it should go. R turns it.' : n ? (this.ui.touch ? 'Drag it to move it.' : 'Drag it or use the arrow keys to move it. Shift adds, Ctrl takes away.') : 'Drag a box over buildings.';
    fill(this.held, h('div.held-main', h('strong', n ? `${n} selected` : 'Select'), h('p', text)),
      n ? h('div.sel-actions', b('hand', moving ? 'Moving' : 'Move', 'G', () => sel.move(), moving ? '.on' : ''), b('rotate', 'Rotate', 'R', () => sel.rotate(1)), b('flip', 'Flip', 'F', () => sel.flip()),
        moving ? null : [b('copy', 'Copy', 'Ctrl+C', () => sel.copy()), b('cut', 'Cut', 'Ctrl+X', () => sel.cut()), b('upgrade', 'Upgrade', 'U', () => sel.upgrade()), b('sweep', 'Clear items', 'C', () => sel.clearItems()), b('library', 'Save', 'blueprint', () => sel.save()), b('trash', 'Delete', 'Del', () => sel.remove(), '.danger')]) : keys);
  }
  refreshHeld() {
    const d = this.ui.tools?.def;
    if (!d || !this.heldCost) return;
    const sig = Object.keys(d.cost).map((k) => this.ui.game.stock[I[k]] >= d.cost[k]).join();
    if (this.heldCost.sig !== sig) { this.heldCost.sig = sig; fill(this.heldCost, this.costs(d.cost)); }
  }
  refresh() {
    const g = this.ui.game;
    if (this.menu !== 'tools') for (const el of this.slotEls) { const c = BUILDINGS.find((d) => d.key === el.dataset.build)?.cost; if (c) setClass(el, 'poor', !this.ui.sandbox && Object.keys(c).some((i) => g.stock[I[i]] < c[i])); }
    this.refreshHeld();
    this.t.undo.disabled = !this.ui.history.past.length;
    setVar(this.researchBtn.lastChild, '--p', this.ui.researchProgress().toFixed(2));
  }
}
