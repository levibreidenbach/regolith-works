// Dust storms, the haze that announces them, lights that carry through the murk, dust devils, and the wrecks lying about.
// The storm is one full-screen pass of five noise lookups, drawn over the factory and under the overlays. Its patterns keep their own
// offsets, which the camera and the wind push along, so they pan with the ground (a little faster, being nearer) and never swim on zoom.
import { WHITE_PX, rgba, Writer } from './chunks.js';
import { DUST, WIND } from './particles.js';
import { LAMP } from './relic-art.js';

const HEAD = `#version 300 es
precision highp float; precision highp int;
`;
const stormVS = HEAD + `layout(location=0) in vec2 c; uniform vec2 uSpan, uDir; uniform float uK; out vec2 vS, vW;
void main(){ vec2 p = c * 2. - 1.; vS = p; vec2 w = p * uSpan * uK; vW = vec2(dot(w, uDir), dot(w, vec2(-uDir.y, uDir.x))); gl_Position = vec4(p.x, -p.y, 0., 1.); }`;
// uSee: how far the front has come, softness, haze, streaks. uAt: pattern offsets. vW: wind frame, x downwind.
const stormFS = HEAD + `in vec2 vS, vW; out vec4 o; uniform sampler2D uNoise; uniform vec4 uSee; uniform vec2 uAt[5]; uniform vec2 uDir, uAspect; uniform float uSide;
void main(){
  float broad = textureLod(uNoise, vW * vec2(.0052, .0088) + uAt[0], 1.).r;
  vec2 q = vW + vec2(0., (broad - .5) * 9.);                                             // everything below follows the slow bends of the wind
  float gust = textureLod(uNoise, q * vec2(.0040, .0068) + uAt[1], 2.).r;
  float r1 = textureLod(uNoise, q * vec2(.0060, .023) + uAt[2], 0.).g;
  float r2 = textureLod(uNoise, q * vec2(.0100, .047) + uAt[3], 0.).r;
  // the front: a wall that comes in on the wind, and later lets go from the same side
  float s = dot(vS * uAspect, uDir) + (broad - .5) * .9 + (r1 - .5) * .22, wall = uSee.x * (1.5 + uSee.y * 2.) - uSee.y - .25;
  float inn = uSide > 0. ? 1. - smoothstep(wall - uSee.y, wall + uSee.y, s * .5 + .5) : smoothstep(1. - wall - uSee.y, 1. - wall + uSee.y, s * .5 + .5);
  float lip = inn * (1. - inn) * 4.;
  vec2 e = vS * vS; float edge = clamp(e.x * .62 + e.y * .62 + e.x * e.y * .6, 0., 1.6);  // it is thicker the further you look
  float g = smoothstep(.30, .72, gust);
  // sheets of sand, laid over each other like the dunes: a crisp upper edge and a soft lower one
  float a1 = smoothstep(.50, .56, r1) * (1. - smoothstep(.60, .90, r1) * .55), a2 = smoothstep(.55, .59, r2) * (1. - smoothstep(.62, .88, r2) * .6);
  float body = inn * (.36 + .12 * (broad - .3) + .44 * edge + .16 * lip);
  float sheet = inn * (a1 * (.13 + .27 * g) + a2 * (.05 + .25 * g)) * (.8 + .6 * edge) + lip * .22;
  float haze = uSee.z * (.06 + .17 * edge + .26 * a1 * (.4 + g) + .15 * a2 * g);
  float grain = 0.;
  if (uSee.w > 0.) { float f = textureLod(uNoise, q * vec2(.0066, .130) + uAt[4], 0.).b; grain = smoothstep(.70, .86, f) * (.25 + .75 * g) * uSee.w * (inn * .34 + uSee.z * .24); }
  vec3 deep = mix(vec3(.430, .200, .085), vec3(.420, .205, .135), smoothstep(.2, 1.3, edge));
  // each layer goes over the last; premultiplied
  vec4 k = vec4(deep, 1.) * min(body, .86);
  float v = min(sheet + haze, .62); k = vec4(mix(vec3(.800, .500, .300), vec3(.930, .660, .410), g), 1.) * v + k * (1. - v);
  k = vec4(1., .87, .68, 1.) * grain + k * (1. - grain);
  o = k;
}`;

