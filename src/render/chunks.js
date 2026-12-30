// Static geometry per 32x32 chunk, and the CPU-side writer for sprite instances.
import { ITEMS, ORES, BUILDINGS, RECIPES } from '../data.js';
import { DX, DY, outPort } from '../geom.js';
import { NUGGETS, accentOf, hasPort, mix, toRGB } from './art.js';

export const CS = 32; // tiles per chunk side
export const rgba = (hex, a = 1) => { const c = toRGB(hex); const f = (v) => Math.round(v * a); return ((Math.round(a * 255) << 24) | (f(c[2]) << 16) | (f(c[1]) << 8) | f(c[0])) >>> 0; };
export const WHITE_PX = 0xffffffff;

// Growable instance buffer. 12 words each: pos2 half2 uv4 colour(1, RGBA8) rot mode birth
// `birth` (renderer clock, seconds) is stamped on everything pushed while it is set; the shader makes young sprites spring up.
export const WORDS = 12, OLD = -99;
export class Writer {
  constructor(n = 1024) { this.n = 0; this.birth = OLD; this.alloc(n); }
  alloc(cap) { const old = this.f; this.cap = cap; this.f = new Float32Array(cap * WORDS); this.u = new Uint32Array(this.f.buffer); if (old) this.f.set(old); }
  push(x, y, hw, hh, a, b, c, d, col, rot, mode) {
    if (this.n === this.cap) this.alloc(this.cap * 2);
    const f = this.f, i = this.n++ * WORDS;
    f[i] = x; f[i + 1] = y; f[i + 2] = hw; f[i + 3] = hh; f[i + 4] = a; f[i + 5] = b; f[i + 6] = c; f[i + 7] = d; this.u[i + 8] = col; f[i + 9] = rot; f[i + 10] = mode; f[i + 11] = this.birth;
  }
  sprite(s, x, y, rot = 0, col = WHITE_PX, k = 1, mode = 0) { this.push(x, y, s.hw * k, s.hh * k, s.u0, s.v0, s.u1, s.v1, col, rot, mode); }
  glow(x, y, hw, hh, col, falloff = 1.6) { this.push(x, y, hw, hh, falloff, 0, 0, 0, col, 0, 7); }
  box(x, y, hw, hh, r, col, soft = 0, border = 0, fill = 0, rot = 0) { this.push(x, y, hw, hh, r, soft, border, fill, col, rot, 1); }
}

// Everything the renderer needs to know about a building type, resolved once.
export function typeInfo(sprites) {
  return BUILDINGS.map((b) => {
    const tier = /[1-9]$/.test(b.key) ? Math.min(2, +b.key.slice(-1) - 1) : 0, belt = b.kind === 'belt' || b.kind === 'bridge', junction = b.family === 'junction';
    return {
      b, key: b.key, kind: b.kind, size: b.size, tier, belt, junction, carries: belt || junction, port: hasPort(b), pipe: b.key === 'pipe', pipeEnd: b.kind === 'pipebridge',
      body: sprites['body:' + b.key] || null, map: sprites['map:' + b.key] || null, still: sprites['full:' + b.key] || sprites['body:' + b.key] || null, accent: rgba(accentOf(b)),
      glyph: b.key === 'splitter' ? sprites.arrowF : b.key === 'sorter' ? sprites.arrowS : b.key === 'overflow' ? sprites.arrowO : null,
      needsPower: !!b.power, fluidGen: !!b.burnsFluid,
    };
  });
}

