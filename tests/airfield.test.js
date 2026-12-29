// Cargo aircraft: long range, mixed loads, nothing lost, and the drawing agrees with the simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, I, TPS, BUILDINGS } from '../src/data.js';
import { aircraftAt, tripTicks, glide } from '../src/render/aircraft.js';

const P = (key, x, y, rot = 0, cfg) => ({ op: 'place', type: B[key], x, y, rot, cfg });
function setup() {
  const g = new Game({ seed: 3, mode: 'normal' });
  g.terrain.fill(0); g.ore.fill(0); g.stock.fill(5000);
  for (const b of BUILDINGS) if (!b.hidden) g.unlocked.add(b.id);
  const ops = [P('airfield', 40, 300), P('airfield', 400, 300), P('container', 404, 301), P('launcher', 60, 320)];
  for (const x of [44, 398]) ops.push(P('substation', x, 306), P('burner', x + 3, 306), P('burner', x + 6, 306));
  const r = g.apply(ops);
  assert.equal(r.failed, 0, r.reason);
  const at = (x, y) => g.ents[g.grid[y * g.W + x]];
  for (const e of g.ents) if (e && e.type === B.burner) e.inv[I.coal] = 10;
  return { g, at, a: at(40, 300), b: at(400, 300) };
}
const flying = (g) => g.capsules.reduce((n, c) => n + c.n, 0);

test('links across the whole map, but only to another airfield', () => {
  const { g, a, b } = setup();
  assert.equal(g.apply([{ op: 'config', x: 40, y: 300, cfg: { linkDx: 20, linkDy: 20 } }]).failed, 1, 'not to a launcher');
  assert.equal(g.apply([{ op: 'config', x: 40, y: 300, cfg: { linkDx: 360, linkDy: 0 } }]).failed, 0);
  assert.equal(a.link, b.id);
});
test('carries a mixed load, comes home, and loses nothing', () => {
  const { g, at, a, b } = setup();
  g.apply([{ op: 'config', x: 40, y: 300, cfg: { linkDx: 360, linkDy: 0 } }]);
  let sent = 0;
  const load = () => { for (const i of [I.titanium_ore, I.quartz]) while (g.machines.accepts(a, i) && a.inv[i] < 200) { g.machines.insert(a, i); sent++; } };
  load(); assert.equal(sent, 400);
  for (let i = 0; i < 3 * TPS; i++) g.tick();
  assert.equal(flying(g), 400); assert.equal(new Set(g.capsules.map((c) => c.item)).size, 2);
  const leg = tripTicks(a, b) / 2;
  let landed = 0;
  for (let i = 0; i < leg * 2 + 60; i++) {
    g.tick(); if (!landed && !flying(g)) landed = i;
    const f = aircraftAt(a, b, a.progress);
    if (landed === i && landed) assert.ok(Math.hypot(f.x - 402, f.y - 302) < 3, `lands at the far field, was at ${f.x}`);
    if (i === 200) { const h = Game.load(JSON.parse(JSON.stringify(g.serialize()))); assert.equal(flying(h), 400); assert.equal(h.ents[a.id].progress, a.progress); }
  }
  assert.ok(Math.abs(landed - leg) < 95, `flight took ${landed} ticks, expected about ${leg}`);
  assert.equal(a.progress, 1);
  const box = at(404, 301), total = b.out.reduce((x, y) => x + y, 0) + box.inv.reduce((x, y) => x + y, 0);
  assert.equal(total, 400);
});
test('leaves part full after waiting, and a removed target returns the cargo', () => {
  const { g, a } = setup();
  g.apply([{ op: 'config', x: 40, y: 300, cfg: { linkDx: 360, linkDy: 0 } }]);
  for (let i = 0; i < 25; i++) g.machines.insert(a, I.coal);
  for (let i = 0; i < 10 * TPS; i++) g.tick();
  assert.equal(flying(g), 0, 'still waiting');
  for (let i = 0; i < 12 * TPS; i++) g.tick();
  assert.equal(flying(g), 25);
  const coal = g.stock[I.coal];
  g.apply([{ op: 'remove', x: 400, y: 300 }]);
  assert.equal(g.stock[I.coal], coal + 25);
  g.tick(); assert.equal(a.link, 0);
});
test('the flight path is continuous', () => {
  const { a, b } = setup();
  let last = null;
  const n = Math.ceil(tripTicks(a, b));
  for (let i = 1; i < n; i++) {
    const f = { ...aircraftAt(a, b, i / n) };
    if (last) { assert.ok(Math.hypot(f.x - last.x, f.y - last.y) < 0.8, `jump at ${i / n}`); assert.ok(Math.abs(f.height - last.height) < 0.05); assert.ok(Math.abs(Math.sin(f.angle) - Math.sin(last.angle)) < 0.09 && Math.abs(Math.cos(f.angle) - Math.cos(last.angle)) < 0.09, `turn at ${i / n}`); }
    last = f;
  }
  assert.ok(Math.abs(glide(1, 0.2) - 1) < 1e-9 && glide(0, 0.2) === 0);
});
