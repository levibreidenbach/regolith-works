// The advice the interface gives: what limits a machine, what holds the factory back, and what a target needs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, I } from '../src/data.js';
import { Census } from '../src/ui/census.js';
import { Watch, verdict, ratesOf } from '../src/ui/diagnose.js';
import { findBottlenecks } from '../src/ui/bottleneck.js';
import { plan, planTree } from '../src/ui/ratios.js';
import { at, build, fill, line, place, run, sandbox } from './sim-helpers.js';

const X = 300;
const Y = 300;

/** Runs the game while taking samples as the interface does. */
function watch(g, e, census) {
  const w = new Watch();
  for (let i = 0; i < 60; i++) {
    run(g, 6);
    if (e) w.add(e);
    census?.update(g, 1);
  }
  return w;
}
const plain = (g) => {
  for (const k in g.bonus) if (k !== 'coreCap') g.bonus[k] = 0;
  g.machines.retune();
  return g;
};

test('a machine that is starved, blocked, dark or busy says so', () => {
  const g = plain(sandbox());
  build(g, place('smelter1', X, Y));
  const e = at(g, X, Y);
  const say = () => verdict(g, e, watch(g, e), null).title;
  e.inv[I.iron_ore] = 1;
  g.apply([{ op: 'config', x: X, y: Y, cfg: { recipe: 'iron_plate' } }]);
  assert.equal(say(), 'Short of iron ore');
  build(g, place('container', X - 2, Y));
  fill(g, X - 2, Y, { iron_ore: 1e5 });
  run(g, 300);
  assert.equal(say(), 'Output is blocked');
  build(g, line('belt1', X + 2, Y, 0, 60));
  run(g, 60);
  assert.equal(say(), 'Running flat out');
  build(g, place('assembler1', X, Y + 10, 0, { recipe: 'gear' }));
  const dark = at(g, X, Y + 10);
  run(g, 30);
  assert.equal(verdict(g, dark, watch(g, dark), null).title, 'Not connected to power');
});

test('rates at full speed match the recipe', () => {
  const g = plain(sandbox());
  build(g, place('assembler1', X, Y, 0, { recipe: 'gear' }));
  const r = ratesOf(g, at(g, X, Y));
  assert.deepEqual([r.ins, r.outs], [[['iron_plate', 150]], [['gear', 75]]]);
});

/** Smelters feeding an assembler through one belt. */
function chain(smelters) {
  const g = plain(sandbox((w, paint) => paint(w.ore, X, Y - 2, 60, 2, 1)));
  for (let i = 0; i < smelters; i++)
    build(g, place('smelter1', X + 3 * i, Y, 1), place('container', X + 3 * i, Y - 2, 1));
  build(g, line('belt1', X, Y + 2, 0, 30), place('assembler1', X + 30, Y + 1, 0, { recipe: 'gear' }));
  build(g, line('belt1', X + 33, Y + 2, 0, 40), place('container', X + 73, Y + 2));
  build(g, place('pylon', X + 31, Y + 5), place('solar', X + 32, Y + 6));
  for (let i = 0; i < smelters; i++) fill(g, X + 3 * i, Y - 2, { iron_ore: 1e5 });
  return g;
}

test('bottlenecks are followed back to their cause', () => {
  const few = chain(1);
  const census = new Census();
  run(few, 900);
  watch(few, null, census);
  const [b] = findBottlenecks(census);
  assert.equal(b.key, 'iron_plate');
  assert.equal(b.cause, 'capacity');
  assert.equal(b.more, 3); // 150 a minute wanted, 37.5 from each smelter

  // Take away the ore: the plates are still what is missing, but nobody digs the ore.
  for (const e of few.ents)
    if (e?.type === B.container && e.y < Y) few.apply([{ op: 'remove', x: e.x, y: e.y }]);
  run(few, 900);
  const later = new Census();
  watch(few, null, later);
  const [root] = findBottlenecks(later);
  assert.deepEqual([root.key, root.cause, root.chain], ['iron_ore', 'none', ['iron_plate']]);

  const enough = chain(5);
  const calm = new Census();
  run(enough, 1800);
  watch(enough, null, calm);
  assert.deepEqual(
    findBottlenecks(calm).filter((x) => x.key !== 'iron_ore'),
    [],
  );
});

test('the plan tree adds up to the totals', () => {
  const g = plain(sandbox());
  const p = plan(g, 'circuit', 120);
  const sum = {};
  const visit = (n) => {
    sum[n.key] = (sum[n.key] || 0) + n.rate;
    n.children.forEach(visit);
  };
  visit(planTree(g, 'circuit', 120));
  for (const s of [...p.steps, ...p.raw]) assert.ok(Math.abs(s.rate - sum[s.key]) < 1e-9, s.key);
  assert.equal(sum.iron_plate, 120);
  assert.equal(sum.copper_plate, 180);
  assert.ok(Math.abs(p.steps[0].belts - 120 / 1800) < 1e-9);
});

test('items that the Core swallows are told apart from items that nobody makes', () => {
  const g = chain(1);
  const census = new Census();
  watch(g, null, census);
  const [short] = findBottlenecks(census);
  assert.equal(short.cause, 'capacity');
  const [away] = findBottlenecks(census, (key) => (key === short.key ? 1000 : 0));
  assert.deepEqual([away.key, away.cause, away.stored], [short.key, 'core', 1000]);
});
test('a drill that points at nothing counts as a problem once the first goals are done', () => {
  const g = plain(sandbox((w, paint) => paint(w.ore, X, Y, 4, 4, 1)));
  build(g, place('drill1', X, Y, 0));
  const look = (goal) => {
    g.goal = goal;
    const census = new Census();
    watch(g, null, census);
    return census.problems;
  };
  assert.deepEqual(look(0), []);
  assert.deepEqual(look(6), [at(g, X, Y).id]);
});
