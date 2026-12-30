// Changing the world: placement rules, the four ops with their inverses, and ghosts (queued placements).
import { BUILDINGS, RECIPES, B, R, TERRAIN } from '../data.js';
import { DX, DY, sideTiles } from '../geom.js';
import { BK, COSTS, COMPILED, NITEMS, STATUS, SWAPPABLE, SWITCHED, stepOf } from './constants.js';
import { newRt, survey, canThrow } from './machines.js';
import { isPipe } from './fluids.js';

const BELT_KIND = { belt: BK.BELT, bridge: BK.ENTRANCE, splitter: BK.SPLITTER, sorter: BK.SORTER, overflow: BK.OVERFLOW };
/** The recipe of a machine that has only one, so nobody has to choose it. */
const SOLE = BUILDINGS.map((b) => { const all = b.cat ? RECIPES.filter((r) => r.cat === b.cat) : []; return all.length === 1 ? all[0].id : -1; });
const MAX_KEEP = 1e6;
const HAS_OUTPUT = new Set(['drill', 'machine', 'container', 'launcher', 'unloader']);
const holdsItems = (def) => !def.liquid;
const HAS_INV = new Set(['machine', 'container', 'launcher']);
const HAS_OUT = new Set(['drill', 'machine', 'launcher']);
const GHOST_EVERY = 5, GHOSTS_PER_PASS = 200;

export class Ops {
  constructor(game) { this.game = game; this.free = []; this.ghostTiles = new Map(); this.launchersDirty = false; this.annexDirty = false; this.held = new Float64Array(NITEMS); this.holding = 0; }

  // ------------------------------------------------------------------ rules

  locate(x, y) { const g = this.game; return x < 0 || y < 0 || x >= g.W || y >= g.H ? null : g.ents[g.grid[y * g.W + x]] || null; }

