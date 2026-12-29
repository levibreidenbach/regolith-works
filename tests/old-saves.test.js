// Saves made by version 1 of the game must open, keep everything, and keep running.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Game } from '../src/sim/game.js';
import { GOALS } from '../src/data.js';

const dir = new URL('./saves-v1/', import.meta.url);
for (const file of fs.readdirSync(dir)) test(`opens ${file}`, () => {
  const old = JSON.parse(fs.readFileSync(new URL(file, dir))), g = Game.load(structuredClone(old));
  assert.deepEqual([...g.stock].slice(0, old.stock.length), old.stock);
  if (old.mode === 'normal') assert.equal(g.goal, old.goal);   // sandbox always counts every goal as done
  const count = g.ents.filter(Boolean).length, belts = g.beltN.reduce((a, b) => a + b, 0), ghosts = g.ghosts.size;
  assert.ok(g.ents.every((e) => !e || Number.isFinite(e.boost)));
  for (let i = 0; i < 3000; i++) g.tick();
  assert.ok(g.ents.filter(Boolean).length + g.ghosts.size === count + ghosts);
  assert.ok(g.stock.every((n) => n >= 0) && g.goal <= GOALS.length);
  if (file.includes('mid')) assert.ok(belts > 0 && g.launches === 0 && g.powerNets.size > 0 && g.nets.size > 0);
  if (file.includes('finished')) assert.ok(g.goal === 22 && g.goalProgress().need > 0, 'the new goals continue where the old list ended');
  const plain = (game) => JSON.parse(JSON.stringify(game.serialize()));
  assert.deepEqual(plain(Game.load(plain(g))), plain(g));
});
