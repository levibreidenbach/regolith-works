// Power networks. Pylons link by distance; a building joins the network of the first pylon (lowest id) covering it.
import { BUILDINGS, I, F, TPS } from '../data.js';
import { drawOf } from './boost.js';

const CELL = 12, ROW = 1024;   // pylons are kept in buckets of 12x12 tiles
const FUEL = BUILDINGS.map((b) => ({
  items: Object.entries(b.burns || {}).map(([k, kj]) => [I[k], kj]),
  fluids: Object.entries(b.burnsFluid || {}).map(([k, kj]) => [F[k], kj]),
}));
export const FUEL_LIMIT = 10;  // pieces of each solid fuel a generator holds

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

export class Power {
  constructor(game) { this.game = game; this.nets = new Map(); this.total = { made: 0, wanted: 0, capacity: 0 }; this.dirty = true; this.users = []; this.gens = []; }

  near(e, reach, visit) {
    const cx0 = Math.floor((e.x - reach) / CELL), cx1 = Math.floor((e.x + e.size + reach) / CELL);
    const cy0 = Math.floor((e.y - reach) / CELL), cy1 = Math.floor((e.y + e.size + reach) / CELL);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) { const list = this.buckets.get(cy * ROW + cx); if (list) for (const p of list) visit(p); }
  }

  rebuild() {
    const g = this.game, pylons = [], root = new Map();
    this.dirty = false;
    this.buckets = new Map(); this.users = []; this.gens = []; this.nets.clear();
    for (const e of g.ents) {
      if (!e) continue;
      const def = BUILDINGS[e.type];
      if (def.kind === 'pylon') {
        pylons.push(e); root.set(e.id, e.id);
        const key = Math.floor(e.y / CELL) * ROW + Math.floor(e.x / CELL);
        if (!this.buckets.has(key)) this.buckets.set(key, []);
        this.buckets.get(key).push(e);
      } else if (def.kind === 'generator') this.gens.push(e);
      else if (def.power) this.users.push(e);
    }
    const find = (a) => { while (root.get(a) !== a) { root.set(a, root.get(root.get(a))); a = root.get(a); } return a; };
    for (const p of pylons) this.near(p, BUILDINGS[p.type].link, (o) => {
      if (o.id >= p.id || !pylonsLinked(p, o)) return;
      const a = find(p.id), b = find(o.id);
      if (a !== b) root.set(Math.max(a, b), Math.min(a, b));
    });
    // A network is named after its lowest pylon id, so the same layout always gives the same ids.
    for (const p of pylons) { p.pnet = find(p.id); if (!this.nets.has(p.pnet)) this.nets.set(p.pnet, { made: 0, wanted: 0, capacity: 0, sat: 0 }); }
    for (const list of [this.users, this.gens]) for (const e of list) {
      let best = null;
      this.near(e, 10, (p) => { if ((!best || p.id < best.id) && covers(p, e)) best = p; });
      e.pnet = best ? best.pnet : 0;
      g.rt[e.id].pw = best ? this.nets.get(best.pnet) : null;
    }
  }

  hasFuel(e, rt) {
    const f = FUEL[e.type];
    if (!f.items.length && !f.fluids.length) return true;
    if (rt.energy > 0) return true;
    for (const [i] of f.items) if (e.inv[i] > 0) return true;
    for (const [i] of f.fluids) if (e.fluidIn[i] > 1e-6) return true;
    return false;
  }

  /** Settle supply and demand for this tick, using what each machine had to do last tick. */
  update() {
    const g = this.game, boost = 1 + g.bonus.power, total = this.total;
    for (const n of this.nets.values()) n.made = n.wanted = n.capacity = 0;
    total.made = total.wanted = total.capacity = 0;
    for (const e of this.users) { const rt = g.rt[e.id]; if (rt.pw) rt.pw.wanted += (e.boost ? drawOf(e) : BUILDINGS[e.type].power) * (rt.busy ? 1 : 0.05); }
    for (const e of this.gens) {
      const rt = g.rt[e.id], f = FUEL[e.type];
      for (const [i, kj] of f.fluids) {              // keep two seconds of fluid fuel at hand
        const full = 2 * BUILDINGS[e.type].gen / kj;
        if (e.fluidIn[i] < full) e.fluidIn[i] += g.fluids.pull(rt, i, full - e.fluidIn[i]);
      }
      rt.fuelled = this.hasFuel(e, rt);
      if (rt.pw && rt.fuelled) rt.pw.capacity += BUILDINGS[e.type].gen * boost;
    }
    for (const n of this.nets.values()) {
      n.made = Math.min(n.wanted, n.capacity);
      n.sat = n.capacity <= 0 ? 0 : n.wanted > n.capacity ? n.capacity / n.wanted : 1;
      total.made += n.made; total.wanted += n.wanted; total.capacity += n.capacity;
    }
    for (const e of this.gens) {
      const rt = g.rt[e.id], n = rt.pw, load = n && rt.fuelled && n.capacity > 0 ? n.made / n.capacity : 0;
      e.active = load;
      e.status = !rt.fuelled ? 6 : load > 0 ? 0 : 1;
      if (load > 0) this.burn(e, rt, BUILDINGS[e.type].gen * load / TPS);
    }
  }

  burn(e, rt, kj) {
    const f = FUEL[e.type];
    for (const [i, per] of f.fluids) { e.fluidIn[i] = Math.max(0, e.fluidIn[i] - kj / per); e.progress = Math.min(1, e.fluidIn[i] * per / (2 * BUILDINGS[e.type].gen)); }
    if (!f.items.length) return;
    rt.energy -= kj;
    while (rt.energy <= 0) {
      const next = f.items.find(([i]) => e.inv[i] > 0);
      if (!next) { rt.energy = 0; break; }
      e.inv[next[0]]--; rt.energy += next[1]; rt.full = next[1];
      this.game.stats.add('used', next[0], 1); this.game.usedUp(next[0], 1);
    }
    e.progress = rt.full ? rt.energy / rt.full : 0;
  }
  burns(type, item) { for (const [i] of FUEL[type].items) if (i === item) return true; return false; }
}