const FALL = 20, WARN = 60;                                    // seconds, as in src/sim/weather.js
const LAYERS = [[0.0052, 0.0088, 7, 1.05], [0.0040, 0.0068, 19, 1.1], [0.0060, 0.023, 15, 1.15], [0.0100, 0.047, 23, 1.25], [0.0066, 0.130, 44, 1.3]]; // scale along and across the wind, speed, how much nearer than the ground
const WARM = rgba('#ff9a4a', 1), PALE = rgba('#ffd9a0', 1), TEAL = rgba('#5fe8dc', 1), PINK = rgba('#ff86cc', 1), LAMP_ON = rgba('#ffd56a', 1), LAMP_GLOW = rgba('#ffb347', 1), RIM = rgba('#3a2030', 0.8), DOT = rgba('#fff3d0', 1);
const PUFF = rgba('#edc29c', 0.5), PUFF_DARK = rgba('#c98d6c', 0.5), DEVIL = rgba('#f3d2b4', 0.62), DEVIL_LOW = rgba('#d9a37f', 0.6), SHADE = rgba('#3a1626', 0.2);
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v), smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
const fade = (col, a) => { const k = clamp(a); return (((col >>> 24) * k) << 24 | (((col >>> 16) & 255) * k) << 16 | (((col >>> 8) & 255) * k) << 8 | ((col & 255) * k)) >>> 0; };
const WARM_KEYS = new Set(['smelter1', 'smelter2', 'smelter3', 'habitat', 'burner', 'turbine', 'refinery']);

export class Sky {
  constructor() {
    this.at = new Float32Array(LAYERS.length * 2); this.lights = new Writer(256); this.finds = new Writer(64);
    this.wind = { x: WIND.x, y: WIND.y }; this.puffs = 0; this.devil = { on: false, x: 0, y: 0, t: 0, life: 1, turn: 0, vx: 0, vy: 0, size: 1, owed: 0 };
    this.reset();
  }
  reset() { this.storm = this.haze = 0; this.dir = 0; this.latched = false; this.eye = null; this.devil.on = false; this.nextDevil = 12; this.clock = 0; }
  initGL(gl, program, vao) { this.gl = gl; this.p = program(stormVS, stormFS); this.bL = gl.createBuffer(); this.vL = vao(this.bL, 'u'); this.bF = gl.createBuffer(); this.vF = vao(this.bF, 'u'); }

  /** cam: the eye this frame. dt: real seconds. */
  update(game, cam, dt, motion) {
    const w = game.weather || { storm: 0, phase: 'clear', left: Infinity, dir: 0 };
    this.storm = w.storm; this.falling = w.phase === 'storm' && w.left < FALL; this.clock += dt;
    const want = w.phase === 'storm' ? 0.5 + 0.3 * w.storm : w.phase === 'warning' ? 0.62 * smooth(1 - w.left / WARN) : 0;
    this.haze += (want - this.haze) * Math.min(1, dt * 0.45); if (this.haze < 0.004 && !want) this.haze = 0;
    if (this.haze + this.storm < 0.03) this.latched = false;                  // the wind may turn only while there is nothing to see
    if (!this.latched) { this.dir = w.dir; if (this.haze + this.storm > 0) this.latched = true; }
    const c = Math.cos(this.dir), s = Math.sin(this.dir), blow = smooth(this.haze * 0.9) * 0.55 + this.storm * 3.1;
    this.wind.x = WIND.x * (1 - Math.min(1, blow)) + c * blow; this.wind.y = WIND.y * (1 - Math.min(1, blow)) + s * blow;
    // Pattern units per tile: patterns shrink on screen when zooming out, but far less than the ground does.
    const k = this.k = (cam.zoom / 28) ** 0.62 * 1.05, e = this.eye, go = motion ? dt * (0.35 + 0.65 * Math.max(this.storm, this.haze * 0.7)) : 0;
    const dx = e ? (cam.x - e.x) * k : 0, dy = e ? (cam.y - e.y) * k : 0, along = dx * c + dy * s, across = dy * c - dx * s;
    LAYERS.forEach(([a, b, v, near], i) => { this.at[i * 2] = (this.at[i * 2] + (along * near - v * go) * a) % 1; this.at[i * 2 + 1] = (this.at[i * 2 + 1] + across * near * b) % 1; });
    this.eye = e || { x: 0, y: 0 }; this.eye.x = cam.x; this.eye.y = cam.y;
  }
  get seen() { return this.storm > 0.001 || this.haze > 0.004; }

