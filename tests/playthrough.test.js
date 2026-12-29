// Plays the opening of a real game on a generated map using only game.apply and research,
// then checks a fluid and chemistry chain in sandbox mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { B, I, T, TPS, ORES, GOALS } from '../src/data.js';

const run = (g, seconds) => { for (let i = 0; i < seconds * TPS; i++) g.tick(); };
const oreId = (key) => ORES.findIndex((o) => o && o.item === key);

// Drill on `ore`, smelter in front of it, belt to the Core. Returns true if it could be built.
function mine(g, ore, smelt) {
  const cx = g.core.x + 2, cy = g.core.y + 2, id = oreId(ore);
  const spots = [];
  for (let y = cy - 40; y < cy + 40; y++) for (let x = cx - 40; x < cx + 40; x++) {
    if ([[0, 0], [1, 0], [0, 1], [1, 1]].every(([a, b]) => g.ore[(y + b) * g.W + x + a] === id)) spots.push({ x, y, d: Math.hypot(x - cx, y - cy) });
  }
  spots.sort((a, b) => a.d - b.d);
  const S = smelt ? 2 : 0;
  for (const p of spots) for (let col = 0; col < 5; col++) {
    const rot = p.x > cx ? 2 : 0;                      // face the Core
    const step = rot === 2 ? -1 : 1;
    const ops = [{ op: 'place', type: B.drill1, x: p.x, y: p.y, rot }];
    if (smelt) ops.push({ op: 'place', type: B.smelter1, x: p.x + 2 * step, y: p.y, rot });
    let x = rot === 2 ? p.x - 1 - S : p.x + 2 + S;
    const y = rot === 2 ? p.y + 1 : p.y;
    const inRows = y >= g.core.y && y < g.core.y + 5;
    const tx = inRows ? (rot === 2 ? g.core.x + 5 : g.core.x - 1) : g.core.x + col;
    if ((tx - x) * step < 0) continue;
    for (; x !== tx; x += step) ops.push({ op: 'place', type: B.belt1, x, y, rot });
    if (inRows) ops.push({ op: 'place', type: B.belt1, x, y, rot });
    else {
      const vr = y < cy ? 1 : 3, end = y < cy ? g.core.y - 1 : g.core.y + 5, vs = y < cy ? 1 : -1;
      for (let yy = y; ; yy += vs) { ops.push({ op: 'place', type: B.belt1, x: tx, y: yy, rot: vr }); if (yy === end) break; }
    }
    // Join a belt that already runs the same way instead of replacing it.
    const same = (o) => { const e = g.ents[g.grid[o.y * g.W + o.x]]; return e && e.type === o.type && o.type === B.belt1 && e.rot === o.rot; };
    for (let i = ops.length - 1; i >= 0; i--) if (same(ops[i])) ops.splice(i, 1);
    if (!ops.every((o) => { const c = g.canPlace(o.type, o.x, o.y, o.rot); return (c.ok || c.reason === 'cost') && !(c.replaces || []).length; })) continue;
    const res = g.apply(ops, { ghosts: true });
    if (!res.failed || !(res.failed.length ?? res.failed)) return true;
    g.apply(res.inverse);
  }
  return false;
}

test('the opening can be played on several maps without getting stuck', () => {
  for (const seed of [1, 7, 42, 2027]) {
    const g = new Game({ seed, mode: 'normal' });
    assert.ok(mine(g, 'iron_ore', true), `iron, seed ${seed}`);
    run(g, 240);
    assert.ok(mine(g, 'stone', false), `stone, seed ${seed}`);
    run(g, 120);
    assert.ok(mine(g, 'copper_ore', true), `copper, seed ${seed}`);
    assert.ok(mine(g, 'stone', true), `brick, seed ${seed}`);
    run(g, 240);
    assert.equal(g.ghosts.size, 0, `everything queued got built, seed ${seed}`);
    g.queueTech(T.power); g.queueTech(T.assembly);
    run(g, 300);
    assert.ok(g.techLevel[T.assembly] > 0, `assembly researched, seed ${seed}`);
    assert.ok(g.goal >= 6, `reached goal ${g.goal} of ${GOALS.length}, seed ${seed}`);
  }
});

test('sandbox: oil becomes plastic with power, pipes and coal', () => {
  const g = new Game({ seed: 5, mode: 'sandbox' });
  // naphtha is made straight from a refinery fed by a well on the nearest full seep
  const crude = ORES.findIndex((o) => o && o.fluid === 'crude');
  let w = null, best = 1e9;
  for (let y = 60; y < g.H - 60; y++) for (let x = 60; x < g.W - 60; x++) {
    let n = 0; for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) n += g.ore[(y + b) * g.W + x + a] === crude;
    if (n < 5) continue;
    const ok = [0, 1, 2, 3].every((k) => g.canPlace(B.pipe, x + 3 + k, y + 1, 0).ok) && g.canPlace(B.refinery, x + 5, y, 0).ok
      && g.canPlace(B.chem1, x + 11, y, 0).ok && g.canPlace(B.solar, x + 3, y - 6, 0).ok && g.canPlace(B.container, x + 15, y, 0).ok && g.canPlace(B.substation, x + 9, y - 3, 0).ok;
    const d = Math.hypot(x - 256, y - 256);
    if (ok && d < best) { best = d; w = { x, y }; }
  }
  assert.ok(w, 'found an oil seep with room');
  const { x, y } = w;
  const P = (key, px, py, cfg) => ({ op: 'place', type: B[key], x: px, y: py, rot: 0, cfg });
  const res = g.apply([
    P('well', x, y), P('pipe', x + 3, y + 1), P('pipe', x + 4, y + 1), P('refinery', x + 5, y, { recipe: 'naphtha' }),
    P('pipe', x + 9, y + 1), P('pipe', x + 10, y + 1), P('chem1', x + 11, y, { recipe: 'plastic' }),
    P('substation', x + 9, y - 3), ...[0, 3, 6].flatMap((k) => [P('solar', x + k, y - 6), P('solar', x + k, y - 9)]),
    P('container', x + 14, y + 1),
  ]);
  assert.ok(!(res.failed.length ?? res.failed), 'all placed: ' + JSON.stringify(res));
  const chem = g.ents.find((e) => e && e.type === B.chem1);
  for (let i = 0; i < 60; i++) { chem.inv[I.coal] = Math.max(chem.inv[I.coal], 2); run(g, 1); }
  assert.ok(g.stats.rate(I.plastic, 'made') > 5, `plastic per minute: ${g.stats.rate(I.plastic, 'made')}`);
});
