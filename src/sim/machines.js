// Everything that works on items without being a belt: drills, crafting machines, pumps, containers, unloaders, launchers.
// Public state is on the entity (see docs/ARCHITECTURE.md); private working state is in game.rt[id].
import { BUILDINGS, RECIPES, ORES, I, F, TPS } from '../data.js';
import { STATUS, COMPILED, NITEMS } from './constants.js';
import { FUEL_LIMIT } from './power.js';

COMPILED.forEach((c) => { c.fluidIn = c.fin.map((k) => F[k]); const o = Object.keys(RECIPES[c.id].fout)[0]; if (o) { c.fluidOut = F[o]; c.fluidOutN = RECIPES[c.id].fout[o]; } });
const BONUS = { smelt: 'smelting', assemble: 'crafting', chem: 'chem', refine: 'chem', grow: 'life', settle: 'life' };
const EPS = 1e-9;
const total = (a) => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i]; return n; };

/** Private state. One shape for every building keeps property access fast. */
export const newRt = () => ({
  busy: false, crafting: false, pw: null, fuelled: false, energy: 0, full: 0,
  lim: null, rate: 0,            // machines: input limits per item, progress per tick. drills: items per tick
  oreItem: 0, tiles: 0,          // drills and wells
  pin: [], pout: [], side: [], src: [],    // touching pipes (any side, front only, all but the front), and the stores an unloader can reach
  next: 0, acc: 0, count: 0,     // round robin position, rate accumulator, items held
  dx: 0, dy: 0, linked: false,   // launcher target, relative to the launcher
  charge: 1, inbound: 0, hub: false,   // hub: another tanker lands here
  pole: 0, links: null,          // power: the pylon that serves this building; for pylons, the pylons linked to it
});

const LOADING = 1000 / TPS;    // units a tick a tanker takes on
const sum = (o) => { let n = 0; for (const k in o) n += o[k]; return n; };
const PATIENCE = 20;           // seconds an aircraft waits for more cargo before leaving part full

export class Machines {
  constructor(game) { this.game = game; this.lists = {}; this.dirty = true; this.limits = new Map(); this.turn = new Int32Array(NITEMS); this.served = new Int32Array(NITEMS); }

  rebuild() {
    this.dirty = false;
    this.lists = { drill: [], machine: [], pump: [], launcher: [], container: [], unloader: [] };
    for (const e of this.game.ents) if (e) this.lists[BUILDINGS[e.type].kind]?.push(e);
  }

  /** Speeds changed: refresh every cached rate. */
  retune() { this.limits.clear(); for (const e of this.game.ents) if (e) this.tune(e); }
  tune(e) {
    const g = this.game, def = BUILDINGS[e.type], rt = g.rt[e.id];
    if (def.kind === 'drill') rt.rate = def.rate * rt.tiles / TPS * (1 + g.bonus.mining) * (1 + e.boost);
    if (def.kind === 'pump') rt.rate = (def.fluid === 'crude' ? def.rate * rt.tiles / (def.size * def.size) : def.rate) / TPS * (1 + e.boost);
    if (def.kind !== 'machine') return;
    rt.rate = 0; rt.lim = null;
    if (e.recipe < 0) return;
    const c = COMPILED[e.recipe], perSec = def.speed * (1 + (g.bonus[BONUS[c.cat]] || 0)) * (1 + e.boost) / c.time;
    rt.rate = perSec / TPS;
    const key = (e.type * 1000 + e.recipe) * 4 + 2 * e.boost, once = !!RECIPES[c.id].mission;     // a mission flies once: no spare set
    let lim = this.limits.get(key);
    if (!lim) {
      lim = new Int32Array(NITEMS);
      c.inI.forEach((it, k) => { lim[it] = once ? c.inN[k] : Math.max(2 * c.inN[k], Math.ceil(2 * perSec * c.inN[k] - EPS)); });
      this.limits.set(key, lim);
    }
    rt.lim = lim;
  }

  survey(e) {                    // what a drill or well stands on
    const g = this.game, def = BUILDINGS[e.type], rt = g.rt[e.id];
    if (def.kind !== 'drill' && def.kind !== 'pump') return;
    const s = survey(g, def, e.x, e.y);
    rt.oreItem = s.item; rt.tiles = s.tiles;
  }

  // ------------------------------------------------------------------ taking items

