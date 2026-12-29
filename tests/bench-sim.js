// node tests/bench-sim.js [belts]   A big, realistic world: prints milliseconds per tick.
import { performance } from 'node:perf_hooks';
import { I } from '../src/data.js';
import { Game } from '../src/sim/game.js';
import { sandbox, place, line, build, run, fill, checkBelts } from './sim-helpers.js';

const ms = (f) => { const t = performance.now(); f(); return performance.now() - t; };
function world(blocks) {
  const g = sandbox((w, r) => r(w.ore, 0, 0, 512, 512, 1));
  // One block, 80x15 tiles: 6 drills and a container fill two trunk belts; smelters and assemblers hang off them.
  let made = 0;
  for (let y = 0; y + 15 <= 512 && made < blocks; y += 15) for (let x = 0; x + 80 <= 512 && made < blocks; x += 85) {
    if (y > 235 && y < 262 && x + 80 > 250 && x < 262) continue;
    made++;
    const ops = [place('container', x, y, 0), line(made % 2 ? 'belt1' : 'belt3', x + 2, y, 0, 76), line('belt1', x + 78, y, 1, 4), line('belt1', x + 78, y + 4, 2, 78), line('belt1', x, y + 4, 1, 4), line('belt2', x, y + 8, 0, 76)];
    if (made % 3) ops.push(place('splitter', x + 40, y + 8), place('container', x + 76, y + 8, 0));     // others end blocked
    for (let k = 0; k < 6; k++) ops.push(place('drill1', x + 4 + k * 4, y + 2, 1));
    for (let k = 0; k < 6; k++) ops.push(place('smelter1', x + 30 + k * 4, y + 2, 1));
    for (let k = 0; k < 6; k++) ops.push(place('assembler1', x + 4 + k * 5, y + 9, 3, { recipe: 'gear' }));
    ops.push(place('substation', x + 36, y + 10), place('solar', x + 40, y + 10));
    const r = g.apply(ops.flat()); if (r.failed) console.log('failed', x, y, r.failed, r.reason);
    fill(g, x, y, { iron_plate: 1e6, gear: 1e5 });
  }
  return g;
}
const stats = (g) => { let b = 0, m = 0, it = 0, mv = 0; for (const e of g.ents) if (e) { if (g.belts.kind[e.id]) { b++; it += g.beltN[e.id]; if (g.belts.changed[e.id] === g.tickCount) mv++; } else m++; } return { b, m, it, mv }; };
// The densest world the map can hold: one belt snaking everywhere, packed and all moving into a container.
function snake(rows) {
  const g = sandbox();
  const ops = [];
  for (let y = 0; y < rows; y++) if (y < 250 || y > 262) ops.push(line('belt2', y % 2 ? 511 : 0, y, y % 2 ? 2 : 0, 511), place('belt2', y % 2 ? 0 : 511, y, 1));
  ops.push(place('container', 0, rows, 0));
  const t = ms(() => build(g, ops.flat()));
  for (const e of g.ents) if (e && g.belts.kind[e.id]) for (let k = 0; k < 4; k++) g.belts.enter(e.id, 0, I.gear, 45 - 15 * k, 0);
  return { g, t };
}
function measure(name, g, warm = 300, n = 300) {
  run(g, warm);
  const times = [];
  for (let i = 0; i < n; i++) times.push(ms(() => g.tick()));
  times.sort((a, b) => a - b);
  const s = stats(g);
  checkBelts(g);
  console.log(`${name}: ${s.b} belts (${s.mv} moving) holding ${s.it} items, ${s.m} machines: mean ${(times.reduce((a, b) => a + b) / n).toFixed(2)} ms, 99% ${times[Math.floor(n * 0.99)].toFixed(2)} ms`);
  return g;
}
const g = measure('Factory', world(140), 1500);
console.log(`One belt placed, plus the next tick: ${ms(() => { g.apply([place('belt1', 84, 0, 1)]); g.tick(); }).toFixed(1)} ms`);
let o; console.log(`Save ${ms(() => { o = JSON.stringify(g.serialize()); }).toFixed(0)} ms, ${(o.length / 1e6).toFixed(2)} MB; load ${ms(() => Game.load(JSON.parse(o))).toFixed(0)} ms`);
const big = snake(212);
console.log(`Blueprint of 108,000 belts placed in ${big.t.toFixed(0)} ms`);
measure('Belts, all moving', big.g, 30);
console.log(`One belt placed, plus the next tick: ${ms(() => { big.g.apply([place('belt1', 100, 300, 1)]); big.g.tick(); }).toFixed(1)} ms`);
