// Map generation. Same seed, same map. Runs in Node and the browser, touches nothing global.
//
// Order of work: lakes and rock ridges from noise, then ore patches from the Core outwards, then a flood fill
// that cuts gaps in the rock until every patch can be reached over open ground.
import { WORLD, ORES, TERRAIN } from '../data.js';

const W = WORLD, H = WORLD, MID = WORLD >> 1;
const { GROUND, WATER, ROCK } = TERRAIN;
const CLEAR = 25;             // radius of guaranteed open ground around the Core

const oreId = {};
ORES.forEach((o, i) => { if (o) oreId[o.item || o.fluid] = i; });

function rng(seed) {          // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function perlin(rand) {       // 2D gradient noise, about -0.7..0.7
  const p = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    p[i] = i;
    const a = rand() * Math.PI * 2;
    gx[i] = Math.cos(a); gy[i] = Math.sin(a);
  }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  return (x, y) => {
    const xf = Math.floor(x), yf = Math.floor(y);
    const X = xf & 255, Y = yf & 255, fx = x - xf, fy = y - yf;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = p[p[X] + Y], b = p[p[X + 1 & 255] + Y], c = p[p[X] + (Y + 1 & 255)], d = p[p[X + 1 & 255] + (Y + 1 & 255)];
    const n0 = gx[a] * fx + gy[a] * fy, n1 = gx[b] * (fx - 1) + gy[b] * fy;
    const n2 = gx[c] * fx + gy[c] * (fy - 1), n3 = gx[d] * (fx - 1) + gy[d] * (fy - 1);
    const top = n0 + u * (n1 - n0), bot = n2 + u * (n3 - n2);
    return top + v * (bot - top);
  };
}