  /** ignore: ids of buildings about to be moved away. Their tiles count as free, and cost and fluids are not checked. */
  canPlace(type, x, y, rot = 0, ignore = null) {
    const g = this.game, def = BUILDINGS[type], s = def ? def.size : 1;
    const no = (reason, replaces = []) => ({ ok: false, reason, replaces });
    if (!def || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + s > g.W || y + s > g.H) return no('bounds');
    if (type === B.core || !g.unlocked.has(type)) return no('locked');
    let wet = 0, old = 0;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const t = (y + j) * g.W + x + i;
      if (g.terrain[t] === TERRAIN.ROCK) return no('terrain');
      if (g.terrain[t] === TERRAIN.WATER) wet++;
      if (g.grid[t] && !(ignore && ignore.has(g.grid[t]))) old = g.grid[t];
    }
    const lake = def.kind === 'pump' && def.fluid === 'water';
    if (lake ? wet * 2 < s * s : wet > 0) return no(lake ? 'water' : 'terrain');
    const replaces = old ? [old] : [];
    if (old && ignore) return no('blocked');
    if (old) {
      const e = g.ents[old], was = BUILDINGS[e.type];
      const same = e.type === type || (def.family && def.family === was.family) || (SWAPPABLE.has(def.family) && SWAPPABLE.has(was.family));
      if (!same || e.x !== x || e.y !== y || e.size !== s) return no('blocked');
    }
    if ((def.kind === 'drill' || (def.kind === 'pump' && !lake)) && !survey(g, def, x, y).tiles) return no('ore', replaces);
    if (ignore) return { ok: true, reason: null, replaces };
    if (isPipe(def) && !old) {
      const p = def.kind === 'pipebridge' ? this.pairPipe(type, x, y, rot) : { rot, link: 0 };
      if (g.fluids.conflict(def, x, y, p.rot, p.link)) return no('fluids');
    }
    if (!this.affordable(type, old ? g.ents[old].type : 0, g.stock)) return no('cost', replaces);
    return { ok: true, reason: null, replaces };
  }

  affordable(type, oldType, stock) {
    if (this.game.mode === 'sandbox') return true;
    for (const [i, n] of COSTS[type]) {
      let need = n;
      if (oldType) for (const [j, m] of COSTS[oldType]) if (j === i) need -= m;
      if (need > 0 && stock[i] < need) return false;
    }
    return true;
  }
  pay(type, sign) { if (this.game.mode !== 'sandbox') for (const [i, n] of COSTS[type]) this.game.stock[i] += sign * n; }

  // ------------------------------------------------------------------ tunnels

  /** How a belt tunnel placed here would pair up: with an open entrance behind it, else an open exit ahead. */
  pairBridge(e, cfg) {
    const range = BUILDINGS[e.type].range;
    const find = (dir, want) => {
      for (let d = 1; d <= range; d++) {
        const o = this.locate(e.x + DX[dir] * d, e.y + DY[dir] * d);
        if (!o || BUILDINGS[o.type].kind !== 'bridge' || o.rot !== e.rot) continue;
        return !o.link && o.isExit === want && d <= BUILDINGS[o.type].range ? o : null;     // the nearest one decides
      }
      return null;
    };
    const asked = cfg ? cfg.exit : undefined;
    if (asked !== false) { const o = find((e.rot + 2) & 3, false); if (o) return { isExit: true, partner: o }; }
    if (asked !== true) { const o = find(e.rot, true); if (o) return { isExit: false, partner: o }; }
    return { isExit: asked === true, partner: null };
  }
  /** Pipe tunnel ends face each other. A second end placed facing the same way as the first is turned round. */
  pairPipe(type, x, y, rot) {
    const range = BUILDINGS[type].range;
    for (const [dir, turn] of [[rot, rot], [(rot + 2) & 3, (rot + 2) & 3]]) for (let d = 1; d <= range; d++) {
      const o = this.locate(x + DX[dir] * d, y + DY[dir] * d);
      if (!o || BUILDINGS[o.type].kind !== 'pipebridge' || o.rot % 2 !== rot % 2) continue;
      if (!o.link && o.rot === ((dir + 2) & 3)) return { rot: turn, link: o.id };
      break;
    }
    return { rot, link: 0 };
  }

  setKind(e) {
    const b = this.game.belts, def = BUILDINGS[e.type];
    b.kind[e.id] = def.kind === 'bridge' && e.isExit ? BK.EXIT : BELT_KIND[def.kind] || 0;
    if (b.kind[e.id]) b.step[e.id] = stepOf(def);
  }
  attach(e, cfg) {
    const g = this.game, b = g.belts, def = BUILDINGS[e.type];
    this.setKind(e);
    if (def.kind === 'bridge') {
      const { isExit, partner } = this.pairBridge(e, cfg);
      e.isExit = isExit;
      if (partner) { e.link = partner.id; partner.link = e.id; partner.status = STATUS.WORKING; }
      e.status = partner ? STATUS.WORKING : STATUS.NO_LINK;
      b.kind[e.id] = isExit ? BK.EXIT : BK.ENTRANCE;
      if (partner) {
        const [from, to] = isExit ? [partner, e] : [e, partner];
        b.setUnder(from.id, Math.abs(from.x - to.x) + Math.abs(from.y - to.y));
        this.touch(partner);
      }
    } else e.isExit = false;
    if (def.kind === 'pipebridge') { const p = this.pairPipe(e.type, e.x, e.y, e.rot); e.rot = p.rot; e.link = p.link; if (p.link) g.ents[p.link].link = e.id; }
    if (isPipe(def)) g.fluids.add(e);
  }
  /** Undo attach(): break tunnel links and leave the fluid network. Items under ground go to the Core. */
  detach(e) {
    const g = this.game, def = BUILDINGS[e.type], partner = def.kind === 'launcher' ? null : g.ents[e.link];
    if (isPipe(def)) g.fluids.remove(e);
    if (!partner) return;
    if (def.kind === 'bridge') { const from = e.isExit ? partner.id : e.id; g.belts.emptyUnder(from, (i, n) => g.refund(i, n)); g.belts.under.delete(from); partner.status = STATUS.NO_LINK; }
    partner.link = 0; e.link = 0;
    this.touch(partner);
  }

  // ------------------------------------------------------------------ entities

  create(type, x, y, rot, id = this.takeId()) {
    const g = this.game, def = BUILDINGS[type], fuel = def.burnsFluid;
    const items = (yes) => (yes ? new Int32Array(NITEMS) : null);
    const e = {
      id, type, x, y, size: def.size, rot, status: def.kind === 'machine' || def.kind === 'drill' ? STATUS.IDLE : STATUS.WORKING,
      recipe: -1, auto: def.cat === 'smelt', filter: 0, keep: 0, off: false, progress: 0, active: 0,
      inv: items((HAS_INV.has(def.kind) && holdsItems(def)) || def.burns), out: items(HAS_OUT.has(def.kind) && holdsItems(def)),
      fluidIn: fuel ? { [g.fluidId(Object.keys(fuel)[0])]: 0 } : def.liquid ? {} : null, fluidOut: def.liquid ? {} : null,
      net: 0, pnet: 0, link: 0, bend: 0, isExit: false, boost: 0,
    };
    g.ents[id] = e; g.rt[id] = newRt(); if (def.kind === 'booster') g.rt[id].busy = true;
    g.belts.grow(id + 1); g.belts.reset(id);
    for (let j = 0; j < e.size; j++) g.grid.fill(id, (y + j) * g.W + x, (y + j) * g.W + x + e.size);
    g.typeCount[type]++;
    this.announce(e); g.pow.add(e);
    return e;
  }
  announce(e) {
    const k = BUILDINGS[e.type].kind;
    if (k === 'launcher') this.launchersDirty = true;
    if (k === 'annex') this.annexDirty = true;
    if (k === 'booster') this.game.boosters.dirty = true;
    this.game.machines.dirty = true;
  }
  /** Lowest free id, so ids stay dense and do not depend on how the world was built up. */
  takeId() {
    const h = this.free;
    if (!h.length) { if (!this.game.ents.length) this.game.ents.push(null); return this.game.ents.length; }
    const top = h[0], last = h.pop();
    if (h.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1] < h[c]) c++; if (h[c] >= last) break; h[i] = h[c]; i = c; } h[i] = last; }
    return top;
  }
  giveId(id) { const h = this.free; let i = h.length; h.push(id); while (i > 0) { const p = (i - 1) >> 1; if (h[p] <= id) break; h[i] = h[p]; i = p; } h[i] = id; }

  destroy(e) {
    const g = this.game, refund = (i, n) => g.refund(i, n);
    g.belts.unwait(e.id);
    if (BUILDINGS[e.type].kind === 'booster') g.boosters.drop(e);
    this.detach(e);
    g.belts.empty(e.id, refund);
    this.emptyMachine(e);
    if (BUILDINGS[e.type].kind === 'launcher') g.capsules = g.capsules.filter((c) => {
      if (c.from !== e.id && c.to !== e.id) return true;
      if (c.item) g.refund(c.item, c.n);              // a tanker's load is lost, like the contents of a pipe
      if (c.to !== e.id) g.rt[c.to].inbound -= c.n;
      return false;
    });
    this.pay(e.type, 1);
    this.announce(e); g.pow.drop(e);
    for (let j = 0; j < e.size; j++) g.grid.fill(0, (e.y + j) * g.W + e.x, (e.y + j) * g.W + e.x + e.size);
    g.typeCount[e.type]--;
    g.ents[e.id] = null; g.rt[e.id] = null;
    g.belts.reset(e.id); g.belts.dirty = true;
    this.giveId(e.id);
    g.changed(e);
    this.touchAround(e);
    g.emit({ t: 'removed', id: e.id, x: e.x, y: e.y });
  }
  /** Send everything held by a building to the Core, including what an unfinished craft has used. */
  emptyMachine(e) {
    const g = this.game, rt = g.rt[e.id];
    if (rt.crafting && e.recipe >= 0) { const c = COMPILED[e.recipe]; c.inI.forEach((i, k) => g.refund(i, c.inN[k])); }
    for (const a of [e.inv, e.out]) if (a) for (let i = 1; i < a.length; i++) if (a[i]) { g.refund(i, a[i]); a[i] = 0; }
    rt.crafting = false; rt.count = 0; e.progress = 0;
  }

  /** Swap type and/or direction in place. The id, contents and settings stay. */
  mutate(e, type, rot, cfg) {
    const g = this.game, was = BUILDINGS[e.type], def = BUILDINGS[type];
    const partner = def.kind === 'bridge' && was.kind === 'bridge' && e.rot === rot ? g.ents[e.link] : null;
    const keepLink = partner && Math.abs(partner.x - e.x) + Math.abs(partner.y - e.y) <= Math.min(def.range, BUILDINGS[partner.type].range);
    const turned = e.rot !== rot, on = g.pow.listFor(e);
    g.belts.unwait(e.id);
    if (!keepLink) this.detach(e);
    if (turned) g.belts.from.fill(0, e.id * 4, e.id * 4 + 4);
    g.typeCount[e.type]--; g.typeCount[type]++;
    e.type = type; e.rot = rot;
    if (def.kind !== was.kind) { e.filter = 0; e.keep = 0; e.off = false; e.status = STATUS.WORKING; }
    if (keepLink) g.belts.step[e.id] = stepOf(def); else this.attach(e, cfg);
    this.announce(e);
    if (g.pow.listFor(e) !== on) { g.pow.drop(e, on); g.pow.add(e); }
    this.touch(e);
    g.changed(e);
  }

  // ------------------------------------------------------------------ connections

  relink(e) {
    const g = this.game, kind = BUILDINGS[e.type].kind, rt = g.rt[e.id];
    if (g.belts.kind[e.id] || HAS_OUTPUT.has(kind)) g.belts.relink(e);
    if (kind === 'machine' || kind === 'pump' || kind === 'generator' || BUILDINGS[e.type].liquid) { const p = g.fluids.ports(e); rt.pout = p.front; rt.pin = p.all; rt.side = p.side; }
    if (kind === 'unloader') rt.src = [0, 1, 2, 3].map((d) => this.locate(e.x + DX[d], e.y + DY[d])).map((o) => (o && BUILDINGS[o.type].kind === 'annex' && g.rt[o.id].linked ? g.core : o)).filter((o) => o && (o === g.core || BUILDINGS[o.type].kind === 'container'));
  }
  neighbours(e) {
    const out = new Set();
    for (let d = 0; d < 4; d++) for (const [x, y] of sideTiles(e.x, e.y, e.size, d)) { const o = this.locate(x, y); if (o) out.add(o); }
    return out;
  }
  bend(e) { const b = this.game.belts.bendOf(e); if (b !== e.bend) { e.bend = b; this.game.changed(e); } }
  touchAround(e) { const all = this.neighbours(e); for (const o of all) this.relink(o); for (const o of all) this.bend(o); }
  touch(e) { this.relink(e); this.touchAround(e); this.bend(e); }

  /** Bring derived state up to date after a batch. */
  settle() {
    const g = this.game;
    g.fluids.flush();
    if (this.launchersDirty) { this.launchersDirty = false; g.machines.relinkLaunchers(); }
    if (this.annexDirty) this.linkAnnexes();
    g.pow.settle();
    this.hold();
  }
  /** Annexes work as part of the Core while a chain of them touches it. */
  linkAnnexes() {
    const g = this.game, reached = new Set([g.core]);
    this.annexDirty = false;
    for (const e of reached) for (const o of this.neighbours(e)) if (BUILDINGS[o.type].kind === 'annex') reached.add(o);
    for (const e of g.ents) {
      if (!e || BUILDINGS[e.type].kind !== 'annex') continue;
      const on = reached.has(e), rt = g.rt[e.id];
      e.status = on ? STATUS.WORKING : STATUS.NO_LINK;
      if (rt.linked === on) continue;
      rt.linked = on; g.changed(e);
      for (const o of this.neighbours(e)) this.relink(o);
    }
  }
  /** A mission is complete: silos set to it wait for a new choice, and what was loaded for it returns to the Core. */
  endMission(recipe, flown) {
    const g = this.game;
    g.rt[flown.id].crafting = false;
    for (const e of g.ents) if (e && e.recipe === recipe && BUILDINGS[e.type].cat === 'launch') this.configure(e, { recipe: null });
  }

  // ------------------------------------------------------------------ settings

  cfgOf(e) {
    const def = BUILDINGS[e.type], cfg = {}, rt = this.game.rt[e.id];
    if (def.kind === 'machine') cfg.recipe = e.recipe >= 0 && !e.auto ? RECIPES[e.recipe].key : null;
    if (def.kind === 'sorter' || def.kind === 'unloader') cfg.filter = e.filter;
    if (def.kind === 'unloader') cfg.keep = e.keep;
    if (SWITCHED.has(def.kind)) cfg.off = e.off;
    if (def.kind === 'launcher') { cfg.linkDx = rt.linked ? rt.dx : 0; cfg.linkDy = rt.linked ? rt.dy : 0; }
    if (def.kind === 'bridge') cfg.exit = e.isExit;
    return cfg;
  }
  /** Returns false if the settings do not fit the building. */
  configure(e, cfg) {
    const g = this.game, def = BUILDINGS[e.type], rt = g.rt[e.id];
    let ok = true;
    if (cfg.recipe !== undefined && def.kind === 'machine') {
      const r = cfg.recipe === null ? -1 : R[cfg.recipe] ?? -2;
      if (r === -2 || (r >= 0 && (RECIPES[r].cat !== def.cat || !g.recipesUnlocked.has(r) || g.missions.has(cfg.recipe)))) ok = false;
      else {
        const auto = r < 0 && def.cat === 'smelt';
        if (r !== e.recipe && !(auto && e.auto)) {
          g.belts.unwait(e.id);
          this.emptyMachine(e);
          e.recipe = r;
          const c = COMPILED[r];
          e.fluidIn = c && c.fluidIn.length ? Object.fromEntries(c.fluidIn.map((f) => [f, 0])) : null;
          e.fluidOut = c && c.fluidOut ? { [c.fluidOut]: 0 } : null;
          rt.busy = false;
          g.machines.tune(e);
          e.status = r < 0 && !auto ? STATUS.NO_RECIPE : STATUS.IDLE;
        }
        e.auto = auto;
        g.changed(e);
      }
    }
    if (cfg.filter !== undefined && (def.kind === 'sorter' || def.kind === 'unloader')) {
      if (cfg.filter >= 0 && cfg.filter < NITEMS) { if (e.filter !== cfg.filter) { g.belts.unwait(e.id); e.filter = cfg.filter | 0; g.changed(e); } } else ok = false;
    }
    if (cfg.keep !== undefined && def.kind === 'unloader') {
      if (cfg.keep >= 0 && cfg.keep <= MAX_KEEP) e.keep = Math.floor(cfg.keep); else ok = false;
    }
    if (cfg.off !== undefined && SWITCHED.has(def.kind)) {
      e.off = !!cfg.off;
      if (e.off) { rt.busy = false; e.active = 0; e.status = STATUS.OFF; } else if (e.status === STATUS.OFF) e.status = STATUS.IDLE;
    }
    if (cfg.linkDx !== undefined && def.kind === 'launcher') {
      const dx = cfg.linkDx | 0, dy = cfg.linkDy | 0, to = this.locate(e.x + dx, e.y + dy);
      rt.linked = !!(dx || dy); rt.dx = dx; rt.dy = dy;
      if (rt.linked && to) {
        if (to === e || !canThrow(e, to)) { ok = false; rt.linked = false; rt.dx = rt.dy = 0; } else { rt.dx = to.x - e.x; rt.dy = to.y - e.y; }
      }
      this.launchersDirty = true; g.changed(e);
    }
    return ok;
  }

  // ------------------------------------------------------------------ ops

  apply(ops, { ghosts = false } = {}) {
    const res = { done: 0, failed: 0, queued: 0, inverse: [], reason: null };
    for (const op of ops) {
      const r = this[`op_${op.op}`]?.(op, ghosts) || { fail: 'blocked' };
      if (r.fail) { res.failed++; res.reason = r.fail; continue; }
      if (r.queued) res.queued++; else res.done++;
      if (r.inverse) for (let i = r.inverse.length - 1; i >= 0; i--) res.inverse.push(r.inverse[i]);
    }
    res.inverse.reverse();
    this.settle();
    return res;
  }

  op_place({ type, x, y, rot = 0, cfg }, ghosts) {
    const g = this.game, can = this.canPlace(type, x, y, rot);
    const old = g.ents[can.replaces[0]];
    const back = old ? { op: 'place', type: old.type, x, y, rot: old.rot, cfg: this.cfgOf(old) } : { op: 'remove', x, y };
    if (!can.ok) {
      if (can.reason !== 'cost' || !ghosts) return { fail: can.reason };
      this.addGhost({ type, x, y, rot, cfg });
      return { queued: true, inverse: [back] };
    }
    this.clearGhosts(x, y, BUILDINGS[type].size);
    this.build(type, x, y, rot, cfg, old);
    return { inverse: [back] };
  }
  build(type, x, y, rot, cfg, old) {
    const g = this.game;
    let e = old;
    if (old) { if (old.type !== type || old.rot !== rot) { this.pay(old.type, 1); this.pay(type, -1); this.mutate(old, type, rot, cfg); } } else {
      this.pay(type, -1);
      e = this.create(type, x, y, rot);
      this.attach(e, cfg);
      this.touch(e);
    }
    const kind = BUILDINGS[type].kind;
    if (kind === 'drill' || kind === 'pump') g.machines.survey(e);
    if (g.boosters.list.length) g.boosters.refresh(e);
    g.machines.tune(e);
    if (!old && SOLE[type] >= 0 && g.recipesUnlocked.has(SOLE[type])) this.configure(e, { recipe: RECIPES[SOLE[type]].key });
    if (cfg) this.configure(e, cfg);
    g.changed(e);
    if (g.wrecks.hidden) g.wrecks.look(x, y, e.size);
    g.emit({ t: 'built', id: e.id, x, y });
  }

  op_remove({ x, y }) {
    const inverse = [], key = this.ghostTiles.get(y * this.game.W + x), e = this.locate(x, y);
    if (key !== undefined) { const q = this.game.ghosts.get(key); inverse.push({ op: 'place', type: q.type, x: q.x, y: q.y, rot: q.rot, cfg: q.cfg }); this.dropGhost(key); }
    if (e && e !== this.game.core) { inverse.unshift({ op: 'place', type: e.type, x: e.x, y: e.y, rot: e.rot, cfg: this.cfgOf(e) }); this.destroy(e); }
    return inverse.length ? { inverse } : { fail: 'blocked' };
  }

  op_config({ x, y, cfg = {} }) {
    const e = this.locate(x, y), key = this.ghostTiles.get(y * this.game.W + x);
    if (!e) {
      const q = this.game.ghosts.get(key);
      if (!q) return { fail: 'blocked' };
      const was = q.cfg || {}; q.cfg = { ...was, ...cfg };
      return { inverse: [{ op: 'config', x, y, cfg: was }] };
    }
    const was = this.cfgOf(e);
    return this.configure(e, cfg) ? { inverse: [{ op: 'config', x, y, cfg: was }] } : { fail: this.game.missions.has(cfg.recipe) ? 'done' : 'locked' };
  }

  /**
   * Take every item off a conveyor (belt, tunnel or junction) and send it to the Core. There is nothing to undo.
   * On a pipe or tank, let the fluid out: all of it, since everything that is connected shares one body of fluid.
   */
  op_empty({ x, y }) {
    const g = this.game, e = this.locate(x, y), b = g.belts;
    if (e && isPipe(BUILDINGS[e.type])) {
      g.fluids.flush();
      const n = g.fluids.nets.get(e.net), { fluid, amount } = n;
      n.fluid = n.amount = 0;
      return amount > 0 ? { inverse: [{ op: 'pour', x, y, fluid, amount }] } : {};
    }
    if (!e || !b.kind[e.id]) return { fail: 'blocked' };
    const take = (i, n) => g.refund(i, n);
    b.empty(e.id, take);
    if (BUILDINGS[e.type].kind === 'bridge' && e.isExit && e.link) b.emptyUnder(e.link, take);
    b.dirty = true;                      // forget who was waiting for a gap, and wake everything up
    return {};
  }

  /** Only for undo: put back what `empty` let out, unless another fluid has come in since. */
  op_pour({ x, y, fluid, amount }) {
    const g = this.game, e = this.locate(x, y);
    if (!e || !isPipe(BUILDINGS[e.type])) return { fail: 'blocked' };
    g.fluids.flush();
    const n = g.fluids.nets.get(e.net);
    if (n.amount > 1e-9 && n.fluid !== fluid) return { fail: 'fluids' };
    n.fluid = fluid; n.amount = Math.min(n.volume, n.amount + amount);
    return { inverse: [{ op: 'empty', x, y }] };
  }

  op_rotate({ x, y, rot }) {
    const g = this.game, e = this.locate(x, y);
    if (!e) {
      const q = g.ghosts.get(this.ghostTiles.get(y * g.W + x));
      if (!q) return { fail: 'blocked' };
      const was = q.rot; q.rot = rot & 3;
      return { inverse: [{ op: 'rotate', x, y, rot: was }] };
    }
    if (e === g.core) return { fail: 'blocked' };
    const was = e.rot, cfg = this.cfgOf(e), partner = g.ents[e.link];
    rot &= 3;
    const inverse = [{ op: 'rotate', x, y, rot: was }];
    if (rot === was) return { inverse };
    if (BUILDINGS[e.type].kind === 'bridge' && partner && rot === ((was + 2) & 3)) {   // turn a linked pair round together
      this.detach(e);
      partner.rot = rot; g.belts.from.fill(0, partner.id * 4, partner.id * 4 + 4);
      this.attach(partner, { exit: !partner.isExit }); this.touch(partner); g.changed(partner);
      this.mutate(e, e.type, rot, { exit: !cfg.exit });
    } else this.mutate(e, e.type, rot, BUILDINGS[e.type].kind === 'bridge' ? undefined : cfg);
    return { inverse };
  }

  // ------------------------------------------------------------------ ghosts

  addGhost(q) {
    const g = this.game, s = BUILDINGS[q.type].size, key = q.y * g.W + q.x;
    this.clearGhosts(q.x, q.y, s);
    g.ghosts.set(key, { type: q.type, x: q.x, y: q.y, rot: q.rot, cfg: q.cfg });
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) this.ghostTiles.set(key + j * g.W + i, key);
  }
  dropGhost(key) {
    const g = this.game, q = g.ghosts.get(key), s = BUILDINGS[q.type].size;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) this.ghostTiles.delete(key + j * g.W + i);
    g.ghosts.delete(key);
  }
  clearGhosts(x, y, s) {
    if (!this.ghostTiles.size) return;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const k = this.ghostTiles.get((y + j) * this.game.W + x + i); if (k !== undefined) this.dropGhost(k); }
  }
  /** Unloaders leave in the Core what the oldest queued building needs, or machines fed from the Core would starve it for ever. */
  hold() {
    const g = this.game;
    if (this.holding) { this.held.fill(0); this.holding = 0; }
    for (const [key, q] of g.ghosts) {
      const old = g.ents[g.grid[key]];
      for (const [i, n] of COSTS[q.type]) this.held[i] += n;
      if (old) for (const [i, n] of COSTS[old.type]) this.held[i] = Math.max(0, this.held[i] - n);
      this.holding = 1;
      break;
    }
  }
  /** Build what can be paid for, oldest first. What an older ghost is waiting for is kept back from younger ones. */
  buildGhosts() {
    const g = this.game;
    if (!g.ghosts.size) { if (this.holding) this.hold(); return; }
    if (g.tickCount % GHOST_EVERY) return;
    const budget = Float64Array.from(g.stock), poor = new Set();
    let built = 0;
    for (const [key, q] of g.ghosts) {
      const old = g.ents[g.grid[key]] || null, memo = q.type * 100 + (old ? old.type : 99);
      if (poor.has(memo)) continue;
      if (!this.affordable(q.type, old ? old.type : 0, budget)) {
        poor.add(memo);
        for (const [i, n] of COSTS[q.type]) budget[i] -= n;
        continue;
      }
      const can = this.canPlace(q.type, q.x, q.y, q.rot);
      if (!can.ok) { if (can.reason !== 'cost') this.dropGhost(key); continue; }
      this.dropGhost(key);
      this.build(q.type, q.x, q.y, q.rot, q.cfg, g.ents[can.replaces[0]]);
      for (const [i, n] of COSTS[q.type]) budget[i] -= n;
      if (++built >= GHOSTS_PER_PASS) break;
    }
    if (built) this.settle(); else this.hold();
  }
}
