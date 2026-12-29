// Drag planning, blueprints and ratios: the parts of the interface that need no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, R } from '../src/data.js';
import { planBelt, planPipe, planRow, planPylons, aimExit } from '../src/ui/plan.js';
import { STARTERS } from '../src/ui/starters.js';
import * as BP from '../src/ui/blueprint.js';
import { plan } from '../src/ui/ratios.js';

const game = () => new Game({ seed: 1, mode: 'sandbox' });
const place = (g, items) =>
  g.apply(
    BP.buildOrder(items).map((i) => ({ op: 'place', ...i })),
    { ghosts: true },
  );
const X = 240,
  Y = 262;

test('a dragged belt turns once and faces the way it goes', () => {
  const p = planBelt(game(), B.belt1, { x: X, y: Y }, { x: X + 3, y: Y + 2 }, 'h');
  assert.deepEqual(
    p.items.map((i) => i.rot),
    [0, 0, 0, 1, 1, 1],
  );
});
test('crossing a belt tunnels under it and leaves it alone', () => {
  const g = game();
  place(g, planBelt(g, B.belt1, { x: X, y: Y }, { x: X + 6, y: Y }, 'h').items);
  const p = planBelt(g, B.belt1, { x: X + 3, y: Y - 3 }, { x: X + 3, y: Y + 3 }, 'v');
  assert.equal(p.bad, 0);
  assert.equal(p.items.filter((i) => i.type === B.bridge1).length, 2);
  assert.ok(!p.items.some((i) => i.y === Y));
});
test('rows have no gaps and pylons stay linked', () => {
  const g = game();
  assert.deepEqual(
    planRow(g, B.smelter1, { x: X, y: Y }, { x: X + 4, y: Y }, 0).items.map((i) => i.x - X),
    [0, 2, 4],
  );
  place(g, planPylons(g, B.pylon, { x: X, y: Y }, { x: X + 12, y: Y }, 'h').items);
  assert.equal(
    g.powerNets.size <= 1 ||
      new Set(g.ents.filter((e) => e && e.type === B.pylon).map((e) => e.pnet)).size === 1,
    true,
  );
});
test('blueprints survive text codes and four turns', () => {
  const g = game();
  place(g, [
    { type: B.assembler1, x: X, y: Y, rot: 1, cfg: { recipe: 'gear' } },
    { type: B.smelter1, x: X + 4, y: Y, rot: 0 },
  ]);
  const bp = BP.capture(g, BP.idsInBox(g, { x0: X, y0: Y, x1: X + 5, y1: Y + 2 }), 'Test');
  assert.deepEqual(BP.decode(BP.encode(bp)), bp);
  assert.deepEqual(
    [1, 2, 3, 4].reduce((b) => BP.rotate(b), bp),
    bp,
  );
  assert.throws(() => BP.decode('nonsense'), /not a blueprint/);
});
test('ratios: 60 basic kits a minute in Mk1 assemblers', () => {
  const g = game();
  for (const k in g.bonus) g.bonus[k] = 0; // sandbox starts with every upgrade
  const p = plan(g, 'kit_basic', 60, { assemble: 'assembler1', smelt: 'smelter1' });
  const count = (k) => p.steps.find((s) => s.recipe.id === R[k]).count;
  assert.ok(
    Math.abs(count('kit_basic') - 3) < 1e-9 &&
      Math.abs(count('gear') - 0.8) < 1e-9 &&
      Math.abs(count('iron_plate') - 3.2) < 1e-9,
  );
});
test('a tunnel exit follows the pointer and comes up past whatever is in the way', () => {
  const g = game();
  g.ore.fill(1);
  g.terrain.fill(0);
  place(g, [{ type: B.drill1, x: X + 1, y: Y, rot: 0 }]);
  const at = (p, rot = 0) => aimExit(g, B.bridge1, { x: X, y: Y }, rot, p);
  assert.deepEqual([at({ x: X + 1, y: Y }).exit.x - X, at({ x: X + 1, y: Y }).exit.ok], [3, true]); // pointing at the drill
  assert.equal(at({ x: X + 4, y: Y }, 1).rot, 0); // entrance faced south
  place(g, [
    { type: B.drill1, x: X + 3, y: Y, rot: 0 },
    { type: B.drill1, x: X + 5, y: Y, rot: 0 },
  ]);
  assert.match(at({ x: X + 2, y: Y }).note, /No free tile/);
});

test('a drag that goes on from the last one turns the corner instead of splitting', () => {
  const g = game();
  place(g, planBelt(g, B.belt1, { x: X, y: Y }, { x: X + 5, y: Y }, 'h').items);
  place(g, planBelt(g, B.belt1, { x: X + 6, y: Y + 3 }, { x: X + 6, y: Y - 3 }, 'v').items); // the first line runs into this one
  const from = { x: X + 5, y: Y };
  const to = { x: X + 5, y: Y + 4 };
  assert.equal(planBelt(g, B.belt1, from, to, 'v').items[0].type, B.splitter);
  assert.equal(planBelt(g, B.belt1, from, to, 'v', 0, true).items[0].type, B.belt1);
});
test('one belt put on a splitter replaces it, a line passes through', () => {
  const g = game();
  g.apply([{ op: 'place', type: B.splitter, x: X, y: Y, rot: 0 }]);
  const single = planBelt(g, B.belt1, { x: X, y: Y }, { x: X, y: Y }, 'h', 1).items;
  assert.deepEqual([single.length, single[0].type, single[0].ok], [1, B.belt1, true]);
  const line = planBelt(g, B.belt1, { x: X - 2, y: Y }, { x: X + 2, y: Y }, 'h').items;
  assert.ok(!line.some((i) => i.x === X));
});
test('pylons go round the other corner when the first way is blocked', () => {
  const g = game();
  g.apply([{ op: 'place', type: B.pylon, x: X, y: Y, rot: 0 }]);
  place(g, planRow(g, B.container, { x: X + 4, y: Y }, { x: X + 14, y: Y }, 0).items);
  const p = planPylons(g, B.pylon, { x: X, y: Y }, { x: X + 14, y: Y + 14 }, 'h');
  assert.equal(p.bad, 0);
});
test('a pipe drawn to the wrong side of a tunnel end is called out', () => {
  const g = game();
  g.apply([
    { op: 'place', type: B.pipe_bridge, x: X, y: Y, rot: 0 },
    { op: 'place', type: B.pipe_bridge, x: X + 4, y: Y, rot: 2 },
  ]);
  assert.ok(planPipe(g, B.pipe, { x: X + 4, y: Y }, { x: X + 4, y: Y + 5 }, 'v').loose);
  assert.ok(!planPipe(g, B.pipe, { x: X + 4, y: Y }, { x: X + 9, y: Y }, 'h').loose);
});
test('the labels of a built-in blueprint turn with it', () => {
  for (const bp of STARTERS) {
    const belt = (b, p) => b.items.some((it) => it.x === p.x && it.y === p.y && it.r === p.r);
    let turned = bp;
    for (let i = 0; i < 4; i++, turned = BP.rotate(turned))
      assert.ok(
        turned.ports.every((p) => belt(turned, p)),
        `${bp.name}, turned ${i} times`,
      );
    assert.ok(
      BP.flip(bp).ports.every((p) => belt(BP.flip(bp), p)),
      `${bp.name}, flipped`,
    );
  }
});
