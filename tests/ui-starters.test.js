// Every built-in blueprint is placed on empty ground, fed, and has to reach the rate its note promises.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, BUILDINGS, I, R } from '../src/data.js';
import { DX, DY, outPort } from '../src/geom.js';
import * as BP from '../src/ui/blueprint.js';
import { STARTERS, missingFor } from '../src/ui/starters.js';
import { Game } from '../src/sim/game.js';
import { at, build, fill, flat, place, run, sandbox } from './sim-helpers.js';

const X = 300;
const Y = 300;

/** Places a blueprint with an endless container feeding each of its inputs, and power if it needs any. */
function setUp(bp) {
  const g = sandbox((w, paint) => paint(w.ore, X, Y - 12, 24, 3, 1));
  for (const k in g.bonus) if (k !== 'coreCap') g.bonus[k] = 0;
  g.machines.retune();
  const r = g.apply(BP.buildOrder(BP.toItems(bp, X, Y)).map((it) => ({ op: 'place', ...it })));
  assert.equal(r.failed, 0, `${bp.name} fits together: ${r.reason}`);
  for (const [n, input] of bp.inputs.entries()) {
    // Containers are two wide, so each input is led in over a belt of its own from further out.
    const reach = 1 + n * 3;
    for (let d = 1; d <= reach; d++)
      build(g, place('belt2', X + input.x - DX[input.r] * d, Y + input.y - DY[input.r] * d, input.r));
    const port = outPort(0, 0, 2, input.r); // where a container at 0, 0 puts its items
    const cx = X + input.x - DX[input.r] * reach - port.x;
    const cy = Y + input.y - DY[input.r] * reach - port.y;
    build(g, place('container', cx, cy, input.r));
    fill(g, cx, cy, { [input.item]: 1e6 });
  }
  return g;
}

for (const bp of STARTERS) {
  test(`${bp.name} works as its note says`, () => {
    const g = setUp(bp);
    const pylon = g.ents.find((e) => e && BUILDINGS[e.type].kind === 'pylon');
    if (bp.output) {
      const { x, y, r, item, rate } = bp.output;
      const main = I[item];
      assert.match(bp.note, new RegExp(` ${rate} .* a minute`));
      if (pylon)
        build(
          g,
          Array.from({ length: 24 }, (_, i) =>
            place('solar', pylon.x - 36 + 3 * (i % 12), pylon.y - 20 - 3 * (i > 11)),
          ),
          place('substation', pylon.x - 8, pylon.y - 14),
          place('substation', pylon.x - 25, pylon.y - 14),
          place('pylon', pylon.x - 1, pylon.y - 6),
          place('pylon', pylon.x - 4, pylon.y - 12),
        );
      run(g, 30 * 60);
      const nets = new Set(g.ents.filter((e) => e && BUILDINGS[e.type].power).map((e) => e.pnet));
      if (pylon) assert.ok(nets.size === 1 && !nets.has(0), 'one power network covers every machine');
      // Lead everything that comes out into a container and count it.
      const ex = X + x + DX[r];
      const ey = Y + y + DY[r];
      build(g, place('container', ex, ey, r));
      run(g, 30 * 90);
      const store = at(g, ex, ey);
      store.inv.fill(0); // it holds 800, so start the count from empty
      g.rt[store.id].count = 0;
      run(g, 30 * 60);
      const got = store.inv[main];
      assert.ok(Math.abs(got - rate) <= rate * 0.05, `${got} a minute, note says ${rate}`);
    } else {
      // A generator only burns what is asked of it, so ask for everything.
      build(
        g,
        Array.from({ length: 7 }, (_, i) => place('drill3', X + i * 3, Y - 12)),
        place('substation', X + 6, Y - 6),
      );
      run(g, 30 * 40);
      assert.equal(g.power.capacity, 2400);
      const burners = g.ents.filter((e) => e && e.type === B.burner);
      assert.ok(
        burners.every((e) => e.inv[I.coal] > 0),
        'coal reaches every generator',
      );
    }
  });
}

test('a new player is told what to research first', () => {
  const g = new Game({ seed: 1, world: flat() });
  assert.deepEqual(missingFor(g, STARTERS[0]), ['Tunnels and splitters']);
  assert.ok(
    missingFor(
      g,
      STARTERS.find((b) => b.name === 'Circuit block'),
    ).includes('Circuits'),
  );
  assert.deepEqual(missingFor(sandbox(), STARTERS[0]), []);
});

test('starters survive text codes and turning', () => {
  for (const bp of STARTERS) {
    const plain = BP.decode(BP.encode(bp));
    assert.deepEqual([plain.w, plain.h, plain.items.length], [bp.w, bp.h, bp.items.length]);
    assert.deepEqual([1, 2, 3, 4].reduce((b) => BP.rotate(b), bp).items, bp.items);
  }
  assert.ok(R.gear !== undefined);
});
