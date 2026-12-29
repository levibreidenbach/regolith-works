// Queueing a tech with what it needs, and copying settings from one building to others.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TECHS, T, I } from '../src/data.js';
import { Game } from '../src/sim/game.js';
import { missingChain, queueWithNeeds, timeFor, layout, QUEUE_MAX } from '../src/ui/techs.js';
import { settingsOf, pasteOp } from '../src/ui/clipboard.js';
import { at, build, flat, place, sandbox } from './sim-helpers.js';

const X = 300;
const Y = 300;
const fresh = () => new Game({ seed: 1, world: flat() });

test('a tech brings what it needs, in an order that can be researched', () => {
  const g = fresh();
  const chain = [...missingChain(g, T.steel)].map((id) => TECHS[id].key);
  assert.deepEqual(chain, ['power', 'assembly', 'circuits', 'steel']);
  assert.deepEqual(queueWithNeeds(g, T.steel), { added: 4, left: 0 });
  assert.deepEqual([...missingChain(g, T.steel)], []);
});

test('a chain longer than the queue fills it and says what is left', () => {
  const g = fresh();
  const n = missingChain(g, T.rocketry).size;
  assert.ok(n > QUEUE_MAX);
  assert.deepEqual(queueWithNeeds(g, T.rocketry), { added: QUEUE_MAX, left: n - QUEUE_MAX });
});

test('the time shown for a tech goes by stock first, then by income', () => {
  const g = fresh();
  g.stock[I.iron_plate] = g.stock[I.copper_plate] = g.stock[I.brick] = 1000;
  assert.deepEqual(timeFor(g, [T.power]), { seconds: 6, slowest: 0, income: 0 });
  g.stock[I.brick] = 0;
  const t = timeFor(g, [T.power]);
  assert.equal(t.seconds, Infinity);
  assert.equal(t.slowest, I.brick);
});

test('no two techs are drawn on top of each other', () => {
  const { col, row } = layout;
  for (const a of TECHS) {
    for (const b of TECHS) {
      if (a.id < b.id && col[a.id] === col[b.id])
        assert.ok(Math.abs(row[a.id] - row[b.id]) >= 0.99, `${a.key}, ${b.key}`);
    }
  }
});

test('settings go onto buildings they suit and no others', () => {
  const g = sandbox();
  build(
    g,
    place('assembler1', X, Y, 0, { recipe: 'gear' }),
    place('assembler3', X + 5, Y),
    place('chem1', X + 10, Y),
    place('sorter', X, Y + 5, 0, { filter: I.gear }),
    place('unloader', X + 5, Y + 5),
    place('launcher', X, Y + 10),
    place('launcher', X + 20, Y + 10),
    place('launcher', X + 10, Y + 20),
    place('launcher', X + 150, Y + 10),
  );
  const paste = (copied, e) => {
    const op = pasteOp(g, copied, e);
    return op ? g.apply([op]).done : 0;
  };
  const recipe = settingsOf(g, at(g, X, Y));
  assert.equal(paste(recipe, at(g, X + 5, Y)), 1);
  assert.equal(at(g, X + 5, Y).recipe, at(g, X, Y).recipe);
  assert.equal(paste(recipe, at(g, X + 5, Y)), 0, 'nothing to change the second time');
  assert.equal(paste(recipe, at(g, X + 10, Y)), 0, 'a chemical plant cannot make gears');

  assert.equal(paste(settingsOf(g, at(g, X, Y + 5)), at(g, X + 5, Y + 5)), 1);
  assert.equal(at(g, X + 5, Y + 5).filter, I.gear);

  g.apply([{ op: 'config', x: X, y: Y + 10, cfg: { linkDx: 20, linkDy: 0 } }]);
  const target = settingsOf(g, at(g, X, Y + 10));
  assert.equal(paste(target, at(g, X + 10, Y + 20)), 1);
  assert.equal(at(g, X + 10, Y + 20).link, at(g, X + 20, Y + 10).id);
  assert.equal(paste(target, at(g, X + 20, Y + 10)), 0, 'a launcher does not throw to itself');
  assert.equal(paste(target, at(g, X + 150, Y + 10)), 0, 'out of range');
});
