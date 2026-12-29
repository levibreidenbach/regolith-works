// Particles. Each one is written to a GPU buffer once, when it is born; the vertex shader moves, grows and fades it from its age.
// A frame therefore costs one draw call plus the upload of whatever was born in it. The buffer is a ring: the oldest are overwritten first.
import * as sh from './shaders.js';

export const PW = 11; // words: pos2 vel2 birth life size0 size1 colour(RGBA8) kind+seed drag
export const SMOKE = 0, SPARK = 1, DUST = 2, RING = 3, HOT = 4; // HOT is smoke lit by fire: it starts in its own colour and cools to grey
export const WIND = { x: 0.62, y: -0.2 }; // tiles a second, shared by smoke and cloud shadows

export class Particles {
  constructor(cap) { this.cap = cap; this.f = new Float32Array(cap * PW); this.u = new Uint32Array(this.f.buffer); this.end = new Float64Array(cap); this.sim = 0; this.wall = 0; this.reset(); }
  reset() { this.head = this.tail = this.count = this.used = this.fresh = 0; this.end.fill(0); this.from = 0; }
  initGL(gl, program, quad) {
    this.gl = gl; this.p = program(sh.partVS, sh.partFS); this.buf = gl.createBuffer(); this.reset();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, this.f.byteLength, gl.DYNAMIC_DRAW);
    const v = this.vao = gl.createVertexArray(), st = PW * 4; gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const a = (i, n, t, norm, o) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, norm, st, o); gl.vertexAttribDivisor(i, 1); };
    a(1, 4, gl.FLOAT, false, 0); a(2, 4, gl.FLOAT, false, 16); a(3, 4, gl.UNSIGNED_BYTE, true, 32); a(4, 2, gl.FLOAT, false, 36); gl.bindVertexArray(null);
  }
  /** How freely machines may emit: 1 with room to spare, falling to 0 as the pool fills. */
  get room() { const k = (this.cap * 0.85 - this.count) / (this.cap * 0.45); return k > 1 ? 1 : k < 0 ? 0 : k; }
  // clock 0: simulated time (stops with the game), 1: real time. age: how old it already is.
  add(kind, x, y, vx, vy, life, s0, s1, col, clock = 0, age = 0, drag = 1.6) {
    const i = this.head, o = i * PW, f = this.f, born = (clock ? this.wall : this.sim) - age;
    f[o] = x; f[o + 1] = y; f[o + 2] = vx; f[o + 3] = vy; f[o + 4] = born; f[o + 5] = life; f[o + 6] = s0; f[o + 7] = s1; this.u[o + 8] = col; f[o + 9] = kind + clock * 8 + Math.random() * 0.98; f[o + 10] = drag;
    this.end[i] = (born + life) * (clock ? -1 : 1); // sign tells which clock it is measured against
    this.head = (i + 1) % this.cap; if (this.used < i + 1) this.used = i + 1; if (this.fresh < this.cap) this.fresh++;
    if (this.count === this.cap) this.tail = this.head; else this.count++;
  }
  update(dSim, dWall) {
    this.sim += dSim; this.wall += dWall;
    while (this.count) { const e = this.end[this.tail]; if (e < 0 ? -e > this.wall : e > this.sim) break; this.tail = (this.tail + 1) % this.cap; this.count--; }
    if (!this.count && !this.fresh) { this.head = this.tail = this.used = 0; }
  }
  /** Sends what is new. Returns how many instances to draw. */
  upload() {
    const gl = this.gl; let n = this.fresh; if (!n) return this.count ? this.used : 0; gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const a = (this.head - n + this.cap) % this.cap, first = Math.min(n, this.cap - a);
    gl.bufferSubData(gl.ARRAY_BUFFER, a * PW * 4, this.f, a * PW, first * PW); if (n > first) gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.f, 0, (n - first) * PW);
    this.fresh = 0; return this.used;
  }
}
