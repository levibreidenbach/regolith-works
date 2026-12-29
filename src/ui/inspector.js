// The panel for one building: what it is doing, what to do about it, and its settings.
import { BUILDINGS, RECIPES, ITEMS, FLUIDS, I, F } from '../data.js';
import { h, svg, fill, gameIcon, setText, setHidden, setClass, setVar, fmt, rate, kw, lower } from './dom.js';
import { craftsPerMin } from './ratios.js';

/** Plain words for a status: [what is happening, what to do about it, is it a problem]. */
export function explain(game, e) {
  const d = BUILDINGS[e.type], r = RECIPES[e.recipe];
  switch (e.status) {
    case 1: {
      const missing = r ? Object.keys(r.in).filter((k) => (e.inv?.[I[k]] || 0) < r.in[k]).map((k) => lower(ITEMS[I[k]].name)).concat(Object.keys(r.fin).filter((k) => (e.fluidIn?.[F[k]] || 0) < r.fin[k]).map((k) => lower(FLUIDS[F[k]].name))) : [];
      return [missing.length ? `Waiting for ${missing.join(' and ')}` : d.kind === 'generator' ? 'No power needed right now' : 'Waiting for items', missing.length ? 'Bring more of it in from any side.' : ''];
    }
    case 2: return ['Output is full', 'Lead its output away from the arrow side, or use it up faster.'];
    case 3: return e.pnet ? ['The network has no power', 'Its generators need fuel.', true] : ['Not connected to power', 'Place a pylon within 4 tiles.', true];
    case 4: return d.cat === 'smelt' ? ['Waiting for ore', 'It works out what to make from what arrives.'] : ['Nothing chosen to make', 'Pick a recipe below.', true];
    case 5: return ['Slowed by low power', 'Build more generators.', true];
    case 6: return ['Out of fuel', d.burnsFluid ? `Pipe in ${Object.keys(d.burnsFluid).map((k) => lower(FLUIDS[F[k]].name))}.` : 'Bring in coal or solid fuel by belt.', true];
    case 7: return ['No ore underneath', 'Move it onto a patch.', true];
    case 8: return d.kind === 'launcher' ? ['No target', 'Choose a launcher to throw to, or leave it as a receiver.', true] : ['Missing its other end', 'Place the matching end in line with it.', true];
    default: return ['Working', ''];
  }
}

