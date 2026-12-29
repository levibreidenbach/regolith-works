// Tools for a headless player: finding ore, routing belts and pipes, and block templates (mining fields, machine lanes,
// refinery rows). Everything is built through game.apply and paid for from Core stock, like a person would do it.
// REGOLITH_SRC points the bot at another copy of src/ (used to record saves with an older version).
const root = process.env.REGOLITH_SRC || new URL('../src/', import.meta.url).href;
const data = await import(root + 'data.js'), { Game } = await import(root + 'sim/game.js');
const { ITEMS, BUILDINGS, B, I, R, RECIPES, ORES, TERRAIN, TPS } = data;
export { data, Game };

const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
const oreOf = (key) => ORES.findIndex((o) => o && (o.item === key || o.fluid === key));

class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; let i = a.length; a.push([k, v]); while (i) { const p = (i - 1) >> 1; if (a[p][0] <= k) break; a[i] = a[p]; i = p; } a[i] = [k, v]; }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[c][0] >= last[0]) break; a[i] = a[c]; i = c; } a[i] = last; }
    return top;
  }
  get size() { return this.a.length; }
}

export class Bot {
  /** pace: seconds a person needs to lay out one block. verbose: print the diary as it happens. */
  constructor({ seed = 7, pace = 60, verbose = false, mode = 'normal' } = {}) {
    this.g = new Game({ seed, mode });
    this.pace = pace; this.verbose = verbose;
    this.diary = []; this.lanes = {}; this.sources = []; this.plan = [];
    const g = this.g;
    this.cx = g.core.x + 2; this.cy = g.core.y + 2;
    this.reserved = new Uint8Array(g.W * g.H);
    this.joinable = new Map();                 // tile -> trunk { load, cap }
    this.patches = this.findPatches();
    this.waited = {};
    this.banned = [];                          // places where a lane could not be connected
    this.docks = [g.core];                     // the Core and its annexes
    this.corners = this.planAnnexes(20);
    this.apron = new Uint8Array(g.W * g.H);    // approaches to the annexes: other traffic pays to cross them
    for (const [a, b] of this.corners) { this.reserve(a, b, a + 2, b + 2); for (let q = b - 4; q < b + 7; q++) for (let p = a - 4; p < a + 7; p++) this.apron[q * g.W + p] = 1; }
    this.keepout = new Map();                  // tiles beside a lane's pipes -> the fluid that must be able to get in
  }