  autoRecipe(item) { for (const c of COMPILED) if (c.cat === 'smelt' && c.inI.length === 1 && c.inI[0] === item && this.game.recipesUnlocked.has(c.id)) return c.id; return -1; }
  hasInputs(e, c) {
    for (let k = 0; k < c.inI.length; k++) if (e.inv[c.inI[k]] < c.inN[k]) return false;
    for (let k = 0; k < c.fluidIn.length; k++) if ((e.fluidIn[c.fluidIn[k]] || 0) < c.fluidInN[k] - EPS) return false;
    return true;
  }
  /** Recipe a self-choosing smelter would switch to for this item, or -1. Only when it can do no more of the current one. */
  switchFor(e, item) {
    if (!e.auto) return -1;
    if (e.recipe >= 0) { const c = COMPILED[e.recipe]; if (this.game.rt[e.id].crafting || e.out[c.outI] > 0 || this.hasInputs(e, c)) return -1; }
    const r = this.autoRecipe(item);
    return r === e.recipe ? -1 : r;
  }

  accepts(e, item) {
    const def = BUILDINGS[e.type], rt = this.game.rt[e.id];
    if (!item) return false;
    switch (def.kind) {
      case 'core': return true;
      case 'annex': return rt.linked;
      case 'machine': return rt.lim !== null && rt.lim[item] > 0 ? e.inv[item] < rt.lim[item] : this.switchFor(e, item) >= 0;
      case 'generator': return e.inv !== null && this.game.pow.burns(e.type, item) && e.inv[item] < FUEL_LIMIT;
      case 'container': return rt.count < def.capacity;
      case 'launcher': return !def.liquid && e.link > 0 && rt.count < def.batch && (rt.count === 0 || def.flies > 0 || e.inv[item] > 0);   // one kind per capsule, any mix by air
      default: return false;
    }
  }
  insert(e, item) {
    const g = this.game;
    if (e === g.core) { g.deliver(item, 1); return true; }
    if (!this.accepts(e, item)) return false;
    if (BUILDINGS[e.type].kind === 'annex') { g.deliver(item, 1); return true; }
    if (BUILDINGS[e.type].kind === 'machine' && !(g.rt[e.id].lim?.[item] > 0)) {
      g.belts.unwait(e.id);
      e.recipe = this.switchFor(e, item); e.progress = 0;
      this.tune(e); g.changed(e);
    }
    e.inv[item]++; g.rt[e.id].count++;
    return true;
  }

  /** Put one item out through the front port. */
  put(e, item, maxQ) {
    const g = this.game, t = g.belts.tgt[e.id * 3];
    if (!t) return false;
    return g.belts.kind[t] ? g.belts.offer(t, g.belts.side[e.id * 3], item, maxQ) : this.insert(g.ents[t], item);
  }
  /** Send up to 4 of an item a tick into a building, one into a belt. */
  flush(e, item) {
    const g = this.game, t = g.belts.tgt[e.id * 3];
    if (!t) return;
    for (let k = g.belts.kind[t] ? 1 : 4; k > 0 && e.out[item] > 0 && this.put(e, item); k--) e.out[item]--;
  }

  // ------------------------------------------------------------------ the tick

  update() {
    if (this.dirty) this.rebuild();
    const L = this.lists, rt = this.game.rt;
    this.game.fluids.ration();
    for (const e of L.drill) this.drill(e, rt[e.id]);
    for (const e of L.machine) this.craft(e, rt[e.id]);
    for (const e of L.pump) this.pump(e, rt[e.id]);
    for (const e of L.container) this.container(e, rt[e.id]);
    // Unloaders after the same item take turns, or the oldest would take every piece of a scarce one: first those that come after
    // the last one served (in order of id), then the others.
    const turn = this.turn, served = this.served;
    served.set(turn);
    for (const e of L.unloader) if (e.id > served[e.filter]) this.unloader(e, rt[e.id]);
    for (const e of L.unloader) if (e.id <= served[e.filter]) this.unloader(e, rt[e.id]);
    this.flights();
    for (const e of L.launcher) this.launcher(e, rt[e.id]);
  }

