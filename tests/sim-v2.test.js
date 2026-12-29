// Version 2 of the simulation: old saves, boosters, orders, missions, Core annexes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Game, STATUS } from '../src/sim/game.js';
import { B, I, T, R, RECIPES, GOALS, ITEMS, BUILDINGS, ORES } from '../src/data.js';
import { neat } from '../src/sim/orders.js';
import { flat, sandbox, place, line, build, run, at, fill, checkBelts } from './sim-helpers.js';

const again = (g) => Game.load(JSON.parse(JSON.stringify(g.serialize())));
const text = (g) => JSON.stringify(g.serialize());
const rich = (edit) => { const g = new Game({ seed: 1, world: flat(edit) }); BUILDINGS.forEach((b, i) => { if (!b.hidden) g.unlocked.add(i); }); RECIPES.forEach((r) => { if (!r.mission) g.recipesUnlocked.add(r.id); }); g.stock.fill(20000, 1); return g; };

for (const name of ['v1-early', 'v1-mid', 'v1-sandbox']) test(`${name}: a version 1 save loads and carries on as before`, () => {
  const { save, after } = JSON.parse(fs.readFileSync(new URL(`fixtures/${name}.json`, import.meta.url)));
  const g = Game.load(save);
  assert.equal(g.ents.filter(Boolean).length, after.ents);
  assert.equal(g.goal, save.mode === 'sandbox' ? GOALS.length : save.goal);
  save.stock.forEach((n, i) => assert.equal(g.stock[i], n, ITEMS[i]?.key));
  if (save.mode === 'sandbox') assert.ok(g.unlocked.has(B.booster) && g.recipesUnlocked.has(R.mission_colony));
  run(g, after.ticks);
  checkBelts(g);
  assert.equal(g.goal, save.mode === 'sandbox' ? GOALS.length : after.goal);
  // Items an unloader sent in a circle no longer count as delivered; nothing else may differ.
  after.stock.forEach((n, i) => { if (i) assert.ok(Math.abs(g.stock[i] - n) <= 1e-6, `${ITEMS[i].key}: ${g.stock[i]} now, ${n} then`); });
  assert.equal(text(again(g)), text(g));
});

test('boosters: speed, power draw, three at most, and losing power or the booster', () => {
  const g = sandbox((w, r) => r(w.ore, 100, 100, 40, 40, 1));
  build(g, place('drill2', 110, 110), place('container', 113, 111), place('substation', 113, 113), place('reactor', 105, 114));
  const d = at(g, 110, 110), rate = () => { const a = at(g, 113, 111), n = a.inv[I.iron_ore]; run(g, 300); return a.inv[I.iron_ore] - n; };
  const fuel = () => { at(g, 105, 114).fluidIn[5] = 1e6; };
  fuel(); run(g, 60);
  const base = rate();
  build(g, place('booster', 110, 105)); run(g, 3);
  assert.equal(d.boost, 0.5);
  assert.ok(Math.abs(rate() / base - 1.5) < 0.1);
  assert.ok(Math.abs(g.power.wanted - (BUILDINGS[B.booster].power + 60 * 1.7)) < 1e-6);
  build(g, place('booster', 114, 105), place('booster', 106, 105), place('booster', 118, 109));
  run(g, 3);
  assert.equal(d.boost, 1.5);
  const copy = again(g);
  assert.equal(at(copy, 110, 110).boost, 1.5);
  run(copy, 200); run(g, 200);
  assert.equal(text(copy), text(g));
  for (const [x, y] of [[114, 105], [106, 105], [118, 109]]) g.apply([{ op: 'remove', x, y }]);
  assert.equal(d.boost, 0.5);
  g.apply([{ op: 'remove', x: 113, y: 113 }]); run(g, 2);
  assert.equal(d.boost, 0, 'no power, no boost');
});

test('orders open with circuits, count net deliveries, pay a bonus and can be skipped', () => {
  const g = rich();
  run(g, 60); assert.equal(g.orders.length, 0);
  g.lab.finish(T.circuits); run(g, 60);
  assert.equal(g.orders.length, 3);
  for (const o of g.orders) {
    assert.ok(o.n >= 5 && o.have === 0 && o.amount > 0 && o.stat in g.bonus, JSON.stringify(o));
    assert.ok(!ORES.some((q) => q?.item === ITEMS[o.item].key) && o.item !== I.orbital_data);
  }
  assert.equal(new Set(g.orders.map((o) => o.item)).size, 3);
  assert.deepEqual(again(g).orders, g.orders);
  const { item, n, stat, amount } = g.orders[0], was = g.bonus[stat];
  g.deliver(item, n);
  assert.equal(g.ordersDone, 1); assert.ok(Math.abs(g.bonus[stat] - was - amount) < 1e-9);
  assert.ok(g.events.some((e) => e.t === 'order' && e.item === item));
  assert.notEqual(g.orders[0].item, item);
  const first = g.orders[1].item;
  assert.ok(g.skipOrder(1)); assert.notEqual(g.orders[1].item, first);
  assert.ok(!g.skipOrder(0)); assert.ok(g.skipReady > 119);
  run(g, 3600); assert.equal(g.skipReady, 0); assert.ok(g.skipOrder(0));
});
test('orders never ask for something that cannot be made yet', () => {
  const g = new Game({ seed: 3, world: flat() });
  for (const k of ['power', 'assembly', 'circuits']) g.lab.finish(T[k]);
  const ok = new Set(['iron_plate', 'copper_plate', 'brick', 'gear', 'wire', 'circuit', 'kit_basic'].map((k) => I[k]));
  for (let i = 0; i < 60; i++) { run(g, 30); for (const o of g.orders) assert.ok(ok.has(o.item), ITEMS[o.item].key); const o = g.orders[i % 3]; g.deliver(o.item, o.n); }
});
test('sending stock round in a circle is not a delivery', () => {
  const g = rich(), { x, y } = g.core;
  build(g, place('unloader', x + 5, y, 0, { filter: I.gear }), place('belt1', x + 6, y, 1), place('belt1', x + 6, y + 1, 2), place('belt1', x + 5, y + 1, 2));
  run(g, 900);
  assert.equal(g.delivered[I.gear], 0);
  g.deliver(I.gear, 500); assert.ok(g.delivered[I.gear] > 400);
});

