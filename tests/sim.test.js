import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, STATUS } from '../src/sim/game.js';
import { B, I, F, R, T, GOALS, TECHS } from '../src/data.js';
import { flat, sandbox, place, line, build, run, at, fill, loose, checkBelts } from './sim-helpers.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} got ${a}, wanted ${b} +-${tol}`);
const NORMAL = (edit) => new Game({ seed: 1, world: flat(edit) });
// A full container at (x, y) feeding a belt line of n tiles into a big sink container.
const LOTS = 1e6;

test('belts carry exactly 8, 16 and 30 items a second with even spacing', () => {
  for (const [key, rate] of [['belt1', 8], ['belt2', 16], ['belt3', 30]]) {
    const g = sandbox();
    build(g, place('container', 234, 255, 0), line(key, 236, 255, 0, 18));
    fill(g, 234, 255, { gear: LOTS });
    run(g, 600);
    const before = g.delivered[I.gear];
    run(g, 900);
    near(g.delivered[I.gear] - before, rate * 30, 1, key);
    const id = at(g, 245, 255).id;
    for (let k = 1; k < g.beltN[id]; k++) near(g.beltPos[id * 4 + k - 1] - g.beltPos[id * 4 + k], 0.25, 1e-6);
    checkBelts(g);
  }
});

test('curves and tunnels keep full throughput, and a blocked tunnel holds its whole length', () => {
  const g = sandbox();
  build(g, place('container', 230, 250, 0), line('belt3', 232, 250, 0, 4), line('belt3', 236, 250, 1, 5), line('belt3', 236, 255, 0, 4),
    place('bridge3', 240, 255), place('bridge3', 249, 255), line('belt3', 250, 255, 0, 4));
  assert.equal(at(g, 236, 250).bend, 2, 'travelling south, fed from the west is its right side');
  assert.equal(at(g, 236, 255).bend, 1);
  assert.equal(at(g, 240, 255).link, at(g, 249, 255).id);
  assert.equal(at(g, 249, 255).isExit, true);
  fill(g, 230, 250, { gear: LOTS });
  run(g, 600);
  const before = g.delivered[I.gear];
  run(g, 300);
  near(g.delivered[I.gear] - before, 300, 1);
  build(g, { op: 'remove', x: 253, y: 255 });
  run(g, 600);
  const u = g.belts.under.get(at(g, 240, 255).id);
  assert.equal(u.n, 32);
  assert.equal(g.beltN[at(g, 249, 255).id], 4);
  checkBelts(g);
});

test('merging feeders share a full belt evenly', () => {
  for (const key of ['belt1', 'belt3']) {
    const g = sandbox();
    build(g, place('container', 234, 255, 0), line(key, 236, 255, 0, 18),
      place('container', 242, 246, 1), line(key, 243, 248, 1, 7));
    fill(g, 234, 255, { gear: LOTS }); fill(g, 242, 246, { wire: LOTS });
    run(g, 900);
    const a = g.delivered[I.gear], b = g.delivered[I.wire];
    run(g, 1200);
    const da = g.delivered[I.gear] - a, db = g.delivered[I.wire] - b;
    near(da, db, 2, key); near(da + db, (key === 'belt1' ? 8 : 30) * 40, 2);
    checkBelts(g);
  }
});

test('merging stays fair when a slow consumer makes the belt stop and start', () => {
  const g = sandbox();
  build(g, place('container', 200, 100, 0), line('belt3', 202, 100, 0, 10), line('belt1', 212, 100, 0, 5), place('container', 217, 100, 0),
    line('belt1', 219, 100, 0, 10), place('container', 205, 90, 1), line('belt3', 206, 92, 1, 8));
  // The sink passes on 8 a second at most and then blocks, so drain it by hand slowly.
  fill(g, 200, 100, { gear: LOTS }); fill(g, 205, 90, { wire: LOTS });
  const sink = at(g, 217, 100);
  let gears = 0, wires = 0;
  for (let i = 0; i < 9000; i++) {
    g.tick();
    if (i % 10 === 0) for (const k of [I.gear, I.wire]) if (sink.inv[k] > 0 && g.rt[sink.id].count > 790) { sink.inv[k]--; g.rt[sink.id].count--; if (i > 6000) k === I.gear ? gears++ : wires++; }
  }
  const total = loose(g);
  assert.ok(total[I.gear] > 0);
  near(sink.inv[I.gear], sink.inv[I.wire], 60, 'sink mix');
});

