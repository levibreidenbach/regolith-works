// The rocket launch: ignition, smoke rolling out over the neighbours, the climb towards the camera, and the fade.
// Runs on real time (the game may be paused or at 4x). Smoke goes through the particle pool; the rocket itself is drawn here.
import { SMOKE, HOT, SPARK, DUST, RING } from './particles.js';
import { rgba, WHITE_PX } from './chunks.js';

const IGNITE = 1.5, CLIMB = 5.6, TOTAL = IGNITE + CLIMB, MAX = 4, TAU = Math.PI * 2;
const PUFF = ['#fff1e2', '#f4e3da', '#e6d0c8', '#d9bfb8'].map((c) => rgba(c, 0.62)), WARM = rgba('#ffc58f', 0.7), TRAIL = rgba('#fbeee6', 0.55), SPK = rgba('#ffd98a', 1) & 0xffffff, SHOCK = rgba('#ffe9d2', 0.4), SEP = rgba('#ffffff', 0.7);
const FIRE_O = rgba('#ff7a2e', 1), FIRE_Y = rgba('#ffc65a', 1), SHADOW = rgba('#3a1626', 1);
const tint = (col, a) => { const k = a < 0 ? 0 : a > 1 ? 1 : a; return (((col >>> 24) * k) << 24 | (((col >>> 16) & 255) * k) << 16 | (((col >>> 8) & 255) * k) << 8 | ((col & 255) * k)) >>> 0; };
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

export class Launches {
  constructor(fx) { this.fx = fx; this.list = Array.from({ length: MAX }, () => ({ on: false, x: 0, y: 0, t: 0, final: false, size: 1, owed: 0, trail: 0 })); this.shake = 0; this.at = -9; }
  clear() { for (const L of this.list) L.on = false; this.shake = 0; this.at = -9; }
  /** x, y: centre of the silo. */
  start(x, y, final, mission) {
    let L = this.list[0]; for (const k of this.list) { if (!k.on) { L = k; break; } if (k.t > L.t) L = k; }
    L.on = true; L.x = x; L.y = y; L.t = 0; L.final = !!final; L.size = final ? 1.45 : mission ? 1.18 : 1; L.owed = L.trail = 0; this.at = this.fx.wall;
  }
  /** True while a rocket still stands on, or has just left, the pad at x, y. */
  busy(x, y) { for (const L of this.list) if (L.on && L.x === x && L.y === y && L.t < IGNITE + 1.2) return true; return false; }
  climb(L) { const t = (L.t - IGNITE) / CLIMB; return t <= 0 ? 0 : Math.pow(t, 2.1); } // 0 on the pad, 1 out of sight

  update(dt, particles, lean) { // lean: fewer, for phones
    const fx = this.fx; this.shake = 0;
    for (const L of this.list) {
      if (!L.on) continue; const was = L.t; L.t += dt; const t = L.t; if (t >= TOTAL) { L.on = false; continue; }
      const big = L.size, q = this.climb(L), power = smooth(0, 0.5, t) * (1 - smooth(IGNITE + 0.6, IGNITE + 2.4, t));
      this.shake = Math.max(this.shake, power);
      if (!particles) continue;
      const cx = L.x, cy = L.y;
      if (was < 0.12 && t >= 0.12) fx.add(RING, cx, cy + 0.6, 0, 0, 0.9, 1.5, 8 * big, SHOCK, 1);
      if (was < IGNITE && t >= IGNITE) fx.add(RING, cx, cy + 0.6, 0, 0, 1.2, 1.5, 11 * big, SHOCK, 1);
      // smoke rolls out in all directions, low over the ground
      for (L.owed += dt * power * (lean ? 26 : 58); L.owed >= 1; L.owed--) {
        const a = Math.random() * TAU, v = (2.6 + Math.random() * 8.6) * big * (0.55 + 0.45 * smooth(0, IGNITE, t)), c = Math.cos(a), s = Math.sin(a);
        const hot = Math.random() < 0.45; fx.add(hot ? HOT : SMOKE, cx + c * 1.5, cy + 0.5 + s * 1.3, c * v, s * v * 0.9, 3.4 + Math.random() * 3, 0.45, (1.4 + Math.random() * 1.3) * big, hot ? WARM : PUFF[(Math.random() * 4) | 0], 1, 0, 1.2);
        if (Math.random() < 0.5) { const b = Math.random() * TAU, w = 5 + Math.random() * 7; fx.add(SPARK, cx + Math.cos(b), cy + 0.8 + Math.sin(b), Math.cos(b) * w, Math.sin(b) * w - 2, 0.5 + Math.random() * 0.5, 0.05, 0.02, SPK, 1, 0, 1.5); }
      }
      // the trail stays behind in the air and leans with the wind
      if (t > IGNITE && q < 0.85) for (L.trail += dt * (lean ? 18 : 30); L.trail >= 1; L.trail--) {
        const z = 1 + q * 1.7, u = Math.random(), h = this.rise(q); fx.add(SMOKE, cx + this.side(q) + (Math.random() - 0.5) * 0.7 * z * big, cy - h + (2.2 + u * 1.2) * z * big, (Math.random() - 0.5) * 0.8, 1.6 * z, 1.5 + Math.random() * 1.3, 0.32 * z * big, (0.8 + Math.random() * 0.5) * z * big, TRAIL, 1, 0, 1.6);
      }
      if (L.final && was < IGNITE + 2.6 && t >= IGNITE + 2.6) { const h = this.rise(q), z = 1 + q * 1.7; for (let i = 0; i < 14; i++) { const a = Math.random() * TAU; fx.add(DUST, cx + this.side(q) + (i & 1 ? 1 : -1) * z, cy - h, Math.cos(a) * 2, Math.sin(a) * 2, 0.8, 0.2, 0.9 * z, SEP, 1); } }
    }
  }
  /** An exhaust plume hanging from the nozzle at x, y. */
  jet(B, s, x, y, rot, w, len, a) { B.push(x - Math.sin(rot) * len / 2, y + Math.cos(rot) * len / 2, w / 2, len / 2, s.u0, s.v0, s.u1, s.v1, tint(WHITE_PX, a), rot, 0); }
  rise(q) { return q * 17; }
  side(q) { return q * 2.4; }

