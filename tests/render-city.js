// A dense, realistic factory in a real sandbox game, for looking at the renderer. Built only through game.apply.
import { Game } from '../src/sim/game.js';
import { BUILDINGS, RECIPES, B, I, F, ORES } from '../src/data.js';

export function city({ seed = 7, reach = 1 } = {}) {
  const g = new Game({ seed, mode: 'sandbox' }), ops = [], cx = g.core.x + 2, cy = g.core.y + 2;
  const put = (key, x, y, rot = 0, cfg) => { if (B[key] !== undefined) ops.push({ op: 'place', type: B[key], x, y, rot, cfg }); };
  const run = (key, x, y, rot, n) => { const dx = [1, 0, -1, 0][rot], dy = [0, 1, 0, -1][rot]; for (let i = 0; i < n; i++) put(key, x + dx * i, y + dy * i, rot); };
  const flush = () => { g.apply(ops.splice(0)); };
  // Two rows of machines along a feed line with splitters; products leave on belts above and below.
  const block = (key, x, y, n, recipe, feed, belt = 'belt1') => {
    const s = BUILDINGS[B[key]].size, k = (s - 1) >> 1, p = s + 1, L = n * p, fy = y + 1 + s;
    put('container', x - 4, fy - 1); feed.forEach((it, i) => put('unloader', x - 2, fy - (i & 1), 0, { filter: I[it] }));
    if (feed.length > 1) put(belt, x - 1, fy - 1, 1); run(belt, x - 1, fy, 0, 1);
    for (let i = 0; i < L; i++) { const m = i % p, j = x + i; put(m === k ? 'splitter' : belt, j, fy, 0); put(belt, j, y, 0); put(belt, j, y + 2 * s + 2, 0); }
    for (let i = 0; i < n; i++) { put(key, x + i * p, y + 1, 3, recipe ? { recipe } : undefined); put(key, x + i * p, fy + 1, 1, recipe ? { recipe } : undefined); if (i % 2 === 0) { put('pylon', x + i * p + s, y + 1); put('pylon', x + i * p + s, fy + 1); } }
    run(belt, x + L, y, 1, s + 1); run(belt, x + L, y + 2 * s + 2, 3, s + 1); put(belt, x + L, fy, 0); put('container', x + L + 1, fy - 1);
    return 2 * s + 3;
  };
  const rows = [
    ['smelter1', 9, 'iron_plate', ['iron_ore'], 'belt1'], ['smelter2', 9, 'copper_plate', ['copper_ore'], 'belt2'], ['assembler1', 7, 'gear', ['iron_plate'], 'belt1'], ['assembler2', 7, 'circuit', ['iron_plate', 'wire'], 'belt2'],
    ['assembler3', 7, 'motor', ['gear', 'wire', 'steel'], 'belt3'], ['chem1', 7, 'battery', ['iron_plate', 'copper_plate'], 'belt2'], ['chem2', 7, 'processor', ['circuit', 'plastic'], 'belt3'], ['burner', 9, null, ['coal'], 'belt1'], ['smelter2', 9, 'steel', ['iron_plate', 'coal'], 'belt2'], ['assembler1', 7, 'kit_basic', ['gear', 'copper_plate'], 'belt1'],
  ];
  let q = 0;
  for (const side of [0, 1, 2, 3].slice(0, reach > 1 ? 4 : 2)) for (let col = 0; col < reach; col++) {
    const bx = side & 1 ? cx - 46 - col * 44 : cx + 14 + col * 44; let y = side & 2 ? cy + 6 : cy - 62 + (side & 1) * 3;
    for (let r = 0; r < 6; r++) { const [k, n, rec, feed, belt] = rows[q++ % rows.length]; y += block(k, bx, y, n, rec, feed, belt) + 1; }
    flush();
  }
  // around the Core: trunk belts from all sides, launch site, power park, chemistry with pipes
  for (let i = -2; i <= 2; i++) { run(i & 1 ? 'belt2' : 'belt3', cx + 12, cy + i, 2, 10); run(i & 1 ? 'belt1' : 'belt2', cx - 12, cy + i, 0, 10); run('belt2', cx + i, cy - 12, 1, 10); }
  for (const i of [-2, 0, 2]) { put('unloader', cx + i, cy + 3, 1, { filter: [I.kit_basic, I.kit_logistic, I.kit_chemical][(i + 2) >> 1] }); run('belt1', cx + i, cy + 4, 1, 8); }
  put('silo', cx - 9, cy - 11, 0, { recipe: 'launch' }); put('launcher', cx + 5, cy - 9); put('launcher', cx + 50, cy + 12, 0); put('tank', cx + 8, cy + 6); put('refinery', cx + 4, cy + 13, 0, { recipe: 'naphtha' }); run('pipe', cx + 8, cy + 14, 0, 4); run('pipe', cx + 9, cy + 9, 1, 5); put('turbine', cx + 12, cy + 13); put('turbine', cx + 12, cy + 17); run('pipe', cx + 11, cy + 15, 1, 4);
  put('reactor', cx - 10, cy + 5, 0); for (let i = 0; i < 6; i++) put('solar', cx - 12 + (i % 3) * 3, cy + 11 + ((i / 3) | 0) * 3); for (const [x, y] of [[8, -4], [-10, 3], [3, -5], [4, 11], [-4, 8]]) put('substation', cx + x, cy + y); if (B.booster !== undefined) { put('booster', cx - 6, cy + 11); put('booster', cx + 40, cy - 60); put('booster', cx + 1, cy - 16); };
  flush();
  // drills on every patch in reach
  const R = 60 * Math.max(1, reach);
  for (let y = cy - R; y < cy + R; y += 8) { for (let x = cx - R; x < cx + R; x += 3) { const o = g.ore[(y + 1) * g.W + x + 1]; if (!o || ORES[o].fluid) continue; const d = ['drill2', 'drill3', 'drill2'][o % 3]; put(d, x, y, 1); put(d, x, y + 4, 3); for (let i = 0; i < 3; i++) put('belt1', x + i, y + 3, 0); if ((x / 3 | 0) % 3 === 0) { put('pylon', x + 1, y + 7); } } }
  flush();
  const L = g.ents.filter((e) => e && BUILDINGS[e.type].kind === 'launcher'); if (L.length > 1) g.apply([{ op: 'config', x: L[0].x, y: L[0].y, cfg: { linkDx: L[1].x - L[0].x, linkDy: L[1].y - L[0].y } }]);
  g.feed = () => { // keep everything supplied, and sinks empty
    for (const e of g.ents) { if (!e) continue; const b = BUILDINGS[e.type], rt = g.rt[e.id];
      if (b.kind === 'container' && e.inv) { if (rt.count > 600) { e.inv.fill(0); rt.count = 0; } }
      if (b.kind === 'machine' && e.recipe >= 0) { const r = RECIPES[e.recipe]; for (const k in r.fin) e.fluidIn[F[k]] = r.fin[k] * 3; for (const k in r.in) e.inv[I[k]] = Math.max(e.inv[I[k]], r.in[k] * (r.cat === 'launch' ? 1 : 3)); }
      if (b.kind === 'generator') { if (b.burns) e.inv[I.coal] = 5; for (const k in b.burnsFluid || {}) e.fluidIn[F[k]] = 1e4; }
    }
    for (const e of g.ents) if (e && BUILDINGS[e.type].kind === 'unloader') for (const s of g.rt[e.id].src) if (s !== g.core && s.inv[e.filter] < 100) { s.inv[e.filter] = 100; g.rt[s.id].count = s.inv.reduce((a, v) => a + v, 0); }
    if (L[0] && L[0].inv) { L[0].inv[I.titanium_ore] = 60; g.rt[L[0].id].count = 60; }
    for (const n of g.nets.values()) { n.fluid = F.naphtha; n.amount = n.volume * 0.7; }
  };
  const up = g.pow.update.bind(g.pow); g.pow.update = () => { up(); for (const n of g.powerNets.values()) n.sat = 1; for (const e of g.ents) if (e && g.rt[e.id].pw) g.rt[e.id].pw.sat = 1; }; // power is not what we are testing
  g.city = { cx, cy }; g.feed(); return g;
}