test('splitters share three ways, reroute when one side is blocked, and never send items back', () => {
  const g = sandbox();
  build(g, place('container', 230, 256, 0), line('belt3', 232, 256, 0, 6), place('splitter', 238, 256), line('belt2', 239, 256, 0, 6), place('container', 245, 256, 0),
    line('belt2', 238, 255, 3, 6), place('container', 238, 248, 0), line('belt2', 238, 257, 1, 6), place('container', 238, 263, 0));
  fill(g, 230, 256, { gear: 3000 });
  run(g, 600);
  const c = () => [[245, 256], [238, 248], [238, 263]].map(([x, y]) => at(g, x, y).inv[I.gear]);
  let n = c();
  near(n[0], n[1], 2); near(n[1], n[2], 2);
  build(g, { op: 'remove', x: 241, y: 256 });
  n = c(); run(g, 600); const m = c();
  near(m[1] - n[1], 300, 15); near(m[2] - n[2], 300, 15);
  checkBelts(g);
  // Two splitters side by side: an item that comes in through a side may not leave through it.
  const h = sandbox();
  build(h, place('belt1', 100, 100, 0), place('splitter', 101, 100, 0), place('splitter', 101, 101, 0));
  const from = at(h, 101, 100).id;
  h.belts.offer(at(h, 100, 100).id, 0, I.gear);
  run(h, 60);
  assert.equal(h.beltN[from] + h.beltN[at(h, 101, 101).id], 1);
});

test('sorters send the chosen item on and the rest aside; overflow gates prefer the front', () => {
  const g = sandbox();
  build(g, place('container', 230, 256, 0), line('belt2', 232, 256, 0, 4), place('sorter', 236, 256, 0, { filter: I.gear }), line('belt2', 237, 256, 0, 4), place('container', 241, 256, 0),
    line('belt2', 236, 257, 1, 4), place('container', 236, 261, 0));
  fill(g, 230, 256, { gear: 100, wire: 100 });
  run(g, 900);
  const front = at(g, 241, 256).inv, aside = at(g, 236, 261).inv;
  assert.deepEqual([front[I.gear], front[I.wire], aside[I.gear], aside[I.wire]], [100, 0, 0, 100]);
  const h = sandbox();
  build(h, place('container', 230, 256, 0), line('belt2', 232, 256, 0, 4), place('overflow', 236, 256, 0), line('belt1', 237, 256, 0, 4), place('container', 241, 256, 0),
    line('belt2', 236, 257, 1, 4), place('container', 236, 261, 0));
  fill(h, 230, 256, { gear: 5000 });
  run(h, 1200);
  const a = at(h, 241, 256).inv[I.gear], b = at(h, 236, 261).inv[I.gear];
  near(a, b, 12, 'front takes its full 8/s, the rest goes aside');
});

function ring(key, x, y, w, h) {
  return [line(key, x, y, 0, w - 1), line(key, x + w - 1, y, 1, h - 1), line(key, x + w - 1, y + h - 1, 2, w - 1), line(key, x, y + h - 1, 3, h - 1)].flat();
}
test('loops: a completely full ring keeps turning at full speed', () => {
  for (const [key, step] of [['belt1', 4], ['belt2', 8], ['belt3', 15]]) {
    const g = sandbox();
    build(g, ring(key, 100, 100, 6, 5), place('container', 101, 95, 1), line(key, 102, 97, 1, 3));
    fill(g, 101, 95, { gear: 700, wire: 100 });
    run(g, 2500);
    const ids = [];
    for (let x = 100; x < 106; x++) for (let y = 100; y < 105; y++) { const e = at(g, x, y); if (e) ids.push(e.id); }
    assert.equal(ids.length, 18);
    assert.equal(ids.reduce((s, id) => s + g.beltN[id], 0), 72, key);
    g.tick();
    for (const id of ids) for (let k = 0; k < 4; k++) near(g.beltMove[id * 4 + k], step / 60, 1e-6, `${key} turns`);
    checkBelts(g);
    const l = loose(g);
    assert.equal(l[I.gear], 700); assert.equal(l[I.wire], 100);
  }
});

