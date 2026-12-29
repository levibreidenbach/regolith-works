// The particle pool: a ring that never grows, forgets the dead, and tells emitters when to hold back.
import test from 'node:test'; import assert from 'node:assert/strict';
import { Particles, SMOKE } from '../src/render/particles.js';
const add = (p, life, clock = 0) => p.add(SMOKE, 0, 0, 0, 0, life, 1, 1, 0, clock);
test('particles die on their own clock', () => {
  const p = new Particles(8); add(p, 1); add(p, 1, 1); assert.equal(p.count, 2);
  p.update(2, 0); assert.equal(p.count, 1); // the simulated one is gone, the real-time one stays
  p.update(0, 2); assert.equal(p.count, 0);
});
test('a full pool overwrites the oldest and says it is full', () => {
  const p = new Particles(8); assert.equal(p.room, 1); for (let i = 0; i < 20; i++) add(p, 5 + i);
  assert.equal(p.count, 8); assert.equal(p.used, 8); assert.equal(p.room, 0); assert.equal(p.fresh, 8);
  p.update(17.5, 0); assert.equal(p.count, 7); // lives 17..24 were kept
});
