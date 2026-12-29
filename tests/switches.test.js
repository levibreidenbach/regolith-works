// "Keep at least" on unloaders, and switching machines off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { I, BUILDINGS } from '../src/data.js';
import { capture, toItems } from '../src/ui/blueprint.js';
import { flat, place, at } from './sim-helpers.js';

const make = () => {
  const g = new Game({ seed: 1, world: flat() });
  for (const b of BUILDINGS) if (!b.hidden) g.unlocked.add(b.id);
  g.stock.fill(1500);
  return g;
};
const run = (g, n) => { for (let i = 0; i < n; i++) g.tick(); };
const reload = (g) => Game.load(JSON.parse(JSON.stringify(g.serialize())));

test('an unloader leaves what it was told to keep', () => {
  const g = make();
  assert.equal(g.apply([place('unloader', 259, 254, 0, { filter: I.gear, keep: 1400 }), place('container', 260, 254, 0)]).failed, 0);
  g.stock[I.gear] = 1500;                                  // building them cost some
  run(g, 3000);
  assert.equal(g.stock[I.gear], 1400);
  const h = reload(g);
  assert.equal(at(h, 259, 254).keep, 1400);
  const r = h.apply([{ op: 'config', x: 259, y: 254, cfg: { keep: 1000 } }]);
  run(h, 3000);
  assert.equal(h.stock[I.gear], 1000);
  h.apply(r.inverse);
  assert.equal(at(h, 259, 254).keep, 1400, 'undo brings the old limit back');
  assert.equal(h.apply([{ op: 'config', x: 259, y: 254, cfg: { keep: -5 } }]).failed, 1);
});

test('a machine that is switched off stops, draws nothing, and goes on where it was', () => {
  const g = new Game({ seed: 1, mode: 'sandbox', world: flat() });
  assert.equal(g.apply([place('assembler1', 20, 20, 0, { recipe: 'gear' }), place('container', 23, 20), place('substation', 20, 25), place('solar', 23, 25)]).failed, 0);
  const e = at(g, 20, 20);
  e.inv[I.iron_plate] = 40;
  run(g, 100);
  const left = e.inv[I.iron_plate], progress = e.progress;
  assert.ok(left < 40 && progress > 0);
  const { inverse } = g.apply([{ op: 'config', x: 20, y: 20, cfg: { off: true } }]);
  run(g, 300);
  assert.equal(e.inv[I.iron_plate], left); assert.equal(e.progress, progress); assert.equal(e.status, 9);
  assert.equal([...g.powerNets.values()].reduce((n, p) => n + p.wanted, 0), 0);
  const h = reload(g);
  assert.ok(at(h, 20, 20).off); run(h, 300); assert.equal(at(h, 20, 20).inv[I.iron_plate], left);
  g.apply(inverse);
  run(g, 300);
  assert.ok(e.inv[I.iron_plate] < left);
});

test('both settings travel in blueprints', () => {
  const g = make();
  g.apply([place('unloader', 259, 254, 0, { filter: I.gear, keep: 70 }), place('assembler1', 20, 20, 0, { recipe: 'gear', off: true })]);
  const ids = [at(g, 259, 254).id, at(g, 20, 20).id];
  const cfg = toItems(capture(g, ids), 0, 0).map((p) => p.cfg);
  assert.ok(cfg.some((c) => c.keep === 70)); assert.ok(cfg.some((c) => c.off === true));
});
