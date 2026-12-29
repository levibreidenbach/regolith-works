// Boot and main loop. The simulation runs at a fixed 30 ticks a second; drawing runs at the
// display's refresh rate and interpolates between ticks.
import { TPS } from './data.js';
import { Game } from './sim/game.js';
import { Renderer } from './render/renderer.js';
import { UI } from './ui/ui.js';
import * as save from './save.js';
import { audio } from './audio.js';

const STEP = 1 / TPS;
const TICK_BUDGET_MS = 24;       // never spend longer than this per frame on simulation
const AUTOSAVE_MS = 60_000;

const canvas = document.getElementById('game');
const root = document.getElementById('ui');

let game, renderer, ui;
let speed = 1;
let acc = 0;
const cam = { x: 256.5, y: 256.5, zoom: 32 };

const newSeed = () => (Math.random() * 2 ** 31) | 0;

function centreOnCore() {
  cam.x = game.core.x + game.core.size / 2;
  cam.y = game.core.y + game.core.size / 2;
  cam.zoom = innerWidth < 600 ? 22 : 32;
}

function useGame(next) {
  game = next;
  acc = 0;
  renderer.setGame(game);
  ui.setGame(game);
  centreOnCore();
  if (window.regolith) window.regolith.game = game;
}

const actions = {
  setSpeed(s) { speed = s; acc = 0; },
  getSpeed: () => speed,
  save: (slot) => (slot === undefined ? save.autosave(game) : save.saveSlot(game, slot)),
  exportCode: () => save.exportCode(game),
  async importCode(text) { useGame(await save.importCode(text)); },
  newGame({ seed, mode } = {}) { useGame(new Game({ seed: seed ?? newSeed(), mode: mode || 'normal' })); },
  loadGame: (g) => useGame(g),
  sound: (name) => audio.play(name),
  setVolume: (v) => audio.setVolume(v),
  getVolume: () => audio.getVolume(),
};

function resize() {
  renderer.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 2.5));
}

const EVENT_SOUND = { research: 'research', goal: 'goal', launch: 'launch' };

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - frame.last) / 1000 || 0, 0.25);
  frame.last = now;

  if (speed > 0) {
    acc += dt * speed;
    const start = performance.now();
    while (acc >= STEP) {
      game.tick();
      acc -= STEP;
      if (performance.now() - start > TICK_BUDGET_MS) { acc = Math.min(acc, STEP * 0.999); break; }
    }
  }
  const alpha = speed > 0 ? acc / STEP : 1;

  for (const ev of game.events) {
    if (EVENT_SOUND[ev.t]) audio.play(EVENT_SOUND[ev.t]);
    ui.onEvent(ev);
  }
  game.events.length = 0;

  ui.update(dt, now / 1000);
  renderer.draw(cam, alpha, ui.view, now / 1000);
}

async function boot() {
  let loaded = null;
  try { loaded = await save.loadLatest(); } catch (e) { console.warn('Could not load the last save:', e); }
  game = loaded || new Game({ seed: newSeed(), mode: 'normal' });

  renderer = new Renderer(canvas, game);
  resize();
  ui = new UI({ root, canvas, game, renderer, cam, actions });
  centreOnCore();

  addEventListener('resize', resize);
  addEventListener('pointerdown', () => audio.unlock(), { once: true });
  const keep = () => { save.autosave(game).catch(() => {}); };
  setInterval(keep, AUTOSAVE_MS);
  document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); });
  addEventListener('pagehide', keep);
  setInterval(() => {
    if (!game.power) return;
    audio.ambience(speed > 0 ? Math.min(1, Math.log10(1 + game.power.made / 100) / 2.5) : 0);
  }, 1000);

  // Handy in the browser console, and used by the automated browser tests.
  window.regolith = { game, renderer, ui, cam, actions };
  document.body.classList.add('ready');
  frame.last = performance.now();
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  document.body.classList.add('failed');
});
