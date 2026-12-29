// All sound is synthesized here with WebAudio, so there are no files to load.
// Safe to import and call anywhere: without an AudioContext, or before unlock(), every call does nothing.

import { createMusic } from './music.js';

const KEY = 'regolith-works:volume', DEFAULT = 0.45;
const MUSIC_KEY = 'regolith-works:music-volume', MUSIC_DEFAULT = 0.5;

const rnd = (a, b) => a + Math.random() * (b - a);

// gap: shortest time in seconds between two plays. fade: how strongly quick repeats get quieter.
const SOUNDS = {
  place:    { gap: 0.05, fade: 0.55, run: (t, p) => { tone(t, 210 * p, 120 * p, 0.07, 0.2, 'triangle'); hiss(t, 900 * p, 0.035, 0.07); } },
  remove:   { gap: 0.05, fade: 0.55, run: (t, p) => { tone(t, 150 * p, 230 * p, 0.08, 0.14, 'triangle'); hiss(t, 500 * p, 0.05, 0.06); } },
  rotate:   { gap: 0.04, fade: 0.3,  run: (t, p) => tone(t, 420 * p, 480 * p, 0.045, 0.09, 'triangle') },
  click:    { gap: 0.03, fade: 0.3,  run: (t, p) => tone(t, 620 * p, 540 * p, 0.03, 0.07, 'sine') },
  error:    { gap: 0.25, fade: 0.3,  run: (t, p) => { tone(t, 185 * p, 165 * p, 0.1, 0.13, 'triangle'); tone(t + 0.09, 147 * p, 130 * p, 0.14, 0.12, 'triangle'); } },
  open:     { gap: 0.06, fade: 0.2,  run: (t, p) => tone(t, 330 * p, 440 * p, 0.09, 0.07, 'sine') },
  close:    { gap: 0.06, fade: 0.2,  run: (t, p) => tone(t, 440 * p, 320 * p, 0.09, 0.06, 'sine') },
  research: { gap: 0.6,  fade: 0,    run: t => [392, 494, 587, 784].forEach((f, k) => bell(t + k * 0.09, f, 0.5, 0.1)) },
  goal:     { gap: 0.6,  fade: 0,    run: t => [523, 659, 784].forEach((f, k) => bell(t + k * 0.13, f, 0.8, 0.12)) },
  order:    { gap: 0.6,  fade: 0,    run: t => [440, 587, 740, 880].forEach((f, k) => bell(t + k * 0.075, f, 0.6, 0.1)) },
  save:     { gap: 1,    fade: 0,    run: t => { bell(t, 587, 0.25, 0.05); bell(t + 0.07, 880, 0.3, 0.04); } },
  // Matches the renderer's launch: ignition, a long climb, then the roar fading into the sky.
  launch:   { gap: 2,    fade: 0,    run: t => { ignition(t); rumble(t, 7.5); swell(t + 1.2, [146.8, 220, 293.7, 370], 5, 0.05); } },
  mission:  { gap: 2,    fade: 0,    run: t => { ignition(t); rumble(t, 8); swell(t + 1.2, [146.8, 220, 293.7, 370, 440], 6, 0.05); [587, 740, 880, 1175].forEach((f, k) => bell(t + 5 + k * 0.22, f, 1.6, 0.08)); } },
  finale:   { gap: 9,    fade: 0,    run: t => {
    ignition(t); rumble(t, 11);
    swell(t + 1, [98, 146.8, 246.9, 293.7, 440], 4.5, 0.06); swell(t + 5, [110, 220, 277.2, 329.6, 493.9], 4.5, 0.06); swell(t + 9, [146.8, 220, 293.7, 370, 587.3], 7, 0.07);
    [587, 740, 880, 1175, 1480].forEach((f, k) => bell(t + 9.2 + k * 0.3, f, 2.4, 0.09));
  } },
};

let ctx = null, master = null, noiseBuf = null, hum = null, humLevel = 0, volume = read(KEY, DEFAULT);
let music = null, musicBus = null, musicOn = true, musicVolume = read(MUSIC_KEY, MUSIC_DEFAULT), timer = 0;
const last = {}, heat = {};