  /** Share of full speed the network allows, 1 for buildings that need no power. */
  sat(e, rt) { return BUILDINGS[e.type].power ? (rt.pw ? rt.pw.sat : 0) : 1; }
  working(e, sat) { e.active = sat; e.status = sat <= 0 ? STATUS.NO_POWER : sat < 0.995 ? STATUS.LOW_POWER : STATUS.WORKING; }
  /** Switched off by the player: holds what it has and draws nothing. */
  halt(e, rt) { rt.busy = false; e.active = 0; e.status = STATUS.OFF; }
  resting(e, sat, status) { e.active = 0; e.status = sat <= 0 ? STATUS.NO_POWER : status; }

  drill(e, rt) {
    if (e.off) { this.halt(e, rt); return; }
    const it = rt.oreItem, sat = this.sat(e, rt);
    if (!it) { rt.busy = false; e.active = 0; e.status = STATUS.NO_ORE; return; }
    if (e.out[it] > 0) this.flush(e, it);
    rt.busy = e.out[it] < Math.max(2, 2 * Math.ceil(rt.rate));
    if (!rt.busy) { this.resting(e, sat, STATUS.FULL); return; }
    e.progress += rt.rate * sat;
    while (e.progress >= 1 - EPS) { e.progress = Math.max(0, e.progress - 1); e.out[it]++; this.game.stats.add('made', it, 1); }
    this.working(e, sat);
  }

  begin(e, c) {
    if (!this.hasInputs(e, c)) return false;
    const st = this.game.stats;
    for (let k = 0; k < c.inI.length; k++) { e.inv[c.inI[k]] -= c.inN[k]; st.add('used', c.inI[k], c.inN[k]); this.game.usedUp(c.inI[k], c.inN[k]); }
    for (let k = 0; k < c.fluidIn.length; k++) e.fluidIn[c.fluidIn[k]] -= c.fluidInN[k];
    return true;
  }
  isFull(e, rt, c) {
    const room = Math.max(2, 2 * Math.ceil(rt.rate));
    return (c.outI > 0 && e.out[c.outI] >= room * c.outN) || (c.fluidOut > 0 && e.fluidOut[c.fluidOut] >= room * c.fluidOutN - EPS);
  }

  craft(e, rt) {
    if (e.off) { this.halt(e, rt); return; }
    const g = this.game;
    if (e.recipe < 0) { rt.busy = false; e.active = 0; e.status = e.auto ? STATUS.IDLE : STATUS.NO_RECIPE; return; }
    const c = COMPILED[e.recipe], sat = this.sat(e, rt);
    if (c.outI && e.out[c.outI] > 0) this.flush(e, c.outI);
    for (let k = 0; k < c.fluidIn.length; k++) {
      const f = c.fluidIn[k], full = Math.max(2 * c.fluidInN[k], 2 * TPS * rt.rate * c.fluidInN[k]), have = e.fluidIn[f];
      if (have < full) e.fluidIn[f] += g.fluids.draw(rt, f, full - have);
    }
    if (c.fluidOut && e.fluidOut[c.fluidOut] > 0) e.fluidOut[c.fluidOut] -= g.fluids.push(rt, c.fluidOut, e.fluidOut[c.fluidOut], c.fluidIn);

    if (!rt.crafting) {
      const full = this.isFull(e, rt, c);
      if (full || !this.begin(e, c)) { rt.busy = false; e.progress = 0; this.resting(e, sat, full ? STATUS.FULL : STATUS.IDLE); return; }
      rt.crafting = true;
    }
    rt.busy = true;
    e.progress += rt.rate * sat;
    while (rt.crafting && e.progress >= 1 - EPS) {
      e.progress = Math.max(0, e.progress - 1);
      if (c.cat === 'launch') { g.launched(e, c); if (e.recipe !== c.id) return; }      // a finished mission resets the silo
      else {
        if (c.outI) { e.out[c.outI] += c.outN; g.stats.add('made', c.outI, c.outN); }
        if (c.fluidOut) e.fluidOut[c.fluidOut] += c.fluidOutN;
      }
      // Carry the remainder into the next craft, so speeds are exact over time.
      rt.crafting = !this.isFull(e, rt, c) && this.begin(e, c);
      if (!rt.crafting) e.progress = 0;
    }
    this.working(e, sat);
  }

  pump(e, rt) {
    if (e.off) { this.halt(e, rt); return; }
    const sat = this.sat(e, rt);
    // Ask for power while there is anywhere to put the fluid.
    const sent = this.game.fluids.push(rt, F[BUILDINGS[e.type].fluid], rt.rate * (sat || 0));
    const room = sat > 0 ? sent > 0 : rt.pout.length > 0;
    rt.busy = room;
    if (room) { this.working(e, sat); e.active = rt.rate ? sent / rt.rate : 0; e.progress = (e.progress + e.active / TPS) % 1; } else this.resting(e, sat, STATUS.FULL);
  }

