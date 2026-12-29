// Cargo aircraft: where each one is on its round trip, and how it is drawn.
// The simulation only knows how far along the trip is (ent.progress, 0..1). Out in the first half, home in the second.
import { BUILDINGS, TPS } from '../data.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };

/** Distance covered (0..1) after a share `f` of the leg, speeding up over the first `a` of it and slowing over the last. */
export function glide(f, a) {
  const v = 1 / (1 - a);
  if (f < a) return 0.5 * v * f * f / a;
  if (f > 1 - a) return 1 - 0.5 * v * (1 - f) * (1 - f) / a;
  return v * (f - a / 2);
}

/**
 * Position, height (0..1) and heading of the aircraft of airfield `e`, `p` of the way through its trip to `to`.
 * Parked aircraft keep the heading they landed with, and turn while they climb.
 */
export function aircraftAt(e, to, p, out = {}) {
  const half = BUILDINGS[e.type].size / 2, ax = e.x + half, ay = e.y + half;
  if (!to) { out.x = ax; out.y = ay; out.height = 0; out.angle = -TAU / 4; out.speed = 0; return out; }
  const b = BUILDINGS[to.type].size / 2, bx = to.x + b, by = to.y + b, there = Math.atan2(by - ay, bx - ax);
  if (p >= 1 || p <= 0) { out.x = ax; out.y = ay; out.height = 0; out.angle = there + Math.PI; out.speed = 0; return out; }
  const home = p >= 0.5, f = home ? p * 2 - 1 : p * 2;
  const seconds = Math.hypot(bx - ax, by - ay) / BUILDINGS[e.type].flies + 3, a = Math.min(0.45, 2.2 / seconds), s = glide(f, a);
  const k = home ? 1 - s : s;
  out.x = ax + (bx - ax) * k; out.y = ay + (by - ay) * k;
  out.height = smooth(f / (a * 0.8)) * smooth((1 - f) / (a * 0.8));
  out.angle = there + (home ? Math.PI : 0) - Math.PI * (1 - smooth(f / (a * 0.9)));
  out.speed = clamp01(Math.min(f, 1 - f) / a);
  return out;
}
export const tripTicks = (e, to) => 2 * Math.max(1, (Math.hypot(e.x - to.x, e.y - to.y) / BUILDINGS[e.type].flies + 3) * TPS);
