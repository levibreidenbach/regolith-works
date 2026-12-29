// Version 3 of the simulation: dust storms, battery banks and relics.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Game, STATUS } from '../src/sim/game.js';
import { WARNING, SUN_LOST } from '../src/sim/weather.js';
import { RELIC_KINDS, SIGHT } from '../src/sim/relics.js';
import { B, I, T, TPS, BUILDINGS, TERRAIN, ITEMS } from '../src/data.js';
import { RELIC_DRAWINGS, LAMP } from '../src/render/relic-art.js';
import { flat, sandbox, place, line, build, run, at } from './sim-helpers.js';

const again = (g) => Game.load(JSON.parse(JSON.stringify(g.serialize())));
const text = (g) => JSON.stringify(g.serialize());
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} got ${a}, wanted ${b}`);
/** Put a game into the middle of its next storm. */
const storm = (g, into = 40) => { g.sky.force(into); g.tick(); };
const BANK = BUILDINGS[B.battery_bank];

test('storms: none before solar, then a warning, a rise and a fall, on a timetable', () => {
  for (const mode of ['normal', 'sandbox']) for (const seed of [1, 2, 77, -5]) {
    const g = new Game({ seed, mode, world: flat() }), sky = g.sky, seen = [];
    if (mode === 'normal') { sky.tick(5e6); assert.equal(sky.state.phase, 'clear'); assert.equal(sky.state.storm, 0); g.lab.finish(T.glass); }
    g.events.length = 0;
    let last = 0, was = 'clear', since = 0, sum = 0, n = 0;
    for (let t = 1; seen.length < 18; t++) {
      sky.tick(t);
      const s = g.weather;
      assert.ok(Math.abs(s.storm - last) < 0.006 && s.storm >= 0 && s.storm <= 1, 'no jumps');
      assert.ok(s.left > 0 && Number.isFinite(s.dir));
      if (s.phase !== 'storm') assert.equal(s.storm, 0);
      if (s.phase !== was) { seen.push([was, (t - since) / TPS]); was = s.phase; since = t; }
      if (s.phase === 'storm') { sum += s.storm; n++; }
      last = s.storm;
    }
    assert.ok(sum / n > 0.7);
    assert.deepEqual(g.events.map((e) => e.phase), Array.from({ length: 18 }, (_, i) => ['warning', 'storm', 'clear'][i % 3]));
    for (const [phase, sec] of seen) {
      if (phase === 'warning') near(sec, WARNING, 0.1);
      if (phase === 'storm') assert.ok(sec >= 89 && sec <= 151, `${sec}`);
      if (phase === 'clear') assert.ok(mode === 'normal' ? sec >= 19 * 60 - 1 && sec <= 34 * 60 + 1 : sec >= 44 * 60 - 1 && sec <= 74 * 60 + 1, `${mode} ${sec}`);
    }
    assert.ok(new Set(seen.filter((x) => x[0] === 'clear').map((x) => Math.round(x[1]))).size > 3, 'not every spell is the same');
  }
});

test('storms: a reloaded game keeps its weather, and an old save begins with a clear spell', () => {
  const g = sandbox(); build(g, place('solar', 200, 200), place('pylon', 203, 203), place('battery_bank', 204, 204));
  run(g, 5); storm(g, 10); run(g, 20); g.events.length = 0;
  const copy = again(g);
  assert.deepEqual(copy.weather, g.weather); assert.equal(copy.events.length, 0);
  run(g, 5000); run(copy, 5000);
  assert.deepEqual(copy.weather, g.weather); assert.equal(text(copy), text(g));
  const old = JSON.parse(text(g)); delete old.weather; delete old.relics;
  const h = Game.load(old);
  assert.equal(h.weather.phase, 'clear'); assert.ok(h.weather.left > 40 * 60);
});

test('solar output falls to a quarter, and nothing else does', () => {
  const g = sandbox();
  build(g, place('solar', 200, 200), place('solar', 203, 200), place('pylon', 203, 203), place('assembler1', 204, 204));
  run(g, 3); assert.equal(g.power.capacity, 300);
  storm(g); near(g.power.capacity, 300 * (1 - SUN_LOST), 1e-9); near(g.power.sun, 75, 1e-9);
  assert.ok(at(g, 200, 200).active <= 0.25);
  const h = sandbox(); build(h, place('burner', 200, 200), place('pylon', 202, 200)); at(h, 200, 200).inv[I.coal] = 5;
  run(h, 3); storm(h); assert.equal(h.power.capacity, 300);
});

const load = (g, x, y, kw) => { // stands in for machines: a booster is a steady 800 kW, assemblers 50 kW each when busy
  const e = at(g, x, y), was = g.pow.update.bind(g.pow); g.pow.update = () => { g.rt[e.id].busy = kw() > 0; was(); };
};
test('batteries: every kilojoule is accounted for, filling, idle and draining', () => {
  const g = sandbox();
  build(g, Array.from({ length: 6 }, (_, i) => place('solar', 200 + 3 * i, 200)), place('substation', 206, 203), place('battery_bank', 209, 203), place('battery_bank', 211, 203), place('booster', 213, 203));
  let on = false; load(g, 213, 203, () => (on ? 1 : 0));
  const net = () => g.powerNets.get(at(g, 206, 203).pnet), held = () => [[209, 203], [211, 203]].reduce((s, [x, y]) => s + g.rt[at(g, x, y).id].energy, 0);
  let kj = 0;
  const step = (n) => { for (let i = 0; i < n; i++) {
    g.tick(); const p = net(), before = kj; kj = held();
    near(kj - before, p.flow / TPS, 1e-6, 'flow'); near(p.stored, kj, 1e-6, 'stored');
    assert.ok(p.made <= p.wanted + 1e-9 && kj >= 0 && kj <= 2 * BANK.store && Math.abs(p.flow) <= 2 * BANK.rate + 1e-9);
    assert.equal(p.flow > 0 && p.made < p.wanted, false, 'never fills while something is short');
    near(p.made + p.flow, p.flow < 0 ? p.capacity : p.sunLoad * p.sun, 1e-6, 'what is made is what is used');
  } };
  step(30); assert.equal(net().storage, 80000);
  near(net().flow, 800, 1e-9, 'fills as fast as it can');
  step(100 * TPS); near(kj, 80000, 1e-6); assert.equal(net().flow, 0); assert.equal(at(g, 209, 203).progress, 1); assert.equal(at(g, 209, 203).active, 0);
  on = true; storm(g); kj = held(); step(1);
  assert.equal(net().sat, 1, 'the batteries carry the storm'); near(net().flow, 225 - 800, 1e-9); assert.equal(at(g, 211, 203).status, STATUS.WORKING);
  const half = again(g); assert.deepEqual(JSON.parse(text(half)), JSON.parse(text(g))); run(half, 1); g.tick(); kj = held(); assert.equal(half.power.stored, g.power.stored);
  g.sky.tick = () => {}; step(160 * TPS);
  assert.equal(kj, 0); near(net().sat, 225 / 800, 1e-9, 'empty'); assert.equal(at(g, 211, 203).status, STATUS.IDLE);
});
test('batteries never make a generator burn more, cover what it cannot, and work with no generator at all', () => {
  const g = sandbox();
  build(g, place('burner', 200, 200), place('pylon', 202, 200), place('battery_bank', 203, 200), place('battery_bank', 203, 202), place('booster', 205, 200));
  let on = false; load(g, 205, 200, () => (on ? 1 : 0));
  const e = at(g, 200, 200), rt = g.rt[e.id]; e.inv[I.coal] = 10;
  const left = () => e.inv[I.coal] * 4000 + rt.energy;
  g.tick(); const a = left(); run(g, 299); near(a - left(), 299 * 40 / TPS, 1e-6, 'burns for the idle draw only'); assert.equal(g.power.stored, 0);
  g.rt[at(g, 203, 200).id].energy = 1000; g.rt[at(g, 203, 202).id].energy = 1000; g.pow.dirty = true; g.ops.settle(); on = true;
  g.tick(); near(g.power.made, 800, 1e-9); near(g.power.flow, -500, 1e-9);
  e.inv.fill(0); rt.energy = 0; g.tick(); near(g.power.flow, -800, 1e-9); assert.equal(g.powerNets.get(e.pnet).sat, 1);
  run(g, 100); assert.equal(g.power.stored, 0); assert.equal(g.powerNets.get(e.pnet).sat, 0);
  build(g, { op: 'remove', x: 202, y: 200 }); run(g, 2); assert.equal(at(g, 203, 200).status, STATUS.NO_POWER);
});
test('sunlight is used before fuel', () => {
  const g = sandbox();
  build(g, place('solar', 199, 197), place('solar', 202, 197), place('burner', 200, 200), place('pylon', 202, 200), place('booster', 205, 200));
  const e = at(g, 200, 200); e.inv[I.coal] = 10; let on = 0; load(g, 205, 200, () => on);
  g.tick(); assert.equal(e.active, 0, '40 kW idle comes from the sun'); assert.equal(e.status, STATUS.IDLE);
  on = 1; g.tick(); assert.equal(e.active, 1); near(at(g, 199, 197).active, 1, 1e-9);
});

test('relics: 200 seeds have the whole story, on open ground, in reach, spread out and in order', () => {
  let slow = 0;
  for (let seed = 1; seed <= 200; seed += seed < 40 ? 1 : 8) {
    const g = new Game({ seed }), t = performance.now(); g.wrecks.place(); slow = Math.max(slow, performance.now() - t);
    const cx = g.core.x + 2, cy = g.core.y + 2;
    assert.equal(g.relics.length, 18, `seed ${seed}`);
    assert.equal(new Set(g.relics.map((r) => r.kind)).size, 6);
    assert.equal(g.relics.filter((r) => r.kind === 'sign').length, 1);
    let sum = 0;
    for (const r of g.relics) {
      const d = Math.hypot(r.x - cx, r.y - cy); assert.ok(d >= 45 && d <= 230, `${d}`); assert.ok(r.kind in RELIC_KINDS);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const k = (r.y + j) * g.W + r.x + i; assert.equal(g.terrain[k], TERRAIN.GROUND); assert.equal(g.ore[k], 0); }
      for (const o of g.relics) if (o !== r) assert.ok(Math.hypot(o.x - r.x, o.y - r.y) >= 12);
      sum += Math.abs(d - (51 + 169 * (r.id / 17) ** 0.9));
    }
    assert.ok(sum / 18 < 14, `seed ${seed}: the story keeps its order from the Core outwards (${sum / 18})`);
    assert.deepEqual(new Game({ seed }).relics, g.relics);
  }
  assert.ok(slow < 200, `${slow} ms`); console.log(`placing relics: ${slow.toFixed(0)} ms at worst`);
});
test('relics: building near finds them, salvage pays once, and both are saved', () => {
  const g = new Game({ seed: 1, world: flat() }); g.stock.fill(500, 1); g.unlocked.add(B.belt1);
  const [a, b] = g.relics, stock = [...g.stock];
  build(g, place('belt1', a.x + SIGHT + 1, a.y)); assert.ok(!a.found);
  build(g, place('belt1', a.x + SIGHT, a.y)); assert.ok(a.found && !a.taken && !b.found);
  assert.deepEqual(g.events.filter((e) => e.t === 'relic'), [{ t: 'relic', id: a.id, x: a.x, y: a.y }]);
  build(g, place('belt1', a.x, a.y)); assert.equal(at(g, a.x, a.y).type, B.belt1, 'relics never block building');
  assert.ok(g.findRelic(b.id)); assert.ok(!g.findRelic(b.id)); assert.equal(g.events.at(-1).id, b.id);
  const got = g.salvage(b.id), mining = got.amount;
  assert.equal(got.stat, 'mining'); assert.equal(g.bonus.mining, mining); assert.ok(got.note.length > 40);
  for (const k in got.reward) { assert.ok(got.reward[k] > 0 && ITEMS[I[k]]); near(g.stock[I[k]] - stock[I[k]], got.reward[k], 5, k); }
  assert.equal(g.salvage(b.id), null); assert.equal(g.salvage(99), null); assert.ok(g.relicInfo(b.id).note === got.note);
  const copy = again(g); assert.deepEqual(copy.relics, g.relics); assert.equal(copy.salvage(b.id), null); assert.equal(copy.bonus.mining, mining); assert.equal(text(copy), text(g));
  const sum = {}; for (const r of g.relics) { const s = g.relicInfo(r.id); if (s.stat) sum[s.stat] = (sum[s.stat] || 0) + s.amount; assert.ok(s.note.length < 260 && !/—/.test(s.note)); }
  for (const k in sum) assert.ok(sum[k] <= 0.16, `${k} ${sum[k]}`);
});
test('relics: every kind has its drawings', () => { for (const k in RELIC_KINDS) assert.ok(RELIC_DRAWINGS.includes(k) && RELIC_DRAWINGS.includes(k + ':taken') && LAMP[k].length === 2, k); });
test('relics: an older save gets them, those near its factory already found', () => {
  const old = JSON.parse(fs.readFileSync(new URL('./saves-v1/finished.json', import.meta.url))), g = Game.load(old);
  assert.equal(g.relics.length, 18); assert.ok(g.relics.every((r) => !r.taken)); assert.ok(!g.events.some((e) => e.t === 'relic'));
  for (const r of g.relics) assert.equal(r.found, g.ents.some((e) => { if (!e) return false; const c = (p, q) => Math.max(q - p, 0, p - (q + e.size - 1)); return Math.hypot(c(r.x, e.x), c(r.y, e.y)) <= SIGHT; }));
});
