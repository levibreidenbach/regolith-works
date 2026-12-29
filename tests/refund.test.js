// Building and demolishing must never create or destroy materials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { BUILDINGS, B, I } from '../src/data.js';

function rich() {
  const g = new Game({ seed: 1, mode: 'normal' });
  g.terrain.fill(0); g.ore.fill(1); g.stock.fill(5000);
  for (const b of BUILDINGS) if (b.key !== 'core') g.unlocked.add(b.id);
  return g;
}
const at = { x: 240, y: 264 };
test('every building refunds exactly what it cost, also after an upgrade', () => {
  for (const def of BUILDINGS) {
    if (def.key === 'core') continue;
    const g = rich(), stock = [...g.stock];
    if (def.key === 'pump') g.terrain.fill(1, 260 * g.W, 275 * g.W);
    if (def.key === 'well') g.ore.fill(7);
    const r = g.apply([{ op: 'place', type: def.id, ...at, rot: 0 }]);
    assert.equal(r.done, 1, def.key);
    const better = BUILDINGS.filter((d) => def.family && d.family === def.family && d.size === def.size).pop();
    if (better) g.apply([{ op: 'place', type: better.id, ...at, rot: 0 }]);
    g.apply([{ op: 'remove', ...at }]);
    assert.deepEqual([...g.stock], stock, def.key);
  }
});
test('items inside come back once, and refunds may go over the Core limit', () => {
  const g = rich();
  g.apply([{ op: 'place', type: B.container, ...at, rot: 0 }]);
  const e = g.ents[g.grid[at.y * g.W + at.x]];
  (e.inv || e.out)[I.iron_plate] = 100;
  const before = g.stock[I.iron_plate];
  g.apply([{ op: 'remove', ...at }]);
  assert.equal(g.stock[I.iron_plate], before + 100 + 20);
  assert.ok(g.stock[I.iron_plate] > g.coreCap);
  const over = g.stock[I.iron_plate];
  for (let i = 0; i < 300; i++) g.tick();
  assert.equal(g.stock[I.iron_plate], over, 'the extra is kept until it is spent');
});