test('a full ring with a sorter still delivers', () => {
  const g = sandbox();
  build(g, ring('belt1', 100, 100, 6, 5), place('container', 101, 95, 1), line('belt1', 102, 97, 1, 3));
  // Travelling east at (104,100): gears turn off to the north, the rest carries on round.
  build(g, place('sorter', 105, 102, 1, { filter: I.wire }), line('belt1', 106, 102, 0, 5));
  fill(g, 101, 95, { gear: 300, wire: 20 });
  run(g, 3000);
  checkBelts(g);
  assert.equal(loose(g)[I.gear], 300);
  assert.equal(g.beltN[at(g, 108, 102).id], 4);
});

test('nothing is lost or duplicated in random junction networks', () => {
  let s = 12345;
  const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (let trial = 0; trial < 25; trial++) {
    const g = sandbox(), kinds = ['belt1', 'belt2', 'belt3', 'belt1', 'belt2', 'splitter', 'sorter', 'overflow', 'bridge1', 'bridge3'];
    const ops = [];
    for (let y = 100; y < 114; y++) for (let x = 100; x < 114; x++) if (rnd(10)) ops.push(place(kinds[rnd(kinds.length)], x, y, rnd(4), { filter: [I.gear, I.wire, 0][rnd(3)] }));
    ops.push(place('container', 98, 104, 0), place('container', 98, 109, 0), place('container', 106, 98, 1), place('container', 114, 106, 2));
    build(g, ops);
    for (const [x, y] of [[98, 104], [98, 109], [106, 98]]) fill(g, x, y, { gear: 200, wire: 200 });
    const start = loose(g), stock = Float64Array.from(g.stock);
    for (let k = 0; k < 6; k++) { run(g, 120); checkBelts(g); assert.deepEqual(loose(g), start, `trial ${trial}`); }
    // Tear half of it down while running: everything inside goes back to the Core.
    g.apply(ops.filter(() => rnd(2)).map((o) => ({ op: 'remove', x: o.x, y: o.y })));
    run(g, 120); checkBelts(g);
    const l = loose(g);
    for (const i of [I.gear, I.wire]) assert.equal(l[i] + g.stock[i] - stock[i], start[i]);
  }
});

test('drill to smelter to Core works with no belts, in a normal game', () => {
  const g = NORMAL((w, r) => r(w.ore, 244, 250, 6, 6, 1));
  assert.deepEqual([g.stock[I.iron_plate], g.stock[I.stone], g.stock[I.gear]], [200, 60, 10]);
  build(g, place('drill1', 250, 255, 0) && place('drill1', 248, 254, 0), place('smelter1', 250, 254, 0), line('belt1', 252, 254, 0, 2));
  run(g, 30 * 60);
  const e = at(g, 250, 254);
  assert.equal(e.auto, true); assert.equal(e.recipe, R.iron_plate);
  near(g.delivered[I.iron_plate], 0.6 * 60, 4, 'four ore tiles: 0.6 a second');
  assert.equal(at(g, 248, 254).status, STATUS.WORKING);
  assert.equal(g.canPlace(B.assembler1, 200, 200, 0).reason, 'locked');
});