const hash = (x, y, k) => { let h = (x * 374761393 + y * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const SHADOW = rgba('#4a1c2c', 0.4);
export const oreColors = ORES.map((o) => (o ? toRGB(o.color) : null));
const nugCol = ORES.map((o) => (o ? [rgba(mix(o.color, '#ffffff', 0.1)), rgba(o.color), rgba(mix(o.color, '#3a2440', 0.18))] : null));
const isShard = ORES.map((o) => !!o && !!o.item && ITEMS.find((i) => i && i.key === o.item).shape === 'crystal');

export function pipeMask(game, info, x, y, extra) {
  let m = 0;
  for (let r = 0; r < 4; r++) {
    const nx = x + DX[r], ny = y + DY[r]; if (nx < 0 || ny < 0 || nx >= game.W || ny >= game.H) continue;
    if (extra && extra.has(ny * game.W + nx)) { m |= 1 << r; continue; }
    const e = game.ents[game.grid[ny * game.W + nx]]; if (!e) continue;
    const t = info[e.type];
    if (t.kind === 'pipe') m |= 1 << r;
    else if (t.pipeEnd) { if (((e.rot + 2) & 3) === ((r + 2) & 3)) m |= 1 << r; }
    else {
      const front = ((r + 2) & 3) === e.rot; // we touch the side facing us
      if (t.kind === 'pump') { if (front) m |= 1 << r; } else if (t.fluidGen || t.b.liquid) m |= 1 << r;
      else if (t.kind === 'machine' && e.recipe >= 0) { const rc = RECIPES[e.recipe]; let any = false; for (const _ in rc.fin) any = true; if (front) for (const _ in rc.fout) any = true; if (any) m |= 1 << r; }
    }
  }
  return m;
}

// Does the entity on (x, y) hand items over in direction `dir`?
function feeds(game, info, x, y, dir, tx, ty) { // tx, ty: the tile it would arrive on
  if (x < 0 || y < 0 || x >= game.W || y >= game.H) return false;
  const e = game.ents[game.grid[y * game.W + x]]; if (!e) return false; const t = info[e.type];
  if (t.kind === 'belt') return e.rot === dir; if (t.port) { if (e.rot !== dir) return false; const o = outPort(e.x, e.y, t.size, dir); return o.x === tx && o.y === ty; } if (t.kind === 'bridge') return e.isExit && e.rot === dir; if (t.junction) return e.rot !== ((dir + 2) & 3); return false;
}
export function beltCode(game, info, e, t) {
  if (t.junction) return e.rot | 48;
  const r = e.rot; let c = r | (e.bend << 2) | (t.tier << 4); if (t.kind !== 'belt') return c;
  if (!e.bend) {
    const l = (r + 3) & 3, q = (r + 1) & 3;
    const L = feeds(game, info, e.x + DX[l], e.y + DY[l], q, e.x, e.y), Q = feeds(game, info, e.x + DX[q], e.y + DY[q], l, e.x, e.y);
    if (L) c |= 64; if (Q) c |= 128;
    const bx = e.x - DX[r], by = e.y - DY[r]; if (!(bx >= 0 && by >= 0 && bx < game.W && by < game.H && game.grid[by * game.W + bx])) c |= 256;
  }
  const fx = e.x + DX[r], fy = e.y + DY[r]; if (!(fx >= 0 && fy >= 0 && fx < game.W && fy < game.H && game.grid[fy * game.W + fx])) c |= 512;
  return c;
}

// Order belts so that each comes after the one it feeds: items nearer the exit are always drawn below the ones behind them.
function orderBelts(game, info, ids) {
  const inside = new Set(ids), done = new Set(), out = [], stack = [];
  for (const id of ids) {
    let k = id;
    while (k && inside.has(k) && !done.has(k)) { done.add(k); stack.push(k); const e = game.ents[k], x = e.x + DX[e.rot], y = e.y + DY[e.rot]; k = x >= 0 && y >= 0 && x < game.W && y < game.H ? game.grid[y * game.W + x] : 0; }
    while (stack.length) out.push(stack.pop());
  }
  return out;
}

const SEC = 4; // decals | pipes | buildings | flat shapes for far zoom
const secs = [new Writer(4096), new Writer(256), new Writer(512), new Writer(256)];
let beltBuf = new Uint16Array(CS * CS * 4);

// Rebuilds one chunk's buffers. ch: { cx, cy, vbo, vaos, ... } (GL objects are made by the renderer)
// opt: { births: Float32Array by id, types, loose: Uint8Array by id (written: type + 1, belt that leads nowhere), now, shadows }
export function buildChunk(game, info, S, ch, opt) {
  const W = game.W, x0 = ch.cx * CS, y0 = ch.cy * CS; for (const s of secs) s.n = 0;
  const [dec, pip, bod, flat] = secs, belts = [], mach = [], pipes = [], occ = ch.occ, { births, types, loose, now, shadows } = opt; let nb = 0; ch.young = 0;
  for (let y = y0; y < y0 + CS; y++) for (let x = x0; x < x0 + CS; x++) {
    const i = y * W + x, id = game.grid[i]; let o = 0;
    if (!id) {
      const ore = game.ore[i], ter = game.terrain[i];
      if (ore && oreColors[ore] && !ORES[ore].fluid) {
        let n = 0; for (let r = 0; r < 4; r++) if (game.ore[i + DX[r] + DY[r] * W] === ore) n++;
        const cnt = n === 4 ? 4 : n >= 2 ? 3 : 2, a0 = hash(x, y, 9) * 6.28;
        for (let k = 0; k < cnt; k++) {
          const a = a0 + k * 1.75 + hash(x, y, k) * 0.7, d = 0.24 + hash(x, y, k + 20) * 0.16, v = (hash(x, y, k + 40) * NUGGETS) | 0, z = 0.2 + hash(x, y, k + 60) * 0.2;
          dec.sprite((isShard[ore] ? S.shards : S.nuggets)[v], x + 0.5 + Math.cos(a) * d, y + 0.5 + Math.sin(a) * d, 0, nugCol[ore][(hash(x, y, k + 80) * 3) | 0], z * 1.5);
        }
      } else if (!ter) {
        const h = hash(x, y, 1);
        if (h < 0.004) dec.sprite(S.craters[h < 0.002 ? 0 : 1], x + 0.5, y + 0.5, hash(x, y, 4) * 0.4, WHITE_PX, 0.8 + hash(x, y, 2) * 1.8);
        else if (h < 0.022) dec.sprite(S.nuggets[(hash(x, y, 5) * NUGGETS) | 0], x + hash(x, y, 6), y + hash(x, y, 7), 0, PEBBLE[h < 0.012 ? 0 : 1], 0.12 + hash(x, y, 3) * 0.22);
      }
    } else {
      const e = game.ents[id];
      if (e) {
        const t = info[e.type], birth = births[id], young = now - birth < 0.6; types[id] = e.type + 1; bod.birth = pip.birth = young ? birth : OLD; if (young) ch.young = Math.max(ch.young, birth + 0.7);
        if (t.carries || t.pipe || t.pipeEnd) o = 255;
        if (e.x === x && e.y === y) {
          const s = t.size, cx = x + s / 2, cy = y + s / 2;
          if (t.carries) {
            belts.push(id); beltBuf[nb++] = x; beltBuf[nb++] = y; const code = beltCode(game, info, e, t); loose[id] = t.kind === 'belt' && (code & 512) ? 1 : 0; beltBuf[nb++] = code; beltBuf[nb++] = young ? 16 + Math.floor((birth * 30) % 60000) : 0;
            if (t.junction) { bod.sprite(t.body, cx, cy); bod.sprite(t.glyph, cx, cy - 0.05, e.rot * Math.PI / 2); mach.push(id); }
            else if (t.kind === 'bridge') { const hr = e.isExit ? (e.rot + 2) & 3 : e.rot, a = e.rot * Math.PI / 2; bod.sprite(S.hoods[t.tier * 4 + hr], cx, cy); bod.sprite(S.arrowT, cx + DX[hr] * 0.22, cy + DY[hr] * 0.22 - 0.045, a); }
          } else if (t.pipe) { const m = pipeMask(game, info, x, y); pipes.push(id, x, y, m, e.net); pip.sprite(S.pipes[m], cx, cy); pip.sprite(S.flows[m], cx, cy, e.net & 4095, WHITE_PX, 1, 3); }
          else if (t.pipeEnd) { const m = 1 << ((e.rot + 2) & 3); pipes.push(id, x, y, m, e.net); pip.sprite(S.pipes[m], cx, cy); pip.sprite(S.flows[m], cx, cy, e.net & 4095, WHITE_PX, 1, 3); bod.sprite(S.phoods[e.rot], cx, cy); }
          else mach.push(id);
        }
      }
    }
    occ[(y - y0) * CS + x - x0] = o;
  }
  // shadows below all bodies of the chunk
  if (shadows) for (const id of mach) { const e = game.ents[id], t = info[e.type]; if (t.junction) continue; const h = t.size / 2; bod.birth = now - births[id] < 0.6 ? births[id] : OLD; const k = t.kind === 'pylon' && t.size === 1 ? 0.24 : h - 0.12; bod.box(e.x + h + 0.15, e.y + h + 0.2, k, k, t.key === 'reactor' ? 1.4 : t.key === 'tank' ? 1.3 : 0.3, SHADOW, 0.17); }
  for (const id of mach) {
    const e = game.ents[id], t = info[e.type]; if (t.junction) continue; const h = t.size / 2, x = e.x + h, y = e.y + h;
    bod.birth = flat.birth = now - births[id] < 0.6 ? births[id] : OLD;
    bod.sprite(t.body, x, y);
    if (t.kind !== 'pylon' || t.size > 1) { if (shadows) flat.box(x + 0.22, y + 0.28, h - 0.1, h - 0.1, 0.35, SHADOW, 0.2); }
    flat.sprite(t.map, x, y);
    if (t.port) { const p = h - 0.17, q = ((t.size - 1) >> 1) + 0.5 - h, c = DX[e.rot], s = DY[e.rot]; bod.sprite(S.port, x + p * c - q * s, y + p * s + q * c, e.rot * Math.PI / 2); }
  }
  bod.birth = flat.birth = pip.birth = OLD;
  ch.belts = orderBelts(game, info, belts); ch.mach = mach; ch.pipes = pipes; ch.nBelt = nb / 4;
  let tot = 0; for (let s = 0; s < SEC; s++) { ch.off[s] = tot; ch.cnt[s] = secs[s].n; tot += secs[s].n; }
  return { secs, beltBuf, nb };
}
const PEBBLE = [rgba('#a8644f'), rgba('#d9a083')];

// ---------------------------------------------------------------- world textures
function blur(a, W, H, k0, k1) { // separable 3-tap
  const t = new Float32Array(a.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; t[i] = a[i] * k0 + (a[x ? i - 1 : i] + a[x < W - 1 ? i + 1 : i]) * k1; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; a[i] = t[i] * k0 + (t[y ? i - W : i] + t[y < H - 1 ? i + W : i]) * k1; }
}
function wide(a, W, H, r) { // box blur
  const t = new Float32Array(a.length), n = 1 / (2 * r + 1), at = (v, m) => (v < 0 ? 0 : v > m ? m : v);
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * W + at(x, W - 1)]; for (let x = 0; x < W; x++) { t[y * W + x] = s * n; s += a[y * W + at(x + r + 1, W - 1)] - a[y * W + at(x - r, W - 1)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[at(y, H - 1) * W + x]; for (let y = 0; y < H; y++) { a[y * W + x] = s * n; s += t[at(y + r + 1, H - 1) * W + x] - t[at(y - r, H - 1) * W + x]; } }
}
// Smooth fields at 2 texels a tile: R water, G rock, B oil, A distance into a lake. Cubic B-spline upsampling rounds the tile corners.
export function worldFields(game) {
  const W = game.W, H = game.H, N = W * H, src = [0, 1, 2, 3].map(() => new Float32Array(N)), oil = ORES.findIndex((o) => o && o.fluid);
  for (let i = 0; i < N; i++) { const t = game.terrain[i]; if (t === 1) src[0][i] = src[3][i] = 1; else if (t === 2) src[1][i] = 1; if (game.ore[i] === oil) src[2][i] = 1; }
  for (let k = 0; k < 3; k++) blur(src[k], W, H, 0.5, 0.25); wide(src[3], W, H, 3); wide(src[3], W, H, 2);
  const out = new Uint8Array(N * 16), w2 = W * 2, row = new Float32Array(w2 * H);
  for (let k = 0; k < 4; k++) {
    const a = src[k];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * W, i = o + x, l = x ? i - 1 : i, r = x < W - 1 ? i + 1 : i; row[y * w2 + x * 2] = a[i] * 0.6146 + a[l] * 0.3151 + a[r] * 0.0703; row[y * w2 + x * 2 + 1] = a[i] * 0.6146 + a[r] * 0.3151 + a[l] * 0.0703; }
    for (let y = 0; y < H; y++) { const u = (y ? y - 1 : y) * w2, m = y * w2, d = (y < H - 1 ? y + 1 : y) * w2; for (let x = 0; x < w2; x++) { const A = row[u + x], B = row[m + x] * 0.6146, C = row[d + x]; out[(y * 2 * w2 + x) * 4 + k] = 255 * (B + A * 0.3151 + C * 0.0703); out[((y * 2 + 1) * w2 + x) * 4 + k] = 255 * (B + C * 0.3151 + A * 0.0703); } }
  }
  // premultiplied ore colour
  const ch = [0, 1, 2, 3].map(() => new Float32Array(N)); for (let i = 0; i < N; i++) { const o = game.ore[i], c = o && o !== oil ? oreColors[o] : null; if (c) { ch[0][i] = c[0]; ch[1][i] = c[1]; ch[2][i] = c[2]; ch[3][i] = 255; } }
  const oreTex = new Uint8Array(N * 4); for (let k = 0; k < 4; k++) { blur(ch[k], W, H, 0.5, 0.25); for (let i = 0; i < N; i++) oreTex[i * 4 + k] = ch[k][i]; }
  return { field: out, ore: oreTex };
}
// Tileable noise: R broad, G medium, B fine.
export function noiseTexture(n = 256) {
  const out = new Uint8Array(n * n * 4), ss = (t) => t * t * (3 - 2 * t);
  const oct = (f, seed, amp, dst) => { for (let y = 0; y < n; y++) { const v = (y / n) * f, j = v | 0, b = ss(v - j); for (let x = 0; x < n; x++) { const u = (x / n) * f, i = u | 0, a = ss(u - i), i1 = (i + 1) % f, j1 = (j + 1) % f; dst[y * n + x] += amp * ((hash(i, j, seed) * (1 - a) + hash(i1, j, seed) * a) * (1 - b) + (hash(i, j1, seed) * (1 - a) + hash(i1, j1, seed) * a) * b); } } };
  [[5, 11, 0.6, 11, 12, 0.27, 23, 13, 0.13], [9, 21, 0.62, 19, 22, 0.28, 41, 23, 0.1], [64, 31, 0.6, 128, 32, 0.4, 31, 33, 0]].forEach((o, k) => { const d = new Float32Array(n * n); for (let q = 0; q < 9; q += 3) oct(o[q], o[q + 1], o[q + 2], d); let lo = 9, hi = -9; for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; } for (let i = 0; i < d.length; i++) out[i * 4 + k] = ((d[i] - lo) / (hi - lo)) * 255; });
  for (let i = 3; i < out.length; i += 4) out[i] = 255; return out;
}
