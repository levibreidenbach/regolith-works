// Stand-in game objects for looking at the renderer without the simulation. Demo factory and a stress test.
import { BUILDINGS, B, I, R, F, ITEMS, WORLD } from '../src/data.js';
import { DX, DY } from '../src/geom.js';

class Mock {
  constructor() {
    const N = WORLD * WORLD; this.W = this.H = WORLD; this.terrain = new Uint8Array(N); this.ore = new Uint8Array(N); this.grid = new Int32Array(N); this.ents = [null];
    this.tickCount = 0; this.version = 1; this.dirtyChunks = new Set(); this.nets = new Map(); this.powerNets = new Map([[1, { made: 900, wanted: 900, capacity: 1200, sat: 1 }], [2, { made: 100, wanted: 400, capacity: 100, sat: 0.25 }]]); this.capsules = []; this.ghosts = new Map();
    const M = 32768; this.beltN = new Uint8Array(M); this.beltItem = new Uint8Array(M * 4); this.beltPos = new Float32Array(M * 4); this.beltMove = new Float32Array(M * 4); this.beltFrom = new Uint8Array(M * 4); this.belts = [];
  }
  put(key, x, y, rot = 0, o = {}) {
    const type = B[key], b = BUILDINGS[type], id = this.ents.length;
    const e = { id, type, x, y, size: b.size, rot, status: 0, recipe: -1, auto: false, filter: 0, progress: 0, active: 1, inv: null, out: null, fluidIn: null, net: 0, pnet: 1, link: 0, bend: 0, isExit: false, ...o };
    for (let j = 0; j < b.size; j++) for (let i = 0; i < b.size; i++) this.grid[(y + j) * WORLD + x + i] = id;
    this.ents.push(e); if (['belt', 'bridge', 'splitter', 'sorter', 'overflow'].includes(b.kind)) this.belts.push(e); this.version++; return e;
  }
  path(key, x, y, moves) { for (const m of moves) { const r = 'ESWN'.indexOf(m[0]); for (let n = +m.slice(1); n--;) { this.put(key, x, y, r); x += DX[r]; y += DY[r]; } } }
  at(x, y) { return this.ents[this.grid[y * WORLD + x]]; }
  bends() { for (const e of this.belts) { if (BUILDINGS[e.type].kind !== 'belt') continue; const f = (r) => { const q = this.at(e.x + DX[r], e.y + DY[r]); return !!q && q.rot === ((r + 2) & 3) && !['pipe', 'pylon', 'core'].includes(BUILDINGS[q.type].kind) && !(BUILDINGS[q.type].kind === 'bridge' && !q.isExit); }; const b = f((e.rot + 2) & 3), l = f((e.rot + 3) & 3), r = f((e.rot + 1) & 3); e.bend = b || l === r ? 0 : l ? 1 : 2; } }
  add(id, item, pos = 0, from = 0, move = 0) { const n = this.beltN[id]; if (n >= 4 || (n && this.beltPos[id * 4 + n - 1] < 0.25 + pos)) return false; const k = id * 4 + n; this.beltItem[k] = item; this.beltPos[k] = pos; this.beltFrom[k] = from; this.beltMove[k] = move; this.beltN[id]++; return true; }
  tick() { // small belt simulation, good enough to judge motion
    this.tickCount++; const done = this.moved ||= new Uint32Array(32768);
    for (const e of this.belts) {
      const id = e.id, v = BUILDINGS[e.type].speed / 30; let lim = 9;
      for (let k = 0; k < this.beltN[id]; k++) {
        const j = id * 4 + k; if (done[j] === this.tickCount) { lim = this.beltPos[j] - 0.25; continue; } const p = this.beltPos[j], q = Math.min(p + v, k ? lim : 9);
        if (k === 0 && q >= 1) {
          let t = e.link && !e.isExit ? this.ents[e.link] : this.at(e.x + DX[e.rot], e.y + DY[e.rot]); const b = t && BUILDINGS[t.type]; let ok = !t || b.kind === 'core' || b.kind === 'machine';
          if (t && !ok && this.belts.includes(t)) { const d = e.link ? 0 : (e.rot - t.rot + 4) & 3; if (d !== 2) { const n0 = this.beltN[t.id]; ok = this.add(t.id, this.beltItem[j], Math.min(q - 1, 0.2), d === 0 ? 0 : d === 1 ? 1 : 2, v); if (ok) done[t.id * 4 + n0] = this.tickCount; } }
          if (ok) { for (let i = j; i < id * 4 + 3; i++) for (const a of ['beltItem', 'beltPos', 'beltMove', 'beltFrom']) this[a][i] = this[a][i + 1]; for (let i = j; i < id * 4 + 3; i++) done[i] = done[i + 1]; this.beltN[id]--; k--; continue; }
          this.beltMove[j] = Math.max(0, 1 - p); this.beltPos[j] = 1; lim = 0.75; continue;
        }
        const s = Math.max(p, q); this.beltMove[j] = s - p; this.beltPos[j] = s; lim = s - 0.25;
      }
    }
    for (const s of this.sources || []) if (this.tickCount % s.every === 0) this.add(s.id, s.items[(this.tickCount / s.every) % s.items.length], 0, 0, 0);
    for (const c of this.capsules) c.t = (c.t + 0.006) % 1; for (const e of this.ents) if (e && e.type === B.silo) e.progress = (this.tickCount / 600 + 0.45) % 1;
  }
}
const land = (g) => { const t = (cx, cy, rx, ry, f) => { for (let y = 0; y < WORLD; y++) for (let x = 0; x < WORLD; x++) { const a = Math.atan2(y - cy, x - cx), d = Math.hypot((x - cx) / rx, (y - cy) / ry) + 0.12 * Math.sin(a * 3 + cx) + 0.07 * Math.sin(a * 7); if (d < 1) f(y * WORLD + x, d); } };
  t(238, 240, 9, 7, (i) => { g.terrain[i] = 1; }); t(300, 250, 6, 9, (i) => { g.terrain[i] = 2; }); t(270, 285, 7, 3, (i) => { g.terrain[i] = 2; });
  [[232, 262, 1], [246, 280, 2], [230, 277, 3], [262, 234, 4], [284, 233, 5], [289, 276, 6]].forEach(([x, y, o]) => t(x, y, 6, 5, (i) => { if (!g.terrain[i]) g.ore[i] = o; })); t(276, 266, 2.6, 2.4, (i) => { g.ore[i] = 7; });
  for (let k = 0; k < 60; k++) { const x = (k * 97) % 500, y = (k * 211) % 500; if (Math.hypot(x - 256, y - 256) > 60) t(x, y, 6 + k % 9, 5 + k % 7, (i) => { if (k % 5 === 0) g.terrain[i] = 1; else if (k % 5 === 1) g.terrain[i] = 2; else if (!g.terrain[i]) g.ore[i] = 1 + k % 7; }); } };