test('smelters choose by what arrives; set recipes refuse the rest; changing recipe refunds', () => {
  const g = sandbox();
  build(g, place('smelter1', 200, 200), place('assembler1', 210, 200));
  const s = at(g, 200, 200), a = at(g, 210, 200);
  assert.equal(g.accepts(s.id, I.iron_plate), false, 'steel must be set by hand');
  assert.ok(g.insert(s.id, I.stone)); assert.equal(s.recipe, R.brick);
  assert.ok(g.insert(s.id, I.iron_ore), 'one stone is not enough for a brick, so it may switch');
  assert.equal(s.recipe, R.iron_plate);
  g.tick();
  assert.equal(a.status, STATUS.NO_RECIPE);
  build(g, { op: 'config', x: 211, y: 201, cfg: { recipe: 'gear' } });
  assert.equal(g.accepts(a.id, I.wire), false);
  let n = 0; while (g.insert(a.id, I.iron_plate)) n++;
  assert.equal(n, 6, 'two seconds of work, 20% faster in sandbox');
  const before = g.stock[I.iron_plate];
  run(g, 3);
  build(g, { op: 'config', x: 210, y: 200, cfg: { recipe: 'wire' } });
  assert.equal(g.stock[I.iron_plate], before + 6);
  assert.equal(g.apply([{ op: 'config', x: 210, y: 200, cfg: { recipe: 'plastic' } }]).failed, 1);
});

test('power is shared equally, and generators burn only what is needed', () => {
  const g = sandbox();
  build(g, place('burner', 200, 200), place('pylon', 203, 200), place('pylon', 212, 200), place('assembler2', 204, 202, 0, { recipe: 'gear' }), place('assembler2', 213, 202, 0, { recipe: 'gear' }), place('assembler2', 208, 202, 1, { recipe: 'gear' }));
  const m = [at(g, 204, 202), at(g, 213, 202), at(g, 208, 202)], gen = at(g, 200, 200);
  assert.ok(gen.pnet && m.every((e) => e.pnet === gen.pnet));
  g.tick(); assert.equal(gen.status, STATUS.NO_FUEL); assert.equal(m[0].status, STATUS.NO_POWER);
  gen.inv[I.coal] = 10;
  for (let i = 0; i < 60; i++) { m.forEach((e) => { e.inv[I.iron_plate] = 8; e.out[I.gear] = 0; }); g.tick(); }
  const net = g.powerNets.get(gen.pnet);
  assert.equal(net.wanted, 390); near(net.sat, 300 / 390, 1e-9); assert.equal(net.made, 300);
  assert.equal(m[0].status, STATUS.LOW_POWER); near(m[1].active, 300 / 390, 1e-9);
  const before = gen.inv[I.coal] * 4000 + g.rt[gen.id].energy;
  m.forEach((e) => { e.inv.fill(0); }); run(g, 60);
  const idle = gen.inv[I.coal] * 4000 + g.rt[gen.id].energy;
  run(g, 300);
  near(idle - gen.inv[I.coal] * 4000 - g.rt[gen.id].energy, 0.05 * 390 * 10, 1e-6, 'idle draw for 10 s'); assert.ok(before > idle);
  build(g, { op: 'remove', x: 212, y: 200 });
  assert.equal(m[1].pnet, 0); assert.ok(m[0].pnet);
});

test('fluid networks merge, refuse to mix, split by volume and cross tunnels', () => {
  const g = sandbox((w, r) => { r(w.terrain, 200, 200, 2, 2, 1); });
  build(g, place('pump', 200, 200, 0), place('solar', 200, 205), place('pylon', 203, 203), line('pipe', 202, 200, 0, 4), place('pipe_bridge', 206, 200, 0), place('pipe_bridge', 212, 200, 0), place('tank', 213, 199));
  const net = at(g, 202, 200).net;
  assert.equal(at(g, 213, 199).net, net); assert.equal(at(g, 212, 200).rot, 2, 'the second end turns to face the first');
  run(g, 301);
  const n = g.nets.get(net);
  assert.equal(n.volume, 10600); assert.equal(n.fluid, F.water); near(n.amount, 600, 2.1, '60 a second');
  build(g, line('pipe', 216, 210, 0, 2));
  const other = g.nets.get(at(g, 216, 210).net); other.fluid = F.crude; other.amount = 50;
  build(g, line('pipe', 216, 201, 1, 8));
  assert.equal(g.canPlace(B.pipe, 216, 209, 0).reason, 'fluids');
  const had = g.nets.get(at(g, 213, 199).net).amount, vol = g.nets.get(at(g, 213, 199).net).volume;
  build(g, { op: 'remove', x: 212, y: 200 });
  assert.notEqual(at(g, 213, 199).net, at(g, 202, 200).net);
  near(g.nets.get(at(g, 213, 199).net).amount, had * 10800 / vol, 1e-6);
  near(g.nets.get(at(g, 202, 200).net).amount, had * 500 / vol, 1e-6);
});