function read(key, fallback) {
  try {
    const v = parseFloat(globalThis.localStorage.getItem(key));
    return v >= 0 && v <= 1 ? v : fallback;
  } catch { return fallback; }
}
function write(key, v) { try { globalThis.localStorage.setItem(key, String(v)); } catch { /* storage refused */ } }
const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
const loudness = () => volume * volume * 0.9;            // squared, so the slider feels even
const musicLoudness = () => (musicOn ? musicVolume * musicVolume * 1.8 : 0);

function env(t, dur, peak, attack = 0.004) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
  g.connect(bus);
  return g;
}
let bus = null;                                           // set per play() so repeats can be quieter
function tone(t, from, to, dur, peak, type) {
  const o = ctx.createOscillator(), g = env(t, dur, peak);
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  o.connect(g); o.start(t); o.stop(t + dur + 0.05);
}
function bell(t, f, dur, peak) {
  const d = rnd(0.997, 1.003);
  tone(t, f * d, f * d, dur, peak, 'sine');
  tone(t, f * 2 * d, f * 2 * d, dur * 0.4, peak * 0.25, 'sine');
}
function noiseSource(loop) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0), n = d.length;
    let b = 0;
    for (let i = 0; i < n; i++) { b = (b + 0.03 * rnd(-1, 1)) / 1.02; d[i] = b * 4; }
    const drift = d[n - 1] - d[0];                        // ends meet, so the loop does not click
    for (let i = 0; i < n; i++) d[i] -= drift * i / (n - 1);
  }
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf; s.loop = loop;
  return s;
}
function hiss(t, f, dur, peak) {
  const s = noiseSource(false), q = ctx.createBiquadFilter();
  q.type = 'bandpass'; q.frequency.value = f; q.Q.value = 0.8;
  s.connect(q); q.connect(env(t, dur, peak * 3));
  s.start(t, rnd(0, 2)); s.stop(t + dur + 0.05);
}
/** The engines lighting: a deep thump and a burst of noise. */
function ignition(t) {
  tone(t, 95, 30, 0.9, 0.5, 'sine');
  hiss(t, 700, 0.5, 0.12);
  for (let k = 0; k < 14; k++) hiss(t + 0.3 + k * 0.33 + rnd(0, 0.25), rnd(900, 2200), 0.05, 0.05 * (1 - k / 16)); // crackle
}
/** A slow chord that rises and falls. */
function swell(t, freqs, dur, peak) {
  for (const f of freqs) for (const d of [0.997, 1.003]) {
    const o = ctx.createOscillator(), q = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f * d;
    q.type = 'lowpass'; q.frequency.setValueAtTime(250, t); q.frequency.linearRampToValueAtTime(1500, t + dur * 0.6); q.frequency.linearRampToValueAtTime(300, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + dur * 0.55); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(q); q.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
  }
}
function rumble(t, dur) {
  const s = noiseSource(true), q = ctx.createBiquadFilter();
  q.type = 'lowpass';
  q.frequency.setValueAtTime(90, t);
  q.frequency.linearRampToValueAtTime(420, t + dur * 0.35);
  q.frequency.linearRampToValueAtTime(120, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.55, t + dur * 0.15);
  g.gain.setValueAtTime(0.55, t + dur * 0.4);
  g.gain.linearRampToValueAtTime(0.0001, t + dur);
  s.connect(q); q.connect(g); g.connect(bus);
  s.start(t); s.stop(t + dur + 0.1);
}

function startHum() {                                     // low air noise plus two soft, slightly detuned tones
  const g = ctx.createGain(), q = ctx.createBiquadFilter(), n = noiseSource(true);
  g.gain.value = 0;
  q.type = 'lowpass'; q.frequency.value = 170;
  n.connect(q); q.connect(g); n.start();
  for (const [f, a] of [[55, 0.11], [82.8, 0.05]]) {
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.value = f; og.gain.value = a;
    o.connect(og); og.connect(g); o.start();
  }
  g.connect(master);
  hum = g;
}

