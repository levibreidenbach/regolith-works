// Items must never jump when they cross from one belt tile to the next.
import test from 'node:test'; import assert from 'node:assert/strict';
import { beltPoint, P } from '../src/render/beltpath.js'; import { DX, DY } from '../src/geom.js';
test('belt paths are continuous and join at tile edges', () => {
  for (let rot = 0; rot < 4; rot++) for (const [bend, from] of [[0, 0], [0, 1], [0, 2], [1, 1], [2, 2]]) {
    beltPoint(rot, bend, from, -0.25); let x = P.x, y = P.y;
    for (let p = -0.25; p <= 1.001; p += 0.01) { beltPoint(rot, bend, from, p); assert.ok(Math.hypot(P.x - x, P.y - y) < 0.0161, `${rot} ${bend} ${from} ${p}`); x = P.x; y = P.y; }
    beltPoint(rot, bend, from, 1); assert.ok(Math.hypot(P.x - DX[rot] / 2, P.y - DY[rot] / 2) < 1e-6);
    const s = from === 0 ? (rot + 2) & 3 : from === 1 ? (rot + 3) & 3 : (rot + 1) & 3; beltPoint(rot, bend, from, 0); assert.ok(Math.hypot(P.x - DX[s] / 2, P.y - DY[s] / 2) < 1e-6);
  }
});