test('missions fly once, pay their bonus, and the last one ends the story', () => {
  const g = rich(), { x, y } = g.core;
  g.launches = 1;
  for (const k of ['mission_satellite', 'mission_colony']) g.recipesUnlocked.add(R[k]);
  build(g, place('silo', x + 20, y, 0, { recipe: 'mission_satellite' }), place('silo', x + 30, y, 0, { recipe: 'mission_satellite' }), place('solar', x + 20, y - 6), place('pylon', x + 25, y - 1));
  const silo = at(g, x + 20, y), load = (e, key, m = 1) => { for (const k in RECIPES[R[key]].in) e.inv[I[k]] = RECIPES[R[key]].in[k] * m; for (const f in e.fluidIn) e.fluidIn[f] = 1e6; };
  g.pow.update = () => { for (const n of g.powerNets.values()) n.sat = 1; };
  assert.ok(!g.accepts(silo.id, I.circuit) && g.accepts(silo.id, I.glass));
  load(silo, 'mission_satellite');
  assert.ok(!g.accepts(silo.id, I.glass), 'no spare set for a flight that happens once');
  at(g, x + 30, y).inv[I.glass] = 40;
  const glass = g.stock[I.glass];
  run(g, 31 * 30);
  assert.ok(g.missions.has('mission_satellite')); assert.equal(g.bonus.mining, 0.25); assert.equal(g.launches, 2);
  assert.deepEqual(g.events.filter((e) => e.t === 'mission').map((e) => [e.key, e.id]), [['mission_satellite', silo.id]]);
  assert.equal(silo.recipe, -1); assert.equal(silo.status, STATUS.NO_RECIPE);
  assert.equal(at(g, x + 30, y).recipe, -1); assert.equal(g.stock[I.glass], glass + 40, 'the other silo gives its load back');
  assert.equal(g.apply([{ op: 'config', x: x + 20, y, cfg: { recipe: 'mission_satellite' } }]).reason, 'done');
  build(g, { op: 'config', x: x + 20, y, cfg: { recipe: 'mission_colony' } });
  load(silo, 'mission_colony'); run(g, 61 * 30);
  assert.ok(g.events.some((e) => e.t === 'finale'));
  assert.deepEqual([...again(g).missions], ['mission_satellite', 'mission_colony']);
});

test('Core annexes take items and serve unloaders while they are joined to the Core', () => {
  const g = rich(), { x, y } = g.core;
  build(g, place('annex', x + 5, y), place('annex', x + 8, y), place('unloader', x + 11, y, 0, { filter: I.gear }), place('container', x + 12, y));
  run(g, 60);
  assert.ok(at(g, x + 12, y).inv[I.gear] > 25);
  assert.ok(g.accepts(at(g, x + 8, y).id, I.wire));
  g.apply([{ op: 'remove', x: x + 5, y }]);
  const n = at(g, x + 12, y).inv[I.gear];
  assert.equal(at(g, x + 8, y).status, STATUS.NO_LINK); assert.ok(!g.accepts(at(g, x + 8, y).id, I.wire));
  run(g, 60); assert.equal(at(g, x + 12, y).inv[I.gear], n);
  build(g, place('annex', x + 5, y)); run(g, 60);
  assert.ok(at(g, x + 12, y).inv[I.gear] > n);
  assert.equal(text(again(g)), text(g));
});

test('a tech that got cheaper finishes and gives back the difference', () => {
  const g = rich();
  g.lab.finish(T.assembly); g.queueTech('storage');
  g.research.paid = { [I.kit_basic]: 100 };
  const before = g.stock[I.kit_basic];
  run(g, 5);
  assert.ok(g.techLevel[T.storage]); assert.equal(g.stock[I.kit_basic], before + 70);
});
test('order sizes are round numbers', () => { assert.deepEqual([3, 47, 137, 384, 2612].map(neat), [5, 45, 140, 400, 2500]); });
