// Tanker aircraft: fluid gets there, nothing is lost or made, and nothing mixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, I, TPS, TECHS } from '../src/data.js';

const P = (key, x, y, rot = 0, cfg) => ({ op: 'place', type: B[key], x, y, rot, cfg });
/** Two tanker fields 100 tiles apart: a tank behind the first, one at the front of the second. */
function setup(extra = []) {
  const g = new Game({ seed: 3, mode: 'normal' });
  g.terrain.fill(0); g.ore.fill(0); g.stock.fill(9000);
  for (const k in B) if (k !== 'core') g.unlocked.add(B[k]);
  const ops = [P('tanker_field', 40, 300), P('tanker_field', 140, 300), P('tank', 37, 300), P('tank', 144, 300), P('airfield', 40, 320)];
  for (const x of [40, 140]) ops.push(P('substation', x, 306), P('burner', x + 3, 306), P('burner', x + 6, 306));
  assert.equal(g.apply([...ops, ...extra]).failed, 0);
  for (const e of g.ents) if (e && e.type === B.burner) e.inv[I.coal] = 10;
  const at = (x, y) => g.ents[g.grid[y * g.W + x]], net = (x, y) => g.fluids.nets.get(at(x, y).net);
  return { g, at, net, a: at(40, 300), b: at(140, 300) };
}
const link = (g, dx = 100, dy = 0) => g.apply([{ op: 'config', x: 40, y: 300, cfg: { linkDx: dx, linkDy: dy } }]);
const all = (g, f) => { let n = 0; for (const q of g.fluids.nets.values()) if (q.fluid === f) n += q.amount; for (const e of g.ents) if (e) n += (e.fluidIn?.[f] || 0) + (e.fluidOut?.[f] || 0); for (const c of g.capsules) if (c.fluid === f) n += c.n; return n; };
const reload = (g) => Game.load(JSON.parse(JSON.stringify(g.serialize())));
const run = (g, s) => { for (let i = 0; i < s * TPS; i++) g.tick(); };

test('comes with the cargo aircraft, and links only to its own kind', () => {
  assert.ok(TECHS.find((t) => t.key === 'airfields').unlocks.includes('tanker_field'));
  const { g, a, b } = setup();
  assert.equal(link(g, 0, 20).failed, 1, 'not to a cargo airfield');
  assert.equal(g.apply([{ op: 'config', x: 40, y: 320, cfg: { linkDx: 100, linkDy: -20 } }]).failed, 1, 'nor the other way');
  assert.equal(link(g).failed, 0); assert.equal(a.link, b.id);
  assert.equal(g.machines.accepts(a, I.coal), false, 'takes no items');
});

test('a tank is flown across, over several trips and a reload, without losing a drop', () => {
  let { g, net } = setup();
  Object.assign(net(37, 300), { fluid: 2, amount: 8000 });
  link(g); run(g, 9);
  assert.equal(g.capsules.length, 1); assert.ok(Math.abs(g.capsules[0].n - 5000) < 1e-6);
  g = reload(g); assert.equal(JSON.stringify(reload(g).serialize()), JSON.stringify(g.serialize()));
  for (let i = 0; i < 80; i++) { run(g, 1); assert.ok(Math.abs(all(g, 2) - 8000) < 1e-4, `${all(g, 2)} after ${i} s`); }
  const there = g.fluids.nets.get(g.ents[g.grid[300 * g.W + 144]].net);
  assert.equal(there.fluid, 2); assert.ok(there.amount > 7999.9);
});

test('will not land its load in a pipe that holds something else', () => {
  const { g, net, b } = setup();
  Object.assign(net(37, 300), { fluid: 2, amount: 5000 }); Object.assign(net(144, 300), { fluid: 1, amount: 100 });
  link(g); run(g, 40);
  assert.equal(net(144, 300).amount, 100); assert.ok(Math.abs(b.fluidOut[2] - 5000) < 1e-6);
  g.apply([{ op: 'empty', x: 144, y: 300 }]); run(g, 1);
  assert.equal(net(144, 300).fluid, 2); assert.ok(Math.abs(net(144, 300).amount - 5000) < 1e-6);
});

test('a field that others land on does not take back what it gives out', () => {
  const { g, net, a, b } = setup([P('tank', 137, 300)]);
  Object.assign(net(37, 300), { fluid: 2, amount: 5000 }); Object.assign(net(137, 300), { fluid: 1, amount: 3000 });
  link(g); g.apply([{ op: 'config', x: 140, y: 300, cfg: { linkDx: -100, linkDy: 0 } }]);
  assert.equal(b.link, a.id); run(g, 60);
  assert.ok(Math.abs(net(144, 300).amount - 5000) < 1e-6, 'crude stays at the far tank');
  assert.ok(Math.abs(all(g, 1) - 3000) < 1e-4); assert.ok(Math.abs(all(g, 2) - 5000) < 1e-4);
});

test('taking away the target or the field in mid flight is safe', () => {
  for (const x of [140, 40]) { const { g, net, a } = setup(); Object.assign(net(37, 300), { fluid: 2, amount: 5000 }); link(g); run(g, 9); g.apply([{ op: 'remove', x, y: 300 }]); run(g, 5); assert.equal(g.capsules.length, 0); if (x === 140) assert.equal(a.link, 0); assert.ok(g.stock.every((n) => n >= 0 && Number.isFinite(n))); }
});
