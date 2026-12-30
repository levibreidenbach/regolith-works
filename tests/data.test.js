// Static checks on src/data.js: everything can be reached, and nothing is asked for before it can be made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS, FLUIDS, I, F, ORES, RECIPES, R, BUILDINGS, B, TECHS, T, GOALS, START_STOCK, START_UNLOCKS, START_RECIPES } from '../src/data.js';

const mined = new Set(ORES.filter(o => o?.item).map(o => o.item));
const stat = ['mining', 'smelting', 'crafting', 'chem', 'coreCap', 'research', 'power', 'belts', 'life'];

// What can be made without limit, given a set of techs. Building costs count: a machine is only usable once
// everything it is made of can be made or is still in the starting stock.
function capability(done, finite = START_STOCK) {
  const buildings = new Set(START_UNLOCKS), recipes = new Set(START_RECIPES);
  for (const t of done) { for (const b of TECHS[T[t]].unlocks) buildings.add(b); for (const r of TECHS[T[t]].recipes) recipes.add(r); }
  const items = new Set(), fluids = new Set(), usable = new Set();
  for (let grew = true; grew;) {
    grew = false;
    const add = (set, k) => { if (!set.has(k)) { set.add(k); grew = true; } };
    for (const b of buildings) if (Object.entries(BUILDINGS[B[b]].cost).every(([k, n]) => items.has(k) || (finite[k] || 0) >= n)) add(usable, b);
    const powered = [...usable].some(b => BUILDINGS[B[b]].gen) && usable.has('pylon');
    const works = b => usable.has(b.key) && (!b.power || powered);
    for (const b of BUILDINGS) {
      if (!works(b)) continue;
      if (b.kind === 'drill') for (const m of mined) add(items, m);
      if (b.kind === 'pump') add(fluids, b.fluid);
      if (b.cat) for (const k of recipes) {
        const r = RECIPES[R[k]];
        if (r.cat === b.cat && Object.keys(r.in).every(x => items.has(x)) && Object.keys(r.fin).every(x => fluids.has(x))) {
          Object.keys(r.out).forEach(x => add(items, x)); Object.keys(r.fout).forEach(x => add(fluids, x));
        }
      }
    }
  }
  return { items, fluids, usable, recipes, buildings };
}
const needs = key => {                                  // the tech and everything it requires, prerequisites first
  const out = new Set(), go = k => { TECHS[T[k]].req.forEach(go); out.add(k); };
  go(key);
  return [...out];
};

test('every key that is referred to exists', () => {
  const ok = (cond, what) => assert.ok(cond, what);
  for (const r of RECIPES) {
    for (const k of [...Object.keys(r.in), ...Object.keys(r.out)]) ok(I[k], `recipe ${r.key}: item ${k}`);
    for (const k of [...Object.keys(r.fin), ...Object.keys(r.fout)]) ok(F[k], `recipe ${r.key}: fluid ${k}`);
    ok(Object.keys(r.fout).length <= 1, `recipe ${r.key}: one fluid out at most`);
    ok(BUILDINGS.some(b => b.cat === r.cat), `recipe ${r.key}: a building for ${r.cat}`);
    ok(r.time > 0, r.key);
  }
  for (const b of BUILDINGS) for (const k of [...Object.keys(b.cost), ...Object.keys(b.burns || {})]) ok(I[k], `building ${b.key}: ${k}`);
  for (const t of TECHS) {
    for (const k of Object.keys(t.cost)) ok(I[k], `tech ${t.key}: ${k}`);
    for (const k of t.req) ok(k in T, `tech ${t.key}: needs ${k}`);
    for (const k of t.unlocks) ok(k in B, `tech ${t.key}: unlocks ${k}`);
    for (const k of t.recipes) ok(k in R, `tech ${t.key}: recipe ${k}`);
    for (const k of Object.keys(t.effect)) ok(stat.includes(k), `tech ${t.key}: effect ${k}`);
    ok(!t.req.some(k => TECHS[T[k]].tier > t.tier), `tech ${t.key}: needs a higher tier`);
  }
  for (const g of GOALS) {
    if (g.type === 'build') ok(g.what in B, g.text);
    if (g.type === 'research') ok(g.what in T, g.text);
    if (g.type === 'deliver' || g.type === 'rate') ok(I[g.what], g.text);
    for (const k of Object.keys(g.reward)) ok(I[k], `reward for "${g.text}": ${k}`);
  }
  const keys = [...ITEMS, ...FLUIDS].filter(Boolean).map(d => d.key);
  assert.equal(new Set(keys).size, keys.length, 'keys are unique');
});

