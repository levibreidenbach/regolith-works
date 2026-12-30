// Greenhouses, habitats, wind and nuclear power, and uranium on the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, I, F, ORES, RECIPES } from '../src/data.js';

const P = (key, x, y, rot = 0, cfg) => ({ op: 'place', type: B[key], x, y, rot, cfg });
const flat = (mode = 'sandbox') => { const g = new Game({ seed: 3, mode }); g.terrain.fill(0); g.ore.fill(0); return g; };
const at = (g, x, y) => g.ents[g.grid[y * g.W + x]];

test('a habitat knows its one job, and turns supplies into kits', () => {
  const g = flat();
  assert.equal(g.apply([P('habitat', 100, 100), P('container', 105, 102), P('tank', 97, 100), P('nuclear', 100, 110), P('substation', 106, 107)]).failed, 0);
  const h = at(g, 100, 100);
  assert.equal(RECIPES[h.recipe].key, 'kit_settler');
  Object.assign(g.fluids.nets.get(at(g, 97, 100).net), { fluid: F.fresh, amount: 1000 });
  at(g, 100, 110).inv[I.fuel_rod] = 1; h.inv[I.ration] = 8; h.inv[I.medicine] = 2; h.inv[I.battery] = 2;
  for (let i = 0; i < 30 * 45; i++) g.tick();
  assert.equal(at(g, 105, 102).inv[I.kit_settler], 8);
  assert.equal(h.inv[I.ration], 0);
});

test('wind gives some power on a calm day and all of it in a storm', () => {
  const g = flat();
  g.apply([P('wind', 100, 100), P('assembler3', 103, 100, 0, { recipe: 'gear' }), P('pylon', 102, 103)]);
  let low = 1, high = 0;
  for (let i = 0; i < 30 * 300; i++) { g.tick(); low = Math.min(low, g.sky.gust); high = Math.max(high, g.sky.gust); }
  assert.ok(low >= 0.24 && high <= 0.56, `${low} to ${high}`);
  g.sky.force(40); g.tick();
  assert.ok(g.sky.gust > 0.99); assert.ok(g.power.capacity >= 299);
});

test('every map has uranium, on open ground', () => {
  const id = ORES.findIndex((o) => o && o.item === 'uranium_ore');
  for (let seed = 1; seed <= 25; seed++) {
    const g = new Game({ seed }); let n = 0;
    for (let i = 0; i < g.ore.length; i++) if (g.ore[i] === id) { n++; assert.equal(g.terrain[i], 0); }
    assert.ok(n > 400, `seed ${seed}: ${n} tiles`);
  }
});