  container(e, rt) {
    if (!rt.count) { e.active = 0; e.status = STATUS.IDLE; return; }
    e.active = 0; e.status = STATUS.WORKING; e.progress = rt.count / BUILDINGS[e.type].capacity;
    const t = this.game.belts.tgt[e.id * 3];
    if (!t) return;
    if (this.rotate(e, rt, e.inv)) { rt.count--; e.active = 1; }
  }
  /** Put out one item of a mixed store, taking kinds in turn. A belt that refuses one kind refuses all of them. */
  rotate(e, rt, store) {
    const belt = this.game.belts.kind[this.game.belts.tgt[e.id * 3]] > 0;
    for (let k = 1; k < NITEMS; k++) {
      const it = (rt.next + k - 1) % (NITEMS - 1) + 1;
      if (!store[it]) continue;
      if (this.put(e, it)) { store[it]--; rt.next = it; return true; }
      if (belt) return false;
    }
    return false;
  }

  unloader(e, rt) {
    const g = this.game, it = e.filter, rate = BUILDINGS[e.type].speed * 4 / TPS;
    if (!it) { e.active = 0; e.status = STATUS.NO_RECIPE; return; }
    rt.acc = Math.min(rt.acc + rate, 1 + rate);
    if (rt.acc < 1 - EPS) return;
    const t = g.belts.tgt[e.id * 3];
    let from = null;
    for (const s of rt.src) if (s.id !== t && (s === g.core ? g.stock[it] >= 1 + Math.max(g.ops.held[it], e.keep) : s.inv[it] > e.keep)) { from = s; break; }
    if (!from) { rt.acc = 1; e.active = 0; e.status = STATUS.IDLE; g.belts.unwait(e.id); return; }
    // Start the item as far in as the time since it was due, so the stream is evenly spaced.
    const late = Math.min(1, Math.max(0, (rt.acc - 1) / rate));
    if (!this.put(e, it, t ? Math.floor(late * g.belts.step[t] + EPS) : 0)) { e.active = 0; e.status = STATUS.FULL; return; }
    rt.acc = Math.max(0, rt.acc - 1); this.turn[it] = e.id;
    if (from === g.core) { g.stock[it]--; g.loan[it]++; } else { from.inv[it]--; g.rt[from.id].count--; }
    e.active = 1; e.status = STATUS.WORKING;
  }

  // ------------------------------------------------------------------ launchers and airfields
  // An airfield is a launcher whose capsule is an aircraft: it also has to fly home before the next trip, needs power only to
  // take off, carries a mix of items, and leaves part full if nothing more turns up for a while.

