// Which pylon powers what. Pylons link by distance; a building joins the network of the first pylon (lowest id) covering it.
// Small changes are worked in one by one, so building in a world with thousands of pylons stays instant. A big batch, such as a
// blueprint, marks the layout dirty and has it worked out afresh. Both ways must give exactly the same result (tests/power-layout.test.js).
import { BUILDINGS } from '../data.js';
import { STATUS } from './constants.js';

const CELL = 12, ROW = 1024;       // pylons are kept in buckets of 12x12 tiles
const REACH = Math.max(...BUILDINGS.map((b) => b.cover && b.kind === 'pylon' ? b.cover : 0)) + 1;
const LIGHT = 1, HEAVY = 6, BATCH = 24;      // effort spent on small changes before a fresh start is cheaper

/** True if two pylons are close enough to link: centre distance within the shorter of their link ranges. */
export function pylonsLinked(a, b) {
  const range = Math.min(BUILDINGS[a.type].link, BUILDINGS[b.type].link);
  const dx = a.x + a.size / 2 - b.x - b.size / 2, dy = a.y + a.size / 2 - b.y - b.size / 2;
  return dx * dx + dy * dy <= range * range + 1e-9;
}
function covers(p, e) {
  const c = BUILDINGS[p.type].cover;
  return e.x + e.size > p.x - c && e.x < p.x + p.size + c && e.y + e.size > p.y - c && e.y < p.y + p.size + c;
}
// kW, except stored and storage in kJ. `made` is what consumers get, batteries included. `capacity` is what the generators could
// give at this moment. `flow` is what goes into the batteries (above 0) or comes out of them (below 0). `sun`: solar part of capacity.
export const blankNet = () => ({ made: 0, wanted: 0, capacity: 0, sat: 0, stored: 0, storage: 0, flow: 0, sun: 0, load: 0, sunLoad: 0, banks: null, moving: true });

// Lists are kept in order of id: the order decides who draws fuel first, and must not depend on how the world was built up.
function indexIn(list, id) { let a = 0, b = list.length; while (a < b) { const m = (a + b) >> 1; if (list[m].id < id) a = m + 1; else b = m; } return a; }
function insertIn(list, e) { list.splice(indexIn(list, e.id), 0, e); }
function removeFrom(list, e) { const k = indexIn(list, e.id); if (list[k] === e) list.splice(k, 1); }

export class PowerLayout {
  constructor(game) { this.game = game; this.nets = new Map(); this.buckets = new Map(); this.pylons = []; this.users = []; this.gens = []; this.banks = []; this.dirty = true; this.effort = 0; }

