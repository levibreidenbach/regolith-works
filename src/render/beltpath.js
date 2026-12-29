// Where an item sits on a belt tile. Pure maths, shared by the renderer and its tests.
import { DX, DY } from '../geom.js';

const HALF_PI = Math.PI / 2;
export const P = { x: 0, y: 0 }; // result of the last call, relative to the tile's centre

// rot: travel direction, bend: 0 straight, 1 fed from the left only, 2 fed from the right only,
// from: 0 behind, 1 left, 2 right. p: 0 entering edge .. 1 leaving edge (values below 0 run back out of the entering side).
export function beltPoint(rot, bend, from, p) {
  const dx = DX[rot], dy = DY[rot];
  if (bend) from = bend;
  if (!from) { P.x = dx * (p - 0.5); P.y = dy * (p - 0.5); return; }
  const s = from === 1 ? (rot + 3) & 3 : (rot + 1) & 3, sx = DX[s], sy = DY[s]; // from the centre to the entering side
  if (p <= 0) { P.x = sx * (0.5 - p); P.y = sy * (0.5 - p); return; }
  if (bend) { // quarter circle around the corner between the entering and the leaving side
    if (p >= 1) { P.x = dx * (p - 0.5); P.y = dy * (p - 0.5); return; }
    const a = p * HALF_PI, c = 0.5 - 0.5 * Math.cos(a), q = 0.5 - 0.5 * Math.sin(a);
    P.x = dx * c + sx * q; P.y = dy * c + sy * q; return;
  }
  // side entry: straight in, a small rounded turn at the centre, then along the belt
  if (p < 0.3) { P.x = sx * (0.5 - p); P.y = sy * (0.5 - p); }
  else if (p < 0.7) { const t = (p - 0.3) / 0.4, u = 0.2 * (1 - t) * (1 - t), v = 0.2 * t * t; P.x = sx * u + dx * v; P.y = sy * u + dy * v; }
  else { P.x = dx * (p - 0.5); P.y = dy * (p - 0.5); }
}
