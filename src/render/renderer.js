// WebGL2 renderer. Draw order: ground, decals, belts, pipes, belt items, light pools, buildings, moving parts, map signs, wires,
// smoke, cloud shadows, overlays.
// Static geometry lives in per-chunk buffers (chunks.js); this file owns GL state and everything that changes per frame.
import { ITEMS, FLUIDS, RECIPES, B as B_ } from '../data.js';
import { DX, DY, outPort } from '../geom.js';
import { buildAtlas, icon } from './atlas.js';
import { BELT_TINT, toRGB, mix } from './art.js';
import { beltPoint, P } from './beltpath.js';
import * as sh from './shaders.js';
import { Particles, SMOKE, SPARK, DUST, RING } from './particles.js';
import { Launches } from './launch.js';
import { aircraftAt, tripTicks } from './aircraft.js';
import { Sky } from './weather.js';
import { CS, Writer, WORDS, OLD, WHITE_PX, rgba, typeInfo, buildChunk, pipeMask, worldFields, noiseTexture } from './chunks.js';

const ST = { WORKING: 0, IDLE: 1, FULL: 2, NO_POWER: 3, NO_RECIPE: 4, LOW_POWER: 5, NO_FUEL: 6, NO_ORE: 7, NO_LINK: 8, OFF: 9 }; // as in the contract
const BADGE = ['', 'idle', 'full', 'power', 'recipe', 'low', 'fuel', 'ore', 'link', 'off'];
const HP = Math.PI / 2, TAU = Math.PI * 2;
const COL = { ok: '#37c9bd', bad: '#ff5c48', plan: '#bfe3f2' };
const C = {
  ok: rgba(COL.ok, 0.8), bad: rgba(COL.bad, 0.8), plan: rgba(COL.plan, 0.42), okLine: rgba('#7ff0e6', 0.95), badLine: rgba('#ff8a72', 0.95), white: rgba('#fff8ee', 0.95), sel: rgba('#7ff0e6', 1), selFill: rgba('#37c9bd', 0.18),
  wire: rgba('#3a2a40', 0.9), wireSh: rgba('#4a1c2c', 0.22), shadow: rgba('#3a1626', 0.35), veil: rgba('#2a2130', 0.5), smoke: rgba('#efe4e0', 0.34), dark: rgba('#2a2130', 0.82),
  lime: rgba('#cbe85a', 0.95), limeFill: rgba('#b9d84a', 1), veilOff: rgba('#2a1a30', 0.42), dotBad: rgba('#ff5c48', 1), dotWarn: rgba('#ffb03a', 1), dotRim: rgba('#2a1a30', 0.75), under: rgba('#2a1a30', 0.4), chev: rgba('#eafffc', 0.95),
  warm: rgba('#ff8f3c', 1), arc: rgba('#ffb45e', 1), pinkGlow: rgba('#ff6fc4', 1), tealGlow: rgba('#3fe0d2', 1), limeGlow: rgba('#a8d23a', 1),
  puff: rgba('#f3e8e2', 0.52), soot: rgba('#8a7683', 0.5), steam: rgba('#ffffff', 0.5), spark: rgba('#ffc861', 1) & 0xffffff, sparkBlue: rgba('#cfe4ff', 1) & 0xffffff, sparkPink: rgba('#ff9db8', 1) & 0xffffff, dust: rgba('#f0c6aa', 0.62), dustDark: rgba('#dba488', 0.55), flash: rgba('#fff4e6', 0.55), ringTeal: rgba('#7ff0e6', 0.55),
  fireA: rgba('#ff7a33', 1), fireB: rgba('#ffd36b', 1), bubble: rgba('#d6f7d0', 0.85), laser: rgba('#ff5f86', 0.9), laserB: rgba('#ffd0dc', 1), pulse: rgba('#ffffff', 0.5), pink: rgba('#fbd3ea', 1), cap: rgba('#5b62c4', 0.8), charge: rgba('#7fe39a', 1), chargeGlow: rgba('#6fe08f', 1),
};
const fade = (col, a) => { const k = a < 0 ? 0 : a > 1 ? 1 : a; return (((col >>> 24) * k) << 24 | (((col >>> 16) & 255) * k) << 16 | (((col >>> 8) & 255) * k) << 8 | ((col & 255) * k)) >>> 0; };
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v), ramp = (a, b, v) => clamp01((v - a) / (b - a));
const PAL_N = 64, SILO = B_.silo;

