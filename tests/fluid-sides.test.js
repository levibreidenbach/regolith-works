// Fluid comes in through any side of a machine, and goes out only through its front.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B } from '../src/data.js';
import { explain } from '../src/ui/diagnose.js';

const F = { water: 1, crude: 2, naphtha: 3 };
/** A powered 4x4 refinery at (100, 100) facing `rot`, with single pipes on the tiles given. */
const setup = (recipe, rot, pipes) => {
  const g = new Game({ seed: 1, mode: 'sandbox' });
  g.terrain.fill(0); g.ore.fill(0);
  const P = (type, x, y, r = 0, cfg) => ({ op: 'place', type: B[type], x, y, rot: r, cfg });
  assert.equal(g.apply([P('refinery', 100, 100, rot, { recipe }), P('substation', 106, 106), P('solar', 109, 106), P('solar', 109, 110), P('solar', 113, 106), P('solar', 113, 110), ...pipes.map(([x, y]) => P('pipe', x, y))]).failed, 0);
  const at = (x, y) => g.ents[g.grid[y * g.W + x]];
  return { g, e: at(100, 100), net: (x, y) => g.fluids.nets.get(at(x, y).net) };
};
const SIDE = [[104, 101], [101, 104], [99, 101], [101, 99]];
const run = (g, n) => { for (let i = 0; i < n; i++) g.tick(); };

test('a refinery is supplied through any side, whichever way it faces', () => {
  for (let rot = 0; rot < 4; rot++) for (const [x, y] of SIDE) {
    const { g, net } = setup('fuel', rot, [[x, y]]);
    Object.assign(net(x, y), { fluid: F.crude, amount: 100 });
    run(g, 300);
    assert.ok(net(x, y).amount < 100, `facing ${rot}, pipe at ${x},${y}`);
  }
});

test('supply and product can share the front in separate pipes, and never mix', () => {
  const { g, e, net } = setup('naphtha', 0, [[104, 100], [104, 103]]);
  Object.assign(net(104, 100), { fluid: F.crude, amount: 100 });
  run(g, 600);
  assert.equal(net(104, 100).fluid, F.crude);
  assert.equal(net(104, 103).fluid, F.naphtha); assert.ok(net(104, 103).amount > 0);
  assert.ok(e.status !== undefined);
});

test('a refinery with no pipe for its product says so', () => {
  const { g, e, net } = setup('naphtha', 0, [[99, 101]]);
  Object.assign(net(99, 101), { fluid: F.crude, amount: 100 });
  for (let i = 0; i < 40; i++) { net(99, 101).amount = 100; run(g, 20); }
  const text = JSON.stringify(explain(g, e));
  assert.match(text, /Put a pipe against/);
});
