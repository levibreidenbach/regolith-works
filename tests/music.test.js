import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, hz } from '../src/music.js';
import { audio } from '../src/audio.js';

test('passages are repeatable, in range, in key and not crowded', () => {
  const key = new Set([0, 2, 4, 6, 7, 9, 11, 5, 1].map((n) => (n + 12) % 12));
  for (let seed = 0; seed < 300; seed++) for (const tier of [0, 5]) {
    const p = compose(seed, tier);
    assert.deepEqual(p, compose(seed, tier));
    assert.ok(p.length > 100 && p.length < 200, `${p.length} s`);
    for (const n of p.notes) {
      assert.ok(hz(n.semi) > 30 && hz(n.semi) < 2500, `${n.voice} ${hz(n.semi)}`);
      assert.ok(n.t >= 0 && n.dur > 0 && n.vel > 0 && n.vel <= 1);
      if (n.voice === 'keys') assert.ok([0, 2, 4, 7, 9].includes(((n.semi % 12) + 12) % 12));
      assert.ok(key.has(((n.semi % 12) + 12) % 12), `${n.voice} ${n.semi}`);
    }
    const keys = p.notes.filter((n) => n.voice === 'keys');
    assert.ok(keys.length >= 10 && keys.length < 60, `${keys.length} melody notes`);
  }
  assert.ok(compose(1, 5).notes.length > compose(1, 0).notes.length);
});
test('without an AudioContext every call is harmless', () => {
  audio.unlock(); audio.play('launch'); audio.scene({ zoom: 20, activity: 1, tier: 3 }); audio.music(false); audio.music(true); audio.setMusicVolume(0.3);
  assert.equal(audio.getMusicVolume(), 0.3);
});