  flightTicks(a, b) {
    const d = Math.hypot(a.x - b.x, a.y - b.y), speed = BUILDINGS[a.type].flies;
    return speed ? (d / speed + 3) * TPS : Math.max(1, d / 12 * TPS);
  }
  launcher(e, rt) {
    const g = this.game, def = BUILDINGS[e.type], sat = this.sat(e, rt);
    const holds = def.liquid ? sum(e.fluidOut) > EPS : total(e.out);
    if (holds) { if (def.liquid) this.unload(e, rt); else this.rotate(e, rt, e.out); }
    if (!e.link) {
      rt.busy = false; e.progress = 0; e.active = 0;
      if (def.flies) { rt.charge = 1; rt.acc = 0; }
      e.status = rt.inbound || holds ? STATUS.WORKING : STATUS.NO_LINK;
      return;
    }
    const to = g.ents[e.link], other = g.rt[to.id], air = def.flies > 0;
    if (def.liquid) this.load(e, rt, def);
    if (rt.charge < 1) rt.charge = Math.min(1, rt.charge + (air ? 0.5 : sat) / this.flightTicks(e, to));
    if (air) rt.acc = rt.charge >= 1 && rt.count > 0 ? rt.acc + 1 / TPS : 0;
    const ready = rt.count >= def.batch - EPS || (air && rt.acc >= PATIENCE);
    if (ready && rt.charge >= 1 && sat > 0 && (def.liquid ? sum(to.fluidOut) : total(to.out)) + other.inbound + rt.count <= 2 * def.batch) {
      if (def.liquid) { for (const f in e.fluidIn) if (e.fluidIn[f] > 0) g.capsules.push({ from: e.id, to: to.id, item: 0, fluid: +f, n: e.fluidIn[f], t: 0 }); e.fluidIn = {}; }
      else for (let item = 1; item < e.inv.length; item++) if (e.inv[item]) { g.capsules.push({ from: e.id, to: to.id, item, n: e.inv[item], t: 0 }); e.inv[item] = 0; }
      other.inbound += rt.count;
      rt.count = 0; rt.charge = 0;
    }
    rt.busy = rt.charge < 1 || ready;
    e.progress = air ? rt.charge : rt.charge < 1 ? rt.charge : 0;
    if (rt.charge < 1) this.working(e, sat); else this.resting(e, sat, ready ? STATUS.FULL : STATUS.IDLE);
  }
  /** A tanker takes on one fluid at a time, whichever it finds first. At a field where others land, not from the pipes at the front. */
  load(e, rt, def) {
    const g = this.game, pin = rt.hub ? rt.side : rt.pin, want = Math.min(LOADING, def.batch - rt.count);
    if (want <= 0) return;
    let f = 0;
    for (const k in e.fluidIn) if (e.fluidIn[k] > 0) f = +k;
    if (!f) for (const p of pin) { const n = g.fluids.nets.get(p.net); if (n && n.fluid && n.amount > EPS) { f = n.fluid; break; } }
    if (!f) return;
    const got = g.fluids.draw({ pin }, f, want);
    if (got > 0) { e.fluidIn[f] = (e.fluidIn[f] || 0) + got; rt.count += got; }
  }
  unload(e, rt) {
    for (const f in e.fluidOut) {
      const sent = e.fluidOut[f] > 0 ? this.game.fluids.push(rt, +f, e.fluidOut[f]) : 0;
      if (e.fluidOut[f] - sent <= EPS) delete e.fluidOut[f]; else e.fluidOut[f] -= sent;
    }
  }
  /** Which tanker airfields are landed on by others. */
  markHubs() {
    const g = this.game;
    for (const e of g.ents) if (e && BUILDINGS[e.type].liquid) g.rt[e.id].hub = false;
    for (const e of g.ents) if (e && e.link && BUILDINGS[e.type].liquid) g.rt[e.link].hub = true;
  }
  flights() {
    const g = this.game, list = g.capsules;
    let keep = 0;
    for (const c of list) {
      const a = g.ents[c.from], b = g.ents[c.to];
      c.t += 1 / this.flightTicks(a, b);
      if (c.t >= 1 - EPS) { if (c.fluid) b.fluidOut[c.fluid] = (b.fluidOut[c.fluid] || 0) + c.n; else b.out[c.item] += c.n; g.rt[b.id].inbound -= c.n; } else list[keep++] = c;
    }
    list.length = keep;
  }
  /** Launcher targets are remembered as an offset, so a target that is rebuilt (undo, blueprints) links up again. */
  relinkLaunchers() {
    const g = this.game;
    for (const e of g.ents) {
      if (!e || BUILDINGS[e.type].kind !== 'launcher') continue;
      const rt = g.rt[e.id], to = rt.linked ? g.at(e.x + rt.dx, e.y + rt.dy) : null;
      e.link = to && to !== e && canThrow(e, to) ? to.id : 0;
    }
    this.markHubs();
  }
}

/** Whether a can send to b: like to like, and launchers only within range. */
export function canThrow(a, b) {
  const p = BUILDINGS[a.type], q = BUILDINGS[b.type];
  return q.kind === 'launcher' && !p.flies === !q.flies && !p.liquid === !q.liquid && (p.flies > 0 || Math.hypot(a.x - b.x, a.y - b.y) <= p.range);
}

/** The commonest ore a drill or well would work here: { item, tiles }. For wells, item is 0. */
export function survey(g, def, x, y) {
  const count = new Array(ORES.length).fill(0);
  for (let j = 0; j < def.size; j++) for (let i = 0; i < def.size; i++) count[g.ore[(y + j) * g.W + x + i]]++;
  let best = 0;
  ORES.forEach((o, i) => { if (o && (def.kind === 'drill' ? o.item : o.fluid === def.fluid) && count[i] > (best ? count[best] : 0)) best = i; });
  return { item: best && ORES[best].item ? I[ORES[best].item] : 0, tiles: best ? count[best] : 0 };
}
