// Small changes to the power layout are worked in one by one. The result must be what a fresh start gives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { sandbox, place, run, at } from './sim-helpers.js';

const picture = (g) => JSON.stringify({
  nets: [...g.powerNets].map(([id, n]) => [id, n.storage, n.stored, (n.banks || []).map((e) => e.id)]),
  ents: g.ents.map((e) => e && [e.id, e.pnet, g.rt[e.id].pw === (g.powerNets.get(e.pnet) || null)]),
  poles: g.ents.map((e) => (e ? g.rt[e.id].pole : 0)), links: g.ents.map((e) => (e && g.rt[e.id].links ? g.rt[e.id].links.map((p) => p.id).sort((a, b) => a - b) : 0)),
  lists: ['pylons', 'users', 'gens', 'banks'].map((k) => g.pow[k].map((e) => e.id)),
});
test('incremental changes match a rebuild, whatever the order', () => {
  let seed = 5;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const kinds = ['pylon', 'pylon', 'pylon', 'pylon', 'substation', 'assembler1', 'assembler2', 'burner', 'solar', 'battery_bank', 'smelter1', 'smelter2', 'belt1', 'launcher'];
  const g = sandbox();
  let small = 0;
  for (let n = 0; n < 1500; n++) {
    const ops = [];
    for (let k = 1 + rnd(4); k > 0; k--) {
      const x = 20 + rnd(60), y = 20 + rnd(60), e = at(g, x, y);
      if (e && rnd(3)) ops.push({ op: 'remove', x, y });
      else if (e && rnd(2)) ops.push(place(['smelter1', 'smelter2', 'assembler1', 'assembler2'][rnd(4)], e.x, e.y, rnd(4)));
      else ops.push(place(kinds[rnd(kinds.length)], x, y, rnd(4)));
    }
    for (const op of ops) g.ops[`op_${op.op}`](op, false);
    if (!g.pow.dirty) small++;
    g.ops.settle();
    const now = picture(g);
    g.pow.rebuild();
    assert.equal(now, picture(g), `step ${n}`);
    if (n % 10 === 0) g.tick();
  }
  assert.ok(small > 700, `only ${small} batches took the short way`);
});
test('cutting a line in the middle splits the network, joining it again heals it', () => {
  const g = sandbox();
  g.apply(Array.from({ length: 9 }, (_, i) => place('pylon', 20 + i * 9, 20)));
  g.apply([place('solar', 18, 22), place('assembler1', 91, 22)]);
  const far = at(g, 91, 22);
  assert.equal(far.pnet, at(g, 18, 22).pnet);
  g.apply([{ op: 'remove', x: 56, y: 20 }]);
  assert.equal(g.powerNets.size, 2); assert.notEqual(far.pnet, at(g, 18, 22).pnet);
  g.apply([place('pylon', 56, 20)]);
  assert.equal(g.powerNets.size, 1); assert.equal(far.pnet, at(g, 18, 22).pnet);
});
test('one placement in a huge world does not stall the game', () => {
  const g = sandbox(), ops = [];
  for (let y = 2; y < 505; y += 4) for (let x = 2; x < 506; x += 4) if (x < 246 || x > 262 || y < 246 || y > 262) ops.push(place('assembler1', x, y), place('pylon', x + 3, y));
  assert.equal(g.apply(ops.slice(0, 25000)).failed, 0);
  run(g, 5);
  const times = [];
  for (let k = 0; k < 9; k++) for (const list of [[{ op: 'remove', x: 101, y: 102 + k * 4 }], [place('pylon', 101, 102 + k * 4)], [{ op: 'remove', x: 98, y: 102 + k * 4 }]]) { const t = performance.now(); g.apply(list); times.push(performance.now() - t); }
  times.sort((a, b) => a - b);
  assert.ok(times[13] < 12, `half of the changes took over ${times[13].toFixed(1)} ms`);       // about 1 ms here; the margin is for slow machines
});
