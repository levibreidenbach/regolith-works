import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD as W, ORES, TERRAIN } from '../src/data.js';
import { generate } from '../src/sim/worldgen.js';

const id = {};
ORES.forEach((o, i) => { if (o) id[o.item || o.fluid] = i; });
const MID = W / 2;

function patchesOf({ ore }) {            // connected groups (8-way), biggest facts only
  const seen = new Uint8Array(W * W), out = [];
  for (let s = 0; s < W * W; s++) {
    if (!ore[s] || seen[s]) continue;
    const q = [s], kind = ore[s];
    seen[s] = 1;
    let near = Infinity, far = 0;
    for (let k = 0; k < q.length; k++) {
      const x = q[k] % W, y = (q[k] / W) | 0, d = Math.hypot(x + 0.5 - MID, y + 0.5 - MID);
      near = Math.min(near, d); far = Math.max(far, d);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * W + x + dx;
        if (ore[j] === kind && !seen[j]) { seen[j] = 1; q.push(j); }
      }
    }
    out.push({ kind, tiles: q, near, far });
  }
  return out;
}

function reach({ terrain }) {
  const seen = new Uint8Array(W * W), q = [MID * W + MID];
  seen[q[0]] = 1;
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % W;
    for (const j of [x < W - 1 ? i + 1 : -1, x > 0 ? i - 1 : -1, i + W, i - W]) {
      if (j >= 0 && j < W * W && !seen[j] && terrain[j] === TERRAIN.GROUND) { seen[j] = 1; q.push(j); }
    }
  }
  return seen;
}

test('same seed gives the same map, other seeds differ', () => {
  const a = generate(42), b = generate(42), c = generate(43);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.ore, c.ore);
});

test('200 seeds: start area, distances and reachability', () => {
  let ms = 0, worst = 0;
  for (let n = 0; n < 200; n++) {
    const seed = n * 7919 + 1, t = performance.now(), w = generate(seed), dt = performance.now() - t;
    ms += dt; if (n > 3) worst = Math.max(worst, dt);
    const at = `seed ${seed}: `;
    assert.deepEqual(w.core, { x: MID - 2, y: MID - 2 });
    let water = Infinity;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, d = Math.hypot(x + 0.5 - MID, y + 0.5 - MID);
      if (d <= 24 && w.terrain[i] !== TERRAIN.GROUND) assert.fail(at + 'start area is not open');
      if (w.terrain[i] === TERRAIN.WATER) water = Math.min(water, d);
      if (w.ore[i]) {
        if (w.terrain[i] !== TERRAIN.GROUND) assert.fail(at + 'ore is not on ground');
        const gap = Math.max(w.core.x - x, x - w.core.x - 4, w.core.y - y, y - w.core.y - 4) - 1;
        if (gap < 5) assert.fail(at + `ore ${gap} tiles from the Core`);
      }
    }
    assert.ok(water >= 28 && water <= 45, at + `nearest water at ${water}`);
    const seen = reach(w), ps = patchesOf(w).filter(p => p.tiles.length >= 9);
    for (const p of ps) assert.ok(p.tiles.some(i => seen[i]), at + `patch of ${p.kind} at ${p.near | 0} is cut off`);
    for (const key of ['iron_ore', 'copper_ore', 'coal', 'stone']) {
      const s = ps.filter(p => p.kind === id[key] && p.far < 26);
      const total = s.reduce((a, p) => a + p.tiles.length, 0);
      assert.ok(total >= 55 && total <= 112, at + `starter ${key} has ${total}`);
      assert.ok(ps.some(p => p.kind === id[key] && p.near > 26 && p.near < 90), at + `second ${key} patch`);
    }
    const nearest = key => Math.min(...ps.filter(p => p.kind === id[key]).map(p => p.near));
    for (const [key, a, b] of [['quartz', 36, 72], ['crude', 48, 92], ['titanium_ore', 78, 132]]) {
      const d = nearest(key);
      assert.ok(d >= a && d <= b, at + `${key} starts at ${d}`);
    }
    let well = 0;                       // full 3x3 spots for wells within 100 tiles
    for (const p of ps) if (p.kind === id.crude && p.near < 100) for (const i of p.tiles)
      if ([-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1].every(o => w.ore[i + o] === id.crude)) well++;
    assert.ok(well >= 4, at + `${well} well spots`);
  }
  console.log(`worldgen: ${(ms / 200).toFixed(0)} ms average, ${worst.toFixed(0)} ms worst`);
});