test('refinery and chemical plant run on pipes: fluid in at the back, out at the front', () => {
  const g = sandbox((w, r) => r(w.ore, 200, 200, 3, 3, 7));
  build(g, place('well', 200, 200, 0), line('pipe', 203, 201, 0, 2), place('refinery', 205, 200, 0, { recipe: 'naphtha' }), line('pipe', 209, 201, 0, 2), place('chem1', 211, 200, 0, { recipe: 'plastic' }), place('container', 214, 201, 0),
    place('substation', 206, 205), Array.from({ length: 8 }, (_, i) => place('solar', 200 + i * 3, 208)));
  at(g, 211, 200).inv[I.coal] = 1000;
  run(g, 900);
  near(at(g, 214, 201).inv[I.plastic], 40, 8, 'naphtha for 0.75 crafts a second, two plastic each');
});

test('launchers throw full batches and links survive removal and undo', () => {
  const g = sandbox();
  build(g, place('container', 200, 200, 0), place('launcher', 202, 200, 0, { linkDx: 48, linkDy: 0 }), place('launcher', 250, 200, 0), place('container', 253, 201, 0), place('substation', 203, 204), ...[0, 1, 2, 3].map((i) => place('solar', 200 + 3 * i, 207)));
  fill(g, 200, 200, { gear: 300 });
  const a = at(g, 202, 200), b = at(g, 250, 200);
  assert.equal(a.link, b.id);
  run(g, 160);
  assert.equal(g.capsules.length, 1); assert.equal(g.capsules[0].n, 100);
  run(g, 900);
  assert.equal(at(g, 253, 201).inv[I.gear], 300);
  const r = build(g, { op: 'remove', x: 250, y: 200 });
  assert.equal(a.link, 0);
  build(g, r.inverse);
  assert.equal(a.link, at(g, 250, 200).id);
});

test('unloaders pull 16 a second from the Core', () => {
  const g = sandbox();
  build(g, place('unloader', 259, 256, 0, { filter: I.gear }), line('belt3', 260, 256, 0, 10), place('container', 270, 256, 0));
  run(g, 300);
  const before = g.stock[I.gear]; run(g, 600);
  near(before - g.stock[I.gear], 320, 1);
});

test('research pays gradually, unlocks, chains and refunds; goals pay rewards', () => {
  const g = NORMAL((w, r) => r(w.ore, 200, 200, 10, 10, 1));
  g.stock.fill(1000, 1);
  assert.equal(g.techState(T.assembly), 'locked');
  assert.ok(g.queueTech(T.power)); assert.equal(g.techState(T.assembly), 'available'); assert.ok(g.queueTech(T.assembly));
  run(g, 90);
  near(g.research.paid[I.iron_plate], 30, 1);
  assert.ok(g.unqueueTech(T.power)); assert.equal(g.research.queue.length, 0, 'dependants go too'); assert.equal(g.stock[I.iron_plate], 1000);
  g.queueTech(T.power); run(g, 200);
  assert.equal(g.techState(T.power), 'done'); assert.ok(g.unlocked.has(B.burner)); assert.equal(g.stock[I.iron_plate], 940);
  assert.ok(g.events.some((e) => e.t === 'research') && g.events.some((e) => e.t === 'unlock' && e.id === B.pylon));
  build(g, place('drill1', 200, 200), place('drill1', 204, 200));
  const iron = g.stock[I.iron_plate]; run(g, 16);
  assert.equal(g.goal, 1); assert.equal(g.stock[I.iron_plate], iron + 40);
  const s = sandbox(); assert.equal(s.goal, GOALS.length);
  s.techLevel[T.inf_mining] = 2; assert.equal(s.techCost(T.inf_mining)[I.orbital_data], Math.round(TECHS[T.inf_mining].cost.orbital_data * TECHS[T.inf_mining].growth ** 2));
  assert.equal(TECHS.filter((t) => s.techState(t.id) === 'locked').length, 0);
});