  /** The storm itself. hw, hh: half the view in tiles. */
  draw(hw, hh, particles) {
    const gl = this.gl, u = this.p.u, c = Math.cos(this.dir), s = Math.sin(this.dir), wide = Math.abs(c) + Math.abs(s); gl.useProgram(this.p.p);
    gl.uniform2f(u.uSpan, hw, hh); gl.uniform1f(u.uK, this.k); gl.uniform2f(u.uDir, c, s); gl.uniform2f(u.uAspect, 1 / wide, 1 / wide); gl.uniform1f(u.uSide, this.falling ? -1 : 1);
    gl.uniform4f(u.uSee, this.storm, 0.16, this.haze, particles ? 1 : 0); gl.uniform2fv(u.uAt, this.at);
  }

  /** Sand skipping over the ground, and now and then a dust devil. */
  emit(fx, game, dt, box, zoom, lean) {
    const { x0, x1, y0, y1 } = box, c = Math.cos(this.dir), s = Math.sin(this.dir), much = this.storm + this.haze * 0.25;
    if (much > 0.02 && zoom > 9) for (this.puffs += dt * much * (lean ? 9 : 20); this.puffs >= 1; this.puffs--) {
      const v = 6 + Math.random() * 7, z = Math.min(1.6, 26 / zoom + 0.35);
      fx.add(DUST, x0 - 4 + Math.random() * (x1 - x0 + 8) - c * 3, y0 + Math.random() * (y1 - y0) - s * 3, c * v, s * v, 0.9 + Math.random() * 0.8, 0.12 * z, (0.7 + Math.random() * 0.7) * z, Math.random() < 0.6 ? PUFF : PUFF_DARK, 0, 0, 0.7);
    } else this.puffs = 0;
    const d = this.devil;
    if (d.on) {
      d.t += dt; if (d.t > d.life || this.storm > 0.05) d.on = false;
      d.turn += (Math.random() - 0.5) * dt * 5; d.vx += (Math.cos(d.turn) * 1.5 + this.wind.x - d.vx) * dt; d.vy += (Math.sin(d.turn) * 1.5 + this.wind.y - d.vy) * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      const a = this.devilAt(); if (zoom > 9) for (d.owed += dt * 11 * a; d.owed >= 1; d.owed--) { const b = Math.random() * 6.283, r = 0.5 * d.size; fx.add(DUST, d.x + Math.cos(b) * r, d.y + Math.sin(b) * r * 0.7, -Math.sin(b) * 2.4 + d.vx, Math.cos(b) * 1.7 + d.vy, 1.1, 0.12, 0.55 * d.size, PUFF, 0, 0, 1.6); }
      if (d.x < 4 || d.y < 4 || d.x > game.W - 4 || d.y > game.H - 4 || this.blocked(game, d.x, d.y, 3)) d.t = Math.max(d.t, d.life - 1.5);
    } else if ((this.nextDevil -= dt) < 0) {
      this.nextDevil = 4; if (this.storm > 0 || zoom < 8) return;
      const x = x0 + Math.random() * (x1 - x0), y = y0 + Math.random() * (y1 - y0);
      if (x < 8 || y < 8 || x > game.W - 8 || y > game.H - 8 || this.blocked(game, x, y, 9)) return;
      Object.assign(d, { on: true, x, y, t: 0, life: 11 + Math.random() * 9, turn: Math.random() * 6.283, vx: this.wind.x, vy: this.wind.y, size: 0.75 + Math.random() * 0.55, owed: 0 }); this.nextDevil = 35 + Math.random() * 50;
    }
  }
  devilAt() { const d = this.devil; return smooth(d.t / 1.8) * smooth((d.life - d.t) / 1.5); }
  /** Water, rock or a building within r tiles? */
  blocked(game, x, y, r) { const X = Math.floor(x), Y = Math.floor(y), W = game.W; for (let j = -r; j <= r; j += r > 4 ? 3 : 1) for (let i = -r; i <= r; i += r > 4 ? 3 : 1) { const x1 = X + i, y1 = Y + j; if (x1 < 0 || y1 < 0 || x1 >= W || y1 >= game.H) continue; const t = y1 * W + x1; if (game.grid[t] || game.terrain[t]) return true; } return false; }
  drawDevil(B, S, time) {
    const d = this.devil; if (!d.on) return; const a = this.devilAt(), z = d.size;
    B.box(d.x + 0.35 * z, d.y + 0.3 * z, 0.9 * z, 0.5 * z, 9, fade(SHADE, a), 0.3);
    for (let i = 0; i < 14; i++) { // a stack of turning rings that widens and leans as it climbs
      const h = i / 13, r = (0.34 + 0.95 * h ** 1.25) * z * (0.6 + 0.4 * a); B.sprite(S.swirl, d.x + Math.sin(time * 1.7 + h * 2.6) * 0.22 * h * z + d.vx * 0.3 * h, d.y - h * 2.7 * z * a, time * (6.5 - h * 3.5) + i * 0.9, fade(i < 4 ? DEVIL_LOW : DEVIL, a * (1 - h) ** 0.7 * 0.8), r);
    }
  }

