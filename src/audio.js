// All sound is synthesized here with WebAudio, so there are no files to load.
// Safe to import and call anywhere: without an AudioContext, or before unlock(), every call does nothing.

const KEY = 'regolith-works:volume', DEFAULT = 0.45;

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
  launch:   { gap: 2,    fade: 0,    run: t => { rumble(t, 3.6); [196, 294, 392].forEach((f, k) => bell(t + 0.5 + k * 0.3, f, 1.8, 0.08)); } },
};

let ctx = null, master = null, noiseBuf = null, hum = null, humLevel = 0, volume = readVolume();
const last = {}, heat = {};

function readVolume() {
  try {
    const v = parseFloat(globalThis.localStorage.getItem(KEY));
    return v >= 0 && v <= 1 ? v : DEFAULT;
  } catch { return DEFAULT; }
}
const loudness = () => volume * volume * 0.9;            // squared, so the slider feels even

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
function rumble(t, dur) {
  const s = noiseSource(true), q = ctx.createBiquadFilter();
  q.type = 'lowpass';
  q.frequency.setValueAtTime(90, t);
  q.frequency.linearRampToValueAtTime(420, t + dur * 0.35);
  q.frequency.linearRampToValueAtTime(120, t + dur);
  s.connect(q); q.connect(env(t, dur - 0.5, 0.5, 0.5));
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
    volume = Math.min(1, Math.max(0, v));
    try { globalThis.localStorage.setItem(KEY, String(volume)); } catch { /* storage refused */ }
    try { master?.gain.setTargetAtTime(loudness(), ctx.currentTime, 0.03); } catch { /* no sound */ }
  },
  getVolume() { return volume; },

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