  draw(B, S, time) { // B: overlay writer
    for (const L of this.list) {
      if (!L.on) continue; const t = L.t, q = this.climb(L), big = L.size, z = (1 + q * 1.7) * (L.final ? 1 : big), x = L.x + this.side(q), y = L.y - 0.1 - this.rise(q), rot = 0.13 * smooth(0, 0.7, q), out = 1 - smooth(TOTAL - 1.1, TOTAL - 0.1, t);
      const burn = smooth(0, 0.35, t) * out, f = 1 + 0.1 * Math.sin(time * 41) + 0.07 * Math.sin(time * 67), s = L.final ? S.ship : S.rocket, tail = L.final ? 2.25 : 1.2;
      // light thrown on the ground and the buildings around the pad
      const pool = burn * (1 - smooth(0.02, 0.4, q)); if (pool > 0.01) { B.glow(L.x, L.y + 0.8, 9.5 * big, 8.5 * big, tint(FIRE_O, pool * 0.34 * f), 2); B.glow(L.x, L.y + 0.7, 4.2 * big, 3.8 * big, tint(FIRE_Y, pool * 0.26 * f), 2); }
      // the shadow slides away to the lower right, softer and fainter with height
      if (q > 0.002) { const h = this.rise(q); B.box(L.x + 0.2 + h * 0.62, L.y + 0.3 + h * 0.5, 0.5 * z * big, 1.25 * z * big, 9, tint(SHADOW, 0.42 * out * (1 - q * 0.75)), 0.16 + q * 1.1, 0, 0, 0.35); }
      // exhaust, drawn from the nozzle down along the rocket's axis
      const dx = -Math.sin(rot), dy = Math.cos(rot), nx = x + dx * tail * z, ny = y + dy * tail * z, len = (0.55 + 1.6 * smooth(IGNITE - 0.3, IGNITE + 1.2, t)) * f * z * big;
      const jets = L.final ? 3 : 1; B.glow(nx + dx * len * 0.5, ny + dy * len * 0.5, 1.5 * z * big, 1.4 * z * big + len, tint(FIRE_O, burn * 0.75), 1.7);
      for (let j = 0; j < jets; j++) {
        const o = (j - (jets - 1) / 2) * 0.42 * z; this.jet(B, S.jet, nx + dy * o, ny - dx * o, rot, (L.final ? 0.42 : 0.55) * z, len * 1.25, burn);
      }
      if (L.final) { // side boosters burn with the ship, then tumble away
        const u = Math.max(0, t - IGNITE - 2.6), al = out * (1 - smooth(0.9, 2, u));
        if (al > 0) for (const k of [-1, 1]) { const ox = (0.98 + u * 1.1 + u * u * 0.6) * k * z, oy = (0.75 + u * u * 1.6) * z, r = rot + k * u * 0.7; const bx = x + dy * ox + dx * oy, by = y - dx * ox + dy * oy; if (!u) this.jet(B, S.jet, bx + dx * 1.1 * z, by + dy * 1.1 * z, rot, 0.36 * z, len * 0.95, burn); B.sprite(S.shipBooster, bx, by, r, tint(WHITE_PX, al), z); }
      }
      B.sprite(s, x, y, rot, tint(WHITE_PX, out), z);
    }
  }
}