export class Inspector {
  constructor(ui) { this.ui = ui; this.id = 0; this.el = h('aside.inspector', { hidden: true, 'aria-label': 'Building' }); ui.root.append(this.el); }
  selection() { return new Set(this.id ? [this.id] : []); }
  close() { if (!this.id) return false; this.id = 0; setHidden(this.el, true); this.ui.tools.key = ''; this.ui.onWindow(); return true; }
  show(id) {
    const g = this.ui.game, e = g.ents[id];
    if (!e) return;
    if (id === g.core.id) { this.ui.windows.toggle('stock'); return; }
    this.id = id; this.ref = e; this.type = e.type; this.eff = null; this.picking = false; this.ui.tools.key = '';
    setHidden(this.el, false);
    this.build();
    this.ui.onWindow(); this.ui.sound('open');
    const p = this.ui.camera.toScreen(e.x + e.size / 2, e.y + e.size / 2), f = this.ui.freeArea();
    if (p.x < f.x + 30 || p.x > f.x + f.w - 30 || p.y < f.y + 30 || p.y > f.y + f.h - 30) this.ui.camera.flyTo(e.x + e.size / 2, e.y + e.size / 2);
  }
  config(cfg) { const e = this.ref; this.ui.tools.apply([{ op: 'config', x: e.x, y: e.y, cfg }], 'click'); this.picking = false; this.build(); }
  build() {
    const ui = this.ui, g = ui.game, e = this.ref, d = BUILDINGS[e.type], t = ui.tools;
    this.sig = `${e.recipe}|${e.auto}|${e.filter}|${e.link}`;
    this.state = h('strong'); this.help = h('p'); this.info = h('p.dim'); this.bar = h('i.bar'); this.contents = h('div.chips');
    const up = t.upgradeFor(e), parts = [];
    if (d.cat) parts.push(this.recipes(e, d));
    if (d.kind === 'sorter' || d.kind === 'unloader') {
      const list = ITEMS.filter((it) => it && (g.delivered[it.id] > 0 || g.stock[it.id] > 0 || RECIPES.some((r) => r.out[it.key] && g.recipesUnlocked.has(r.id)) || it.id <= 6));
      parts.push(h('h3', d.kind === 'sorter' ? 'Goes straight on' : 'Item to pull out'), h('div.grid', list.map((it) => h('button.pick' + (e.filter === it.id ? '.on' : ''), { onclick: () => this.config({ filter: e.filter === it.id ? 0 : it.id }) }, gameIcon(ui, 'item', it.id, 30), h('span', it.name)))));
    }
    if (d.kind === 'launcher') parts.push(h('button.btn', { onclick: () => { const id = e.id; t.select({ kind: 'link', id }); } }, svg('target', 18), e.link ? 'Change target' : 'Choose a target'));
    fill(this.el, h('header', h('span.face.small', gameIcon(ui, 'building', d.id, 30)), h('h2', d.name), h('button.round', { 'aria-label': 'Close', onclick: () => this.close() }, svg('close'))),
      h('div.ins-body', h('div.status', this.state, this.help, d.cat || d.kind === 'drill' ? this.bar : null), this.info, parts, this.contents),
      h('footer', h('button.btn', { onclick: () => ui.rotate(1) }, svg('rotate', 18), 'Rotate'), h('button.btn', { onclick: () => t.pickEntity(e) }, svg('copy', 18), 'Copy'),
        up ? h('button.btn', { onclick: () => { t.apply([{ op: 'place', type: up.type, x: up.x, y: up.y, rot: up.rot }], 'place'); this.close(); } }, svg('upgrade', 18), 'Upgrade') : null,
        h('button.btn', { onclick: () => { const id = e.id; this.close(); t.removeIds(new Set([id])); } }, svg('trash', 18), 'Remove')));
    this.refresh();
  }
  recipes(e, d) {
    const ui = this.ui, g = ui.game, r = RECIPES[e.recipe], out = [];
    if (r) {
      const per = craftsPerMin(g, d, r), row = (map, fl) => Object.entries(map).map(([k, n]) => h('button.flow', { onclick: () => ui.windows.show('items', k) }, gameIcon(ui, fl ? 'fluid' : 'item', fl ? F[k] : I[k], 26), h('span', (fl ? FLUIDS[F[k]] : ITEMS[I[k]]).name), h('b', rate(n * per) + '/min')));
      out.push(h('div.recipe', h('div', row(r.in), row(r.fin, true)), svg('arrow', 20), h('div', row(r.out), row(r.fout, true))));
      out.push(h('button.btn', { onclick: () => { this.picking = !this.picking; this.build(); } }, this.picking ? 'Keep this' : 'Change recipe'));
    }
    if (!r || this.picking) {
      const list = RECIPES.filter((x) => x.cat === d.cat && g.recipesUnlocked.has(x.id));
      out.push(h('h3', 'Make'), h('div.grid', d.cat === 'smelt' ? h('button.pick' + (e.auto ? '.on' : ''), { onclick: () => this.config({ recipe: null }) }, svg('rotate', 26), h('span', 'Automatic')) : null,
        list.map((x) => { const k = Object.keys(x.out)[0] || Object.keys(x.fout)[0]; return h('button.pick' + (e.recipe === x.id && !e.auto ? '.on' : ''), { 'data-recipe': x.key, onclick: () => this.config({ recipe: x.key }) }, gameIcon(ui, I[k] ? 'item' : 'fluid', I[k] || F[k], 30), h('span', I[k] ? ITEMS[I[k]].name : FLUIDS[F[k]].name)); })));
    }
    return out;
  }
  refresh() {
    if (!this.id) return;
    const g = this.ui.game, e = this.ref, d = BUILDINGS[e.type];
    if (g.ents[this.id] !== e || e.type !== this.type) { this.close(); return; }
    if (this.sig !== `${e.recipe}|${e.auto}|${e.filter}|${e.link}`) { this.build(); return; }
    const [what, todo, bad] = explain(g, e);
    setText(this.state, what); setText(this.help, todo); setHidden(this.help, !todo); setClass(this.state, 'bad', !!bad);
    setVar(this.bar, '--p', e.progress.toFixed(2));
    this.eff = this.eff === null ? e.active : this.eff + (e.active - this.eff) * 0.03; // about a 7 second average
    const r = RECIPES[e.recipe], bits = [];
    if (r) { const k = Object.keys(r.out)[0] || Object.keys(r.fout)[0]; bits.push(`${rate((r.out[k] || r.fout[k]) * craftsPerMin(g, d, r) * this.eff)} a minute now, ${Math.round(this.eff * 100)}% busy`); }
    if (d.kind === 'belt') { let v = 0; for (let k = 0; k < g.beltN[e.id]; k++) v += g.beltMove[e.id * 4 + k]; this.flow = (this.flow ?? v) + (v - (this.flow ?? v)) * 0.08; bits.push(`${rate(this.flow * 1800)} items a minute, up to ${rate(d.speed * 240)}`); }
    if (d.gen) bits.push(`Making ${kw(d.gen * e.active * (1 + (g.bonus.power || 0)))} of ${kw(d.gen * (1 + (g.bonus.power || 0)))}`);
    if (d.kind === 'pylon' || d.power) { const p = g.powerNets.get(e.pnet); if (p) bits.push(`Network makes ${kw(p.made)}, wants ${kw(p.wanted)}`); }
    const n = d.kind === 'pipe' && g.nets.get(e.net);
    if (n) bits.push(n.fluid ? `${FLUIDS[n.fluid].name}: ${fmt(n.amount)} of ${fmt(n.volume)}` : 'Empty');
    if (d.kind === 'launcher' && e.link && g.ents[e.link]) bits.push(`Throws to a launcher ${Math.round(Math.hypot(g.ents[e.link].x - e.x, g.ents[e.link].y - e.y))} tiles away`);
    setText(this.info, bits.join('. '));
    const have = [];
    for (const a of [e.inv, e.out]) if (a) for (let i = 1; i < a.length; i++) if (a[i] > 0) have.push([i, a[i]]);
    const sig = have.join(';');
    if (this.contents.sig !== sig) { this.contents.sig = sig; fill(this.contents, have.map(([i, c]) => h('span.cost', { title: ITEMS[i].name }, gameIcon(this.ui, 'item', i, 22), fmt(c)))); }
  }
}
