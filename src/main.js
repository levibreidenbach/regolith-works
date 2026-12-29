// Boot and main loop. The simulation runs at a fixed 30 ticks a second; drawing runs at the
// display's refresh rate and interpolates between ticks.
import { TPS, TECHS } from './data.js';
import { Game } from './sim/game.js';
import { Renderer } from './render/renderer.js';
import { UI } from './ui/ui.js';
import * as save from './save.js';
import { audio } from './audio.js';

const STEP = 1 / TPS;
const TICK_BUDGET_MS = 24; // never spend longer than this per frame on simulation
const AUTOSAVE_MS = 60_000;
const SAVE_AFTER_BUILDING_MS = 12_000; // sooner when something was built, since a closing tab may not get to save
const QUICK_TO_SAVE = 8000; // buildings: above this a save can cost a frame, so it keeps to the slow rhythm
const SCENE_MS = 500;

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

let lastSave = null; // {ok, where, savedAt} of the last automatic or asked-for save
const keep = async () => {
  const result = await save.autosave(game);
  lastSave = result.ok ? result : { ...result, savedAt: Date.now() };
  return lastSave;
};

/** Changes when the player has built or queued something worth keeping. */
const mark = () => `${game.version} ${game.research.queue.join()} ${game.goal}`;
let kept = { at: performance.now(), mark: '' };
function keepIfDue() {
  const age = performance.now() - kept.at;
  const built = mark() !== kept.mark && game.ents.length < QUICK_TO_SAVE;
  if (age < (built ? SAVE_AFTER_BUILDING_MS : AUTOSAVE_MS)) return;
  kept = { at: performance.now(), mark: mark() };
  keep();
}

/** Everything the interface can ask of the rest of the page. */
const actions = {
  setSpeed(s) {
    speed = s;
    acc = 0;
  },
  getSpeed: () => speed,
  save: keep,
  lastSave: () => lastSave,
  slots: save.slots,
  exportCode: () => save.exportCode(game),
  async importCode(text) {
    useGame(await save.importCode(text));
  },
  newGame({ seed, mode } = {}) {
    useGame(new Game({ seed: seed ?? newSeed(), mode: mode || 'normal' }));
  },
  loadGame: (g) => useGame(g),
  sound: (name) => audio.play(name),
  setVolume: (v) => audio.setVolume(v),
  getVolume: () => audio.getVolume(),
  setMusicVolume: (v) => audio.setMusicVolume?.(v),
  getMusicVolume: () => audio.getMusicVolume?.() ?? 0,
};

function resize() {
  renderer.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 2.5));
}

const EVENT_SOUND = {
  research: 'research',
  goal: 'goal',
  order: 'order',
  relic: 'order',
  launch: 'launch',
  mission: 'mission',
  finale: 'finale',
};

/** Hands this frame's events to the renderer, the interface and the speakers. */
function sendEvents() {
  if (!game.events.length) return;
  const sounds = new Set();
  for (const ev of game.events) {
    if (EVENT_SOUND[ev.t]) sounds.add(EVENT_SOUND[ev.t]);
    renderer.onEvent?.(ev);
    ui.onEvent(ev);
  }
  game.events.length = 0;
  if (sounds.has('mission')) sounds.delete('launch'); // one rocket, one roar
  for (const name of sounds) audio.play(name);
}

/** Tells the sound engine how busy the factory is, about twice a second. */
function setScene() {
  if (!game.power) return;
  const activity = speed > 0 ? Math.min(1, Math.log10(1 + game.power.made / 100) / 2.5) : 0;
  let tier = 0;
  for (const t of TECHS) if (game.techLevel[t.id]) tier = Math.max(tier, t.tier);
  if (audio.scene) audio.scene({ zoom: cam.zoom, activity, power: game.power.made, tier });
  else audio.ambience?.(activity);
}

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
      if (performance.now() - start > TICK_BUDGET_MS) {
        acc = Math.min(acc, STEP * 0.999);
        break;
      }
    }
  }
  const alpha = speed > 0 ? acc / STEP : 1;

  sendEvents();
  ui.update(dt, now / 1000);
  renderer.draw(cam, alpha, ui.view, now / 1000);
}

async function boot() {
  let loaded = null;
  try {
    loaded = await save.loadLatest();
  } catch (e) {
    console.warn('Could not load the last save:', e);
  }
  game = loaded || new Game({ seed: newSeed(), mode: 'normal' });

  renderer = new Renderer(canvas, game);
  resize();
  ui = new UI({ root, canvas, game, renderer, cam, actions });
  centreOnCore();

  addEventListener('resize', resize);
  addEventListener('pointerdown', () => audio.unlock(), { once: true });
  setInterval(keepIfDue, 2000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    save.saveOnExit(game);
    keep();
  });
  addEventListener('pagehide', () => save.saveOnExit(game));
  setInterval(setScene, SCENE_MS);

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