test('the silo launches, pays the Core and wins once', () => {
  const g = sandbox();
  build(g, place('silo', 200, 200, 0, { recipe: 'launch' }), place('substation', 206, 200));
  g.rt[at(g, 200, 200).id].pw.sat = 1;
  at(g, 200, 200).inv[I.rocket_part] = 100;
  g.pow.update = () => {};                          // full power without building 2 MW of generators
  const before = g.delivered[I.orbital_data];
  run(g, 1805);
  assert.equal(g.launches, 2); assert.equal(g.delivered[I.orbital_data] - before, 1000);
  assert.equal(g.events.filter((e) => e.t === 'win').length, 1); assert.equal(g.events.filter((e) => e.t === 'launch').length, 2);
});

const shape = (g) => g.ents.filter(Boolean).map((e) => [e.type, e.x, e.y, e.rot, e.auto ? -1 : e.recipe, e.filter, e.isExit, e.link ? g.ents[e.link].x * 512 + g.ents[e.link].y : 0, e.bend].join()).sort();
test('every op can be undone and redone', () => {
  const g = sandbox();
  build(g, line('belt1', 100, 100, 0, 10), place('assembler1', 100, 103, 0, { recipe: 'gear' }), place('bridge1', 110, 100), place('bridge1', 114, 100), place('sorter', 120, 100, 0, { filter: I.gear }),
    place('pipe_bridge', 100, 110, 0), place('pipe_bridge', 105, 110, 2), place('launcher', 130, 100, 0, { linkDx: 10, linkDy: 0 }), place('launcher', 140, 100));
  const steps = [
    [{ op: 'remove', x: 110, y: 100 }, { op: 'remove', x: 114, y: 100 }], [{ op: 'rotate', x: 114, y: 100, rot: 2 }], [{ op: 'rotate', x: 110, y: 100, rot: 1 }],
    line('belt2', 98, 100, 0, 10), [place('splitter', 104, 100, 1), place('assembler2', 100, 103, 2)], [{ op: 'config', x: 120, y: 100, cfg: { filter: I.wire } }, { op: 'config', x: 101, y: 104, cfg: { recipe: 'wire' } }],
    [{ op: 'remove', x: 105, y: 110 }], [{ op: 'remove', x: 141, y: 101 }, { op: 'remove', x: 130, y: 100 }], [place('belt1', 110, 100, 0)],
  ];
  steps.forEach((ops, i) => {
    const before = shape(g), r = build(g, ops), after = shape(g);
    const redo = build(g, r.inverse).inverse;
    assert.deepEqual(shape(g), before, `undo step ${i}`);
    build(g, redo);
    assert.deepEqual(shape(g), after, `redo step ${i}`);
    build(g, build(g, []).inverse, r.inverse);
  });
});

test('costs are paid and refunded in full, and upgrades keep contents', () => {
  const g = NORMAL();
  g.unlocked.add(B.belt2); g.stock[I.gear] = 100;
  const start = [...g.stock];
  build(g, line('belt1', 100, 100, 0, 10));
  assert.equal(g.stock[I.iron_plate], 190);
  for (let k = 0; k < 3; k++) { g.belts.offer(at(g, 100, 100).id, 0, I.gear); run(g, 10); }
  run(g, 200);
  const id = at(g, 109, 100).id, held = loose(g)[I.gear];
  assert.equal(held, 3); assert.equal(g.beltN[id], 3);
  build(g, line('belt2', 100, 100, 0, 10));
  assert.equal(at(g, 109, 100).id, id); assert.equal(g.beltN[id], 3); assert.equal(g.stock[I.gear], 90);
  build(g, line('belt2', 100, 100, 0, 10).map((o) => ({ op: 'remove', x: o.x, y: o.y })));
  start[I.gear] += 3;
  assert.deepEqual([...g.stock], start);
  assert.equal(g.apply([{ op: 'remove', x: 255, y: 255 }]).failed, 1, 'the Core stays');
});