  near(e, reach, visit) {
    const cx0 = Math.floor((e.x - reach) / CELL), cx1 = Math.floor((e.x + e.size + reach) / CELL);
    const cy0 = Math.floor((e.y - reach) / CELL), cy1 = Math.floor((e.y + e.size + reach) / CELL);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) { const list = this.buckets.get(cy * ROW + cx); if (list) for (const p of list) visit(p); }
  }
  bucket(p) {
    const key = Math.floor(p.y / CELL) * ROW + Math.floor(p.x / CELL);
    let list = this.buckets.get(key);
    if (!list) this.buckets.set(key, list = []);
    return list;
  }
  listFor(e) {
    const def = BUILDINGS[e.type];
    return def.kind === 'pylon' ? this.pylons : def.kind === 'generator' ? this.gens : def.kind === 'battery' ? this.banks : def.power ? this.users : null;
  }

  rebuild() {
    const g = this.game;
    this.dirty = false; this.effort = 0;
    this.buckets = new Map(); this.pylons = []; this.users = []; this.gens = []; this.banks = []; this.nets.clear();
    for (const e of g.ents) if (e) {
      const list = this.listFor(e);
      if (list) list.push(e);
      if (list === this.pylons) { this.bucket(e).push(e); g.rt[e.id].links = []; e.pnet = 0; }
    }
    for (const p of this.pylons) { const mine = g.rt[p.id].links; this.near(p, BUILDINGS[p.type].link, (o) => { if (o.id < p.id && pylonsLinked(p, o)) { mine.push(o); g.rt[o.id].links.push(p); } }); }
    this.name(this.pylons);
    for (const list of [this.users, this.gens, this.banks]) for (const e of list) this.findPole(e);
    this.countBanks();
  }
  /** Name the networks these pylons form (they have pnet 0) after the lowest id in each, so the same layout always has the same ids. */
  name(pylons) {
    const rt = this.game.rt, stack = [];
    for (const p of pylons) {
      if (p.pnet) continue;
      p.pnet = p.id; stack.push(p);
      if (!this.nets.has(p.id)) this.nets.set(p.id, blankNet());
      while (stack.length) for (const o of rt[stack.pop().id].links) if (!o.pnet) { o.pnet = p.id; stack.push(o); }
    }
  }
  /** Connect a building to the pylon with the lowest id that covers it. */
  findPole(e) {
    let best = null;
    this.near(e, REACH, (p) => { if ((!best || p.id < best.id) && covers(p, e)) best = p; });
    this.plug(e, best);
  }
  plug(e, pole) {
    const rt = this.game.rt[e.id];
    rt.pole = pole ? pole.id : 0; e.pnet = pole ? pole.pnet : 0; rt.pw = pole ? this.nets.get(pole.pnet) : null;
  }
  countBanks() {
    if (!this.banks.length) return;
    for (const n of this.nets.values()) { n.banks = null; n.storage = n.stored = 0; n.moving = true; }
    for (const e of this.banks) {
      const rt = this.game.rt[e.id], n = rt.pw;
      if (!n) { e.active = 0; e.status = STATUS.NO_POWER; } else if (e.status === STATUS.NO_POWER) e.status = STATUS.IDLE;
      if (n) { (n.banks ||= []).push(e); n.storage += BUILDINGS[e.type].store; n.stored += rt.energy; }
    }
  }

  // ------------------------------------------------------------------ small changes

  spend(n) { if (!this.dirty && (this.effort += n) > BATCH) this.dirty = true; return !this.dirty; }
  /** Called at the end of every batch of changes. */
  settle() { if (this.dirty) this.rebuild(); this.effort = 0; }

  /** A building has been put on the grid. */
  add(e) {
    const list = this.listFor(e);
    if (!list || !this.spend(LIGHT)) return;
    insertIn(list, e);
    if (list === this.pylons) this.addPylon(e); else this.findPole(e);
    this.countBanks();
  }
  /** A building is about to go, or to change type (`list`: where it was). */
  drop(e, list = this.listFor(e)) {
    if (!list || !this.spend(LIGHT)) return;
    removeFrom(list, e);
    if (list === this.pylons) this.dropPylon(e);
    e.pnet = 0; this.game.rt[e.id].pw = null; this.game.rt[e.id].pole = 0;
    this.countBanks();
  }

  addPylon(e) {
    const rt = this.game.rt, links = rt[e.id].links = [], met = new Set();
    this.near(e, BUILDINGS[e.type].link, (o) => { if (pylonsLinked(e, o)) { links.push(o); rt[o.id].links.push(e); met.add(o.pnet); } });
    this.bucket(e).push(e);
    e.pnet = Math.min(e.id, ...met);
    if (met.size > 1 || !met.has(e.pnet)) this.rename(met, e.pnet);
    this.around(e, (o, r) => { if (!r.pole || e.id < r.pole) this.plug(o, e); });
  }
  dropPylon(e) {
    const rt = this.game.rt, links = rt[e.id].links, was = e.pnet, spot = this.bucket(e);
    spot.splice(spot.indexOf(e), 1);
    for (const o of links) { const l = rt[o.id].links; l.splice(l.indexOf(e), 1); }
    rt[e.id].links = null;
    if (!links.length) this.nets.delete(was);
    else if (!this.holdsTogether(links)) {              // it may have been the only way across: look at the whole network again
      if (!this.spend(HEAVY)) return;
      const all = this.pylons.filter((p) => p.pnet === was);
      for (const p of all) p.pnet = 0;
      this.nets.delete(was); this.name(all); this.refresh();
    } else if (was === e.id) this.rename(new Set([was]), this.pylons.find((p) => p.pnet === was).id);
    this.around(e, (o, r) => { if (r.pole === e.id) this.findPole(o); });
  }
  /** Do these pylons still reach each other through one another? */
  holdsTogether(list) {
    const rt = this.game.rt, seen = new Set([list[0]]), all = new Set(list);
    for (const p of seen) for (const o of rt[p.id].links) if (all.has(o)) seen.add(o);
    return seen.size === list.length;
  }
  /** Networks have joined up, or their lowest pylon has changed. */
  rename(olds, id) {
    if (!this.spend(HEAVY)) return;
    for (const p of this.pylons) if (olds.has(p.pnet)) p.pnet = id;
    for (const k of olds) if (k !== id) this.nets.delete(k);
    if (!this.nets.has(id)) this.nets.set(id, blankNet());
    this.refresh();
  }
  /** Networks have new names: tell every building, and keep the networks in order of id. */
  refresh() {
    const ents = this.game.ents, rt = this.game.rt, order = [...this.nets].sort((a, b) => a[0] - b[0]);
    this.nets.clear();
    for (const [id, n] of order) this.nets.set(id, n);
    for (const list of [this.users, this.gens, this.banks]) for (const e of list) {
      const r = rt[e.id], pole = r.pole ? ents[r.pole] : null, id = pole ? pole.pnet : 0;
      if (e.pnet === id && r.pw === (id ? this.nets.get(id) : null)) continue;
      e.pnet = id; r.pw = id ? this.nets.get(id) : null;
    }
  }
  /** Visit every building with a power connection that a pylon covers. */
  around(p, visit) {
    if (this.dirty) return;
    const g = this.game, c = BUILDINGS[p.type].cover, seen = new Set();
    for (let y = Math.max(0, p.y - c); y < Math.min(g.H, p.y + p.size + c); y++) for (let x = Math.max(0, p.x - c); x < Math.min(g.W, p.x + p.size + c); x++) {
      const id = g.grid[y * g.W + x];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const e = g.ents[id], list = this.listFor(e);
      if (list && list !== this.pylons) visit(e, g.rt[id]);
    }
  }
}
