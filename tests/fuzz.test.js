// Throws thousands of random edits at a running factory and checks what must always hold:
// the grid matches the buildings, undo restores the layout, nothing goes negative or NaN, and a save loads back identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { BUILDINGS, RECIPES, ITEMS, ORES } from '../src/data.js';

const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const layout = (g) => g.ents.filter(Boolean).map((e) => [e.type, e.x, e.y, e.rot, e.auto ? 'auto' : e.recipe, e.filter].join()).sort();

function checkWorld(g, note) {
  let tiles = 0;
  for (const e of g.ents) {
    if (!e) continue;
    for (let j = 0; j < e.size; j++) for (let i = 0; i < e.size; i++) assert.equal(g.grid[(e.y + j) * g.W + e.x + i], e.id, `${note}: grid under ${BUILDINGS[e.type].key}`);
    tiles += e.size * e.size;
    for (const a of [e.inv, e.out]) if (a) for (const n of a) assert.ok(n >= 0, `${note}: negative contents`);
    assert.ok(e.progress >= 0 && e.progress <= 1.0001 && Number.isFinite(e.active), `${note}: ${BUILDINGS[e.type].key} progress ${e.progress} active ${e.active}`);
    if (g.beltN[e.id] > 0) for (let k = 0; k < g.beltN[e.id]; k++) {
      const p = g.beltPos[e.id * 4 + k], it = g.beltItem[e.id * 4 + k];
      assert.ok(it > 0 && it < ITEMS.length && p >= -0.01 && p <= 1.01, `${note}: belt item ${it} at ${p}`);
      if (k) assert.ok(g.beltPos[e.id * 4 + k - 1] - p > 0.24, `${note}: items overlap`);
    }
    if (e.link) assert.ok(g.ents[e.link], `${note}: link to nothing`);
  }
  let used = 0; for (const id of g.grid) if (id) used++;
  assert.equal(used, tiles, `${note}: stray grid tiles`);
  for (const [id, n] of g.nets) assert.ok(n.amount >= -1e-6 && n.amount <= n.volume + 1e-6, `${note}: net ${id} ${n.amount}/${n.volume}`);
  for (const [, n] of g.powerNets) assert.ok(n.sat >= 0 && n.sat <= 1.0001, `${note}: sat ${n.sat}`);
  for (const n of g.stock) assert.ok(n >= -1e-6, `${note}: stock ${n}`);
}

for (const seed of [11, 12, 13, 14]) test(`random edits, seed ${seed}`, () => {
  const r = rng(seed), g = new Game({ seed, mode: seed % 2 ? 'sandbox' : 'normal' }), int = (n) => Math.floor(r() * n);
  if (seed % 2 === 0) { g.stock.fill(1e6); for (const b of BUILDINGS) if (!b.hidden) g.unlocked.add(b.id); RECIPES.forEach((_, i) => g.recipesUnlocked.add(i)); }
  // Mixed ore, water and oil everywhere, so drills, pumps and wells all find a home.
  for (let i = 0; i < g.ore.length; i++) { const x = i % g.W, y = (i / g.W) | 0; g.ore[i] = 1 + (((x >> 3) + (y >> 3) * 3) % (ORES.length - 1)); g.terrain[i] = ((x >> 3) + (y >> 3)) % 7 === 0 ? 1 : 0; }
  const X = 200, Y = 200, S = 44, kinds = BUILDINGS.filter((b) => !b.hidden), history = [];
  const op = () => {
    const x = X + int(S), y = Y + int(S), k = r();
    if (k < 0.12) return { op: 'remove', x, y };
    if (k < 0.18) return { op: 'rotate', x, y, rot: int(4) };
    if (k < 0.21) return { op: 'empty', x, y };
    if (k < 0.27) return { op: 'config', x, y, cfg: { filter: 1 + int(ITEMS.length - 1), recipe: r() < 0.8 ? RECIPES[int(RECIPES.length)].key : null, linkDx: int(40) - 20, linkDy: int(40) - 20 } };
    const b = r() < 0.55 ? kinds[int(12)] : kinds[int(kinds.length)], fits = RECIPES.filter((q) => q.cat === b.cat);
    const cfg = b.cat && fits.length ? { recipe: fits[int(fits.length)].key } : b.kind === 'sorter' || b.kind === 'unloader' ? { filter: 1 + int(ITEMS.length - 1) } : undefined;
    return { op: 'place', type: b.id, x, y, rot: int(4), cfg };
  };
  for (let round = 0; round < 60; round++) {
    const before = round % 6 === 0 ? layout(g) : null;
    const res = g.apply(Array.from({ length: 25 }, op), { ghosts: true });
    if (before) { g.apply(res.inverse, { ghosts: true }); assert.deepEqual(layout(g), before, `undo in round ${round}`); } else history.push(res.inverse);
    for (const e of g.ents) if (e && e.inv && r() < 0.2 && e.recipe >= 0) for (const k in RECIPES[e.recipe].in) { const i = ITEMS.findIndex((d) => d && d.key === k); e.inv[i] = Math.max(e.inv[i], RECIPES[e.recipe].in[k]); }
    for (let i = 0; i < 25; i++) g.tick();
    g.events.length = 0;
    if (round % 5 === 0) checkWorld(g, `round ${round}`);
  }
  const copy = Game.load(JSON.parse(JSON.stringify(g.serialize())));
  // The ore was painted by hand above, so give the copy the same ground before comparing.
  copy.ore.set(g.ore); copy.terrain.set(g.terrain);
  assert.deepEqual(layout(copy), layout(g));
  checkWorld(copy, 'after loading');
});