test('ghosts wait for stock and build oldest first', () => {
  const g = NORMAL();
  g.stock.fill(0); g.stock[I.iron_plate] = 3;
  const r = g.apply(line('belt1', 100, 100, 0, 8), { ghosts: true });
  assert.deepEqual([r.done, r.queued, r.failed], [3, 5, 0]); assert.equal(g.ghosts.size, 5);
  g.stock[I.iron_plate] = 2; run(g, 10);
  assert.equal(g.ghosts.size, 3); assert.ok(at(g, 104, 100)); assert.equal(at(g, 105, 100), null);
  g.apply(r.inverse);
  assert.equal(g.ghosts.size, 0); assert.equal(at(g, 100, 100), null); assert.equal(g.stock[I.iron_plate], 5);
});

/** A mixed factory touching every system. */
function busyWorld() {
  const g = sandbox((w, r) => { r(w.ore, 200, 230, 20, 12, 1); r(w.ore, 200, 245, 20, 12, 3); r(w.terrain, 180, 200, 4, 4, 1); r(w.ore, 180, 210, 3, 3, 7); });
  build(g, [0, 1, 2, 3, 4].map((i) => place('drill1', 200 + 2 * i, 230, 1)), line('belt1', 200, 232, 0, 20), place('splitter', 220, 232), line('belt1', 221, 232, 0, 4), place('smelter1', 225, 232), line('belt1', 220, 233, 1, 5), place('smelter1', 220, 238, 0), place('bridge1', 222, 238), place('bridge1', 227, 238), line('belt1', 228, 238, 0, 5),
    ring('belt2', 240, 200, 8, 6), place('container', 241, 195, 1), line('belt1', 242, 197, 1, 3), place('sorter', 247, 203, 1, { filter: I.wire }), line('belt1', 248, 203, 0, 5),
    [0, 1, 2, 3].map((i) => place('drill1', 200 + 2 * i, 245, 1)), line('belt1', 200, 247, 0, 8), place('burner', 208, 247), place('substation', 206, 242), place('substation', 196, 236), place('substation', 187, 222), place('substation', 187, 206),
    place('pump', 182, 200, 0), line('pipe', 184, 200, 0, 5), place('well', 180, 210, 0), line('pipe', 183, 211, 0, 3), place('refinery', 186, 210, 0, { recipe: 'fuel' }),
    place('container', 190, 260, 0), place('launcher', 192, 260, 0, { linkDx: 20, linkDy: 0 }), place('launcher', 212, 260, 0), place('substation', 197, 250), place('unloader', 259, 256, 0, { filter: I.gear }), line('belt1', 260, 256, 0, 20));
  fill(g, 241, 195, { gear: 300, wire: 300 }); fill(g, 190, 260, { gear: 500, wire: 500 });
  g.queueTech(T.inf_mining);
  return g;
}
test('a reloaded world runs identically for 1000 ticks', () => {
  const a = busyWorld();
  run(a, 1777);
  const text = JSON.stringify(a.serialize()), b = Game.load(JSON.parse(text));
  assert.equal(JSON.stringify(b.serialize()), text);
  assert.ok(loose(a).some((n) => n > 0) && a.power.made > 0);
  for (let i = 0; i < 10; i++) { run(a, 100); run(b, 100); assert.equal(JSON.stringify(b.serialize()), JSON.stringify(a.serialize()), `after ${i * 100 + 100}`); }
  const more = line('belt1', 300, 300, 0, 5);           // the same change to both keeps them equal
  for (const g of [a, b]) { g.apply([{ op: 'remove', x: 205, y: 232 }]); g.apply(more); run(g, 100); }
  assert.equal(JSON.stringify(b.serialize()), JSON.stringify(a.serialize()));
});

test('a generated world saves without its terrain', () => {
  const g = new Game({ seed: 77 }), o = g.serialize();
  assert.equal(o.world, null);
  const h = Game.load(o);
  assert.deepEqual(h.ore, g.ore); assert.equal(h.core.x, g.core.x);
  assert.ok(JSON.stringify(o).length < 5000);
});