export function generate(seed) {
  const rand = rng((Number(seed) || 0) ^ 0x5eed1e55);
  const between = (a, b) => a + rand() * (b - a);
  const noise = perlin(rand);
  const terrain = new Uint8Array(W * H), ore = new Uint8Array(W * H);

  // --- lakes and ridges ---
  const lakeA = rand() * Math.PI * 2;            // one lake is always close enough for the first pumps
  const lakeR = between(11, 15), lakeD = between(35, 39) + lakeR;
  const lakeX = MID + Math.cos(lakeA) * lakeD, lakeY = MID + Math.sin(lakeA) * lakeD;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dc = Math.hypot(x + 0.5 - MID, y + 0.5 - MID);
      if (dc < CLEAR) continue;
      const i = y * W + x;
      const wobble = noise(x / 13 + 7.3, y / 13 + 91.7);
      if (Math.hypot(x - lakeX, y - lakeY) + wobble * 9 < lakeR) { if (dc > 30) terrain[i] = WATER; continue; }
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge < 3 + wobble * 6) { terrain[i] = ROCK; continue; }   // ragged rim at the end of the map
      if (dc > 46) {
        const open = Math.min(1, (dc - 46) / 40);
        const lake = noise(x / 58 + 31.1, y / 58 + 12.9) + wobble * 0.16;
        if (lake > 0.3 + (1 - open) * 0.25) { terrain[i] = WATER; continue; }
      }
      const ridge = Math.abs(noise(x / 44 + 201.5, y / 44 + 77.2) + noise(x / 11 + 5.5, y / 11 + 140.4) * 0.16);
      const where = noise(x / 36 + 120.8, y / 36 + 44.1);           // ridges only exist where this is high, so they end
      if (ridge < 0.045 + where * 0.05 && where > 0.07 + (dc < 45 ? (45 - dc) * 0.015 : 0)) terrain[i] = ROCK;
    }
  }
  dropSpecks(terrain, WATER, 60);
  dropSpecks(terrain, ROCK, 14);

  // --- ore ---
  const patches = [];
  const spotOk = (x, y, r, gap) => {
    if (x < r + 8 || y < r + 8 || x > W - r - 9 || y > H - r - 9) return false;
    for (const p of patches) if (Math.hypot(p.x - x, p.y - y) < p.r + r + gap) return false;
    const q = r + 2, qq = q * q;
    for (let dy = -Math.floor(q); dy <= q; dy += 2)
      for (let dx = -Math.floor(q); dx <= q; dx += 2)
        if (dx * dx + dy * dy <= qq && terrain[(y + dy) * W + x + dx] === WATER) return false;
    return true;
  };
  const radius = n => Math.sqrt(n / Math.PI) * 1.25;
  const blob = (key, x, y, n) => {               // the n tiles nearest the centre, with the distance bent by noise
    const r = Math.ceil(radius(n) * 1.25) + 1, id = oreId[key], c = [];
    const bend = 0.45 * radius(n), scale = 4 + radius(n) * 0.5;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const tx = x + dx, ty = y + dy;
      if (tx < 4 || ty < 4 || tx > W - 5 || ty > H - 5) continue;
      const i = ty * W + tx;
      if (terrain[i] === WATER || ore[i]) continue;
      if (Math.max(Math.abs(tx - MID), Math.abs(ty - MID)) < 9) continue;   // room for belts round the Core
      const s = Math.hypot(dx, dy) + noise(tx / scale + 60.2, ty / scale + 170.6) * bend;
      c.push([s, i]);
    }
    c.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let k = 0; k < Math.min(n, c.length); k++) ore[c[k][1]] = id;
  };
  const seeps = (x, y, count) => {               // small pools, each with room for one full 3x3 well
    const id = oreId.crude, spots = [[0, 0], [6, 1], [-1, 6], [-6, -1], [1, -6], [6, 7], [-7, 6], [-6, -7], [7, -5]];
    for (let k = 0; k < count; k++) {
      const px = x + spots[k][0], py = y + spots[k][1];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const far = Math.max(Math.abs(dx), Math.abs(dy)), corner = Math.abs(dx) + Math.abs(dy) > 3;
        const i = (py + dy) * W + px + dx;
        if (far < 2 || (!corner && rand() < 0.3)) { ore[i] = id; if (terrain[i] === WATER) terrain[i] = GROUND; }
      }
    }
  };
  const put = (key, dMin, dMax, n) => {
    const oil = key === 'crude', r = oil ? 10 : radius(n);
    for (let t = 0; t < 500; t++) {
      const a = rand() * Math.PI * 2, d = between(dMin, dMax) + (t > 300 ? rand() * 12 : 0);
      const x = Math.round(MID + Math.cos(a) * d), y = Math.round(MID + Math.sin(a) * d);
      if (!spotOk(x, y, r, t < 150 ? 8 : 2)) continue;
      patches.push({ key, x, y, r });
      if (oil) seeps(x, y, n); else blob(key, x, y, n);
      return true;
    }
    return false;
  };

  const starters = ['iron_ore', 'copper_ore', 'coal', 'stone'];
  const turn = rand() * Math.PI * 2, order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  starters.forEach((key, k) => {
    const n = Math.round(key === 'iron_ore' ? between(95, 110) : key === 'copper_ore' ? between(80, 100) : between(62, 85));
    const a = turn + order[k] * Math.PI / 2 + between(-0.22, 0.22), d = between(15.5, 17);
    const x = Math.round(MID - 0.5 + Math.cos(a) * d), y = Math.round(MID - 0.5 + Math.sin(a) * d);
    patches.push({ key, x, y, r: radius(n) });
    blob(key, x, y, n);
  });
  // Scarcest first: oil and quartz have the tightest rings to fit in.
  put('crude', 60, 80, 4); put('quartz', 47, 63, Math.round(between(110, 150)));
  put('titanium_ore', 90, 120, Math.round(between(170, 230)));
  for (const key of starters) put(key, 42, 72, Math.round(between(150, 220)));
  put('crude', 60, 84, 5); put('quartz', 50, 66, Math.round(between(120, 170)));
  put('titanium_ore', 90, 122, Math.round(between(200, 260)));
  // The rest of the map: patches grow with distance.
  const far = ['iron_ore', 'copper_ore', 'coal', 'iron_ore', 'crude', 'titanium_ore', 'copper_ore', 'quartz', 'iron_ore', 'stone', 'coal', 'copper_ore'];
  for (let k = 0; k < 48; k++) {
    const d = 95 + 190 * Math.sqrt(k / 48) + rand() * 20, key = far[k % far.length];
    put(key, d - 15, d + 15, key === 'crude' ? 5 + Math.floor(rand() * 5) : Math.round(140 + d * between(1.3, 2)));
  }

  // No rock on or right beside ore, so drills and belts always fit.
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    if (!ore[y * W + x]) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const i = (y + dy) * W + x + dx;
      if (terrain[i] === ROCK) terrain[i] = GROUND;
    }
  }
  connect(terrain, patches);
  uranium(seed, terrain, ore);
  return { terrain, ore, core: { x: MID - 2, y: MID - 2 } };
}