  /** Lights that reach through the dust: furnaces, generators, the Core, and a lamp on each pylon. */
  collectLights(r, x0, x1, y0, y1, zoom, time) {
    const L = this.lights, g = r.game; L.n = 0; const k = this.storm; if (k < 0.02) return 0;
    const grow = Math.max(1, 13 / zoom), small = zoom < 11 ? (zoom - 3) / 8 : 1;
    for (const c of r.vis) for (const id of c.mach) {
      const e = g.ents[id]; if (!e || e.x > x1 + 2 || e.y > y1 + 2 || e.x + 7 < x0 || e.y + 7 < y0) continue; const t = r.info[e.type], h = t.size / 2, x = e.x + h, y = e.y + h, a = e.active;
      if (t.kind === 'pylon') { if (e.pnet && small > 0.15) L.glow(x, y - 0.05, (1.1 + h) * grow, (1.1 + h) * grow, fade(PALE, 0.27 * k * small / grow), 2.4); }
      else if (t.kind === 'core') { L.glow(x, y, 5.5, 5.5, fade(TEAL, 0.22 * k), 1.5); }
      else if (a < 0.05 || t.kind === 'container') continue;
      else if (t.key === 'reactor') L.glow(x, y, 5, 5, fade(PINK, 0.3 * k * a), 1.8);
      else if (WARM_KEYS.has(t.key)) { const f = 0.86 + 0.1 * Math.sin(time * 9 + id) + 0.06 * Math.sin(time * 23 + id * 3); L.glow(x, y + h * 0.35, (h + 1.7) * grow, (h + 1.5) * grow, fade(WARM, 0.36 * k * a * f / grow ** 1.7), 2); }
      else if (t.kind === 'machine' || t.kind === 'drill' || t.kind === 'booster') L.glow(x, y, h + 0.5, h + 0.5, fade(PALE, 0.12 * k * a), 1.4);
    }
    return L.n;
  }

  /** Wrecks: they lie on the ground, under anything built there. An unopened one blinks a small lamp now and then. */
  collectRelics(r, x0, x1, y0, y1, zoom, time) {
    const g = r.game, F = this.finds, S = r.S; F.n = 0; if (!g.relics) return 0; const home = g.missions && g.missions.has('mission_colony');
    for (const q of g.relics) {
      const x = q.x + 0.5, y = q.y + 0.5; if (x + 4 < x0 || x - 4 > x1 || y + 4 < y0 || y - 4 > y1) continue;
      F.sprite(S[`relic:${q.kind}${q.taken ? (home && q.kind === 'sign' ? ':done' : ':taken') : ''}`], x, y, 0, WHITE_PX, 1);
    }
    return F.n;
  }
  /** The lamps go on top of everything on the ground. From high up they are what gives a wreck away. */
  collectLamps(B, game, x0, x1, y0, y1, zoom, time, motion) {
    if (!game.relics) return;
    for (const q of game.relics) {
      if (q.taken) continue; const [lx, ly] = LAMP[q.kind], x = q.x + 0.5 + lx, y = q.y + 0.5 + ly; if (x + 4 < x0 || x - 4 > x1 || y + 4 < y0 || y - 4 > y1) continue;
      const u = motion ? (time / 2.6 + q.id * 0.37) % 1 : 0.1, on = u < 0.34 ? Math.sin((u / 0.34) * Math.PI) : 0, far = clamp((15 - zoom) / 5), m = Math.max(0.085, 2.1 / zoom);
      if (q.found && far > 0) { const d = 3.4 / zoom; B.box(q.x + 0.5, q.y + 0.5, d * 1.55, d * 1.55, 0.02, fade(RIM, far), 0, 0, 0, Math.PI / 4); B.box(q.x + 0.5, q.y + 0.5, d, d, 0.02, fade(LAMP_ON, far), 0, 0, 0, Math.PI / 4); B.glow(q.x + 0.5, q.y + 0.5, d * 4, d * 4, fade(LAMP_GLOW, on * 0.8 * far), 2); if (far === 1) continue; }
      if (on < 0.03) continue; const big = Math.max(0.62, 10 / zoom); B.glow(x, y, big, big, fade(LAMP_GLOW, on * (0.5 + 0.35 * far)), 2.2); B.box(x, y, m, m, 9, fade(DOT, on));
    }
  }
}
