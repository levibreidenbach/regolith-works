// Moving and turning a selected group: nothing lost, settings kept, and undo restores it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, I, R } from '../src/data.js';
import * as BP from '../src/ui/blueprint.js';
import { moveOps, checkMove } from '../src/ui/select.js';

const X = 240,
  Y = 262;
const P = (key, x, y, rot = 0, cfg) => ({ op: 'place', type: B[key], x, y, rot, cfg });
const shape = (g) =>
  g.ents
    .filter((e) => e && e.id !== g.core.id)
    .map((e) => [e.type, e.x, e.y, e.rot, e.recipe, e.filter, e.isExit, !!e.link].join())
    .sort();
function setup(mode) {
  const g = new Game({ seed: 1, mode });
  g.ore.fill(0);
  g.terrain.fill(0);
  if (mode === 'normal') {
    g.stock.fill(1900);
    for (const k in B) if (k !== 'core') g.unlocked.add(B[k]);
    R.gear !== undefined && g.recipesUnlocked.add(R.gear);
  }
  const r = g.apply([
    P('assembler1', X, Y, 1, { recipe: 'gear' }),
    P('belt1', X + 3, Y, 0),
    P('belt1', X + 4, Y, 0),
    P('bridge1', X + 5, Y, 0),
    P('bridge1', X + 8, Y, 0),
    P('sorter', X + 9, Y, 0, { filter: I.gear }),
    P('pipe_bridge', X, Y + 4, 0),
    P('pipe_bridge', X + 5, Y + 4, 0),
    P('launcher', X, Y + 6),
    P('launcher', X + 30, Y + 6),
    P('launcher', X + 30, Y + 16),
  ]);
  assert.ok(!(r.failed.length ?? r.failed));
  const link = (x, y, dx, dy) => g.apply([{ op: 'config', x, y, cfg: { linkDx: dx, linkDy: dy } }]);
  link(X, Y + 6, 30, 0);
  link(X + 30, Y + 16, -30, -10);
  return g;
}
function group(g, box) {
  const ids = BP.idsInBox(g, box),
    bp = BP.capture(g, ids);
  let x = 1e9,
    y = 1e9;
  for (const id of ids) {
    x = Math.min(x, g.ents[id].x);
    y = Math.min(y, g.ents[id].y);
  }
  return { bp, x, y, ids: bp.items.map((it) => g.grid[(y + it.y) * g.W + x + it.x]) };
}
const box = { x0: X, y0: Y, x1: X + 10, y1: Y + 9 };

for (const mode of ['sandbox', 'normal'])
  test(`moving one tile over its own footprint, then undo (${mode})`, () => {
    const g = setup(mode),
      before = shape(g),
      stock = [...g.stock],
      s = group(g, box);
    assert.ok(checkMove(g, s.bp, s.ids, s.x + 1, s.y).every((i) => i.ok));
    assert.ok(!g.canPlace(B.assembler1, X + 1, Y, 1).ok, 'without ignore it is blocked by itself');
    const r = g.apply(moveOps(g, s.bp, s.ids, s.x + 1, s.y), { ghosts: true });
    assert.equal(r.failed.length ?? r.failed, 0);
    assert.equal(r.queued, 0);
    const want = before
      .map((l) => {
        const a = l.split(',');
        if (+a[1] < X + 20) a[1] = +a[1] + 1;
        return a.join();
      })
      .sort();
    assert.deepEqual(shape(g), want);
    assert.deepEqual([...g.stock], stock);
    const at = (x, y) => g.ents[g.grid[y * g.W + x]];
    assert.equal(at(X + 1, Y + 6).link, at(X + 30, Y + 6).id, 'still throws to the launcher outside');
    assert.equal(at(X + 30, Y + 16).link, at(X + 1, Y + 6).id, 'the one outside follows it');
    g.apply(r.inverse, { ghosts: true });
    assert.deepEqual(shape(g), before);
    assert.deepEqual([...g.stock], stock);
  });
test('four quarter turns bring everything back', () => {
  const g = setup('sandbox'),
    before = shape(g);
  for (let i = 0; i < 4; i++) {
    const s = group(g, i ? { x0: X - 12, y0: Y - 12, x1: X + 25, y1: Y + 25 } : box);
    const r = g.apply(moveOps(g, BP.rotate(s.bp), s.ids, X, Y), { ghosts: true });
    assert.equal(r.failed.length ?? r.failed, 0);
  }
  assert.deepEqual(shape(g), before);
});
test('a group cannot land on other buildings, rock or the Core', () => {
  const g = setup('sandbox'),
    s = group(g, box);
  assert.ok(checkMove(g, s.bp, s.ids, s.x + 28, s.y).some((i) => i.reason === 'blocked'));
  assert.ok(checkMove(g, s.bp, s.ids, g.core.x, g.core.y).some((i) => i.reason === 'blocked'));
  g.terrain[(Y + 40) * g.W + X] = 2;
  assert.ok(checkMove(g, s.bp, s.ids, X, Y + 40).some((i) => i.reason === 'terrain'));
});
