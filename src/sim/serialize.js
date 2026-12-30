// Save format v1. Terrain is regenerated from the seed. Entities are stored as columns of small whole numbers
// (delta + varint + base64); belts add their items, and machines a sparse object. Derived state is rebuilt on load.
import { BELT_SLOTS as S } from '../data.js';
import { newNet } from './fluids.js';

// ---- columns of integers <-> text
function pack(values) {
  const out = [];
  for (let v of values) { v = v < 0 ? -v * 2 - 1 : v * 2; while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); }
  let s = '';
  for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode(...out.slice(i, i + 8192));
  return btoa(s);
}
function unpack(text) {
  const s = atob(text), out = [];
  for (let i = 0; i < s.length;) { let v = 0, m = 1, c; do { c = s.charCodeAt(i++); v += (c & 127) * m; m *= 128; } while (c & 128); out.push(v & 1 ? -(v + 1) / 2 : v / 2); }
  return out;
}
const delta = (a) => a.map((v, i) => v - (i ? a[i - 1] : 0));
const undelta = (a) => { let t = 0; return a.map((v) => (t += v)); };
const rle = (a) => { const out = []; for (let i = 0; i < a.length;) { let j = i; while (j < a.length && a[j] === a[i]) j++; out.push(a[i], j - i); i = j; } return pack(out); };
const unrle = (text, n) => { const out = new Uint8Array(n), r = unpack(text); let at = 0; for (let i = 0; i < r.length; i += 2) { out.fill(r[i], at, at + r[i + 1]); at += r[i + 1]; } return out; };
const sparse = (a) => { const out = []; a.forEach((v, i) => { if (v) out.push(i, v); }); return out; };
const fill = (a, s) => { for (let i = 0; i < s.length; i += 2) a[s[i]] = s[i + 1]; };

const RT = ['busy', 'crafting', 'energy', 'full', 'next', 'acc', 'count', 'dx', 'dy', 'linked', 'charge', 'inbound'];
const RT0 = { busy: false, crafting: false, energy: 0, full: 0, next: 0, acc: 0, count: 0, dx: 0, dy: 0, linked: false, charge: 1, inbound: 0 };

export function serialize(g) {
  const b = g.belts, ents = g.ents.filter(Boolean), items = [], turns = [], under = [], machines = [];
  const settledTurns = !b.dirty;             // if the layout just changed, the next tick resets waiting turns anyway
  for (const e of ents) {
    if (b.kind[e.id]) {
      items.push(b.n[e.id]);
      for (let k = e.id * S; k < e.id * S + b.n[e.id]; k++) items.push(b.item[k], b.q[k], b.from[k]);
    }
    turns.push(b.last[e.id] + 4 * b.rr[e.id] + 16 * (settledTurns ? b.mask[e.id] : 0) + 128 * (settledTurns ? b.waiting[e.id] : 0));
    const u = b.under.get(e.id);
    if (u) under.push([e.id, u.max / S + 1, [...u.item.slice(0, u.n)], [...u.q.slice(0, u.n)]]);
    const m = { i: e.id }, rt = g.rt[e.id];
    if (e.recipe >= 0) m.r = e.recipe;
    if (e.auto) m.a = 1;
    if (e.filter) m.f = e.filter;
    if (e.keep) m.k = e.keep;
    if (e.off) m.x = 1;
    if (e.progress) m.p = e.progress;
    if (e.active && !b.kind[e.id]) m.w = e.active;
    if (e.inv && e.inv.some(Boolean)) m.in = sparse(e.inv);
    if (e.out && e.out.some(Boolean)) m.out = sparse(e.out);
    if (e.fluidIn) m.fi = { ...e.fluidIn };
    if (e.fluidOut) m.fo = { ...e.fluidOut };
    if (e.net) m.n = e.net;
    if (e.link) m.l = e.link;
    const s = {};
    for (const k of RT) if (rt[k] !== RT0[k]) s[k] = rt[k];
    if (Object.keys(s).length) m.s = s;
    if (Object.keys(m).length > 1) machines.push(m);
  }
  const col = (f) => pack(ents.map(f)), dcol = (f) => pack(delta(ents.map(f)));
  return {
    v: 1, seed: g.seed, mode: g.mode, tick: g.tickCount, core: g.core.id,
    world: g.injected ? { terrain: rle(g.terrain), ore: rle(g.ore), core: g.corePos } : null,
    ents: { id: dcol((e) => e.id), type: col((e) => e.type), x: dcol((e) => e.x), y: dcol((e) => e.y), look: col((e) => e.rot + 4 * e.bend + 16 * e.status + 256 * (e.isExit ? 1 : 0)) },
    belts: pack(items), turns: pack(turns), under, machines,
    nets: { next: g.fluids.next, list: [...g.fluids.nets].map(([id, n]) => (n.asked ? [id, n.fluid, n.amount, n.asked] : [id, n.fluid, n.amount])) },
    stock: [...g.stock], delivered: [...g.delivered], capsules: g.capsules.map((c) => ({ ...c })),
    ghosts: [...g.ghosts.values()].map((q) => ({ ...q, cfg: q.cfg ? { ...q.cfg } : undefined })),
    unlocked: [...g.unlocked], recipes: [...g.recipesUnlocked], tech: sparse(g.techLevel), bonus: { ...g.bonus },
    research: { queue: [...g.research.queue], paid: { ...g.research.paid }, acc: g.lab.acc },
    goal: g.goal, launches: g.launches, stats: g.stats.save(),
    loan: sparse(g.loan), missions: [...g.missions], orders: g.orderBook.save(),
    taps: sparse(g.machines.turn), weather: g.sky.save(), relics: g.wrecks.save(),
  };
}