export const audio = {
  // Browsers only allow sound after a click or tap: call this from the first pointerdown or keydown. Repeat calls are fine.
  unlock() {
    try {
      if (!ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = loudness();
        const soft = ctx.createDynamicsCompressor();
        soft.threshold.value = -18; soft.ratio.value = 6;
        master.connect(soft); soft.connect(ctx.destination);
        musicBus = ctx.createGain();
        musicBus.gain.value = musicLoudness();
        musicBus.connect(ctx.destination);
        globalThis.document?.addEventListener('visibilitychange', () => {
          const p = document.hidden ? ctx.suspend() : ctx.resume();
          p?.catch?.(() => {});
        });
        // On touch screens a pointerdown does not count as permission yet, only the release does. iOS also stops audio
        // after a phone call. So keep listening and resume whenever it is not running.
        const wake = () => { if (ctx && ctx.state !== 'running') ctx.resume()?.catch?.(() => {}); };
        for (const ev of ['pointerup', 'touchend', 'keydown']) globalThis.addEventListener?.(ev, wake, { passive: true });
      }
      if (ctx.state !== 'running') ctx.resume()?.catch?.(() => {});
    } catch { ctx = null; }
  },

  play(name) {
    const s = SOUNDS[name];
    if (!s || !ctx || ctx.state !== 'running' || volume === 0) return;
    try {
      const t = ctx.currentTime, since = t - (last[name] ?? -9);
      if (since < s.gap) return;
      last[name] = t;
      heat[name] = (heat[name] || 0) * Math.exp(-since / 0.35);
      bus = ctx.createGain();
      bus.gain.value = 1 / (1 + heat[name] * s.fade);
      heat[name] += 1;
      bus.connect(master);
      s.run(t + 0.002, rnd(0.94, 1.06));
    } catch { /* sound is never worth an error */ }
  },

  setVolume(v) {
    v = Number(v);
    if (!Number.isFinite(v)) return;
    volume = clamp01(v);
    write(KEY, volume);
    try { master?.gain.setTargetAtTime(loudness(), ctx.currentTime, 0.03); } catch { /* no sound */ }
  },
  getVolume() { return volume; },

  /** Turns the music on or off. It starts by itself a little after the first click. */
  music(on) { musicOn = !!on; this.applyMusic(); },
  setMusicVolume(v) { musicVolume = clamp01(v); write(MUSIC_KEY, musicVolume); this.applyMusic(); },
  getMusicVolume() { return musicVolume; },
  applyMusic() { try { musicBus?.gain.setTargetAtTime(musicLoudness(), ctx.currentTime, 0.4); } catch { /* no sound */ } },

  /**
   * What the player is looking at, about twice a second: zoom (px per tile), activity 0..1 (how busy the view is),
   * power (kW) and tier (0..5, which adds layers to the music). Also keeps the music going.
   */
  scene({ zoom = 24, activity = 0, tier = 0 } = {}) {
    if (!ctx || ctx.state !== 'running') return;
    const near = Math.min(1, Math.max(0.25, zoom / 40));
    this.ambience(activity * near);
    if (!musicOn || musicVolume === 0) return;
    try {
      music ||= createMusic(ctx, musicBus);
      music.setTier(tier);
      const now = ctx.currentTime;
      if (now - timer > 0.8 || now < timer) { timer = now; music.pump(); }
    } catch (e) { musicOn = false; console.warn('Music stopped:', e); }
  },

  // 0..1. Cheap to call every frame.
  ambience(level) {
    level = Math.min(1, Math.max(0, Number(level) || 0));
    if (!ctx || ctx.state !== 'running' || (hum && Math.abs(level - humLevel) < 0.02 && (level > 0 || humLevel === 0))) return;
    try {
      if (!hum) { if (!level) return; startHum(); }
      humLevel = level;
      hum.gain.setTargetAtTime(level * 0.22, ctx.currentTime, 1.2);
    } catch { /* no sound */ }
  },
};
export default audio;
