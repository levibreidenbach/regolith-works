// Machines fed from the Core must not be able to starve construction, or each other, for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, I, BUILDINGS } from '../src/data.js';
import { flat, place, at } from './sim-helpers.js';

function setup() {
  const g = new Game({ seed: 1, world: flat() });
  for (const b of BUILDINGS) if (!b.hidden) g.unlocked.add(b.id);
  g.stock.fill(1500); g.stock[I.processor] = 0;
  return g;
}
const tap = (y) => [place('unloader', 259, y, 0, { filter: I.processor }), place('container', 260, y, 0)];
/** Processors arrive at the Core at 1 a second. */
const go = (g, sec, until = () => false) => { for (let i = 1; i <= sec * 30 && !until(); i++) { if (i % 30 === 0) g.deliver(I.processor, 1); g.tick(); } };
const got = (g, y) => at(g, 260, y).inv[I.processor];

test('a queued building gets its parts although an unloader wants them too', () => {
  const g = setup();
  assert.equal(g.apply(tap(254)).failed, 0);
  assert.equal(g.apply([place('silo', 280, 280)], { ghosts: true }).queued, 1);
  go(g, 90);
  const h = Game.load(JSON.parse(JSON.stringify(g.serialize())));       // what is kept back survives a save
  h.tick(); g.tick();
  assert.equal(h.stock[I.processor], g.stock[I.processor]);
  go(g, 15, () => !g.ghosts.size);
  assert.equal(at(g, 280, 280)?.type, B.silo);
  assert.equal(got(g, 254), 0);
  go(g, 20); assert.ok(got(g, 254) > 10, 'and then the unloader goes on');
});
test('only the oldest queued building holds parts back', () => {
  const g = setup();
  g.apply(tap(254));
  g.apply([place('assembler3', 280, 280), place('silo', 290, 280), place('silo', 300, 280)], { ghosts: true });
  assert.equal(g.ops.held[I.processor], 10);
  g.apply([{ op: 'remove', x: 280, y: 280 }]); assert.equal(g.ops.held[I.processor], 100);
  g.apply([{ op: 'remove', x: 290, y: 280 }, { op: 'remove', x: 300, y: 280 }]); assert.equal(g.ops.held[I.processor], 0);
});
test('unloaders share a scarce item evenly', () => {
  const g = setup();
  assert.equal(g.apply([...tap(254), ...tap(256), ...tap(258)]).failed, 0);
  go(g, 90);
  const n = [254, 256, 258].map((y) => got(g, y));
  assert.ok(Math.max(...n) - Math.min(...n) <= 1, `shares: ${n}`);
});
test('machines share a scarce fluid', () => {
  const g = new Game({ seed: 1, mode: 'sandbox', world: flat() });
  // Three plants on one pipe that gets a third of the naphtha they could use.
  const ops = Array.from({ length: 12 }, (_, i) => place('pipe', 20 + i, 23));
  for (let k = 0; k < 3; k++) ops.push(place('chem1', 20 + k * 3, 20, 3, { recipe: 'plastic' }));
  for (let k = 0; k < 3; k++) ops.push(place('container', 20 + k * 3, 18));
  ops.push(place('substation', 30, 20), ...[0, 1, 2, 3].map((k) => place('solar', 33 + k * 3, 18)));
  assert.equal(g.apply(ops).failed, 0);
  const plants = [20, 23, 26].map((x) => at(g, x, 20));
  for (const p of plants) p.inv[I.coal] = 1000;
  const run = (h, n) => { for (let i = 0; i < n; i++) { const q = h.nets.get(at(h, 20, 23).net); q.fluid = 3; q.amount += 50 / 3 / 30; h.tick(); } };
  run(g, 9000);
  const made = plants.map((p) => 1000 - p.inv[I.coal]);
  assert.ok(Math.min(...made) > 0.85 * Math.max(...made), `crafts: ${made}`);
  assert.ok(made[0] + made[1] + made[2] > 0.95 * (50 / 3 / 20) * 300, `nothing is wasted: ${made}`);
  const h = Game.load(JSON.parse(JSON.stringify(g.serialize())));       // the shares survive a save
  run(g, 100); run(h, 100);
  assert.deepEqual([20, 23, 26].map((x) => at(h, x, 20).fluidIn), plants.map((p) => p.fluidIn));
});