export class Renderer {
  constructor(canvas, game) {
    this.canvas = canvas; this.stats = { sprites: 0, drawCalls: 0, cpuMs: 0 }; this.dpr = 1; this.cssW = canvas.clientWidth || 800; this.cssH = canvas.clientHeight || 600;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl; this.lost = false; this.lastTime = 0; this.lastSim = 0;
    this.A = new Writer(4096); this.B = new Writer(1024); this.F = new Writer(256); /* what flies: above the factory, inside the storm */ this.wires = new Writer(256); this.items = new Float32Array(3 * 16384); this.gb = new Uint16Array(4 * 256);
    this.G = new Writer(256); this.settings = { particles: true, shadows: true, motion: true }; this.shadowsWere = true;
    this.lean = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; this.fx = new Particles(this.lean ? 1200 : 3072); this.launch = new Launches(this.fx); this.sky = new Sky();
    this.fields = []; this.fieldsAt = -1; this.flight = {}; this.spin = {}; // airfields, and scratch space for their aircraft
    this.births = new Float32Array(1024).fill(OLD); this.types = new Uint8Array(1024); this.loose = new Uint8Array(1024); this.seen = new Uint32Array(1024); this.frameNo = 0; this.opt = { births: null, types: null, loose: null, now: 0, shadows: true };
    this.fades = Array.from({ length: 48 }, () => ({ type: 0, x: 0, y: 0, t: 9 })); this.fadeAt = 0; this.burst = 0; this.wave = { x: 0, y: 0, t: -9 }; this.eye = { x: 0, y: 0, zoom: 1 }; this.corePulse = 9; this.drift = { x: 0, y: 0 }; this.beat = 1 / 60; this.air = 1; this.airy = true;
    this.act = new Float32Array(1024); this.phase = new Float32Array(1024); this.aux = new Float32Array(1024); this.badge = new Float32Array(1024); this.last = new Float32Array(1024); this.owner = new Uint8Array(1024);
    this.vis = [];
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.initGL(); this.setGame(this.game); });
    this.initGL(); if (game) this.setGame(game);
  }

  // ------------------------------------------------------------ setup
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram(), n = ITEMS.length;
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s.replaceAll('ITEMN', n)); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const a = gl.getActiveUniform(p, i), nm = a.name.replace('[0]', ''); u[nm] = gl.getUniformLocation(p, a.name); }
    gl.useProgram(p); ['uAtlas', 'uPal', 'uNoise', 'uField', 'uOre', 'uOcc', 'uTex'].forEach((s, i) => { if (u[s]) gl.uniform1i(u[s], i); });
    return { p, u };
  }
  texture(unit, w, h, data, { linear = true, repeat = false, r8 = false, mips = false } = {}) {
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (data instanceof HTMLCanvasElement) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
    else gl.texImage2D(gl.TEXTURE_2D, 0, r8 ? gl.R8 : gl.RGBA8, w, h, 0, r8 ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, data);
    const f = linear ? gl.LINEAR : gl.NEAREST, wr = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
    if (mips) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, repeat ? 8 : 4); gl.generateMipmap(gl.TEXTURE_2D); }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : f);
    return t;
  }
  initGL() {
    const gl = this.gl; this.chunks = null; this.world = null;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.pGround = this.program(sh.groundVS, sh.groundFS); this.pUber = this.program(sh.uberVS, sh.uberFS); this.pBelt = this.program(sh.beltVS, sh.beltFS); this.pItem = this.program(sh.itemVS, sh.itemFS); this.pCover = this.program(sh.groundVS, sh.coverFS); this.pAir = this.program(sh.groundVS, sh.airFS);
    const big = (globalThis.devicePixelRatio || 1) > 1.4 && (navigator.deviceMemory || 8) >= 8 && !matchMedia('(pointer: coarse)').matches;
    const at = buildAtlas(big ? 160 : 128, Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)));
    this.texture(0, 0, 0, at.canvas, { mips: true }); at.canvas.width = at.canvas.height = 1; // free the bitmap
    const s = at.sprites, list = (p, n) => Array.from({ length: n }, (_, i) => s[p + i]);
    this.S = { ...s, nuggets: list('nugget:', 4), shards: list('shard:', 4), craters: list('crater:', 2), pipes: list('pipe:', 16), flows: list('flow:', 16), phoods: list('phood:', 4), hoods: Array.from({ length: 12 }, (_, i) => s[`hood:${i >> 2}:${i & 3}`]), items: ITEMS.map((d, i) => s['item:' + i]), fluids: FLUIDS.map((d, i) => s['fluid:' + i]), badges: BADGE.map((n) => s['badge:' + n]) };
    this.info = typeInfo(s);
    this.pal = new Uint8Array(PAL_N * PAL_N * 4); this.palTex = this.texture(1, PAL_N, PAL_N, this.pal, { linear: false });
    this.texture(2, 256, 256, noiseTexture(), { repeat: true, mips: true });
    const q = this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.fx.initGL(gl, (a, b) => this.program(a, b), q); this.sky.initGL(gl, (a, b) => this.program(a, b), (b, k) => this.vao(b, k)); this.bL = gl.createBuffer();
    this.vQuad = this.vao(null); this.bA = gl.createBuffer(); this.bB = gl.createBuffer(); this.bF = gl.createBuffer(); this.bW = gl.createBuffer(); this.bI = gl.createBuffer(); this.bG = gl.createBuffer();
    this.vA = this.vao(this.bA, 'u'); this.vB = this.vao(this.bB, 'u'); this.vF = this.vao(this.bF, 'u'); this.vL = this.vao(this.bL, 'u'); this.vW = this.vao(this.bW, 'u'); this.vI = this.vao(this.bI, 'i'); this.vG = this.vao(this.bG, 'b');
    const uv = new Float32Array(ITEMS.length * 4), co = new Float32Array(ITEMS.length * 3); ITEMS.forEach((d, i) => { if (!d) return; const p = this.S.items[i]; uv.set([p.u0, p.v0, p.u1, p.v1], i * 4); co.set(toRGB(mix(d.color, '#f3ece4', 0.2)).map((v) => v / 255), i * 3); });
    gl.useProgram(this.pItem.p); gl.uniform4fv(this.pItem.u.uUV, uv); gl.uniform3fv(this.pItem.u.uCol, co);
    gl.useProgram(this.pBelt.p); gl.uniform3fv(this.pBelt.u.uTint, BELT_TINT.flatMap((c) => toRGB(c).map((v) => v / 255)));
  }
  vao(buf, kind, off = 0) {
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    if (buf) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); const a = (i, n, t, norm, st, o) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, norm, st, o); gl.vertexAttribDivisor(i, 1); };
      if (kind === 'u') { const st = WORDS * 4; off *= st; a(1, 2, gl.FLOAT, false, st, off); a(2, 2, gl.FLOAT, false, st, off + 8); a(3, 4, gl.FLOAT, false, st, off + 16); a(4, 4, gl.UNSIGNED_BYTE, true, st, off + 32); a(5, 3, gl.FLOAT, false, st, off + 36); }
      else if (kind === 'b') a(1, 4, gl.UNSIGNED_SHORT, false, 8, 0); else a(1, 3, gl.FLOAT, false, 12, 0); }
    gl.bindVertexArray(null); return v;
  }

  setGame(game) {
    this.game = game; if (this.lost) return; const gl = this.gl, W = game.W, H = game.H;
    if (this.chunks) for (const c of this.chunks) if (c) { gl.deleteBuffer(c.vbo); gl.deleteBuffer(c.bvbo); c.vaos.forEach((v) => gl.deleteVertexArray(v)); gl.deleteVertexArray(c.bvao); }
    if (this.world) this.world.forEach((t) => gl.deleteTexture(t));
    const f = worldFields(game);
    this.world = [this.texture(3, W * 2, H * 2, f.field), this.texture(4, W, H, f.ore), this.occTex = this.texture(5, W, H, new Uint8Array(W * H), { r8: true }), this.covTex = this.texture(6, W, H, null)];
    this.cov = new Uint8Array(W * H * 4); this.covAt = -9; this.nx = Math.ceil(W / CS); this.ny = Math.ceil(H / CS); this.chunks = new Array(this.nx * this.ny).fill(null);
    this.owner.fill(0); this.badge.fill(0); this.act.fill(0); this.version = -1; this.wireKey = NaN; this.launch.clear(); this.sky.reset(); this.fx.reset(); this.births.fill(OLD); this.types.fill(0); for (const f of this.fades) f.t = 9; this.corePulse = 9; this.lastSim = game.tickCount / 30; game.dirtyChunks.clear();
  }
  resize(w, h, dpr = 1) { this.cssW = w; this.cssH = h; this.dpr = dpr; const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr)); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } }
  icon(kind, id, px) { return icon(kind, id, px, globalThis.devicePixelRatio || this.dpr); }

  rebuild(i) {
    const gl = this.gl; let c = this.chunks[i];
    if (!c) c = this.chunks[i] = { cx: i % this.nx, cy: (i / this.nx) | 0, vbo: gl.createBuffer(), bvbo: gl.createBuffer(), vaos: [], bvao: null, off: [0, 0, 0, 0], cnt: [0, 0, 0, 0], occ: new Uint8Array(CS * CS), belts: null, mach: null, pipes: null, nBelt: 0 };
    const o = this.opt; o.births = this.births; o.types = this.types; o.loose = this.loose; o.now = this.settings.motion ? this.fx.wall : 1e9; o.shadows = this.settings.shadows;
    const r = buildChunk(this.game, this.info, this.S, c, o); let tot = 0; for (const s of r.secs) tot += s.n;
    gl.bindBuffer(gl.ARRAY_BUFFER, c.vbo); gl.bufferData(gl.ARRAY_BUFFER, tot * WORDS * 4, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 4; k++) if (c.cnt[k]) gl.bufferSubData(gl.ARRAY_BUFFER, c.off[k] * WORDS * 4, r.secs[k].f, 0, c.cnt[k] * WORDS);
    for (const v of c.vaos) gl.deleteVertexArray(v); for (let k = 0; k < 4; k++) c.vaos[k] = this.vao(c.vbo, 'u', c.off[k]);
    gl.bindBuffer(gl.ARRAY_BUFFER, c.bvbo); gl.bufferData(gl.ARRAY_BUFFER, r.beltBuf, gl.DYNAMIC_DRAW, 0, r.nb); if (!c.bvao) c.bvao = this.vao(c.bvbo, 'b');
    gl.activeTexture(gl.TEXTURE5); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, c.cx * CS, c.cy * CS, CS, CS, gl.RED, gl.UNSIGNED_BYTE, c.occ);
  }
  // A pipe's look depends on neighbours and network ids that may change without its chunk being touched.
  pipesStale(c) { const p = c.pipes, g = this.game; for (let i = 0; i < p.length; i += 5) { const e = g.ents[p[i]]; if (!e || e.net !== p[i + 4] || (this.info[e.type].pipe && pipeMask(g, this.info, p[i + 1], p[i + 2]) !== p[i + 3])) return true; } return false; }

  // ------------------------------------------------------------ cached network data
  updatePalette(overlay) {
    const p = this.pal, g = this.game; let ch = this.palOv !== overlay; this.palOv = overlay;
    for (const [id, n] of g.nets) { const i = (id & 4095) * 4, f = n.amount > 0.01 || overlay ? n.fluid : 0, c = f ? toRGB(f === 2 ? (overlay ? '#9a7350' : '#120b17') : FLUIDS[f].color) : null, a = c ? 255 : overlay ? 254 : 0, r = c ? c[0] : overlay ? 150 : 0, gr = c ? c[1] : overlay ? 140 : 0, b = c ? c[2] : overlay ? 160 : 0;
      if (p[i] !== r || p[i + 1] !== gr || p[i + 2] !== b || p[i + 3] !== a) { p[i] = r; p[i + 1] = gr; p[i + 2] = b; p[i + 3] = a; ch = true; } }
    if (ch) { const gl = this.gl; gl.activeTexture(gl.TEXTURE1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PAL_N, PAL_N, gl.RGBA, gl.UNSIGNED_BYTE, p); }
  }
  updateWires() { // nearest-neighbour spanning tree per power network, only when the set of pylons changed
    const g = this.game, ents = g.ents; let key = 7; const ps = [];
    for (let i = 1; i < ents.length; i++) { const e = ents[i]; if (e && this.info[e.type].kind === 'pylon') { ps.push(e); key = (key * 31 + i * 7 + e.x * 1009 + e.y * 9176 + e.pnet * 131) % 2147483647; } }
    this.pylons = ps; if (key === this.wireKey) return; this.wireKey = key;
    const grid = new Map(), K = 20; ps.forEach((e, i) => { const k = (((e.y / K) | 0) << 10) | ((e.x / K) | 0); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i); });
    const ed = []; ps.forEach((e, i) => { const X = (e.x / K) | 0, Y = (e.y / K) | 0, b = this.info[e.type].b; for (let y = Y - 1; y <= Y + 1; y++) for (let x = X - 1; x <= X + 1; x++) for (const j of grid.get((y << 10) | x) || []) { if (j <= i) continue; const f = ps[j], fb = this.info[f.type].b; if (f.pnet !== e.pnet) continue; const d = Math.hypot(e.x + b.size / 2 - f.x - fb.size / 2, e.y + b.size / 2 - f.y - fb.size / 2); if (d <= Math.min(b.link, fb.link) + 1e-6) ed.push([d, i, j]); } });
    ed.sort((a, b) => a[0] - b[0]); const up = ps.map((_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, w = this.wires; w.n = 0;
    for (const [d, i, j] of ed) { const a = find(i), b = find(j); if (a === b) continue; up[a] = b; const p = ps[i], q = ps[j], x0 = p.x + this.info[p.type].size / 2, y0 = p.y + this.info[p.type].size / 2, x1 = q.x + this.info[q.type].size / 2, y1 = q.y + this.info[q.type].size / 2; this.wire(w, x0, y0, x1, y1, d, C.wire); }
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.bW); gl.bufferData(gl.ARRAY_BUFFER, w.f, gl.DYNAMIC_DRAW, 0, w.n * WORDS);
  }
  wire(w, x0, y0, x1, y1, d, col) { let a = Math.atan2(y1 - y0, x1 - x0); if (Math.cos(a) < 0) a += Math.PI; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, sag = Math.cos(a) * d * 0.045; w.push(cx + 0.12, cy + 0.3, d / 2, 0, sag, 0.03, 0, 0, C.wireSh, a, 4); w.push(cx, cy, d / 2, 0, sag, 0.024, 0, 0, col, a, 4); }
  updateCoverage(time, extra) {
    if (time - this.covAt < 0.5 && time >= this.covAt && !extra && this.covV === this.game.version) return; this.covAt = time; this.covV = this.game.version;
    const g = this.game, W = g.W, H = g.H, o = this.cov, gl = this.gl; o.fill(0);
    const put = (e, b, c) => { const x1 = Math.min(W, e.x + b.size + b.cover), y1 = Math.min(H, e.y + b.size + b.cover); for (let y = Math.max(0, e.y - b.cover); y < y1; y++) for (let x = Math.max(0, e.x - b.cover), i = (y * W + x) * 4; x < x1; x++, i += 4) { o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = 255; } };
    for (const e of this.pylons) { const n = g.powerNets.get(e.pnet), s = !n || !n.capacity ? '#8a7d94' : n.sat >= 0.999 ? '#37c9bd' : n.sat >= 0.5 ? '#ffb84d' : '#ff5c48'; put(e, this.info[e.type].b, toRGB(s)); }
    gl.activeTexture(gl.TEXTURE6); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, o);
  }
  growIds(n) { let c = this.act.length; if (n < c) return; while (c <= n) c *= 2; for (const k of ['act', 'phase', 'aux', 'badge', 'last', 'owner', 'births', 'types', 'loose', 'seen']) { const a = new this[k].constructor(c); if (k === 'births') a.fill(OLD); a.set(this[k]); this[k] = a; } }

  // ------------------------------------------------------------ frame
  /** Game events, as they happen. Only one-shot effects start here; the state of the world is always read from the game. */
  onEvent(ev) {
    if (!this.game || this.lost) return; const g = this.game, fx = this.fx, set = this.settings;
    if (ev.t === 'built') {
      const e = g.ents[ev.id]; if (!e) return; this.growIds(ev.id + 1); const w = this.wave, now = fx.wall;
      if (now > w.t) { w.x = e.x; w.y = e.y; } w.t = now; // a blueprint springs up as a wave from its first building
      const d = Math.min(0.5, Math.hypot(e.x - w.x, e.y - w.y) * 0.014); this.births[ev.id] = now + d; this.fresh = true;
      if (set.particles) this.puff(e.x, e.y, this.info[e.type].size, d, true);
    } else if (ev.t === 'removed') {
      const t = this.types[ev.id]; if (!t) return; const f = this.fades[this.fadeAt++ % this.fades.length]; f.type = t - 1; f.x = ev.x; f.y = ev.y; f.t = 0; this.types[ev.id] = 0; this.births[ev.id] = OLD;
      if (set.particles) this.puff(ev.x, ev.y, this.info[t - 1].size, 0, false);
    } else if (ev.t === 'launch' || ev.t === 'mission') {
      const h = this.info[SILO].size / 2, r = ev.key ? RECIPES.find((q) => q.key === ev.key) : null; this.launch.start(ev.x + h, ev.y + h, ev.final || (r && r.mission && r.mission.final), ev.t === 'mission');
    } else if (ev.t === 'goal' || ev.t === 'order' || ev.t === 'research' || ev.t === 'win' || ev.t === 'finale') this.corePulse = 0;
  }
  /** Dust from under the edges of a building. delay: seconds until it starts. */
  puff(x, y, s, delay, placed) {
    if (this.zoomNow < 9 || this.burst > 260 || x + s < this.vx0 || x > this.vx1 || y + s < this.vy0 || y > this.vy1) return;
    const fx = this.fx, n = s === 1 ? 3 : 3 + s * 3, h = s / 2, k = placed ? 1 : 0.7; this.burst += n;
    for (let i = 0; i < n; i++) {
      const a = ((i + Math.random() * 0.8) / n) * TAU, c = Math.cos(a), q = Math.sin(a), m = h * 0.92 / Math.max(Math.abs(c), Math.abs(q)), v = (1.2 + Math.random() * 1.4) * (0.8 + s * 0.3) * k;
      fx.add(DUST, x + h + c * m, y + h + q * m, c * v, q * v, 0.5 + Math.random() * 0.4 + s * 0.06, 0.08 + s * 0.03, 0.24 + s * 0.12 + Math.random() * 0.1, i & 1 ? C.dust : C.dustDark, 1, -delay - (placed ? 0.06 : 0), 3);
    }
  }

  draw(cam0, alpha, view, time) {
    if (this.lost || !this.game) return; const t0 = performance.now(), gl = this.gl, g = this.game, set = this.settings;
    if (gl.isContextLost()) return;
    const cam = this.eye; cam.x = cam0.x; cam.y = cam0.y; cam.zoom = cam0.zoom;
    // Simulated time drives machines and belts, so they follow pause and fast forward; clock time drives water and UI pulses.
    const sim = (g.tickCount + alpha) / 30, dts = Math.min(0.5, Math.max(0, sim - this.lastSim)), dt = Math.min(0.1, Math.max(0, time - this.lastTime)); this.lastSim = sim; this.lastTime = time;
    const fx = this.fx, G = this.G, A = this.A, B = this.B; this.frameNo++; this.burst = 0;
    fx.update(Math.min(dts, dt * 1.6), dt); this.launch.update(dt, set.particles, this.lean); this.corePulse += dt; // smoke hurries a little at 4x, no more
    this.beat += (dt - this.beat) * 0.02; if (this.beat > 1 / 34) this.airy = false; else if (this.beat < 1 / 50) this.airy = true; this.air += ((this.airy ? 1 : 0) - this.air) * Math.min(1, dt * 1.5); // struggling machines lose the clouds
    const sky = this.sky; sky.update(g, cam, dt, set.motion);
    if (set.motion) { this.drift.x += sky.wind.x * 1.6 * dt; this.drift.y += sky.wind.y * 1.6 * dt; const k = this.launch.shake * 1.6 / cam.zoom; if (k > 0) { cam.x += Math.sin(time * 71) * k; cam.y += Math.sin(time * 83 + 1) * k; } }
    const zoom = cam.zoom, px = zoom * this.dpr, W = this.canvas.width, H = this.canvas.height, hw = W / px / 2, hh = H / px / 2, sx = 1 / hw, sy = -1 / hh;
    const x0 = cam.x - hw, x1 = cam.x + hw, y0 = cam.y - hh, y1 = cam.y + hh, ov = view.overlay || 'none'; this.zoomNow = zoom; this.vx0 = x0; this.vx1 = x1; this.vy0 = y0; this.vy1 = y1;
    const st = this.stats; st.sprites = st.drawCalls = 0; this.growIds(g.ents.length);
    // Levels of detail follow device pixels per tile: `map` 1 = plain signs, 0 = full drawings; `far` 1 = ore as flat colour, 0 = nuggets.
    const mz = ramp(6.6, 8.6, px), map = 1 - mz * mz * (3 - 2 * mz), far = 1 - ramp(8, 14, px); this.map = map;

    // chunks: rebuild touched ones, build new ones as they come into view (a few per frame)
    if (this.shadowsWere !== set.shadows) { this.shadowsWere = set.shadows; for (let i = 0; i < this.chunks.length; i++) if (this.chunks[i]) this.rebuild(i); }
    if (g.dirtyChunks.size) { for (const i of g.dirtyChunks) if (this.chunks[i]) this.rebuild(i); g.dirtyChunks.clear(); }
    const cx0 = Math.max(0, Math.floor((x0 - 5) / CS)), cx1 = Math.min(this.nx - 1, Math.floor((x1 + 1) / CS)), cy0 = Math.max(0, Math.floor((y0 - 5) / CS)), cy1 = Math.min(this.ny - 1, Math.floor((y1 + 1) / CS));
    const vis = this.vis; vis.length = 0; const vch = this.version !== g.version;
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) { const i = y * this.nx + x; let c = this.chunks[i]; if (!c) { if (performance.now() - t0 > 12) continue; this.rebuild(i); c = this.chunks[i]; } else if ((c.young && fx.wall > c.young) || (vch && c.pipes.length && this.pipesStale(c))) this.rebuild(i); vis.push(c); }
    if (vch) this.updateWires(); this.version = g.version;
    this.updatePalette(ov === 'fluid');

    // per-frame data
    const nItems = zoom > 4.2 ? this.collectItems(alpha, x0 - 0.5, x1 + 0.5, y0 - 0.5, y1 + 0.5) : 0;
    A.n = B.n = G.n = this.F.n = 0; this.ng = 0; this.pulse = 0.5 + 0.5 * Math.sin(time * 4);
    if (map < 1) this.collectParts(dts, dt, zoom, x0, x1, y0, y1, ov, time); else this.collectFar(dt, zoom, ov, x0, x1, y0, y1);
    this.collectFades(dt); this.collectCapsules(alpha, zoom, dts); this.collectAircraft(alpha, zoom, dts); this.launch.draw(this.F, this.S, time); sky.drawDevil(B, this.S, time); sky.collectLamps(B, g, x0, x1, y0, y1, zoom, time, set.motion); this.collectView(cam, view, zoom, time, x0, x1, y0, y1);
    let cover = ov === 'power' ? 1 : 0; if (!cover && view.ghosts) for (const q of view.ghosts) { const t = this.info[q.type]; if (t && t.kind === 'pylon') { cover = 0.7; break; } if (t && t.needsPower) cover = 0.45; }
    if (!cover && view.hover) { const e = g.ents[view.hover]; if (e && this.info[e.type].kind === 'pylon') cover = 0.7; }
    if (cover) this.updateCoverage(time);

    if (set.particles && set.motion) sky.emit(fx, g, dt, { x0, x1, y0, y1 }, zoom, this.lean);
    const nFinds = sky.collectRelics(this, x0, x1, y0, y1, zoom, time), nLights = sky.collectLights(this, x0, x1, y0, y1, zoom, time);

    // submit
    gl.viewport(0, 0, W, H);
    const use = (p) => { gl.useProgram(p.p); gl.uniform2f(p.u.uCam, cam.x, cam.y); gl.uniform2f(p.u.uScale, sx, sy); if (p.u.uPx) gl.uniform1f(p.u.uPx, px); if (p.u.uWorld) gl.uniform2f(p.u.uWorld, g.W, g.H); if (p.u.uNow) gl.uniform1f(p.u.uNow, set.motion ? fx.wall : 1e6); };
    const inst = (v, n) => { if (n > 0) { gl.bindVertexArray(v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); st.drawCalls++; st.sprites += n; } };
    const sec = (k, a) => { gl.uniform1f(this.pUber.u.uAlpha, a); for (let i = 0; i < vis.length; i++) inst(vis[i].vaos[k], vis[i].cnt[k]); };
    const up = (b, d, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW, 0, n); };
    const full = () => { gl.bindVertexArray(this.vQuad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); st.drawCalls++; };
    gl.disable(gl.BLEND); use(this.pGround); const u = this.pGround.u; gl.uniform1f(u.uTime, set.motion ? time % 3600 : 0); gl.uniform1f(u.uGrid, view.grid ? ramp(7, 16, zoom) : 0); gl.uniform1f(u.uFar, far);
    const gh = view.grid && view.ghosts && view.ghosts.length ? view.ghosts[view.ghosts.length - 1] : null; gl.uniform3f(u.uFocus, gh ? gh.x + 0.5 : 0, gh ? gh.y + 0.5 : 0, gh ? 1 : 0);
    full(); gl.enable(gl.BLEND);
    if (far < 1) { use(this.pUber); sec(0, 1 - far); }
    if (nFinds) { up(sky.bF, sky.finds.f, nFinds * WORDS); use(this.pUber); gl.uniform1f(this.pUber.u.uAlpha, 1); inst(sky.vF, nFinds); }
    use(this.pBelt); gl.uniform1f(this.pBelt.u.uDetail, ramp(8, 15, px)); gl.uniform3f(this.pBelt.u.uPhase, (sim * 4) % 1, (sim * 8) % 1, (sim * 15) % 1); gl.uniform3f(this.pBelt.u.uFlow, (sim * 0.5) % 1, sim % 1, (sim * 1.875) % 1);
    for (let i = 0; i < vis.length; i++) inst(vis[i].bvao, vis[i].nBelt);
    use(this.pUber); sec(1, 1);
    if (nItems) { up(this.bI, this.items, nItems * 3); use(this.pItem); gl.uniform1f(this.pItem.u.uSize, 0.58 + 0.2 * (1 - ramp(5, 12, px))); gl.uniform1f(this.pItem.u.uDot, 1 - ramp(10, 13, px)); gl.uniform1f(this.pItem.u.uAlpha, ramp(4.2, 5.6, zoom)); inst(this.vI, nItems); }
    use(this.pUber); if (G.n) { up(this.bL, G.f, G.n * WORDS); gl.uniform1f(this.pUber.u.uAlpha, 1); inst(this.vL, G.n); }
    if (map < 1) sec(2, 1);
    if (A.n && map < 1) { up(this.bA, A.f, A.n * WORDS); gl.uniform1f(this.pUber.u.uAlpha, 1); inst(this.vA, A.n); }
    if (map > 0) sec(3, map);
    if (this.wires.n && zoom > 5) { gl.uniform1f(this.pUber.u.uAlpha, ramp(5, 16, zoom)); inst(this.vW, this.wires.n); }
    const np = fx.upload(); if (np) { use(fx.p); const q = fx.p.u; gl.uniform2f(q.uClock, fx.sim, fx.wall); gl.uniform2f(q.uWind, sky.wind.x, sky.wind.y); gl.uniform3f(q.uFade, 1, 1, 1); inst(fx.vao, np); }
    const calm = this.air * (1 - sky.storm);
    if (set.shadows && calm > 0.02) { use(this.pAir); gl.uniform2f(this.pAir.u.uDrift, this.drift.x, this.drift.y); gl.uniform2f(this.pAir.u.uAir, 0.17 * calm, set.particles ? 0.08 * calm * (1 - ramp(20, 60, zoom) * 0.6) : 0); full(); }
    const F = this.F; if (F.n) { up(this.bF, F.f, F.n * WORDS); use(this.pUber); gl.uniform1f(this.pUber.u.uAlpha, 1); inst(this.vF, F.n); }
    if (sky.seen) { sky.draw(hw, hh, set.particles); full(); if (nLights) { up(sky.bL, sky.lights.f, nLights * WORDS); use(this.pUber); gl.uniform1f(this.pUber.u.uAlpha, 1); inst(sky.vL, nLights); } }
    if (cover) { use(this.pCover); gl.uniform1f(this.pCover.u.uAlpha, cover); full(); }
    if (this.ng) { up(this.bG, this.gb, this.ng * 4); use(this.pBelt); inst(this.vG, this.ng); }
    if (B.n) { up(this.bB, B.f, B.n * WORDS); use(this.pUber); gl.uniform1f(this.pUber.u.uAlpha, 1); inst(this.vB, B.n); }
    gl.bindVertexArray(null); st.particles = fx.count; st.cpuMs = performance.now() - t0;
  }

  collectItems(alpha, x0, x1, y0, y1) {
    const g = this.game, N = g.beltN, I = g.beltItem, Q = g.beltPos, M = g.beltMove, F = g.beltFrom, loose = this.loose, ents = g.ents, info = this.info, W = g.W, back = 1 - alpha; let out = this.items, n = 0;
    for (const c of this.vis) {
      if (out.length < n + c.belts.length * 12) { const b = new Float32Array(Math.max(out.length * 2, n + c.belts.length * 12)); b.set(out); out = this.items = b; }
      for (let j = 0; j < c.belts.length; j++) {
        const id = c.belts[j], cnt = N[id]; if (!cnt) continue; const e = ents[id]; if (!e) continue; const ex = e.x, ey = e.y; if (ex > x1 || ey > y1 || ex + 1 < x0 || ey + 1 < y0) continue;
        const t = info[e.type], rot = e.rot, bend = e.bend, kind = t.junction ? 2 : t.kind === 'bridge' ? (e.isExit ? 4 : 3) : 1;
        for (let k = id * 4, end = k + cnt; k < end; k++) {
          let p = Q[k] - back * M[k]; const from = kind === 4 ? 0 : F[k];
          if (kind === 2) { if (p > 0.5) p = 0.5; } else if (kind === 3) { if (p > 0.78) continue; } else if (kind === 4 && p < 0.22) continue; // hidden below hoods
          if (loose[id] && p > 0) p -= p * p * 0.27; // the last item stops on the belt, not half off its end
          let bx = ex + 0.5, by = ey + 0.5;
          if (p < 0) { // still on the previous tile: follow that tile's path if it is a curve
            const side = (bend || from) === 0 ? (rot + 2) & 3 : (bend || from) === 1 ? (rot + 3) & 3 : (rot + 1) & 3, qx = ex + DX[side], qy = ey + DY[side];
            const q = qx >= 0 && qy >= 0 && qx < W && qy < g.H ? ents[g.grid[qy * W + qx]] : null;
            if (q && q.bend && q.rot === ((side + 2) & 3)) { beltPoint(q.rot, q.bend, 0, p + 1); out[n++] = qx + 0.5 + P.x; out[n++] = qy + 0.5 + P.y; out[n++] = I[k]; continue; }
          }
          beltPoint(rot, bend, from, p); out[n++] = bx + P.x; out[n++] = by + P.y; out[n++] = I[k];
        }
      }
    }
    return n / 3;
  }

  collectParts(dts, dt, zoom, x0, x1, y0, y1, ov, time) {
    const g = this.game, S = this.S, A = this.A, G = this.G, fx = this.fx, ents = g.ents, ease = 1 - Math.exp(-dts * 5), motion = this.settings.motion;
    const smoky = this.settings.particles && zoom >= 6.5 && dts > 0, sparky = smoky && zoom >= 15, room = fx.room * (zoom < 14 ? 0.6 : 1), lit = zoom > 7 ? ramp(7, 12, zoom) : 0, frame = this.frameNo;
    for (const c of this.vis) for (let m = 0; m < c.mach.length; m++) {
      const id = c.mach[m], e = ents[id]; if (!e) continue; const t = this.info[e.type], h = t.size / 2, x = e.x + h, y = e.y + h;
      if (this.owner[id] !== e.type) { this.owner[id] = e.type; this.phase[id] = (e.x * 7.31 + e.y * 3.77) % 50; this.act[id] = e.active; this.aux[id] = this.last[id] = 0; this.badge[id] = 0; }
      const a = this.act[id] += (e.active - this.act[id]) * ease, p0 = this.phase[id], ph = this.phase[id] = p0 + dts * a;
      if (x + h + 2 < x0 || x - h - 2 > x1 || y + h + 2 < y0 || y - h - 2 > y1) continue;
      const seen = this.seen[id] === frame - 1; this.seen[id] = frame; A.birth = motion ? this.births[id] : OLD;
      const flick = 0.92 + 0.05 * Math.sin(ph * 9) + 0.03 * Math.sin(ph * 23);
      switch (t.key) {
        case 'drill1': A.sprite(S.bit1, x, y - 0.06, ph * 3.2 % TAU); if (sparky && this.due(ph, p0, 1.1, room)) this.grit(e, x, y, h); break;
        case 'drill2': A.sprite(S.bit2, x, y - 0.06, ph * 3.6 % TAU); if (sparky) { if (this.due(ph, p0, 1.5, room)) this.grit(e, x, y, h); if (this.due(ph, p0, 0.45, room)) this.sparks(x, y - 0.06, 0.7, 3, C.spark, 2.2); } break;
        case 'drill3': { A.sprite(S.laser, x, y - 0.06, ph * 2 % TAU); const r = 0.12 + a * (0.13 + 0.025 * Math.sin(ph * 14)); A.glow(x, y - 0.06, 0.95, 0.95, fade(C.sparkPink | 0xff000000, a * 0.55 * flick)); A.box(x, y - 0.06, r * 1.7, r * 1.7, 9, fade(C.laser, 0.25 + 0.5 * a), 0.14); A.box(x, y - 0.06, r, r, 9, C.laserB); if (sparky && this.due(ph, p0, 2.6, room)) this.sparks(x, y - 0.06, 0.1, 2, C.sparkPink, 2.4); break; }
        case 'smelter1': if (lit && a > 0.03) G.glow(x, y + 0.75, 2.1, 1.7, fade(C.warm, 0.25 * a * lit * flick)); this.flame(x, y + 0.5, 0.24, 0.2, a, ph); if (smoky && a > 0.05) this.chimney(x, y - 0.42, ph, p0, 1.5, room, seen, a, C.puff, 0.12, 0.54, 2.8); break;
        case 'smelter2': { const f = 0.9 + 0.07 * Math.sin(ph * 9) + 0.04 * Math.sin(ph * 23); if (lit && a > 0.03) G.glow(x, y, 2.3, 2.3, fade(C.warm, 0.2 * a * lit * flick)); A.box(x, y - 0.07, 0.4 * f, 0.4 * f, 9, fade(C.fireA, 0.25 + 0.75 * a), 0.05); A.box(x - 0.02, y - 0.09, 0.24 * f, 0.24 * f, 9, fade(C.fireB, a), 0.07); if (a > 0.05) A.glow(x, y - 0.08, 0.85, 0.85, fade(C.arc, a * 0.5 * f)); if (sparky && this.due(ph, p0, 0.9, room)) this.sparks(x, y - 0.09, 0.15, 4, C.spark, 3.2); break; }
        case 'smelter3': { const f = 0.9 + 0.08 * Math.sin(ph * 13) + 0.05 * Math.sin(ph * 31); if (lit && a > 0.03) G.glow(x, y, 2.5, 2.5, fade(C.sparkPink | 0xff000000, 0.22 * a * lit * flick)); A.box(x, y - 0.09, 0.42 * f, 0.42 * f, 9, fade(C.laser, 0.2 + 0.65 * a), 0.06); A.box(x, y - 0.09, 0.22 * f, 0.22 * f, 9, fade(C.white, 0.3 + 0.7 * a), 0.08); if (a > 0.05) A.glow(x, y - 0.09, 0.95, 0.95, fade(C.arc, a * 0.5 * f)); if (sparky && this.due(ph, p0, 1.4, room)) this.sparks(x, y - 0.09, 0.15, 3, C.sparkPink, 3.2); break; }
        case 'wind': { const blow = g.sky.gust; A.sprite(S.blades, x + 0.16, y + 0.2, (time * (0.8 + 5 * blow) + id) % TAU, C.veilOff, 1); A.sprite(S.blades, x, y - 0.06, (time * (0.8 + 5 * blow) + id) % TAU); break; }
        case 'greenhouse': if (lit && a > 0.03) G.glow(x, y, 2.9, 2.9, fade(C.limeGlow, 0.2 * a * lit)); { const k = (ph * 0.16) % 1; A.box(x, y - 1.6 + k * 3, 1.6, 0.05, 0.04, fade(C.pulse, 0.55 * a * Math.sin(k * Math.PI)), 0.05); } break;
        case 'habitat': if (lit && a > 0.03) G.glow(x, y, 3.8, 3.8, fade(C.warm, 0.22 * a * lit)); for (let i = 0; i < 4; i++) { const u = i % 2 ? 1 : -1, v = i < 2 ? -1 : 1, on = 0.45 + 0.55 * Math.sin(time * 0.6 + id * 1.7 + i * 1.9) ** 2; for (const q of [-0.26, 0, 0.26]) A.box(x + u * 1.4 + q, y + v * 1.36 + 0.18, 0.07, 0.07, 0.03, fade(C.fireB, a * on)); } break;
        case 'nuclear': if (lit && a > 0.03) G.glow(x, y, 3.6, 3.6, fade(C.limeGlow, 0.32 * a * lit)); if (a > 0.03) { A.glow(x, y - 0.05, 1.25, 1.25, fade(C.limeGlow, a * (0.55 + 0.12 * Math.sin(ph * 3)))); for (let i = 0; i < 6; i++) { const b = i * TAU / 6, l = 0.5 + 0.5 * Math.sin(ph * 2.4 - i); A.box(x + Math.cos(b) * 0.66, y + Math.sin(b) * 0.66 - 0.05, 0.1, 0.1, 9, fade(C.lime, 0.4 + 0.6 * l * a), 0.04); } } if (smoky && a > 0.05) for (const [u, v, q] of [[-1.55, -1.6, 0], [1.55, -1.6, 0.4]]) this.chimney(x + u, y + v, ph + q, p0 + q, 1.6, room, seen, a, C.steam, 0.2, 0.75, 2.8); break;
        case 'assembler1': A.sprite(S.gearA, x, y - 0.1, ph * 1.4 % TAU); this.arm(x - 0.62, y + 0.5, -0.55 + Math.sin(ph * 3.1) * 0.45); break;
        case 'assembler2': A.sprite(S.gearA, x - 0.32, y - 0.2, ph * 2 % TAU); A.sprite(S.gearB, x + 0.56, y + 0.29, 0.2 - ph * 2.5 % TAU); this.arm(x + 0.75, y - 0.72, 2.7 + Math.sin(ph * 4) * 0.4); break;
        case 'assembler3': A.sprite(S.gearC, x, y - 0.08, ph * 3.4 % TAU); this.arm(x - 0.8, y + 0.62, -0.6 + Math.sin(ph * 6) * 0.35); this.arm(x + 0.8, y - 0.76, 2.55 + Math.sin(ph * 6 + 1) * 0.35); if (sparky && this.due(ph, p0, 0.35, room)) this.sparks(x, y - 0.1, 0.5, 3, C.sparkBlue, 2); break;
        case 'chem1': this.bubbles(x + 0.2, y, 0.62, a, ph, 5); break; case 'chem2': this.bubbles(x, y - 0.04, 0.72, a, ph * 1.5, 7); break;
        case 'refinery2': for (let i = 0; i < 4; i++) { const l = 0.5 + 0.5 * Math.sin(ph * 5 - i * 0.9); A.box(x + 0.51 + i * 0.3, y + 0.98 - l * 0.24 * a, 0.09, 0.08, 0.05, fade(C.white, 0.3 + 0.6 * a)); } if (smoky && a > 0.05) { this.chimney(x - 0.95, y - 0.94, ph, p0, 1.9, room, seen, a, C.steam, 0.2, 0.62, 2.4); this.chimney(x + 0.95, y - 0.94, ph + 0.4, p0 + 0.4, 1.9, room, seen, a, C.steam, 0.2, 0.62, 2.4); } break;
        case 'refinery': for (let i = 0; i < 4; i++) { const l = 0.5 + 0.5 * Math.sin(ph * 3 - i * 0.9); A.box(x + 0.32 + i * 0.33, y + 0.93 - l * 0.2 * a, 0.1, 0.07, 0.05, fade(C.fireB, 0.35 + 0.6 * a)); } if (smoky && a > 0.05) { this.chimney(x + 1.02, y - 1.0, ph, p0, 1.9, room, seen, a, C.steam, 0.2, 0.62, 2.4); this.chimney(x - 0.82, y - 0.74, ph + 0.37, p0 + 0.37, 0.8, room, seen, a, C.steam, 0.22, 0.6, 2.2); } break;
        case 'turbine': if (lit && a > 0.03) G.glow(x, y, 2.6, 2.6, fade(C.arc, 0.2 * a * lit)); A.sprite(S.rotor, x, y - 0.06, ph * 7 % TAU); if (smoky && a > 0.05) { this.chimney(x - 0.95, y - 1.1, ph, p0, 1.1, room, seen, a, C.steam, 0.12, 0.45, 1.8); this.chimney(x + 0.95, y - 1.1, ph + 0.5, p0 + 0.5, 1.1, room, seen, a, C.steam, 0.12, 0.45, 1.8); } break;
        case 'burner': if (lit && a > 0.03) G.glow(x, y + 0.8, 1.9, 1.3, fade(C.warm, 0.26 * a * lit * flick)); A.sprite(S.fan, x + 0.38, y - 0.44, ph * 7 % TAU); this.flame(x - 0.3, y + 0.41, 0.13, 0.13, a, ph); this.flame(x + 0.02, y + 0.4, 0.14, 0.15, a, ph + 2); this.flame(x + 0.33, y + 0.41, 0.13, 0.13, a, ph + 4); if (smoky && a > 0.05) this.chimney(x - 0.4, y - 0.46, ph, p0, 1.9, room, seen, a, C.soot, 0.14, 0.6, 3); break;
        case 'solar': { const k = (ph * 0.12) % 1; A.push(x - 0.9 + k * 1.8, y - 0.06, 0.09, 1.2, 0.05, 0.05, 0, 0, fade(C.pulse, 0.5 * Math.sin(k * Math.PI)), 0.32, 1); break; }
        case 'reactor': if (lit && a > 0.03) G.glow(x, y, 4.4, 4.4, fade(C.pinkGlow, 0.3 * a * lit)); A.sprite(S.plasma, x, y - 0.04, ph * 1.8 % TAU, fade(WHITE_PX, 0.15 + 0.85 * a)); A.box(x, y - 0.08, 0.4 + 0.04 * Math.sin(ph * 4), 0.4 + 0.04 * Math.sin(ph * 4), 9, fade(C.pink, 0.4 + 0.6 * a), 0.1); if (a > 0.03) A.glow(x, y - 0.06, 2, 2, fade(C.pinkGlow, a * (0.2 + 0.07 * Math.sin(ph * 4)))); break;
        case 'pump': { const k = 1 + 0.05 * Math.sin(ph * 5); A.sprite(S.impeller, x, y - 0.07, ph * 4 % TAU, WHITE_PX, k); break; }
        case 'well': A.sprite(S.crank, x - 0.72, y + 0.62, ph * 2.2 % TAU); A.sprite(S.beam, x, y - 0.38, 0.17 * Math.sin(ph * 2.2)); break;
        case 'tank': { const n = g.nets.get(e.net), f = n && n.volume ? clamp01(n.amount / n.volume) : 0; const v = this.aux[id] += (Math.sqrt(f) - this.aux[id]) * Math.min(1, dt * 4); if (v > 0.03) { A.push(x, y - 0.06, 0.8 * v, 0.8 * v, 9, 0, 0, 0, this.netColor(e.net), 0, 1); } break; }
        case 'core': { if (lit) G.glow(x, y, 4.2, 4.2, fade(C.tealGlow, 0.14 * lit)); A.sprite(S.coreRing, x, y - 0.06, time * 0.35 % TAU, fade(WHITE_PX, 0.5)); const k = (time * 0.4) % 1; A.box(x, y - 0.08, 0.75 + k * 0.65, 0.75 + k * 0.65, 9, fade(C.pulse, Math.sin(k * Math.PI) * 0.7), 0.03, 0.06); break; }
        case 'airfield': case 'tanker_field': if (a > 0.03) { const l = 0.5 + 0.5 * Math.sin(time * 4); for (const lx of [-1.52, 1.52]) for (const ly of [-1.6, 1.38]) A.box(x + lx, y + ly, 0.07, 0.07, 9, fade(C.white, 0.25 + 0.75 * l), 0.04); } break;
        case 'launcher': { let n = 0; if (e.inv) for (let i = 1; i < e.inv.length; i++) n += e.inv[i]; if (e.out) for (let i = 1; i < e.out.length; i++) n += e.out[i]; const v = this.aux[id] += (Math.min(1, n / t.b.batch) - this.aux[id]) * Math.min(1, dts * 4); if (v > 0.02) A.sprite(S.capsule, x, y - 0.08, 0, fade(WHITE_PX, v * 3), 0.65 + 0.35 * v); break; }
        case 'silo': this.silo(e, id, x, y, a, dts); break;
        case 'battery_bank': { // the gauge: five cells, the top one filling, and a glint that runs up while charging and down while draining
          const v = this.aux[id] = seen ? this.aux[id] + (e.progress - this.aux[id]) * Math.min(1, dt * 6) : e.progress, n = v * 5, net = g.powerNets.get(e.pnet), flow = net && net.flow || 0, low = v < 0.2 ? C.dotBad : v < 0.45 ? C.dotWarn : C.charge;
          for (let i = 0; i < 5; i++) { const f = clamp01(n - i); if (f > 0.04) A.box(x, y + 0.46 - i * 0.265 + 0.1 * (1 - f), 0.105, 0.1 * f, 0.05, low); }
          if (a > 0.02 && flow) { const u = (time * 0.9) % 1, p = flow > 0 ? u : 1 - u; A.box(x, y + 0.5 - p * 1.14, 0.12, 0.05, 0.05, fade(C.white, 0.85 * Math.sin(u * Math.PI)), 0.02); if (lit) G.glow(x, y, 1.9, 1.9, fade(C.chargeGlow, 0.16 * a * lit)); }
          break; }
        case 'booster': { const k = (ph * 0.55) % 1; if (lit && a > 0.03) G.glow(x, y, 3, 3, fade(C.limeGlow, 0.22 * a * lit)); A.sprite(S.boostFin, x, y - 0.06, ph * 3 % TAU, fade(WHITE_PX, 0.55 + 0.45 * a)); A.box(x, y - 0.06, 0.22, 0.22, 9, fade(C.lime, 0.4 + 0.6 * a), 0.06); if (a > 0.03) { A.glow(x, y - 0.06, 0.8, 0.8, fade(C.limeGlow, a * 0.7)); A.box(x, y - 0.06, 0.35 + k * 0.95, 0.35 + k * 0.95, 9, fade(C.lime, Math.sin(k * Math.PI) * 0.55 * a), 0.03, 0.05); } break; }
        case 'sorter': if (e.filter) A.sprite(S.items[e.filter], x, y - 0.03, 0, WHITE_PX, 0.42); break;
        case 'unloader': if (e.filter) A.sprite(S.items[e.filter], x, y - 0.03, 0, WHITE_PX, 0.46); break;
      }
      if (e.boost > 0 && zoom > 11) this.boosted(e, x, y, h, a, time, zoom);
      if ((e.status === ST.NO_POWER && t.needsPower) || e.off) A.box(x, y - 0.02, h - 0.08, h - 0.08, 0.28, C.veilOff);
      this.badgeFor(e, id, t, x, y, h, dt, zoom, ov);
    }
    A.birth = OLD;
  }
  // True when `rate` events per phase second come round between p0 and ph. `room` thins them out when the particle pool is busy.
  due(ph, p0, rate, room) { return Math.floor(ph * rate) !== Math.floor(p0 * rate) && Math.random() < room; }
  chimney(x, y, ph, p0, rate, room, seen, a, col, s0, s1, life) {
    const fx = this.fx; let n = Math.floor(ph * rate) !== Math.floor(p0 * rate) ? 1 : 0, back = 0; if (!seen) { n = Math.floor(life * rate * a); back = 1; } // just came into view: as if it had been smoking all along
    for (let i = 0; i < n; i++) if (Math.random() < room) fx.add(SMOKE, x + (Math.random() - 0.5) * 0.08, y, 0.1 + (Math.random() - 0.5) * 0.16, -0.75 - Math.random() * 0.3, life * (0.8 + Math.random() * 0.4), s0, s1 * (0.8 + Math.random() * 0.45), col, 0, back ? (i + Math.random()) / rate / Math.max(a, 0.2) : 0, 1.1);
  }
  sparks(x, y, r, n, col, v) { for (let i = 0; i < n; i++) { const b = Math.random() * TAU, w = v * (0.5 + Math.random() * 0.7); this.fx.add(SPARK, x + Math.cos(b) * r, y + Math.sin(b) * r, Math.cos(b) * w, Math.sin(b) * w - 1.2, 0.28 + Math.random() * 0.3, 0.032, 0.015, col, 0, 0, 1.2); } }
  grit(e, x, y, h) { const b = Math.random() * TAU, c = Math.cos(b), q = Math.sin(b), m = (h - 0.05) / Math.max(Math.abs(c), Math.abs(q)); this.fx.add(DUST, x + c * m, y + q * m, c * 0.4, q * 0.4 - 0.1, 0.9 + Math.random() * 0.5, 0.06, 0.24 + h * 0.06, C.dust, 0, 0, 1.8); }
  /** One to three small lime chevrons in a corner: how many boosters reach this machine. */
  boosted(e, x, y, h, a, time, zoom) { const n = Math.min(3, Math.round(e.boost * 2)), k = Math.min(1, Math.max(0.62, 20 / zoom)); for (let i = 0; i < n; i++) this.A.sprite(this.S.boostMark, x + h - 0.26 - i * 0.25 * k, y - h + 0.3 - 0.03 * a * Math.sin(time * 5 - i), 0, WHITE_PX, k); }

  /** High up there are no moving parts; only trouble is marked. */
  collectFar(dt, zoom, ov, x0, x1, y0, y1) { for (const c of this.vis) for (let m = 0; m < c.mach.length; m++) { const id = c.mach[m], e = this.game.ents[id]; if (!e || e.x > x1 || e.y > y1 || e.x + 5 < x0 || e.y + 5 < y0) continue; const t = this.info[e.type]; if (!e.status && ov !== 'status') { this.badge[id] = 0; continue; } const h = t.size / 2; this.badgeFor(e, id, t, e.x + h, e.y + h, h, dt, zoom, ov); } }
  badgeFor(e, id, t, x, y, h, dt, zoom, ov) {
    const s = e.status, full = ov === 'status'; if (!s && !full && this.badge[id] === 0) return;
    if (t.kind === 'pylon' || t.junction || t.kind === 'core' || t.kind === 'pipe') return; const B = this.B, S = this.S;
    if (full && (t.kind === 'machine' || t.kind === 'unloader') && zoom > 6) {
      const sp = this.recipeSprite(e); if (sp) { const k = Math.min(h * 0.62, 0.95); B.box(x, y - 0.05, k, k, 0.3, C.dark); B.sprite(sp, x, y - 0.05, 0, WHITE_PX, k * 1.75); }
    }
    const bad = s === ST.NO_POWER || s === ST.NO_FUEL || s === ST.NO_RECIPE || s === ST.OFF; // these always show
    if (bad && zoom < 13) { // too small for a badge: dim the machine and put one dot on it
      const k = 1 - ramp(11, 13, zoom), r = Math.min(h * 0.62, Math.max(0.3, 2.6 / zoom)) * (0.9 + 0.12 * this.pulse), w = 1.1 / zoom; if (this.map === 1 && s !== ST.NO_RECIPE) B.box(x, y, h - 0.08, h - 0.08, 0.3, fade(C.veilOff, k));
      B.box(x, y - 0.05, r + w, r + w, 9, fade(C.dotRim, k)); B.box(x, y - 0.05, r, r, 9, fade(s === ST.OFF ? C.dark : s === ST.NO_RECIPE ? C.dotWarn : C.dotBad, k)); if (!full) { this.badge[id] = 0.001; if (zoom < 11) return; }
    }
    const show = bad ? zoom >= 11 || full : full && s !== ST.WORKING, v = this.badge[id] = clamp01(this.badge[id] + (show ? dt : -dt) * 5); if (v <= 0 || !s) return;
    const k = Math.min(0.62, Math.max(0.34, 17 / zoom)) * (0.6 + 0.4 * v); B.sprite(S.badges[s], x - h + 0.3, y - h + 0.28, 0, fade(WHITE_PX, v * (bad && !full ? ramp(11, 13, zoom) : 1)), k * (h > 0.6 ? 1.3 : 1));
  }
  recipeSprite(e) { const r = e.recipe >= 0 ? RECIPES[e.recipe] : null; let sp = null; if (r) { for (const k in r.fout) sp = this.S.fluids[FID[k]]; for (const k in r.out) sp = this.S.items[IID[k]]; } return sp; }
  collectFades(dt) { // buildings that were just removed shrink away
    for (const f of this.fades) { if (f.t >= 0.2) continue; f.t += dt; const u = f.t / 0.2; if (u >= 1 || !this.settings.motion) continue; const t = this.info[f.type], h = t.size / 2; if (t.still) this.B.sprite(t.still, f.x + h, f.y + h, 0, fade(WHITE_PX, 0.85 * (1 - u)), 1 - 0.22 * u * u); }
    if (this.corePulse < 1.4 && this.game.core) { const e = this.game.core, u = this.corePulse / 1.4, k = 2.4 + 7 * (1 - (1 - u) * (1 - u)); this.B.box(e.x + 2.5, e.y + 2.5, k, k, 99, fade(C.ringTeal, (1 - u) * (1 - u)), 0.12, 0.35 * (1 - u) + 0.05); }
  }
  netColor(id) { const p = this.pal, i = (id & 4095) * 4; return p[i + 3] ? ((255 << 24) | (p[i + 2] << 16) | (p[i + 1] << 8) | p[i]) >>> 0 : 0; }
  arm(x, y, a) { this.A.sprite(this.S.arm, x + Math.cos(a) * 0.36, y + Math.sin(a) * 0.36, a); }
  flame(x, y, w, h, a, ph) { if (a < 0.02) return; const f = 1 + 0.1 * Math.sin(ph * 11) + 0.07 * Math.sin(ph * 17.3); this.A.box(x, y, w, h * f, 9, fade(C.fireA, a), 0.03); this.A.box(x, y + h * 0.25, w * 0.6, h * 0.6 * f, 9, fade(C.fireB, a), 0.03); }
  bubbles(x, y, R, a, ph, n) { for (let i = 0; i < n; i++) { const t = (ph * 0.45 + i / n) % 1, u = ((i * 0.618) % 1) * 2 - 1, r = (0.05 + (i % 3) * 0.025) * Math.min(1, t * 5) * Math.min(1, (1 - t) * 8); if (r > 0.005) this.A.box(x + u * R * 0.75 + 0.03 * Math.sin(ph * 4 + i), y + R * (0.85 - 0.25 * Math.abs(u)) - t * R * (0.75 - 0.2 * Math.abs(u)), r, r, 9, fade(C.bubble, 0.35 + 0.65 * a)); } }
  silo(e, id, x, y, a, dts) {
    const S = this.S, A = this.A, p = e.progress, r = e.recipe >= 0 ? RECIPES[e.recipe] : null, L = this.launch, final = !!(r && r.mission && r.mission.final), s = final ? S.ship : S.rocket, z = r && r.mission && !final ? 1.18 : 1;
    if (this.last[id] > 0.9 && p < 0.5) { if (this.fx.wall - L.at > 1) L.start(x, y, final, r && r.mission); this.aux[id] = 0; } this.last[id] = p; // normally the event has started it already
    if (L.busy(x, y)) { this.aux[id] = 0; return; } if (!final) A.sprite(S.rocketPlan, x, y - 0.1, 0, WHITE_PX, z);
    let parts = 0, need = 0; if (r) for (const k in r.in) { need += r.in[k]; if (e.inv) parts += Math.min(r.in[k], e.inv[IID[k]]); }
    const goal = p > 0 ? 0.6 + 0.4 * p : Math.min(1, parts / (need || 50)) * 0.6, k = this.aux[id] += Math.max(-dts, Math.min(dts * 0.5, goal - this.aux[id])), H = s.hh * z;
    if (k > 0.004) { const v = s.v1 - (s.v1 - s.v0) * k, hh = H * k; A.push(x, y - 0.1 + H - hh, s.hw * z, hh, s.u0, v, s.u1, s.v1, WHITE_PX, 0, 0); if (k < 0.995 && a > 0.01) { A.box(x, y - 0.1 + H - 2 * hh, 0.7 * (final ? 1.4 : z), 0.035, 0.03, fade(C.fireB, a * 0.9), 0.02); if (this.settings.particles && this.zoomNow > 15 && dts > 0 && Math.random() < dts * 5) this.sparks(x + (Math.random() - 0.5), y - 0.1 + H - 2 * hh, 0, 2, C.spark, 2); } }
  }
  /** Aircraft fly above everything else, so they are drawn with the capsules. */
  collectAircraft(alpha, zoom, dts) {
    const g = this.game, A = this.F, S = this.S;
    if (this.fieldsAt !== g.version) { this.fieldsAt = g.version; this.fields = g.ents.filter((e) => e && this.info[e.type].b.flies && e.link); }
    for (const e of this.fields) {
      const to = g.ents[e.link]; if (!to) continue; // no route, no aircraft: the pad stays clear for others to land on
      const p = e.progress > 0 && e.progress < 1 ? Math.max(1e-6, e.progress - (1 - alpha) / tripTicks(e, to)) : 1;
      const f = aircraftAt(e, to, p, this.flight), lift = f.height * 5, y = f.y - 0.1 - lift, k = 1 + f.height * 0.35;
      if (f.x < this.vx0 - 5 || f.x > this.vx1 + 5 || y > this.vy1 + 5 || f.y < this.vy0 - 5) continue;
      const flying = p < 1, turn = this.spin[e.id] = (this.spin[e.id] || 0) + dts * (flying ? 26 : 0);
      const wet = this.info[e.type].b.liquid, body = wet ? S.tanker : S.plane;
      A.sprite(body, f.x + 0.12 + lift * 0.5, f.y + 0.16 + lift * 0.32, f.angle, fade(C.shadow, 1 - f.height * 0.45), k);
      A.sprite(body, f.x, y, f.angle, WHITE_PX, k);
      const cos = Math.cos(f.angle), sin = Math.sin(f.angle);
      if (wet) { // how full its tanks are, in the colour of the fluid
        const c = g.capsules.find((q) => q.from === e.id); let id = c ? c.fluid : 0, n = c ? c.n : 0;
        if (!c && !flying) for (const q in e.fluidIn) if (e.fluidIn[q] > 0) { id = +q; n = e.fluidIn[q]; }
        const len = 0.94 * Math.min(1, n / this.info[e.type].b.batch);
        if (len > 0.03) for (const s of [-0.27, 0.27]) { const u = -1.26 + len, v = s - 0.02; A.box(f.x + (u * cos - v * sin) * k, y + (u * sin + v * cos) * k, len * k, 0.08 * k, 0.08 * k, FLUID_TINT[id], 0, 0, 0, f.angle); }
      }
      for (const side of [-1.5, 1.5]) A.sprite(S.prop, f.x + (0.08 * cos - side * sin) * k, y + (0.08 * sin + side * cos) * k, turn * side, WHITE_PX, k);
      if (flying && f.height < 0.5 && dts > 0 && zoom > 10 && this.settings.particles) { // rotor wash
        for (let i = 0; i < 2; i++) { const b = Math.random() * TAU, v = 2.5 + Math.random() * 2.5; this.fx.add(DUST, f.x + Math.cos(b) * 1.6, f.y + Math.sin(b) * 1.6, Math.cos(b) * v, Math.sin(b) * v, 0.6 + Math.random() * 0.5, 0.16, 0.7, C.dust, 0, 0, 3); }
      }
    }
  }
  collectCapsules(alpha, zoom, dts) {
    const g = this.game, A = this.F, S = this.S;
    for (const c of g.capsules) {
      const p = g.ents[c.from], q = g.ents[c.to]; if (!p || !q || this.info[p.type].b.flies) continue; const ax = p.x + this.info[p.type].size / 2, ay = p.y + this.info[p.type].size / 2, bx = q.x + this.info[q.type].size / 2, by = q.y + this.info[q.type].size / 2, d = Math.hypot(bx - ax, by - ay) || 1;
      const t = clamp01(c.t - (1 - alpha) * 0.4 / d), x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = 4 * t * (1 - t), h = z * Math.min(9, 2 + d * 0.16), k = 1 + z * 0.5, m = Math.max(1, 4 / zoom);
      if (x < this.vx0 - 3 || x > this.vx1 + 3 || y < this.vy0 - 3 || y - h > this.vy1 + 12) continue;
      if (dts > 0 && zoom > 8 && this.settings.particles) { // a thin trail, and a kick of dust at either end
        const fx = this.fx; if (Math.random() < dts * 16) fx.add(SMOKE, x, y - h, 0, 0, 0.9, 0.16 * k, 0.4 * k, C.puff, 0);
        const near = Math.min(t, 1 - t) * d; if (near < 0.9) for (let i = 0; i < 2; i++) { const b = Math.random() * TAU, v = 1.5 + Math.random() * 2; fx.add(DUST, x + Math.cos(b) * 0.9, y + Math.sin(b) * 0.9, Math.cos(b) * v, Math.sin(b) * v, 0.6 + Math.random() * 0.4, 0.14, 0.55, C.dust, 0, 0, 3); }
      }
      A.box(x + 0.15 + h * 0.18, y + 0.2 + h * 0.1, 0.36 * m, 0.3 * m, 9, fade(C.shadow, 1 - z * 0.4), 0.1 + z * 0.12);
      if (zoom > 8) { A.sprite(S.capsule, x, y - h, 0, WHITE_PX, k); if (c.item) A.sprite(S.items[c.item], x, y - h - 0.02, 0, WHITE_PX, 0.5 * k); } else A.box(x, y - h, 0.45 * m, 0.45 * m, 9, C.white);
    }
  }

  // ------------------------------------------------------------ view: ghosts, selection, overlays
  ghost(type, x, y, rot, mode, beltAt, pipeAt) { // mode 1 ok, 2 bad, 3 queued
    const t = this.info[type]; if (!t) return; const h = t.size / 2, cx = x + h, cy = y + h, B = this.B, S = this.S, col = mode === 1 ? C.ok : mode === 2 ? C.bad : C.plan, W = this.game.W;
    if (t.carries) {
      let bend = 0; if (t.kind === 'belt' && beltAt) { const f = (r) => { const d = beltAt.get((y + DY[r]) * W + x + DX[r]); if (d !== undefined) return d === ((r + 2) & 3); const e = this.game.ents[this.game.grid[(y + DY[r]) * W + x + DX[r]]]; return !!e && e.rot === ((r + 2) & 3) && (this.info[e.type].kind === 'belt' || this.info[e.type].port || (this.info[e.type].kind === 'bridge' && e.isExit)); }; if (!f((rot + 2) & 3)) { const l = f((rot + 3) & 3), r = f((rot + 1) & 3); if (l !== r) bend = l ? 1 : 2; } }
      if (this.gb.length < this.ng * 4 + 4) { const b = new Uint16Array(this.gb.length * 2); b.set(this.gb); this.gb = b; }
      const i = this.ng++ * 4; if (x < 0 || y < 0) { this.ng--; return; } this.gb[i] = x; this.gb[i + 1] = y; this.gb[i + 2] = t.junction ? rot | 48 : rot | (bend << 2) | (t.tier << 4); this.gb[i + 3] = mode;
      if (t.junction) { B.sprite(t.body, cx, cy, 0, col, 1, 2); B.sprite(t.glyph, cx, cy - 0.05, rot * HP, fade(WHITE_PX, mode === 3 ? 0.4 : 0.8)); }
      else if (t.kind === 'bridge') { const e = beltAt && beltAt.exits.has(y * W + x) ? (rot + 2) & 3 : rot; B.sprite(S.hoods[t.tier * 4 + e], cx, cy, 0, col, 1, 2); B.sprite(S.arrowT, cx + DX[e] * 0.22, cy + DY[e] * 0.22 - 0.045, rot * HP, fade(WHITE_PX, 0.7)); }
      return;
    }
    if (t.pipe) { B.sprite(S.pipes[pipeMask(this.game, this.info, x, y, pipeAt)], cx, cy, 0, col, 1, 2); return; }
    if (t.pipeEnd) { B.sprite(S.pipes[1 << ((rot + 2) & 3)], cx, cy, 0, col, 1, 2); B.sprite(S.phoods[rot], cx, cy, 0, col, 1, 2); return; }
    if (!t.body) return; if (mode !== 3) B.box(cx + 0.18, cy + 0.24, h - 0.06, h - 0.06, 0.35, C.shadow, 0.2);
    B.sprite(t.still, cx, cy, 0, col, 1, 2); if (mode !== 3) B.box(cx, cy, h + 0.01, h + 0.01, 0.28, mode === 1 ? C.okLine : C.badLine, 0, Math.max(0.045, 1.4 / this.zoomNow));
    if (t.port) { const o = outPort(x, y, t.size, rot), ox = o.x + 0.5, oy = o.y + 0.5, k = mode === 3 ? 0.4 : 1; B.sprite(S.port, ox - DX[rot] * 0.67, oy - DY[rot] * 0.67, rot * HP, fade(WHITE_PX, k));
      if (mode !== 3) this.outArrow(ox, oy, rot, mode === 1 ? C.chev : C.badLine); }
  }
  /** Chevrons running out of a building's front: this is where its products will go. */
  outArrow(x, y, rot, col) { const m = this.settings.motion ? (this.lastTime * 0.9) % 1 : 0.35, k = Math.max(1, 13 / this.zoomNow); for (let i = 0; i < 2; i++) { const u = (m + i) / 2, d = -0.42 + u * 1.25; this.B.sprite(this.S.chev, x + DX[rot] * d + 0.03, y + DY[rot] * d + 0.05, rot * HP, fade(C.under, Math.sin(u * Math.PI)), k); this.B.sprite(this.S.chev, x + DX[rot] * d, y + DY[rot] * d, rot * HP, fade(col, Math.sin(u * Math.PI)), k); } }
  /** The square a pylon or booster reaches, and for boosters every machine inside it. */
  reach(x, y, b, ok, ln) {
    const h = b.size / 2, k = h + b.cover, B = this.B, boost = b.kind === 'booster', col = !ok ? C.badLine : boost ? C.lime : C.okLine;
    B.box(x + h, y + h, k, k, 0.4, col, 0, ln, boost ? 0.13 : 0.10); if (!boost) return;
    for (const c of this.vis) for (let m = 0; m < c.mach.length; m++) { const e = this.game.ents[c.mach[m]]; if (!e) continue; const t = this.info[e.type]; if (t.kind !== 'drill' && t.kind !== 'pump' && t.kind !== 'machine') continue; if (e.x + t.size <= x - b.cover || e.x >= x + b.size + b.cover || e.y + t.size <= y - b.cover || e.y >= y + b.size + b.cover) continue;
      const q = t.size / 2; B.box(e.x + q, e.y + q, q - 0.02, q - 0.02, 0.28, C.lime, 0, ln, 0.18); B.sprite(this.S.boostMark, e.x + q, e.y + q, 0, WHITE_PX, Math.max(1.3, 14 / this.zoomNow)); }
  }
  /** Outline of a set of buildings: a light wash, and a line only where the set ends. */
  outline(set, ln) {
    const g = this.game, B = this.B, W = g.W, grid = g.grid, many = set.size > 4000, x0 = this.vx0 - 1, x1 = this.vx1 + 1, y0 = this.vy0 - 1, y1 = this.vy1 + 1, o = ln / 2;
    for (const id of set) {
      const e = g.ents[id]; if (!e) continue; const s = this.info[e.type].size, h = s / 2; if (e.x > x1 || e.y > y1 || e.x + s < x0 || e.y + s < y0) continue;
      B.box(e.x + h, e.y + h, h, h, 0, C.selFill); if (many) continue;
      for (let i = 0; i < s; i++) { const i0 = (e.y + i) * W + e.x, j0 = e.y * W + e.x + i;
        if (!set.has(grid[i0 - 1])) B.box(e.x, e.y + i + 0.5, o, 0.5 + o, 0, this.selColor); if (!set.has(grid[i0 + s])) B.box(e.x + s, e.y + i + 0.5, o, 0.5 + o, 0, this.selColor);
        if (!set.has(grid[j0 - W])) B.box(e.x + i + 0.5, e.y, 0.5 + o, o, 0, this.selColor); if (!set.has(grid[j0 + s * W])) B.box(e.x + i + 0.5, e.y + s, 0.5 + o, o, 0, this.selColor); }
    }
  }
  collectView(cam, view, zoom, time, x0, x1, y0, y1) {
    const g = this.game, B = this.B, S = this.S, ln = Math.max(0.055, 1.6 / zoom), ov = view.overlay;
    if (ov === 'fluid') {
      B.box(cam.x, cam.y, x1 - x0, y1 - y0, 0, C.veil);
      for (const c of this.vis) { for (let i = 0; i < c.pipes.length; i += 5) B.sprite(S.pipes[c.pipes[i + 3]], c.pipes[i + 1] + 0.5, c.pipes[i + 2] + 0.5, c.pipes[i + 4] & 4095, WHITE_PX, 1, 5);
        for (const id of c.mach) { const e = g.ents[id]; if (!e) continue; const t = this.info[e.type], h = t.size / 2, x = e.x + h, y = e.y + h; if (t.kind === 'pipe') { B.box(x, y, 1.3, 1.3, 9, this.netColor(e.net)); B.box(x, y, 1.3, 1.3, 9, C.white, 0, ln); continue; }
          let f = 0, n = 0; if (t.kind === 'pump') f = FID[t.b.fluid]; else if (t.b.burnsFluid) for (const k in t.b.burnsFluid) f = FID[k]; if (f) { this.tag(f, x, y); continue; }
          if (e.recipe >= 0 && t.kind === 'machine') { const r = RECIPES[e.recipe]; for (const k in r.fin) this.tag(FID[k], x - 0.55 * (e.rot === 2 ? -1 : 1), y - 0.4 + n++ * 0.8); for (const k in r.fout) this.tag(FID[k], x + 0.6 * (e.rot === 2 ? -1 : 1), y); } } }
    }
    if (g.ghosts.size) for (const q of g.ghosts.values()) if (q.x < x1 && q.y < y1 && q.x + 5 > x0 && q.y + 5 > y0) this.ghost(q.type, q.x, q.y, q.rot, 3, null, null);
    const gs = view.ghosts;
    if (gs && gs.length) {
      const W = g.W, at = new Map(), pipes = new Set(); at.exits = new Set(); let prev = null;
      for (const q of gs) { const t = this.info[q.type]; if (t.kind === 'belt') at.set(q.y * W + q.x, q.rot); else if (t.pipe) pipes.add(q.y * W + q.x); else if (t.kind === 'bridge') { if (prev && prev.type === q.type && prev.rot === q.rot && (q.x - prev.x) * DX[q.rot] + (q.y - prev.y) * DY[q.rot] > 0) { at.exits.add(q.y * W + q.x); prev = null; } else prev = q; } }
      for (const q of gs) { const t = this.info[q.type]; if (t.kind === 'booster') this.reach(q.x, q.y, t.b, q.ok, ln); if (t.kind === 'pylon') { const h = t.size / 2; this.reach(q.x, q.y, t.b, q.ok, ln); let n = 0; for (const e of this.pylons) { const b = this.info[e.type].b, d = Math.hypot(e.x + b.size / 2 - q.x - h, e.y + b.size / 2 - q.y - h); if (d <= Math.min(b.link, t.b.link) + 1e-6 && n++ < 8) this.wire(B, q.x + h, q.y + h, e.x + b.size / 2, e.y + b.size / 2, d, C.okLine); } }
        this.ghost(q.type, q.x, q.y, q.rot, q.ok ? 1 : 2, at, pipes); if (t.kind === 'launcher' && t.b.range) B.box(q.x + 1.5, q.y + 1.5, t.b.range, t.b.range, 999, C.okLine, 0, ln); }
    }
    this.selColor = view.removing ? C.bad : C.sel;
    if (view.selected && view.selected.size) this.outline(view.selected, Math.max(0.05, 2 / zoom));
    const hv = view.hover ? g.ents[view.hover] : null;
    if (hv) { const t = this.info[hv.type], h = t.size / 2, k = 0.02 + ln; if (t.kind === 'booster' || t.kind === 'pylon') this.reach(hv.x, hv.y, t.b, true, ln); B.box(hv.x + h, hv.y + h, h + k + ln * 0.8, h + k + ln * 0.8, 0.3, C.under, 0, ln * 2.6); B.box(hv.x + h, hv.y + h, h + k, h + k, 0.26, C.white, 0, ln); if (t.port && zoom > 12) this.outArrow(outPort(hv.x, hv.y, t.size, hv.rot).x + 0.5, outPort(hv.x, hv.y, t.size, hv.rot).y + 0.5, hv.rot, C.chev);
      const p = hv.link ? g.ents[hv.link] : null; if (p) { const k = this.info[p.type].size / 2, dx = p.x + k - hv.x - h, dy = p.y + k - hv.y - h, d = Math.hypot(dx, dy), n = Math.min(120, Math.floor(d / 0.8)); for (let i = 0; i < n; i++) { const u = ((i + (time * 1.5) % 1) / n); B.box(hv.x + h + dx * u, hv.y + h + dy * u, ln * 1.3, ln * 1.3, 9, C.white); } B.box(p.x + k, p.y + k, k, k, 0.26, this.selColor, 0, ln); } }
    const b = view.box; if (b) { const ax = Math.min(b.x0, b.x1), ay = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0) / 2, h = Math.abs(b.y1 - b.y0) / 2; const bl = 1.6 / zoom; B.box(ax + w, ay + h, w + bl, h + bl, 0.05, C.under, 0, bl * 3); B.box(ax + w, ay + h, w, h, 0.05, this.selColor, 0, bl, 0.13); B.push(ax + w, ay + h, w + bl * 0.8, h + bl * 0.8, 0.05, 0, bl * 2.6, Math.min(w, h, 14 / zoom), C.white, 0, 6); }
  }
  tag(f, x, y) { this.B.box(x, y, 0.36, 0.36, 9, C.white); this.B.sprite(this.S.fluids[f], x, y, 0, WHITE_PX, 0.56); }
}
const FLUID_TINT = FLUIDS.map((d) => (d ? rgba(d.key === 'crude' ? '#9a7350' : d.color, 1) : 0));
const IID = {}, FID = {}; ITEMS.forEach((d, i) => { if (d) IID[d.key] = i; }); FLUIDS.forEach((d, i) => { if (d) FID[d.key] = i; });