test('everything is unlocked by exactly one place, and the tree has no loops', () => {
  for (const [list, field, start] of [[BUILDINGS.filter(b => !b.hidden), 'unlocks', START_UNLOCKS], [RECIPES, 'recipes', START_RECIPES]]) {
    for (const d of list) {
      const n = TECHS.filter(t => t[field].includes(d.key)).length + start.includes(d.key);
      assert.equal(n, 1, `${d.key} is unlocked in ${n} places`);
    }
  }
  const state = {};
  const visit = k => { assert.notEqual(state[k], 1, `loop at ${k}`); if (state[k]) return; state[k] = 1; TECHS[T[k]].req.forEach(visit); state[k] = 2; };
  TECHS.forEach(t => visit(t.key));
});

test('each tech can be paid for, and what it unlocks can be built, with only its own prerequisites', () => {
  for (const t of TECHS) {
    const before = needs(t.key).filter(k => k !== t.key), now = capability(before), then = capability([...before, t.key]);
    for (const k of Object.keys(t.cost)) assert.ok(now.items.has(k), `tech ${t.key} costs ${k}, which cannot be made yet`);
    for (const b of t.unlocks) assert.ok(then.usable.has(b), `tech ${t.key} unlocks ${b}, which cannot be built yet (${Object.keys(BUILDINGS[B[b]].cost).filter(k => !then.items.has(k))})`);
    for (const k of t.recipes) {
      const r = RECIPES[R[k]], miss = [...Object.keys(r.in).filter(x => !then.items.has(x)), ...Object.keys(r.fin).filter(x => !then.fluids.has(x))];
      assert.deepEqual(miss, [], `tech ${t.key} teaches ${k} without a way to make its inputs`);
    }
  }
});

test('with all techs, every item and fluid can be made', () => {
  const all = capability(TECHS.map(t => t.key));
  for (const d of ITEMS) if (d) assert.ok(all.items.has(d.key), d.key);
  for (const d of FLUIDS) if (d) assert.ok(all.fluids.has(d.key), d.key);
});

test('goals can be done in order with the research their hints lead to', () => {
  // A goal may lean on techs of earlier research goals plus whatever its own item needs; report that extra research.
  const done = new Set();
  const techFor = {};
  for (const t of TECHS) for (const k of t.recipes) for (const o of Object.keys(RECIPES[R[k]].out)) techFor[o] ??= t.key;
  for (const g of GOALS) {
    if (g.type === 'research') needs(g.what).forEach(k => done.add(k));
    else {
      // A mission leads to the tech that teaches it; its payload must then be possible to make.
      const item = g.what;
      if (g.type === 'mission') {
        assert.ok(RECIPES[R[item]].mission, `${item} is not a mission`);
        needs(TECHS.find(t => t.recipes.includes(item)).key).forEach(k => done.add(k));
        const c = capability(done);
        for (const k of Object.keys(RECIPES[R[item]].in)) assert.ok(c.items.has(k), `${item} needs ${k}`);
        for (const k of Object.keys(RECIPES[R[item]].fin)) assert.ok(c.fluids.has(k), `${item} needs ${k}`);
        continue;
      }
      const has = () => { const c = capability(done); return g.type === 'build' ? c.usable.has(g.what) : c.items.has(g.type === 'launch' ? 'orbital_data' : item); };
      if (!has()) {
        const before = [...done];
        assert.ok(techFor[item], `"${g.text}" has no tech that leads to it`);
        needs(techFor[item]).forEach(k => done.add(k));
        console.log(`goal "${g.text}" also needs: ${[...done].filter(k => !before.includes(k)).join(', ')}`);
      }
      assert.ok(has(), `"${g.text}" cannot be done yet`);
    }
  }
});

test('the starting stock pays for a first iron line', () => {
  const have = { ...START_STOCK }, pay = (b, n) => Object.entries(BUILDINGS[B[b]].cost).forEach(([k, c]) => { have[k] = (have[k] || 0) - c * n; });
  pay('drill1', 4); pay('smelter1', 3); pay('belt1', 40);
  for (const [k, n] of Object.entries(have)) assert.ok(n >= 0, `short of ${k} by ${-n}`);
});

test('raw cost per kit', () => {
  const byOut = {};
  for (const r of RECIPES) for (const k of [...Object.keys(r.out), ...Object.keys(r.fout)]) byOut[k] ??= r;
  const raw = (key, n, sum) => {
    const r = byOut[key];
    if (mined.has(key) || !r) { sum[key] = (sum[key] || 0) + n; return sum; }
    const times = n / (r.out[key] || r.fout[key]);
    sum.seconds += times * r.time;
    for (const [k, c] of [...Object.entries(r.in), ...Object.entries(r.fin)]) raw(k, c * times, sum);
    return sum;
  };
  for (const k of ['kit_basic', 'kit_logistic', 'kit_chemical', 'kit_advanced', 'rocket_part', 'orbital_data']) {
    const { seconds, ...sum } = raw(k, 1, { seconds: 0 });
    assert.ok(Object.values(sum).every(Number.isFinite), k);
    console.log(`${k}: ${Object.entries(sum).map(([a, n]) => `${+n.toFixed(2)} ${a}`).join(', ')}; ${seconds.toFixed(1)} machine-seconds`);
  }
});