export function restore(o, make) {
  if (!o || o.v !== 1) throw new Error('Unknown save version');
  const world = o.world && { terrain: unrle(o.world.terrain, 512 * 512), ore: unrle(o.world.ore, 512 * 512), core: o.world.core };
  const g = make({ seed: o.seed, mode: o.mode, world, blank: true });
  const b = g.belts;
  g.tickCount = o.tick;
  g.stock.set(o.stock); g.delivered.set(o.delivered);
  o.unlocked.forEach((i) => g.unlocked.add(i)); o.recipes.forEach((i) => g.recipesUnlocked.add(i));
  fill(g.techLevel, o.tech); Object.assign(g.bonus, o.bonus);
  g.lab.state = { queue: [...o.research.queue], paid: { ...o.research.paid } }; g.lab.acc = o.research.acc;
  g.goal = o.goal; g.launches = o.launches; g.stats.load(o.stats, o.stock.length);
  if (o.taps) fill(g.machines.turn, o.taps);
  if (o.loan) fill(g.loan, o.loan);                 // from here on: things version 1 did not have
  (o.missions || []).forEach((k) => g.missions.add(k));
  g.orderBook.load(o.orders);
  g.lab.catchUp();

  const ids = undelta(unpack(o.ents.id)), types = unpack(o.ents.type), xs = undelta(unpack(o.ents.x)), ys = undelta(unpack(o.ents.y)), looks = unpack(o.ents.look);
  const top = ids.length ? ids[ids.length - 1] : 0;
  for (let i = 1; i <= top; i++) { g.ents[i] = null; g.rt[i] = null; }
  ids.forEach((id, i) => {
    const e = g.ops.create(types[i], xs[i], ys[i], looks[i] & 3, id);
    e.bend = (looks[i] >> 2) & 3; e.status = (looks[i] >> 4) & 15; e.isExit = !!(looks[i] >> 8);
  });
  for (let i = 1; i <= top; i++) if (!g.ents[i]) g.ops.free.push(i);     // ascending, so already a valid heap
  for (const m of o.machines) {
    const e = g.ents[m.i];
    e.recipe = m.r ?? -1; e.auto = !!m.a; e.filter = m.f || 0; e.keep = m.k || 0; e.off = !!m.x; e.progress = m.p || 0; e.active = m.w || 0; e.link = m.l || 0; e.net = m.n || 0;
    if (m.in) fill(e.inv, m.in);
    if (m.out) fill(e.out, m.out);
    if (m.fi) e.fluidIn = { ...m.fi };
    if (m.fo) e.fluidOut = { ...m.fo };
    Object.assign(g.rt[m.i], m.s);
  }
  for (const [id, fluid, amount, asked] of o.nets.list) { g.fluids.nets.set(id, newNet(fluid, amount, asked)); g.fluids.members.set(id, new Set()); }
  g.fluids.next = o.nets.next;

  // Derived state: belt kinds first, since targets depend on them.
  const turns = unpack(o.turns), items = unpack(o.belts);
  let at = 0;
  const all = g.ents.filter(Boolean);
  all.forEach((e, i) => {
    g.ops.setKind(e);
    if (e.net) g.fluids.addTo(e.net, e);
    if (b.kind[e.id]) {
      const n = b.n[e.id] = items[at++];
      for (let k = e.id * S; k < e.id * S + n; k++) { b.item[k] = items[at++]; b.q[k] = items[at++]; b.pos[k] = b.q[k] / 60; b.from[k] = items[at++]; }
    }
    const t = turns[i];
    b.last[e.id] = t & 3; b.rr[e.id] = (t >> 2) & 3; b.mask[e.id] = (t >> 4) & 7; b.waiting[e.id] = t >> 7;
    b.changed[e.id] = o.tick;
  });
  for (const [id, distance, item, q] of o.under) { b.setUnder(id, distance); const u = b.under.get(id); u.n = item.length; u.item.set(item); u.q.set(q); }
  g.core = g.ents[o.core];
  for (const e of all) { g.ops.relink(e); g.machines.survey(e); g.machines.tune(e); }
  g.capsules = o.capsules.map((c) => ({ ...c }));
  for (const q of o.ghosts) g.ops.addGhost(q);
  g.ops.hold();
  g.ops.launchersDirty = false; g.machines.markHubs();
  g.ops.linkAnnexes();
  g.pow.rebuild();
  g.boosters.restore();
  b.rebuild(true);
  g.sky.load(o.weather); g.wrecks.load(o.relics);
  g.version++;
  return g;
}
