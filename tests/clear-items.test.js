// Clearing conveyors: every item reaches the Core once, and the line starts moving again afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, I } from '../src/data.js';

test('a jammed line with a side feeder and a tunnel clears and runs again', () => {
  const g = new Game({ seed: 1, mode: 'normal' });
  g.terrain.fill(0); g.ore.fill(0); g.stock.fill(1000);
  for (const k in B) if (k !== 'core') g.unlocked.add(B[k]);
  const X = 230, Y = 270, P = (key, x, y, rot = 0, cfg) => ({ op: 'place', type: B[key], x, y, rot, cfg });
  const ops = [P('container', X, Y), P('unloader', X + 2, Y, 0, { filter: I.coal }), P('container', X + 5, Y - 5), P('unloader', X + 5, Y - 3, 1, { filter: I.stone }), P('belt1', X + 5, Y - 2, 1), P('belt1', X + 5, Y - 1, 1)];
  for (let i = 3; i < 9; i++) ops.push(P('belt1', X + i, Y));
  ops.push(P('bridge1', X + 9, Y), P('bridge1', X + 13, Y), P('splitter', X + 14, Y), P('belt1', X + 15, Y), P('belt1', X + 16, Y));
  assert.equal(g.apply(ops).failed, 0);
  const at = (x, y) => g.ents[g.grid[y * g.W + x]], store = (e) => e.inv || e.out;
  store(at(X, Y))[I.coal] = 300; store(at(X + 5, Y - 5))[I.stone] = 300;
  const total = (i) => { let n = g.stock[i]; for (const e of g.ents) if (e) { if (e.inv) n += e.inv[i]; if (e.out && e.out !== e.inv) n += e.out[i]; if (g.beltN[e.id]) for (let k = 0; k < g.beltN[e.id]; k++) n += g.beltItem[e.id * 4 + k] === i; } for (const u of g.belts.under.values()) for (let k = 0; k < u.n; k++) n += u.item[k] === i; return n; };
  const coal = total(I.coal), stone = total(I.stone);
  for (let i = 0; i < 900; i++) g.tick();                       // the end is a dead end, so it all backs up
  const conveyors = g.ents.filter((e) => e && g.belts.kind[e.id]);
  for (let round = 0; round < 3; round++) {
    const before = g.stock[I.coal] + g.stock[I.stone];
    assert.equal(g.apply(conveyors.map((e) => ({ op: 'empty', x: e.x, y: e.y }))).failed, 0);
    assert.ok(conveyors.every((e) => g.beltN[e.id] === 0) && [...g.belts.under.values()].every((u) => u.n === 0));
    assert.ok(g.stock[I.coal] + g.stock[I.stone] > before + 20);
    for (let i = 0; i < 600; i++) g.tick();
    const seen = new Set(); for (const e of conveyors) for (let k = 0; k < g.beltN[e.id]; k++) seen.add(g.beltItem[e.id * 4 + k]);
    assert.ok(seen.has(I.coal) && seen.has(I.stone), 'both feeders are moving again');
    assert.equal(total(I.coal), coal); assert.equal(total(I.stone), stone);
  }
  // Clearing only the feeder must not leave the main line waiting for it.
  g.apply([{ op: 'empty', x: X + 5, y: Y - 1 }, { op: 'remove', x: X + 5, y: Y - 3 }]);
  assert.equal(g.apply([{ op: 'empty', x: X, y: Y }]).failed, 1, 'containers are left alone');
});

test('clearing one pipe drains all that is connected, and nothing else', () => {
  const g = new Game({ seed: 1, mode: 'sandbox' });
  g.terrain.fill(0); g.ore.fill(0);
  const ops = []; for (let x = 100; x < 110; x++) ops.push({ op: 'place', type: B.pipe, x, y: 100, rot: 0 }, { op: 'place', type: B.pipe, x, y: 103, rot: 0 });
  assert.equal(g.apply(ops).failed, 0);
  const net = (x, y) => g.fluids.nets.get(g.ents[g.grid[y * g.W + x]].net);
  Object.assign(net(100, 100), { fluid: 1, amount: 50 }); Object.assign(net(100, 103), { fluid: 2, amount: 40 });
  const all = []; for (let x = 100; x < 104; x++) all.push({ op: 'empty', x, y: 100 });
  const { inverse, failed } = g.apply(all);
  assert.equal(failed, 0);
  assert.equal(net(109, 100).amount, 0); assert.equal(net(109, 100).fluid, 0); assert.equal(net(100, 103).amount, 40);
  const redo = g.apply(inverse).inverse;
  assert.equal(net(109, 100).amount, 50); assert.equal(net(109, 100).fluid, 1);
  g.apply(redo); assert.equal(net(109, 100).amount, 0);
  Object.assign(net(100, 100), { fluid: 3, amount: 5 });
  assert.equal(g.apply(inverse).failed, 1, 'never mixes with a fluid that came in since');
  assert.equal(net(100, 100).amount, 5);
  assert.equal(g.apply([{ op: 'place', type: B.pipe, x: 100, y: 101, rot: 0 }, { op: 'empty', x: 100, y: 100 }, { op: 'place', type: B.pipe, x: 100, y: 102, rot: 0 }]).failed, 0, 'a drained line can join another fluid');
});