export function demo() {
  const g = new Mock(); land(g); const src = (x, y, items, every = 6) => { (g.sources ||= []).push({ id: g.grid[y * WORLD + x], items: items.map((k) => I[k]), every }); };
  g.core = g.put('core', 254, 254);
  g.put('drill1', 230, 260); g.put('drill2', 233, 260, 0); g.path('belt1', 236, 261, ['E6', 'S4', 'E5']); src(236, 261, ['iron_ore'], 9); g.put('smelter1', 247, 265, 0, { recipe: R.iron_plate }); g.put('smelter2', 247, 262, 0, { recipe: R.steel }); g.put('drill3', 229, 263, 0, { status: 3, active: 0 });
  g.path('belt2', 249, 262, ['E2', 'N6', 'E3']); src(249, 262, ['iron_plate', 'steel', 'copper_plate'], 4); g.path('belt1', 249, 265, ['E2', 'N2']); src(249, 265, ['iron_plate'], 9);
  g.path('belt3', 268, 256, ['W9']); src(268, 256, ['kit_basic', 'kit_logistic', 'kit_chemical', 'kit_advanced', 'orbital_data', 'circuit', 'coal', 'processor'], 3);
  g.put('splitter', 262, 262, 1); g.path('belt1', 262, 260, ['S2']); src(262, 260, ['gear', 'wire', 'plastic'], 5); g.path('belt1', 262, 263, ['S2']); g.path('belt1', 263, 262, ['E2']); g.path('belt1', 261, 262, ['W1']);
  g.put('sorter', 266, 260, 0, { filter: I.circuit }); g.path('belt1', 264, 260, ['E2']); g.path('belt1', 267, 260, ['E1']); g.put('overflow', 268, 260, 0);
  for (const [k, y] of [['bridge1', 267], ['bridge2', 268], ['bridge3', 269]]) { g.path('belt' + k.slice(-1), 252, y, ['E1']); src(252, y, ['battery', 'motor', 'glass'], 5); const a = g.put(k, 253, y, 0), b = g.put(k, 257, y, 0, { isExit: true }); a.link = b.id; b.link = a.id; g.path('belt' + k.slice(-1), 258, y, ['E2']); }
  g.put('assembler1', 262, 246, 0, { recipe: R.gear }); g.put('assembler2', 266, 246, 0, { recipe: R.circuit }); g.put('assembler3', 270, 246, 1, { recipe: R.motor }); g.put('assembler1', 274, 246, 0, { status: 4, active: 0 });
  g.put('container', 262, 250); g.put('unloader', 264, 250, 0, { filter: I.gear }); g.put('chem1', 248, 242, 1, { recipe: R.plastic }); g.put('chem2', 252, 242, 0, { recipe: R.battery }); g.put('refinery', 256, 241, 0, { recipe: R.naphtha }); g.put('tank', 262, 241, 0, { net: 1 });
  g.put('pump', 242, 243, 0, {}); g.put('well', 275, 265, 0); for (const x of [244, 245, 246, 247]) g.put('pipe', x, 243, 0, { net: 2 }); g.put('pipe', 246, 244, 0, { net: 2 }); g.put('pipe', 246, 245, 0, { net: 2 }); g.put('pipe', 247, 245, 0, { net: 3 }); g.put('pipe_bridge', 246, 246, 1, { net: 2 }); g.put('pipe_bridge', 246, 250, 3, { net: 2 });
  g.put('pipe', 260, 242, 0, { net: 1 }); g.put('pipe', 261, 242, 0, { net: 1 }); g.nets.set(1, { fluid: F.naphtha, amount: 6000, volume: 10000 }).set(2, { fluid: F.water, amount: 100, volume: 600 }).set(3, { fluid: F.crude, amount: 50, volume: 100 });
  g.put('silo', 270, 250, 0, { active: 1 }); g.put('launcher', 243, 253, 0, { inv: new Int32Array(ITEMS.length).fill(2) }); const b = g.put('launcher', 280, 243); g.ents[b.id - 1].link = b.id; g.capsules.push({ from: b.id - 1, to: b.id, item: I.titanium_ore, n: 60, t: 0.35 });
  g.put('burner', 277, 251); g.put('burner', 280, 251, 0, { status: 6, active: 0 }); g.put('solar', 277, 254); g.put('turbine', 281, 254); g.put('reactor', 277, 258); g.put('substation', 270, 257);
  for (const [x, y] of [[260, 250], [251, 249], [245, 258], [237, 259], [276, 250], [260, 260]]) g.put('pylon', x, y); g.put('pylon', 285, 262, 0, { pnet: 2 });
  g.ghosts.set(1, { type: B.assembler1, x: 262, y: 270, rot: 0 }); g.ghosts.set(2, { type: B.belt1, x: 265, y: 271, rot: 0 }); g.ghosts.set(3, { type: B.belt1, x: 266, y: 271, rot: 0 });
  g.bends(); return g;
}
export function stress() { // 20,480 belts and 3,072 machines
  const g = new Mock(); const K = ['assembler1', 'smelter2', 'chem1', 'drill2', 'assembler3', 'turbine'];
  for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const x = 96 + i * 20, y = 96 + j * 20; for (let r = 0; r < 4; r++) { g.path(['belt1', 'belt2', 'belt3'][r % 3], x, y + r * 5, ['E19', 'S1']); for (let m = 0; m < 3; m++) g.put(K[(r + m + i) % 6], x + 1 + m * 6, y + r * 5 + 1); }  }
  for (const e of g.belts) for (let k = 0; k < (e.id % 2 ? 2 : 1); k++) { const j = e.id * 4 + k; g.beltN[e.id]++; g.beltItem[j] = 1 + (e.id * 7 + k) % 31; g.beltPos[j] = 0.8 - k * 0.45; }
  g.bends(); return g;
}
