// Supply and demand on the power networks. Which building is on which network is worked out in power-layout.js.
import { BUILDINGS, I, F, TPS } from '../data.js';
import { drawOf } from './boost.js';
import { STATUS } from './constants.js';
import { PowerLayout, blankNet } from './power-layout.js';

const FUEL = BUILDINGS.map((b) => ({
  free: b.kind === 'generator' && !b.burns && !b.burnsFluid,      // runs on sun or wind
  wind: !!b.wind,
  items: Object.entries(b.burns || {}).map(([k, kj]) => [I[k], kj]),
  fluids: Object.entries(b.burnsFluid || {}).map(([k, kj]) => [F[k], kj]),
}));
export const FUEL_LIMIT = 10;  // pieces of each solid fuel a generator holds

export class Power extends PowerLayout {
  constructor(game) { super(game); this.total = blankNet(); }

  hasFuel(e, rt) {
    const f = FUEL[e.type];
    if (!f.items.length && !f.fluids.length) return true;
    if (rt.energy > 0) return true;
    for (const [i] of f.items) if (e.inv[i] > 0) return true;
    for (const [i] of f.fluids) if (e.fluidIn[i] > 1e-6) return true;
    return false;
  }

  /**
   * Settle supply and demand for this tick, using what each machine had to do last tick.
   * Sunlight is used first, then fuel, then batteries. Batteries fill only from sunlight nobody wants, never from fuel.
   */
  update() {
    const g = this.game, boost = 1 + g.bonus.power, light = g.sky.sun, gust = g.sky.gust, total = this.total;
    for (const n of this.nets.values()) n.made = n.wanted = n.capacity = n.sun = 0;
    total.made = total.wanted = total.capacity = total.sun = total.stored = total.storage = total.flow = 0;
    for (const e of this.users) { const rt = g.rt[e.id]; if (rt.pw && !e.off) rt.pw.wanted += (e.boost ? drawOf(e) : BUILDINGS[e.type].power) * (rt.busy ? 1 : 0.05); }
    for (const e of this.gens) {
      const rt = g.rt[e.id], f = FUEL[e.type];
      if (f.free) {
        rt.fuelled = true;
        if (rt.pw) { const kw = BUILDINGS[e.type].gen * boost * (f.wind ? gust : light); rt.pw.capacity += kw; rt.pw.sun += kw; }
        continue;
      }
      for (const [i, kj] of f.fluids) {              // keep two seconds of fluid fuel at hand
        const full = 2 * BUILDINGS[e.type].gen / kj;
        if (e.fluidIn[i] < full) e.fluidIn[i] += g.fluids.pull(rt, i, full - e.fluidIn[i]);
      }
      rt.fuelled = this.hasFuel(e, rt);
      if (rt.pw && rt.fuelled) rt.pw.capacity += BUILDINGS[e.type].gen * boost;
    }
    for (const n of this.nets.values()) {
      const used = Math.min(n.wanted, n.capacity), sun = Math.min(used, n.sun), fuel = n.capacity - n.sun;
      n.flow = 0; n.made = used;
      if (n.banks) this.batteries(n, n.sun - sun, n.wanted - used);
      n.load = fuel > 1e-9 ? (used - sun) / fuel : 0;
      n.sunLoad = n.sun > 0 ? (sun + Math.max(0, n.flow)) / n.sun : 0;
      n.sat = n.capacity <= 0 && !(n.stored > 0 || n.flow < 0) ? 0 : n.wanted > n.made ? n.made / n.wanted : 1;
      total.made += n.made; total.wanted += n.wanted; total.capacity += n.capacity; total.sun += n.sun;
      total.stored += n.stored; total.storage += n.storage; total.flow += n.flow;
    }
    total.sat = total.wanted > 0 ? total.made / total.wanted : 1;
    for (const e of this.gens) {
      const rt = g.rt[e.id], n = rt.pw, sunny = FUEL[e.type].free, load = n && rt.fuelled ? (sunny ? n.sunLoad : n.load) : 0;
      e.active = sunny ? load * (FUEL[e.type].wind ? gust : light) : load;
      e.status = !rt.fuelled ? 6 : load > 0 ? 0 : 1;
      if (load > 0 && !sunny) this.burn(e, rt, BUILDINGS[e.type].gen * load / TPS);
    }
  }

  /** Put spare sunlight into a network's batteries, or cover what is short. Each bank takes part by how much it is able to. */
  batteries(n, spare, short) {
    const rt = this.game.rt, want = (short > 0 ? short : spare) / TPS;      // kJ this tick
    let able = 0;
    if (want > 1e-9 && (short > 0 ? n.stored > 0 : n.stored < n.storage)) for (const e of n.banks) able += this.able(e, rt[e.id], short > 0);
    if (able <= 0) {                                                         // full, empty or not needed
      if (n.moving !== false) { n.moving = false; for (const e of n.banks) this.rest(e, rt[e.id]); }
      return;
    }
    const part = Math.min(1, want / able);
    let sum = 0, moved = 0;
    for (const e of n.banks) {
      const def = BUILDINGS[e.type], r = rt[e.id], kj = this.able(e, r, short > 0) * part;
      r.energy = short > 0 ? Math.max(0, r.energy - kj) : Math.min(def.store, r.energy + kj);
      moved += kj; sum += r.energy;
      e.active = kj * TPS / def.rate; e.progress = r.energy / def.store; e.status = STATUS.WORKING;
    }
    n.moving = true; n.stored = sum; n.flow = (short > 0 ? -moved : moved) * TPS;
    if (short > 0) n.made = part < 1 ? n.wanted : n.made + moved * TPS;
  }
  /** kJ a bank can take or give in one tick. */
  able(e, rt, out) { const def = BUILDINGS[e.type]; return Math.min(def.rate / TPS, out ? rt.energy : def.store - rt.energy); }
  rest(e, rt) { e.active = 0; e.progress = rt.energy / BUILDINGS[e.type].store; e.status = STATUS.IDLE; }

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