  /** Places for annexes, best first. Each touches the Core or an earlier one, and is chosen for doors with open ground before them. */
  planAnnexes(count, depth = 8) {
    const g = this.g, docks = [this.g.core], out = [], taken = new Set(), rays = new Map(), key = (x, y) => y * g.W + x;
    const clear = (x, y) => this.dry(x, y) && !taken.has(key(x, y));
    const sides = (c) => { const l = []; for (let i = 0; i < c.size; i++) l.push([c.x + c.size, c.y + i, 1, 0], [c.x - 1, c.y + i, -1, 0], [c.x + i, c.y + c.size, 0, 1], [c.x + i, c.y - 1, 0, -1]); return l; };
    const open = ([x, y, u, v]) => { for (let n = 0; n < depth; n++) if (!clear(x + u * n, y + v * n)) return false; return true; };
    const add = (c) => {
      docks.push(c); for (let j = 0; j < c.size; j++) for (let i = 0; i < c.size; i++) taken.add(key(c.x + i, c.y + j));
      rays.clear();
      for (const d of docks) for (const s of sides(d)) if (open(s)) for (let n = 0; n < depth; n++) { const t = key(s[0] + s[2] * n, s[1] + s[3] * n); rays.set(t, (rays.get(t) || 0) + 1); }
    };
    docks.length = 0; add(g.core);
    while (out.length < count) {
      let best = null;
      for (const c of docks) for (let y = c.y - 3; y <= c.y + c.size; y++) for (let x = c.x - 3; x <= c.x + c.size; x++) {
        if ((x === c.x - 3 || x === c.x + c.size) === (y === c.y - 3 || y === c.y + c.size)) continue;
        let ok = true, lost = 0;
        for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3; i++) { const X = x + i, Y = y + j; if (!clear(X, Y) || g.ore[key(X, Y)]) { ok = false; break; } lost += rays.get(key(X, Y)) || 0; }
        if (!ok) continue;
        const gain = sides({ x, y, size: 3 }).filter(open).length;
        const score = gain - Math.min(lost, 9) * 0.5 - 0.2 * Math.hypot(x + 1 - this.cx, y + 1 - this.cy);
        if (!best || score > best.score) best = { x, y, score };
      }
      if (!best || best.score <= -4) break;
      add({ x: best.x, y: best.y, size: 3 }); out.push([best.x, best.y]);
    }
    return out;
  }

  // ------------------------------------------------------------------ time

  get now() { return this.g.tickCount / TPS; }
  clock(t = this.now) { return `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`; }
  note(kind, text) { this.diary.push({ t: this.now, kind, text }); if (this.verbose) console.log(`${this.clock()}  ${kind.padEnd(8)} ${text}`); }
  step() {
    const g = this.g;
    g.tick();
    for (const ev of g.events.splice(0)) this.heard(ev);
    if (g.tickCount % TPS === 0) this.everySecond();
  }
  heard(ev) {
    if (ev.t === 'research') this.note('tech', data.TECHS[ev.id].name);
    if (ev.t === 'goal') this.note('goal', data.GOALS[ev.id].text);
    if (ev.t === 'launch') this.note('launch', `rocket ${this.g.launches}`);
    if (ev.t === 'order') this.note('order', `${ITEMS[ev.item].name}: ${ev.stat} +${ev.amount}`);
    if (ev.t === 'mission') this.note('mission', ev.key);
    if (ev.t === 'win' || ev.t === 'finale') this.note(ev.t, '');
  }
  everySecond() {}
  wait(sec) { for (let i = Math.round(sec * TPS); i > 0; i--) this.step(); }
  until(cond, limit, what) {
    const end = this.now + limit;
    while (!cond()) { if (this.now > end) throw new Error(`${this.clock()} gave up waiting for ${what} after ${limit} s\n${this.report()}`); for (let i = 0; i < 15; i++) this.step(); }
  }

  // ------------------------------------------------------------------ building

  stock(k) { return this.g.stock[I[k]]; }
  costOf(ops) {
    const sum = {};
    for (const o of ops) if (o.op === 'place') {
      const old = this.g.ents[this.g.grid[o.y * this.g.W + o.x]];
      for (const [k, n] of Object.entries(BUILDINGS[o.type].cost)) sum[k] = (sum[k] || 0) + n;
      if (old) for (const [k, n] of Object.entries(BUILDINGS[old.type].cost)) sum[k] = (sum[k] || 0) - n;
    }
    return sum;
  }
  short(ops) { return Object.entries(this.costOf(ops)).filter(([k, n]) => this.stock(k) < n); }
  /** Wait until the Core can pay, then build. Fails loudly, because a block that half exists is a bug in the bot or the game. */
  buy(ops, what, limit = 3600) {
    const t = this.now;
    const missing = () => `${what}: ${this.short(ops).map(([k, n]) => `${k} ${Math.floor(this.stock(k))}/${n}`)}`;
    while (this.short(ops).length && this.now < t + 30) this.wait(0.5);
    // Then queue it, as a player would. The Core keeps back what a queued building needs, so machines fed from it cannot take everything.
    const queued = this.short(ops).length > 0;
    if (queued) this.lastShort = missing();
    const r = this.g.apply(ops, { ghosts: queued });
    if (queued && !r.failed) {
      this.until(() => !ops.some((o) => this.g.ghosts.has(o.y * this.g.W + o.x)), limit, missing());
      const lost = ops.find((o) => o.op === 'place' && this.at(o.x, o.y)?.type !== o.type);
      if (lost) { r.failed = 1; r.reason = `queued ${BUILDINGS[lost.type].key} at ${lost.x},${lost.y} was not built`; }
    }
    const lost = this.now - t;
    if (lost > 5) { this.waited[what] = (this.waited[what] || 0) + lost; if (lost > 60) this.note('waited', `${Math.round(lost)} s for ${this.lastShort || what}`); }
    if (r.failed) throw new Error(`${this.clock()} ${what}: ${r.failed} of ${ops.length} placements refused (${r.reason})`);
    return r;
  }
  op(key, x, y, rot = 0, cfg) { return { op: 'place', type: B[key], x, y, rot, cfg }; }
  at(x, y) { return this.g.ents[this.g.grid[y * this.g.W + x]]; }
  has(key) { return this.g.unlocked.has(B[key]); }
  best(...keys) { return keys.filter((k) => this.has(k)).pop(); }

  // ------------------------------------------------------------------ the map

  findPatches() {
    const g = this.g, seen = new Uint8Array(g.W * g.H), out = [];
    for (let s = 0; s < seen.length; s++) {
      if (!g.ore[s] || seen[s]) continue;
      const id = g.ore[s], tiles = [], stack = [s];
      seen[s] = 1;
      while (stack.length) {
        const i = stack.pop(), x = i % g.W, y = Math.floor(i / g.W);
        tiles.push(i);
        const reach = ORES[id].fluid ? 4 : 1;                      // seeps come in groups
        for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) {
          const j = (y + b) * g.W + x + a;
          if (x + a >= 0 && x + a < g.W && j >= 0 && j < seen.length && !seen[j] && g.ore[j] === id) { seen[j] = 1; stack.push(j); }
        }
      }
      if (tiles.length < 9) continue;
      const xs = tiles.map((i) => i % g.W), ys = tiles.map((i) => Math.floor(i / g.W));
      const x = xs.reduce((a, b) => a + b) / xs.length, y = ys.reduce((a, b) => a + b) / ys.length;
      out.push({ ore: id, tiles, x, y, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), d: Math.hypot(x - this.cx, y - this.cy) });
    }
    return out.sort((a, b) => a.d - b.d);
  }
  dry(x, y) { const g = this.g; return x > 1 && y > 1 && x < g.W - 2 && y < g.H - 2 && g.terrain[y * g.W + x] === TERRAIN.GROUND; }
  free(x, y) { const g = this.g, i = y * g.W + x; return this.dry(x, y) && !g.grid[i] && !this.reserved[i]; }
  reserve(x0, y0, x1, y1, v = 1) { for (let y = y0; y <= y1; y++) this.reserved.fill(v, y * this.g.W + x0, y * this.g.W + x1 + 1); }
  ring(x, y) { return Math.max(Math.abs(x - this.cx), Math.abs(y - this.cy)); }    // 3 = touching the Core

  /** Nearest free w x h rectangle (plus a margin) to a point, that also keeps clear of ore and of the Core's doorstep. */
  sites(w, h, near, n = 12, margin = 1, avoid = null) {
    const g = this.g, bad = (x, y) => !this.free(x, y) || g.ore[y * g.W + x] || this.ring(x, y) < 8 || this.apron[y * g.W + x] ? 1 : 0;
    if (!this.sat || this.satV !== g.version) {
      this.sat = new Int32Array((g.W + 1) * (g.H + 1)); this.satV = g.version;
      for (let y = 0; y < g.H; y++) for (let x = 0, row = 0; x < g.W; x++) { row += bad(x, y); this.sat[(y + 1) * (g.W + 1) + x + 1] = this.sat[y * (g.W + 1) + x + 1] + row; }
    }
    const S = (x, y) => this.sat[y * (g.W + 1) + x], found = [];
    for (let y = 2; y + h + 2 * margin < g.H; y++) for (let x = 2; x + w + 2 * margin < g.W; x++) {
      const X = x + w + 2 * margin, Y = y + h + 2 * margin;
      if (S(X, Y) - S(x, Y) - S(X, y) + S(x, y) === 0) found.push([Math.hypot(x + margin + w / 2 - near.x, y + margin + h / 2 - near.y), x + margin, y + margin]);
    }
    found.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const f of found) { if (avoid && avoid(f[1] + w / 2, f[2] + h / 2)) continue; if (out.every((o) => Math.abs(o.x - f[1]) + Math.abs(o.y - f[2]) > 4)) out.push({ x: f[1], y: f[2] }); if (out.length >= n) break; }
    return out;
  }

  // ------------------------------------------------------------------ routes

  /**
   * Cheapest belt or pipe path. `from`: [{x, y, dir}] first tiles, with the direction things enter them by.
   * `goal(x, y, d)`: is stepping from this tile in direction d onto (x, y) an arrival? Returns a list of placements.
   */
  route(from, goal, options = {}) {
    // The search looks at tiles, not whole paths, so a path may cross itself. Then keep off that tile and try again.
    const avoid = new Set(), block = options.block;
    for (let n = 0; n < 8; n++) {
      const path = this.search(from, goal, { ...options, block: (x, y) => avoid.has(y * this.g.W + x) || (block ? block(x, y) : false) });
      if (!path) return null;
      const seen = new Set();
      let twice = false;
      for (const o of path) { const k = o.y * this.g.W + o.x; if (seen.has(k)) { avoid.add(k); twice = true; } seen.add(k); }
      if (!twice) return path;
    }
    return null;
  }
  search(from, goal, { pipe = false, belt = 'belt1', near = null, block = null } = {}) {
    const carrying = this.carrying, g = this.g, W = g.W, cost = new Map(), prev = new Map(), heap = new Heap();
    const tunnel = pipe ? 'pipe_bridge' : belt === 'belt1' ? 'bridge1' : belt === 'belt2' ? 'bridge2' : 'bridge3';
    const range = this.has(tunnel) ? BUILDINGS[B[tunnel]].range : 0;
    const open = (x, y) => this.free(x, y) && !(block && block(x, y)) && !(pipe && (this.nearPipe(x, y) || !this.mayEnter(x, y, carrying)));
    const h = near ? (x, y) => Math.max(0, Math.abs(x - near.x) + Math.abs(y - near.y) - 3) : () => 0;
    const key = (x, y, d, exit) => (y * W + x) * 8 + d + (exit ? 4 : 0);
    const add = (k, c, x, y, from) => { if (c < (cost.get(k) ?? 1e9)) { cost.set(k, c); prev.set(k, from); heap.push(c + h(x, y), k); } };
    for (const s of from) if (open(s.x, s.y)) add(key(s.x, s.y, s.dir, false), 0, s.x, s.y, -1);
    for (let n = 0; heap.size && n < 400000; n++) {
      const [f, k] = heap.pop(), i = k >> 3, x = i % W, y = (i / W) | 0, dir = k & 3, exit = (k & 4) > 0, c = cost.get(k);
      if (f > c + h(x, y) + 1e-9) continue;
      for (let d = 0; d < 4; d++) {
        if (d === ((dir + 2) & 3) || (exit && d !== dir)) continue;
        const nx = x + DX[d], ny = y + DY[d];
        if (goal(nx, ny, d, x, y)) return this.trace(prev, k, d, pipe ? 'pipe' : belt, tunnel);
        const price = (tx, ty) => 1 + (g.ore[ty * W + tx] ? 3 : 0) + (this.ring(tx, ty) < 6 ? 10 : 0) + (this.apron[ty * W + tx] ? 12 : 0) + (!pipe && this.keepout.has(ty * W + tx) ? 4 : 0) + (d === dir ? 0 : 0.3);
        if (open(nx, ny)) add(key(nx, ny, d, false), c + price(nx, ny), nx, ny, k);
        if (exit || !range || (pipe && d !== dir)) continue;       // a pipe tunnel only opens straight behind it
        for (let j = 1; j <= range; j++) {
          const tx = x + DX[d] * j, ty = y + DY[d] * j;
          if (j > 1 && open(tx, ty)) add(key(tx, ty, d, true), c + price(tx, ty) + j + 4, tx, ty, k);
          const o = tx > 0 && ty > 0 && tx < W && ty < g.H ? this.at(tx, ty) : null;
          if (o && BUILDINGS[o.type].kind === (pipe ? 'pipebridge' : 'bridge') && (pipe ? o.rot % 2 === d % 2 : o.rot === d)) break;    // would pair up with it
        }
      }
    }
    return null;
  }
  trace(prev, k, last, kind, tunnel) {
    const W = this.g.W, tiles = [];
    for (; k !== -1; k = prev.get(k)) { const i = k >> 3; tiles.push({ x: i % W, y: (i / W) | 0, dir: k & 3, exit: (k & 4) > 0 }); }
    tiles.reverse();
    return tiles.map((t, i) => {
      const next = tiles[i + 1], d = next ? next.dir : last;
      if (kind === 'pipe') return next?.exit ? this.op(tunnel, t.x, t.y, d) : t.exit ? this.op(tunnel, t.x, t.y, (t.dir + 2) & 3) : this.op('pipe', t.x, t.y, 0);
      return next?.exit ? this.op(tunnel, t.x, t.y, d, { exit: false }) : t.exit ? this.op(tunnel, t.x, t.y, t.dir, { exit: true }) : this.op(kind, t.x, t.y, d);
    });
  }
  nearPipe(x, y) {
    for (let d = 0; d < 4; d++) { const e = this.at(x + DX[d], y + DY[d]); if (e && (BUILDINGS[e.type].kind === 'pipe' || BUILDINGS[e.type].kind === 'pipebridge') && !this.ownPipe?.has(e.net)) return true; }
    return false;
  }
  mayEnter(x, y, fluid) {
    const k = this.keepout.get(y * this.g.W + x);
    return !k || k.has(fluid);
  }
  intoCore(nx, ny) { const e = this.at(nx, ny); return !!e && this.docks.includes(e); }
  /** Belt from a block to the Core, or into a trunk already going there that has room for `load` items a second. */
  toCore(x, y, dir, load, belt = 'belt1') {
    const g = this.g;
    const path = this.route([{ x, y, dir }], (nx, ny, d) => {
      if (this.intoCore(nx, ny)) return true;
      const t = this.joinable.get(ny * g.W + nx), e = t && this.at(nx, ny);
      return !!e && t.load + load <= t.cap && BUILDINGS[e.type].kind === 'belt' && e.rot !== ((d + 2) & 3);
    }, { belt, near: { x: this.cx, y: this.cy } });
    if (!path) return null;
    const end = path[path.length - 1], nx = end.x + DX[end.rot], ny = end.y + DY[end.rot];
    let trunk = this.joinable.get(ny * g.W + nx);
    if (!trunk) trunk = { load: 0, cap: 0, tiles: [], own: BUILDINGS[B[belt]].speed * 4 };
    return { path, commit: (solo) => {
      if (solo) return;                                   // nobody else may join, so it can be led elsewhere later
      trunk.load += load; if (!trunk.cap) trunk.cap = trunk.own;
      for (const o of path) { if (BUILDINGS[o.type].kind === 'belt') this.joinable.set(o.y * g.W + o.x, trunk); trunk.tiles.push([o.x, o.y]); }
    } };
  }
  /** Where one more annex, touching the ones there are, opens up the most room. */
  annexSpot() {
    const g = this.g, open = (x, y) => this.free(x, y);
    let best = null;
    for (const c of this.docks) for (let y = c.y - 3; y <= c.y + c.size; y++) for (let x = c.x - 3; x <= c.x + c.size; x++) {
      const beside = (x === c.x - 3 || x === c.x + c.size) !== (y === c.y - 3 || y === c.y + c.size);
      if (!beside) continue;
      let ok = true, doors = 0;
      for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3; i++) if (!open(x + i, y + j)) { ok = false; break; }
      if (!ok) continue;
      for (let i = 0; i < 3; i++) for (const [a, b, u, v] of [[x + 3, y + i, 1, 0], [x - 1, y + i, -1, 0], [x + i, y + 3, 0, 1], [x + i, y - 1, 0, -1]]) for (let n = 0; n < 4 && open(a + u * n, b + v * n); n++) doors += n === 3 ? 4 : 0.25;
      if (!best || doors > best.doors) best = { x, y, doors };
    }
    return best && best.doors > 12 ? [best.x, best.y] : null;
  }
  annex() {
    const [x, y] = this.corners.shift() || this.annexSpot();
    this.reserve(x, y, x + 2, y + 2, 0);
    this.buy([this.op('annex', x, y)], 'annex');
    this.docks.push(this.at(x, y));
    this.note('annex', `${this.doors().length} doors free`);
  }
  trunks() { return [...new Set(this.joinable.values())]; }
  /** Rebuild every trunk into the Core with faster belts, which makes room for more to join them. */
  upgradeTrunks(belt, tunnel, only = () => true) {
    const cap = BUILDINGS[B[belt]].speed * 4;
    let n = 0;
    for (const t of this.trunks()) if (t.cap < cap && only(t)) { n += this.upgradeBelts(t.tiles, belt, tunnel); t.cap = cap; this.wait(this.pace / 4); }
    this.note('upgrade', `trunks: ${n} tiles to ${belt}`);
  }
  doors() {
    const out = [];
    for (const c of this.docks) for (let i = 0; i < c.size; i++) out.push({ x: c.x + c.size, y: c.y + i, rot: 0 }, { x: c.x + i, y: c.y + c.size, rot: 1 }, { x: c.x - 1, y: c.y + i, rot: 2 }, { x: c.x + i, y: c.y - 1, rot: 3 });
    return out.filter((d) => this.free(d.x, d.y));
  }
  /** Unloader at the Core plus a belt to the head of a lane (or into a feeder already going there). */
  /** `prime`: join at the last tile before the machines, which gives this item half of the belt. */
  feed(item, lane, belt = 'belt1', prime = false) {
    const g = this.g, head = lane.head;
    const doors = this.doors().filter((d) => this.free(d.x + DX[d.rot], d.y + DY[d.rot]));
    // Starting from the lane would need a backwards search; instead every door is a possible first tile.
    const from = doors.map((d) => ({ x: d.x + DX[d.rot], y: d.y + DY[d.rot], dir: d.rot }));
    if (prime) for (let k = 1; k <= lane.half; k++) for (const b of [k, -k]) { const [px, py] = lane.fr.tile(-1, b); this.reserved[py * g.W + px] = 0; }
    const door = new Set(this.doors().map((d) => d.y * g.W + d.x));
    let path = null;
    // First without using up other doors, then over them if there is no other way.
    for (const strict of [true, false]) { if (path) break; path = this.route(from, (nx, ny, d) => {
      const e = (prime ? nx === lane.prime.x && ny === lane.prime.y : lane.feeders.has(ny * g.W + nx)) && this.at(nx, ny);
      return !!e && BUILDINGS[e.type].kind === 'belt' && e.rot !== ((d + 2) & 3);
    }, { belt, near: prime ? lane.prime : head, block: (x, y) => strict && door.has(y * g.W + x) });
      if (path && doors.every((q) => q.x + DX[q.rot] !== path[0].x || q.y + DY[q.rot] !== path[0].y || path.some((o) => o.x === q.x && o.y === q.y))) path = null; }
    if (!path && prime) return this.feed(item, lane, belt);
    if (!path && this.has('annex') && (this.corners.length || this.annexSpot())) { this.annex(); return this.feed(item, lane, belt); }
    if (!path) throw new Error(`${this.clock()} no way from the Core to lane ${lane.name} for ${item} (${doors.map((q) => q.x + ',' + q.y + 'r' + q.rot).join(' ')}) head ${head.x},${head.y}`);
    const first = path[0], d = doors.find((q) => q.x + DX[q.rot] === first.x && q.y + DY[q.rot] === first.y && !path.some((o) => o.x === q.x && o.y === q.y));
    this.buy([this.op('unloader', d.x, d.y, d.rot, { filter: I[item] }), ...path], `${item} feed`);
    for (const o of path) if (BUILDINGS[o.type].kind === 'belt') lane.feeders.add(o.y * g.W + o.x);
    lane.parts.push([d.x, d.y], ...path.map((o) => [o.x, o.y]));
    lane.taps[item] = [d.x, d.y];
  }

  // ------------------------------------------------------------------ local frames: a runs along the flow, b to its right

  frame(ox, oy, dir) {
    const r = (dir + 1) & 3;
    const tile = (a, b) => [ox + a * DX[dir] + b * DX[r], oy + a * DY[dir] + b * DY[r]];
    const box = (a, b, s) => { const [x0, y0] = tile(a, b), [x1, y1] = tile(a + s - 1, b + s - 1); return [Math.min(x0, x1), Math.min(y0, y1)]; };
    return { dir, tile, box, turn: (t) => (dir + t) & 3,                               // turn 0 along, 1 right, 2 back, 3 left
      put: (key, a, b, t, cfg) => this.op(key, ...box(a, b, BUILDINGS[B[key]].size), (dir + t) & 3, cfg) };
  }

  // ------------------------------------------------------------------ mining fields

  /**
   * Drills on both sides of a belt, each pushing straight into its own smelter if `smelter` is given.
   * Picks the best spot on the nearest patches. `to`: 'core' or a lane to feed. Returns items per second.
   */
  field(ore, { units = 8, drill = this.best('drill1', 'drill2', ...(this.stock('glass') >= units * 20 && this.stock('processor') >= units * 5 ? ['drill3'] : [])), smelter = null, to = 'core', belt = 'belt1', maxD = 200, patch = null, min = 2 } = {}) {
    const g = this.g, id = oreOf(ore), s = BUILDINGS[B[drill]].size, off = smelter ? 2 : 0, row = Math.max(s, 2), power = !!BUILDINGS[B[drill]].power;
    const every = power || BUILDINGS[B[smelter]]?.power ? 2 : 99;
    const spots = [];
    for (const p of patch ? [patch] : this.patches.filter((q) => q.ore === id && q.d < maxD)) {
      for (let dir = 0; dir < 4; dir++) {
        const vert = dir % 2 === 1, lo = vert ? p.x0 : p.y0, hi = vert ? p.x1 : p.y1, len = (vert ? p.y1 - p.y0 : p.x1 - p.x0) + 1;
        const start = dir === 0 ? p.x0 : dir === 1 ? p.y0 : dir === 2 ? p.x1 : p.y1;
        for (let c = lo - 2; c <= hi + 2; c++) for (let phase = 0; phase < row; phase++) {
          const fr = vert ? this.frame(c, start + (dir === 1 ? -phase : phase), dir) : this.frame(start + (dir === 0 ? -phase : phase), c, dir);
          const all = [];
          let a = 0;
          for (let r = 0; a < len + row; r++) {
            if (r && r % every === 0) a++;
            for (const side of [1, -1]) {
              const b = side > 0 ? 1 + off : -off - s, [x, y] = fr.box(a, b, s);
              let n = 0, ok = true;
              for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { if (g.ore[(y + j) * g.W + x + i] === id) n++; else if (g.ore[(y + j) * g.W + x + i]) ok = false; if (!this.free(x + i, y + j)) ok = false; }
              if (off) { const [sx, sy] = fr.box(a, side > 0 ? 1 : -2, 2); for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (!this.free(sx + i, sy + j)) ok = false; }
              if (ok && n >= s * s * 0.55) all.push({ a, side, n, r });
            }
            a += row;
          }
          if (all.length < min) continue;
          // Keep the units nearest the exit, up to the number wanted, on a clear stretch of belt.
          let use = all.sort((u, v) => v.n - u.n || v.a - u.a).slice(0, units);
          const a0 = Math.min(...use.map((u) => u.a)), a1 = Math.max(...use.map((u) => u.a)) + row;
          let clear = true;
          for (let k = a0; k <= a1; k++) if (!this.free(...fr.tile(k, 0))) clear = false;
          if (!clear) continue;
          const ores = use.reduce((n, u) => n + u.n, 0);
          spots.push({ fr, use, a0, a1, ores, p, score: ores * 1.0 - (p.d > 40 ? p.d * 0.15 : 0) - (a1 - a0) * 0.1 });
        }
      }
    }
    spots.sort((x, y) => y.score - x.score);
    for (const sp of spots.slice(0, 40)) {
      const { fr, use, a0, a1 } = sp, ops = [], poles = [], def = BUILDINGS[B[drill]];
      const rate = Math.min(BUILDINGS[B[belt]].speed * 4, sp.ores * def.rate * (1 + g.bonus.mining) / this.oreFor(ore, smelter, 1), this.smeltCap(ore, smelter, use.length));
      const [ex, ey] = fr.tile(a1, 0);
      const go = to === 'core' ? this.toCore(ex, ey, fr.dir, rate, belt) : this.toLane(ex, ey, fr.dir, to, belt);
      if (!go) continue;
      const taken = new Set(go.path.map((o) => o.y * g.W + o.x));
      for (let a = a0; a < a1; a++) { const [x, y] = fr.tile(a, 0); ops.push(this.op(belt, x, y, fr.dir)); if (taken.has(y * g.W + x)) ops.length = 0; }
      if (!ops.length) continue;
      let clash = false;
      for (const u of use) {
        const d = fr.put(drill, u.a, u.side > 0 ? 1 + off : -off - s, u.side > 0 ? 3 : 1);
        ops.push(d);
        for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) if (taken.has((d.y + j) * g.W + d.x + i)) clash = true;
        if (off) { const m = fr.put(smelter, u.a, u.side > 0 ? 1 : -2, u.side > 0 ? 3 : 1, { recipe: null }); ops.push(m); for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (taken.has((m.y + j) * g.W + m.x + i)) clash = true; }
      }
      if (every < 99) for (let r = every, a = every * row; a <= a1; r += every, a += every * row + 1) {
        if (a < a0 - 1) continue;
        const [x, y] = fr.tile(a, -1);
        if (a === a1 || !this.free(x, y) || taken.has(y * g.W + x)) continue;
        poles.push([x, y]); ops.push(this.op('pylon', x, y));
      }
      if (every < 99 && !poles.length) { const [x, y] = fr.tile(a0 - 1, 0); if (this.free(x, y)) { poles.push([x, y]); ops.push(this.op('pylon', x, y)); } }
      if (clash) continue;
      this.buy([...go.path, ...ops], `${ore} field`);
      go.commit();
      if (every < 99) try { this.powerAll(ops.map((o) => [o.x, o.y])); } catch (err) {
        if (!/cannot wire/.test(err.message)) throw err;
        this.note('field', `${ore}: no way to bring power, trying elsewhere`);
        this.g.apply([...go.path, ...ops].map((o) => ({ op: 'remove', x: o.x, y: o.y })));
        for (const o of go.path) { this.joinable.delete(o.y * g.W + o.x); if (to !== 'core') to.feeders.delete(o.y * g.W + o.x); }
        continue;
      }
      const rec = { ore, rate, units: use.length, tiles: ops.filter((o) => o.op === 'place').map((o) => [o.x, o.y]), path: go.path };
      this.sources.push(rec);
      this.note('field', `${ore}: ${use.length} x ${drill}${smelter ? ' + ' + smelter : ''}, ${rate.toFixed(1)}/s, ${Math.round(sp.p.d)} tiles out`);
      this.wait(this.pace);
      return rate;
    }
    this.note('field', `no room for ${ore} (${spots.length} spots)`);
    return 0;
  }
  oreFor(ore, smelter) { if (!smelter) return 1; const r = RECIPES.find((q) => q.cat === 'smelt' && q.in[ore]); return r.in[ore]; }
  smeltCap(ore, smelter, n) { if (!smelter) return 1e9; const r = RECIPES.find((q) => q.cat === 'smelt' && q.in[ore]); return n * BUILDINGS[B[smelter]].speed * (1 + this.g.bonus.smelting) / r.time; }
  toLane(x, y, dir, lane, belt) {
    const g = this.g;
    const path = this.route([{ x, y, dir }], (nx, ny, d) => {
      const e = lane.feeders.has(ny * g.W + nx) && this.at(nx, ny);
      return !!e && BUILDINGS[e.type].kind === 'belt' && e.rot !== ((d + 2) & 3);
    }, { belt, near: lane.head });
    return path && { path, commit: () => { for (const o of path) if (BUILDINGS[o.type].kind === 'belt') lane.feeders.add(o.y * g.W + o.x); } };
  }

  // ------------------------------------------------------------------ power

  /** Pylons from (x, y) to the nearest pylon of the main network. */
  wire([sx, sy]) {
    const g = this.g, main = this.mainNet;
    const start = this.at(sx, sy);
    if (!main) { this.mainNet = [sx, sy]; return; }
    const target = this.at(...main).pnet;
    if (start.pnet === target) return;
    const D = BUILDINGS[B.pylon].link, goals = g.ents.filter((e) => e && BUILDINGS[e.type].kind === 'pylon' && e.pnet === target);
    // Breadth-first over a coarse lattice of free tiles; if that finds no way, over every tile.
    for (const grid of [3, 1]) {
    const seen = new Map([[sy * g.W + sx, -1]]), list = [[sx, sy]];
    for (let n = 0; n < list.length; n++) {
      const [x, y] = list[n];
      if (goals.some((e) => BUILDINGS[e.type].link >= D && Math.hypot(e.x + e.size / 2 - x - 0.5, e.y + e.size / 2 - y - 0.5) <= D)) {
        const ops = [];
        for (let k = y * g.W + x; k !== sy * g.W + sx; k = seen.get(k)) ops.push(this.op('pylon', k % g.W, Math.floor(k / g.W)));
        if (ops.length) this.buy(ops, 'pylons');
        const same = this.at(sx, sy).pnet === this.at(...main).pnet;
        if (!same) throw new Error('pylons do not link up');
        return;
      }
      for (let ty = y - D; ty <= y + D; ty++) for (let tx = x - D; tx <= x + D; tx++) {
        if ((tx % grid || ty % grid) || Math.hypot(tx - x, ty - y) > D || seen.has(ty * g.W + tx) || !(grid === 1 ? this.dry(tx, ty) && !this.at(tx, ty) : this.free(tx, ty)) || (grid > 1 && (this.ring(tx, ty) < 6 || g.ore[ty * g.W + tx]))) continue;
        seen.set(ty * g.W + tx, y * g.W + x); list.push([tx, ty]);
      }
    }
    }
    throw new Error(`${this.clock()} cannot wire up ${sx},${sy}`);
  }
  /** Lanes of coal generators beside the coal line. Adds generators whenever the network runs short. */
  keepPower() {
    const g = this.g, L = this.lanes.power;
    if (!L || !L.todo.length || this.powering) return;
    const built = 300 * (12 * (this.powerLanes || 1) - L.todo.length) * (1 + g.bonus.power);
    if (built && g.power.wanted < Math.max(g.power.capacity, built) * 0.85 - 100) return;
    const next = L.todo.slice(0, 2);
    if (this.short(next).length) return;
    this.powering = true; L.todo.splice(0, 2); this.buy(next, 'burner'); this.powering = false;
  }

  // ------------------------------------------------------------------ machine lanes

  /**
   * A belt with splitters that feed machines on both sides; machines put their product back on the belt, and what is left
   * runs into the Core, so nothing can jam. `rows`: [{ size, left, right }] with { key, recipe } or null; { gap: true } rows
   * are added for pylons. Machines are bought later, one at a time, by fill().
   */
  lane(name, rows, { near, belt = 'belt1', load = null, out = 'core', extra = 0, needPower = true, gapEvery = 2, solo = false } = {}) {
    let len = 0;
    const plan = [];
    rows.forEach((r) => {
      if (needPower && plan.length % (gapEvery + 1) === 0) { plan.push({ gap: true, a: len }); len++; }
      plan.push({ ...r, a: len }); len += r.size;
    });
    if (needPower) { plan.push({ gap: true, a: len }); len++; }
    const half = Math.max(...rows.map((r) => r.size + (r.in || r.acid ? 1 : 0))) + extra;
    const options = [];
    for (const dir of [0, 1, 2, 3]) {
      const vert = dir % 2 === 1, w = vert ? 2 * half + 1 : len + 3, h = vert ? len + 3 : 2 * half + 1;
      for (const s of this.sites(w, h, near || { x: this.cx, y: this.cy }, 16, 1, (x, y) => this.banned.some((q) => q.name === name && Math.hypot(q.x - x, q.y - y) < 20))) options.push({ dir, s, w, h, d: Math.hypot(s.x + w / 2 - (near?.x ?? this.cx), s.y + h / 2 - (near?.y ?? this.cy)) });
    }
    options.sort((a, b) => a.d - b.d);
    for (const { dir, s, w, h } of options) {
      const [ox, oy] = dir === 0 ? [s.x + 2, s.y + half] : dir === 1 ? [s.x + half, s.y + 2] : dir === 2 ? [s.x + w - 3, s.y + half] : [s.x + half, s.y + h - 3];
      const fr = this.frame(ox, oy, dir);
      const lane = { name, fr, plan, len, half, feeders: new Set(), parts: [], taps: {}, todo: [], machines: [], pipes: {}, poles: [], box: [s.x, s.y, s.x + w - 1, s.y + h - 1], head: { x: fr.tile(-2, 0)[0], y: fr.tile(-2, 0)[1] }, prime: { x: fr.tile(-1, 0)[0], y: fr.tile(-1, 0)[1] } };
      this.reserve(...lane.box);
      const [ex, ey] = fr.tile(len, 0);
      this.reserved[ey * this.g.W + ex] = 0;
      const go = out === 'core' ? this.toCore(ex, ey, dir, load ?? BUILDINGS[B[belt]].speed * 4, belt) : this.toLane(ex, ey, dir, out, belt);
      if (!go) { this.reserve(...lane.box, 0); this.satV = -1; continue; }
      lane.site = { name, x: s.x + w / 2, y: s.y + h / 2 };
      const ops = [fr.put(belt, -2, 0, 0), fr.put(belt, -1, 0, 0)];
      for (const r of plan) for (let k = 0; k < (r.gap ? 1 : r.size); k++) {
        const both = !r.gap && k === 0;
        ops.push(fr.put(both ? 'splitter' : belt, r.a + k, 0, 0));
        if (r.gap && k === 0) { const p = fr.put('pylon', r.a, r.pole ?? -1, 0); ops.push(p); lane.poles.push([p.x, p.y]); }
      }
      const fluid = this.columns(fr, plan);
      ops.push(...fluid.ops); lane.segments = fluid.segments;
      for (const seg of fluid.segments) for (const [px, py] of seg.tiles) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const k = (py + j) * this.g.W + px + i, was = this.keepout.get(k);
        this.keepout.set(k, was ? was.add(seg.fluid) : new Set([seg.fluid]));
      }
      this.buy([...ops, ...go.path], `lane ${name}`);
      go.commit(solo);
      lane.load = load ?? BUILDINGS[B[belt]].speed * 4;
      lane.exit = { x: ex, y: ey, path: go.path };
      for (const r of plan) if (r.in) for (let k = 0; k < r.size; k++) for (let b = r.size + 2; b <= half; b++) for (const q of [b, -b]) { const [px, py] = fr.tile(r.a + k, q); this.reserved[py * this.g.W + px] = 0; }
      lane.feeders.add(lane.head.y * this.g.W + lane.head.x);
      lane.parts.push(...ops.map((o) => [o.x, o.y]), ...go.path.map((o) => [o.x, o.y]));
      if (lane.poles.length) this.wire(lane.poles[0]);
      for (const r of plan) if (!r.gap) for (const [side, m] of [[1, r.right], [-1, r.left]]) if (m) lane.todo.push({ ...this.slot(fr, r, side, m), tag: m.tag || m.recipe });
      this.lanes[name] = lane;
      this.note('lane', `${name}: ${lane.todo.length} places, ${go.path.length} belts to the Core`);
      this.wait(this.pace);
      return lane;
    }
    if (this.has('annex') && (this.corners.length || this.annexSpot())) { this.annex(); return this.lane(name, rows, { near, belt, load, out, extra, needPower, gapEvery, solo }); }
    throw new Error(`${this.clock()} no site for lane ${name} (${options.length} tried)`);
  }
  /**
   * Pipes behind the machines of a lane. A row with `in: [first, last]` takes those fluids at its back (the same one twice
   * for a single fluid); an `acid` row has plants facing outwards, with water in the gap before and acid behind.
   */
  columns(fr, plan) {
    const ops = [], segments = [];
    const pipe = (seg, a, b) => { for (const k of [b, -b]) { const o = fr.put('pipe', a, k, 0); ops.push(o); seg.tiles.push([o.x, o.y]); } };
    const across = (seg, a, b) => { ops.push(fr.put('pipe_bridge', a, b, 3), fr.put('pipe_bridge', a, -b, 1)); seg.crossed = true; };
    const open = (fluid) => { const seg = { fluid, tiles: [], crossed: false }; segments.push(seg); return seg; };
    let seg = null;
    plan.forEach((r, i) => {
      const next = plan[i + 1], prev = plan[i - 1];
      if (r.gap) {
        if (next?.acid) { const w = open('water'); pipe(w, r.a, 3); pipe(w, r.a, 4); across(w, r.a, 2); seg = null; return; }
        if (seg && next?.in && next.in[0] === seg.fluid) {
          const lo = Math.min(prev.size, next.size) + 1, hi = Math.max(prev.size, next.size) + 1;
          for (let b = lo; b <= hi; b++) pipe(seg, r.a, b);
          if (!seg.crossed) across(seg, r.a, lo - 1);
        } else if (seg && !seg.crossed) { pipe(seg, r.a, prev.size + 1); across(seg, r.a, prev.size); seg = null; } else seg = null;
        return;
      }
      if (r.acid) { seg = open('acid'); pipe(seg, r.a + 1, 4); pipe(seg, r.a + 2, 4); return; }
      if (!r.in) { seg = null; return; }
      seg ||= open(r.in[0]);
      const b = r.size + 1, same = r.in[0] === r.in[1];
      for (let k = 0; k < (same ? r.size : r.in[0] === 'naphtha' ? 2 : 1); k++) pipe(seg, r.a + k, b);
      if (!same) { seg = open(r.in[1]); for (let k = r.in[1] === 'naphtha' ? 2 : 3; k < r.size; k++) pipe(seg, r.a + k, b); }
    });
    return { ops, segments };
  }
  /** Lead the end of a lane (built with `solo`) into the head of another lane instead of the Core. */
  chain(from, to, belt = 'belt1', items = []) {
    const L = this.lanes[from], dir = L.fr.dir, e = L.exit;
    this.g.apply(e.path.map((o) => ({ op: 'remove', x: o.x, y: o.y })));
    const gone = new Set(e.path.map((o) => o.x + ',' + o.y));
    L.parts = L.parts.filter(([x, y]) => !gone.has(x + ',' + y));
    this.reserved[e.y * this.g.W + e.x] = 0;
    const go = this.toLane(e.x, e.y, dir, this.lanes[to], belt);
    if (!go) {                                    // no way across: send it to the Core after all, and fetch it from there
      this.reserved[e.y * this.g.W + e.x] = 0;
      const back = this.toCore(e.x, e.y, dir, L.load, belt);
      if (!back || !items.length) throw new Error(`${this.clock()} cannot chain ${from} to ${to}`);
      this.buy(back.path, `${from} to the Core`); back.commit(true); e.path = back.path;
      L.parts.push(...back.path.map((o) => [o.x, o.y]));
      for (const i of items) this.feed(i, this.lanes[to], belt);
      return this.note('chain', `${from} -> Core -> ${to}`);
    }
    this.buy(go.path, `${from} to ${to}`); go.commit(); e.path = go.path;
    L.parts.push(...go.path.map((o) => [o.x, o.y]));
    this.note('chain', `${from} -> ${to}: ${go.path.length} belts`);
    this.wait(this.pace / 2);
  }
  slot(fr, r, side, m) {
    const size = BUILDINGS[B[m.key]].size;
    return fr.put(m.key, r.a, side > 0 ? 1 : -size, m.away ? (side > 0 ? 1 : 3) : side > 0 ? 3 : 1, m.recipe ? { recipe: m.recipe } : undefined);
  }
  /** Buy up to n machines of a lane, in order (or only those with this tag). */
  fill(name, n = 99, tag = null, limit = 3600) {
    const L = this.lanes[name], list = L.todo.filter((o) => !tag || o.tag === tag).slice(0, n);
    for (const o of list) {
      this.buy([o], `${name} ${o.tag}`, limit);
      L.todo.splice(L.todo.indexOf(o), 1); L.machines.push([o.x, o.y, o.tag]);
      this.wait(Math.min(8, this.pace / 8));
    }
    return this;
  }
  /** Replace machines of a family in place. */
  upgrade(from, to, max = 999) {
    const list = this.g.ents.filter((e) => e && e.type === B[from]).slice(0, max);
    for (const e of list) { this.buy([this.op(to, e.x, e.y, e.rot, { recipe: e.auto || e.recipe < 0 ? null : RECIPES[e.recipe].key })], `upgrade to ${to}`); this.wait(1); }
    if (BUILDINGS[B[to]].power) this.powerAll(list.map((e) => [e.x, e.y]));
    if (list.length) this.note('upgrade', `${list.length} ${from} -> ${to}`);
  }
  upgradeBelts(tiles, belt, tunnel) {
    const ops = [];
    for (const [x, y] of tiles) {
      const e = this.at(x, y); if (!e) continue;
      const def = BUILDINGS[e.type];
      if (def.kind === 'belt' && def.speed < BUILDINGS[B[belt]].speed) ops.push(this.op(belt, x, y, e.rot));
      if (def.kind === 'bridge' && def.speed < BUILDINGS[B[tunnel]].speed) ops.push(this.op(tunnel, x, y, e.rot, { exit: e.isExit }));
    }
    for (let i = 0; i < ops.length; i += 25) this.buy(ops.slice(i, i + 25), `${belt} upgrade`);
    return ops.length;
  }
  /** Take out the machines of a lane that make one thing. fill() puts them back. */
  retire(name, tag, forGood = false) {
    const L = this.lanes[name], gone = L.machines.filter((m) => m[2] === tag);
    if (forGood) L.todo = L.todo.filter((o) => o.tag !== tag);
    else for (const [x, y] of gone) { const e = this.at(x, y); L.todo.push({ ...this.op(BUILDINGS[e.type].key, x, y, e.rot, { recipe: tag }), tag }); }
    this.g.apply(gone.map(([x, y]) => ({ op: 'remove', x, y })));
    L.machines = L.machines.filter((m) => m[2] !== tag);
    this.note('remove', `${gone.length} x ${tag} from ${name}`);
  }
  demolish(name) {
    const L = this.lanes[name];
    // Others may have joined the belt to the Core, so that stays.
    const stay = new Set(L.exit.path.map((o) => o.x + ',' + o.y)), end = L.exit.path[0], trunk = this.joinable.get(end.y * this.g.W + end.x);
    // Pylons stay as well: they may carry power for others.
    this.g.apply([...L.machines, ...L.parts].filter(([x, y]) => !stay.has(x + ',' + y) && this.at(x, y)?.type !== B.pylon).map(([x, y]) => ({ op: 'remove', x, y })));
    if (trunk) trunk.load = Math.max(0, trunk.load - L.load);
    this.reserve(...L.box, 0); this.satV = -1;
    delete this.lanes[name];
    this.note('remove', name);
  }

  /** Build a lane with everything it needs. If a belt or pipe cannot get there, take it out and try the next place. */
  attempt(name, build) {
    for (let n = 0; ; n++) {
      try { return build(); } catch (err) {
        if (n > 4 || !this.lanes[name] || !/no way from the Core|no pipe route|cannot wire/.test(err.message)) throw err;
        const { site } = this.lanes[name];
        this.note('retry', `${name}: ${err.message.split('(')[0].slice(8)}`);
        this.demolish(name); this.banned.push(site);
      }
    }
  }

  // ------------------------------------------------------------------ fluids

  netTiles(net) { return this.g.ents.filter((e) => e && e.net === net); }
  /** Free tiles around a network that a new pipe could start from. */
  shore(net) {
    const out = [];
    for (const e of this.netTiles(net)) for (let d = 0; d < 4; d++) {
      if (BUILDINGS[e.type].kind === 'pipebridge') continue;
      const x = d === 0 ? e.x + e.size : d === 2 ? e.x - 1 : e.x, y = d === 1 ? e.y + e.size : d === 3 ? e.y - 1 : e.y;
      if (this.free(x, y)) out.push([x, y, d]);
    }
    return out;
  }
  /** Join two pipe networks, or a machine's front (`from` = [[x, y, dir]]) to a network. */
  link(from, to, what, fluid = what, options = {}) {
    this.carrying = fluid;
    if (!from.length) throw new Error(`${this.clock()} no pipe route for ${what} (nowhere to start)`);
    const net = this.at(...to).net, list = Array.isArray(from[0]) ? from : null, src = list ? 0 : this.at(...from).net;
    if (src === net) return;
    this.ownPipe = new Set([net, src]);
    const path = this.route((list || this.shore(src)).map(([x, y, dir]) => ({ x, y, dir })), (nx, ny, d) => {
      const e = this.at(nx, ny); return !!e && e.net === net && BUILDINGS[e.type].kind === 'pipe';
    }, { pipe: true, near: { x: to[0], y: to[1] }, block: options.avoid && ((x, y) => options.avoid.has(y * this.g.W + x)) });
    this.ownPipe = null;
    if (!path) throw new Error(`${this.clock()} no pipe route for ${what}`);
    // Another fluid may turn out to be in the way (tunnels pair up underground). Take the piece back out and go round.
    this.until(() => !this.short(path).length, 3600, `${what} pipe`);
    const undo = [], avoid = options.avoid || new Set();
    for (const o of path) {
      const r = this.g.apply([o]);
      undo.push(...r.inverse);
      if (!r.failed) continue;
      this.g.apply(undo.reverse()); avoid.add(o.y * this.g.W + o.x);
      if (avoid.size > 12) throw new Error(`${this.clock()} no pipe route for ${what} (${r.reason})`);
      return this.link(from, to, what, fluid, { avoid });
    }
    if (this.at(path[0].x, path[0].y).net !== this.at(...to).net) throw new Error(`${what}: pipes did not join`);
    this.note('pipe', `${what}: ${path.length} pieces`);
    this.wait(this.pace / 3);
  }
  /** Pipe from a network into the back or a side of one building. */
  pipeInto(e, tile, fluid) {
    const net = this.at(...tile).net;
    this.ownPipe = new Set([net]); this.carrying = fluid;
    const path = this.route(this.shore(net).map(([x, y, dir]) => ({ x, y, dir })), (nx, ny, d) => this.at(nx, ny) === e && d !== ((e.rot + 2) & 3), { pipe: true, near: { x: e.x, y: e.y } });
    this.ownPipe = null;
    if (!path) throw new Error(`${this.clock()} no pipe route for ${fluid}`);
    this.buy(path, `${fluid} pipe`);
    this.wait(this.pace / 3);
  }
  /** One free-standing building, powered. */
  single(key, near, cfg, margin = 2) {
    const s = BUILDINGS[B[key]].size, [at] = this.sites(s, s, near, 1, margin);
    this.buy([this.op(key, at.x, at.y, 0, cfg)], key);
    const e = this.at(at.x, at.y);
    this.powerAt(e);
    this.note('build', key);
    return e;
  }
  /** A booster where it reaches the most machines of a lane. */
  booster(name) {
    const L = this.lanes[name], c = BUILDINGS[B.booster].cover, g = this.g, [x0, y0, x1, y1] = L.box;
    const list = L.machines.map(([x, y]) => this.at(x, y)).filter(Boolean);
    let best = null;
    for (let y = y0 - 9; y <= y1 + 7; y++) for (let x = x0 - 9; x <= x1 + 7; x++) {
      let ok = true;
      for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3; i++) if (!this.free(x + i, y + j)) { ok = false; break; }
      if (!ok) continue;
      const n = list.filter((e) => e.boost < 1.5 && e.x + e.size > x - c && e.x < x + 3 + c && e.y + e.size > y - c && e.y < y + 3 + c).length;
      if (n && (!best || n > best.n)) best = { x, y, n };
    }
    if (!best) return this.note('booster', `no room beside ${name}`);
    this.buy([this.op('booster', best.x, best.y)], 'booster');
    this.powerAll([[best.x, best.y]]);
    this.note('booster', `${name}: reaches ${best.n} of ${list.length}`);
    this.wait(this.pace / 4);
  }
  /** Give every pipe segment of a lane its fluid from the network at `tile`. */
  supply(name, fluid, tile) { for (const seg of this.lanes[name].segments) if (seg.fluid === fluid) this.link(tile, seg.tiles[0], `${fluid} to ${name}`, fluid); }
  /** Refineries in a row between a crude pipe and a product pipe. */
  refineries(n, near, recipe = 'naphtha') {
    for (const dir of [0, 1, 2, 3]) {
      const vert = dir % 2 === 1, L = n * 4, w = vert ? 7 : L, h = vert ? L : 7;
      for (const s of this.sites(w, h, near, 3, 2)) {
        const [ox, oy] = dir === 0 ? [s.x, s.y + 1] : dir === 1 ? [s.x + 5, s.y] : dir === 2 ? [s.x + w - 1, s.y + 5] : [s.x + 1, s.y + h - 1];
        const fr = this.frame(ox, oy, dir), ops = [], poles = [];
        for (let a = 0; a < L; a++) ops.push(fr.put('pipe', a, 0, 0), fr.put('pipe', a, 5, 0));
        for (let a = 2; a < L; a += 8) { const p = fr.put('pylon', a, -1, 0); ops.push(p); poles.push([p.x, p.y]); }
        this.reserve(s.x, s.y, s.x + w - 1, s.y + h - 1);
        this.buy(ops, 'refinery pipes');
        this.wire(poles[0]);
        for (let k = 0; k < n; k++) { this.buy([fr.put('refinery', k * 4, 1, 1, { recipe })], 'refinery'); this.wait(this.pace / 6); }
        this.note('refinery', `${n} on ${recipe}`);
        return { crude: fr.tile(0, 0), product: fr.tile(0, 5) };
      }
    }
    throw new Error('no site for refineries');
  }
  /** Naphtha turbines along a pipe. */
  turbines(n, near) {
    for (const dir of [0, 1, 2, 3]) {
      const vert = dir % 2 === 1, L = n * 3, w = vert ? 5 : L, h = vert ? L : 5;
      for (const s of this.sites(w, h, near, 3, 2)) {
        const [ox, oy] = dir === 0 ? [s.x, s.y + 1] : dir === 1 ? [s.x + 3, s.y] : dir === 2 ? [s.x + w - 1, s.y + 3] : [s.x + 1, s.y + h - 1];
        const fr = this.frame(ox, oy, dir), ops = [], poles = [];
        for (let a = 0; a < L; a++) ops.push(fr.put('pipe', a, 0, 0));
        for (let a = 1; a < L; a += 6) { const p = fr.put('pylon', a, -1, 0); ops.push(p); poles.push([p.x, p.y]); }
        this.reserve(s.x, s.y, s.x + w - 1, s.y + h - 1);
        this.buy(ops, 'turbine pipes'); this.wire(poles[0]);
        for (let k = 0; k < n; k++) { this.buy([fr.put('turbine', k * 3, 1, 1)], 'turbine'); this.wait(this.pace / 10); }
        this.note('turbines', `${n}`);
        return fr.tile(0, 0);
      }
    }
    throw new Error('no site for turbines');
  }
  /** Make sure that every building here that needs power is on the main network. */
  powerAll(tiles) {
    for (const [x, y] of tiles) {
      const e = this.at(x, y);
      if (!e || !BUILDINGS[e.type].power) continue;
      const main = () => this.mainNet && this.at(...this.mainNet).pnet;
      if (e.pnet && e.pnet !== main()) { const p = this.g.ents.find((q) => q && BUILDINGS[q.type].kind === 'pylon' && q.pnet === e.pnet); this.wire([p.x, p.y]); }
      if (!e.pnet) this.powerAt(e);
    }
  }
  /** A pole within reach of a building, wired to the main network. */
  powerAt(e) {
    let best = null;
    for (const ore of [0, 1]) if (!best) for (let y = e.y - 4; y < e.y + e.size + 4; y++) for (let x = e.x - 4; x < e.x + e.size + 4; x++) {
      const d = Math.hypot(x - e.x - e.size / 2 + 0.5, y - e.y - e.size / 2 + 0.5);
      if (this.free(x, y) && (ore || !this.g.ore[y * this.g.W + x]) && (!best || d < best.d)) best = { x, y, d };
    }
    this.buy([this.op('pylon', best.x, best.y)], 'pylon'); this.wire([best.x, best.y]);
  }
  /** Wells on the nearest unused seeps, piped to the network at `tile`. */
  wells(n, tile) {
    const g = this.g, id = oreOf('crude'), spots = [];
    for (const p of this.patches.filter((q) => q.ore === id)) for (const i of p.tiles) {
      const x = i % g.W, y = Math.floor(i / g.W);
      let k = 0, ok = true;
      for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) { if (g.ore[(y + b) * g.W + x + a] === id) k++; if (!this.free(x + a, y + b)) ok = false; }
      if (ok && k === 9) spots.push({ x, y, d: Math.hypot(x - tile[0], y - tile[1]) });
    }
    spots.sort((a, b) => a.d - b.d);
    for (const s of spots) {
      if (!n) return;
      if (!this.free(s.x + 1, s.y + 1)) continue;
      let done = false;
      const toward = [0, 1, 2, 3].sort((p, q) => (DX[q] - DX[p]) * (tile[0] - s.x) + (DY[q] - DY[p]) * (tile[1] - s.y));
      for (const rot of toward) {
        const from = [];
        for (let k = 0; k < 3; k++) { const x = rot === 0 ? s.x + 3 : rot === 2 ? s.x - 1 : s.x + k, y = rot === 1 ? s.y + 3 : rot === 3 ? s.y - 1 : s.y + k; if (this.free(x, y)) from.push([x, y, rot]); }
        if (!from.length) continue;
        this.buy([this.op('well', s.x, s.y, rot)], 'well');
        try { this.link(from, tile, 'crude'); } catch (err) { if (!/no pipe route/.test(err.message)) throw err; this.g.apply([{ op: 'remove', x: s.x, y: s.y }]); continue; }
        this.powerAt(this.at(s.x, s.y)); done = true; break;
      }
      if (done) { n--; this.note('well', `${s.x},${s.y}`); this.wait(this.pace / 3); }
    }
    if (n) this.note('well', `${n} fewer than wanted`);
  }
  /** Brine pumps on the shore nearest to `tile`. */
  pumps(n, tile) {
    const g = this.g, spots = [];
    for (let y = 4; y < g.H - 4; y++) for (let x = 4; x < g.W - 4; x++) {
      if (g.terrain[y * g.W + x] !== TERRAIN.WATER && g.terrain[(y + 1) * g.W + x + 1] !== TERRAIN.WATER) continue;
      const d = Math.hypot(x - tile[0], y - tile[1]);
      if (d < 150) for (let rot = 0; rot < 4; rot++) {
        const from = [0, 1].map((k) => [rot === 0 ? x + 2 : rot === 2 ? x - 1 : x + k, rot === 1 ? y + 2 : rot === 3 ? y - 1 : y + k, rot]).filter(([a, b]) => this.free(a, b));
        if (from.length) spots.push({ x, y, rot, from, d });
      }
    }
    spots.sort((a, b) => a.d - b.d);
    for (const s of spots) {
      if (!n) return;
      const c = g.canPlace(B.pump, s.x, s.y, s.rot);
      if ((!c.ok && c.reason !== 'cost') || c.replaces.length) continue;
      this.buy([this.op('pump', s.x, s.y, s.rot)], 'pump');
      try { this.link(s.from.filter(([a, b]) => this.free(a, b)), tile, 'water'); } catch (err) { if (!/no pipe route/.test(err.message)) throw err; this.g.apply([{ op: 'remove', x: s.x, y: s.y }]); continue; }
      this.powerAt(this.at(s.x, s.y)); n--;
    }
    if (n) throw new Error('not enough shore');
  }

  /** What is on a lane's belt and in its machines, tile by tile. */
  look(name) {
    const g = this.g, L = this.lanes[name], nm = (i) => ITEMS[i].key, out = [`${name}: head ${L.head.x},${L.head.y}`];
    for (let a = -2; a <= L.len; a++) {
      const e = this.at(...L.fr.tile(a, 0)), on = [];
      for (let k = 0; k < g.beltN[e.id]; k++) on.push(nm(g.beltItem[e.id * 4 + k]));
      const side = [-1, 1].map((b) => { const q = this.at(...L.fr.tile(a, b)); return q?.inv && q.recipe >= 0 ? `${RECIPES[q.recipe].key} s${q.status} ${[...q.inv].map((n, i) => (n ? nm(i) + n : '')).join(' ')} ${JSON.stringify(q.fluidIn || '')}` : ''; });
      out.push(`${a} ${BUILDINGS[e.type].key} ${on.join(' ')} | ${side.join(' | ')}`);
    }
    return out.join('\n');
  }
  /** A picture of the map around the Core, for finding out why a route failed. */
  map(r = 45, cx = this.cx, cy = this.cy) {
    const g = this.g, L = { belt: '>v<^', bridge: 'EDWN', splitter: '++++', drill: 'dddd', pylon: 'iiii', unloader: 'uuuu', pipe: 'pppp', pipebridge: 'qqqq', generator: 'gggg', core: 'CCCC', pump: 'PPPP', machine: 'mmmm' };
    const out = [];
    for (let y = cy - r; y <= cy + r; y++) { let row = ''; for (let x = cx - r * 2; x <= cx + r * 2; x++) { const i = y * g.W + x, e = g.ents[g.grid[i]]; row += e ? (L[BUILDINGS[e.type].kind] || '????')[e.rot] : g.terrain[i] === 1 ? '~' : g.terrain[i] === 2 ? '#' : this.reserved[i] ? '_' : g.ore[i] ? g.ore[i] : '.'; } out.push(row); }
    return out.join('\n');
  }
  report() {
    const g = this.g, lines = [`power ${Math.round(g.power.made)}/${Math.round(g.power.wanted)} kW of ${Math.round(g.power.capacity)}`];
    const s = [];
    for (let i = 1; i < ITEMS.length; i++) if (g.delivered[i] || g.stats.rate(i, 'made', 300)) s.push(`${ITEMS[i].key} ${Math.floor(g.stock[i])} (+${Math.round(g.stats.rate(i, 'made', 300))} -${Math.round(g.stats.rate(i, 'used', 300))})`);
    lines.push(s.join(', '));
    const bad = {};
    for (const e of g.ents) if (e && e.status && ['machine', 'drill', 'generator', 'pump', 'launcher'].includes(BUILDINGS[e.type].kind)) { const k = `${BUILDINGS[e.type].key}${e.recipe >= 0 ? ':' + RECIPES[e.recipe].key : ''} status ${e.status}`; bad[k] = (bad[k] || 0) + 1; }
    lines.push(JSON.stringify(bad));
    lines.push('research ' + g.research.queue.map((q) => data.TECHS[q].key).join(' > ') + ' paid ' + JSON.stringify(g.research.paid));
    return lines.join('\n');
  }
}
export const { DXY } = { DXY: [DX, DY] };
export { oreOf, DX, DY };