// Turns connected areas of `kind` smaller than `min` tiles back into ground.
function dropSpecks(terrain, kind, min) {
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (terrain[s] !== kind || seen[s]) continue;
    let n = 0, read = 0;
    stack[n++] = s; seen[s] = 1;
    while (read < n) {
      const i = stack[read++], x = i % W;
      if (x > 0 && !seen[i - 1] && terrain[i - 1] === kind) { seen[i - 1] = 1; stack[n++] = i - 1; }
      if (x < W - 1 && !seen[i + 1] && terrain[i + 1] === kind) { seen[i + 1] = 1; stack[n++] = i + 1; }
      if (i >= W && !seen[i - W] && terrain[i - W] === kind) { seen[i - W] = 1; stack[n++] = i - W; }
      if (i < W * (H - 1) && !seen[i + W] && terrain[i + W] === kind) { seen[i + W] = 1; stack[n++] = i + W; }
    }
    if (n < min) for (let k = 0; k < n; k++) terrain[stack[k]] = GROUND;
  }
}

// Cheapest-first search out from the Core: open ground is free, rock costs 1, water 40 (so shores are followed, and a
// causeway appears only if a patch sits on an island). Any patch whose path cost something gets that path dug out.
function connect(terrain, patches) {
  const start = MID * W + MID, prev = new Int32Array(W * H).fill(-1), cost = new Int32Array(W * H).fill(1 << 30);
  let buckets = [[start]];
  cost[start] = 0;
  for (let c = 0; c < buckets.length; c++) {
    const list = buckets[c];
    if (!list) continue;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      if (cost[i] !== c) continue;
      const x = i % W, y = (i / W) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + (d === 0 ? 1 : d === 2 ? -1 : 0), ny = y + (d === 1 ? 1 : d === 3 ? -1 : 0);
        if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
        const j = ny * W + nx, step = terrain[j] === ROCK ? 1 : terrain[j] === WATER ? 40 : 0;
        if (c + step < cost[j]) { cost[j] = c + step; prev[j] = i; (buckets[c + step] ||= []).push(j); }
      }
    }
    buckets[c] = null;
  }
  for (const p of patches) {
    let i = p.y * W + p.x;
    if (!cost[i]) continue;
    for (; i >= 0 && cost[i]; i = prev[i]) {
      const x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) terrain[Math.min(H - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))] = GROUND;
    }
  }
}

// Uranium came in a later version. It changes no terrain and no other ore, and draws its own random numbers, so that a factory
// saved before it still finds its map as it was. Patches lie on open ground that can be walked to from the Core.
function uranium(seed, terrain, ore) {
  const rand = rng((Number(seed) || 0) ^ 0x0a92235b), id = oreId.uranium_ore, placed = [];
  const open = new Uint8Array(W * H), queue = new Int32Array(W * H);
  let n = 0;
  queue[n++] = MID * W + MID; open[queue[0]] = 1;
  for (let k = 0; k < n; k++) for (const j of [queue[k] + 1, queue[k] - 1, queue[k] + W, queue[k] - W]) if (!open[j] && terrain[j] === GROUND) { open[j] = 1; queue[n++] = j; }
  const fits = (x, y, r) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const i = (y + dy) * W + x + dx; if (dx * dx + dy * dy <= r * r && (!open[i] || ore[i])) return false; }
    return placed.every((p) => Math.hypot(p.x - x, p.y - y) > 60);
  };
  for (const [near, far, size] of [[100, 150, 8], [110, 180, 8], [150, 240, 9], [150, 240, 10], [170, 250, 10], [170, 250, 11]]) {
    for (let t = 0; t < 900; t++) {
      const r = t < 500 ? size : 6, a = rand() * Math.PI * 2, d = near + rand() * (far - near) + (t > 300 ? rand() * 40 : 0);
      const x = Math.round(MID + Math.cos(a) * d), y = Math.round(MID + Math.sin(a) * d);
      if (x < r + 6 || y < r + 6 || x > W - r - 7 || y > H - r - 7 || !fits(x, y, r)) continue;
      const p1 = rand() * 6.28, p2 = rand() * 6.28;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const b = Math.atan2(dy, dx), edge = r * (0.8 + 0.13 * Math.sin(3 * b + p1) + 0.07 * Math.sin(5 * b + p2));
        if (Math.hypot(dx, dy) <= edge) ore[(y + dy) * W + x + dx] = id;
      }
      placed.push({ x, y });
      break;
    }
  }
}
