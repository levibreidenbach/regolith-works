// Shared by the simulation tests and the benchmark: an empty flat world and a small building shorthand.
import { Game } from '../src/sim/game.js';
import { B, I, ITEMS, WORLD } from '../src/data.js';

export function flat(edit) {
  const world = { terrain: new Uint8Array(WORLD * WORLD), ore: new Uint8Array(WORLD * WORLD), core: { x: 254, y: 254 } };
  edit?.(world, (a, x, y, w, h, v) => { for (let j = 0; j < h; j++) a.fill(v, (y + j) * WORLD + x, (y + j) * WORLD + x + w); });
  return world;
}
export const sandbox = (edit) => new Game({ seed: 1, mode: 'sandbox', world: flat(edit) });
export const place = (key, x, y, rot = 0, cfg) => ({ op: 'place', type: B[key], x, y, rot, cfg });
export const line = (key, x, y, rot, n) => Array.from({ length: n }, (_, i) => place(key, x + [1, 0, -1, 0][rot] * i, y + [0, 1, 0, -1][rot] * i, rot));
export function build(g, ...ops) {
  const r = g.apply(ops.flat());
  if (r.failed) throw new Error(`${r.failed} ops failed: ${r.reason}`);
  return r;
}
export const run = (g, n) => { for (let i = 0; i < n; i++) g.tick(); };
export const at = (g, x, y) => g.ents[g.grid[y * g.W + x]];
/** A container that never empties, feeding out of its front. */
export function fill(g, x, y, items) { const e = at(g, x, y); for (const k in items) { e.inv[I[k]] += items[k]; g.rt[e.id].count += items[k]; } return e; }

/** Every item in the world outside the Core, by id. Items used by an unfinished craft are not counted. */
export function loose(g) {
  const n = new Array(ITEMS.length).fill(0);
  for (const e of g.ents) {
    if (!e) continue;
    for (let k = 0; k < g.beltN[e.id]; k++) n[g.beltItem[e.id * 4 + k]]++;
    const u = g.belts.under.get(e.id);
    if (u) for (let k = 0; k < u.n; k++) n[u.item[k]]++;
    for (const a of [e.inv, e.out]) if (a) a.forEach((v, i) => { n[i] += v; });
  }
  for (const c of g.capsules) n[c.item] += c.n;
  return n;
}
/** Throws if items on any belt overlap or are out of range. */
export function checkBelts(g) {
  if (g.belts.faults) throw new Error('belt fault');
  for (const e of g.ents) if (e) for (let k = 0; k < g.beltN[e.id]; k++) {
    const q = g.belts.q[e.id * 4 + k];
    if (q > 59 || (k && g.belts.q[e.id * 4 + k - 1] - q < 15)) throw new Error(`overlap on belt ${e.id}`);
  }
}
