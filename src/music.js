// Generative ambient music. Nothing is recorded: each passage is composed from a seed and played with WebAudio.
// `compose` is pure (no audio), so the harmony can be tested in Node. `createMusic` turns its notes into sound.
//
// A passage is two to three minutes long. It has one short motif that keeps coming back over slowly changing chords,
// then a stretch of quiet before the next one. More layers join as the factory reaches later tiers.

const BEAT = 0.95;                 // seconds; slow enough to sit behind play
const BEATS = 8;                   // per chord

// Chords as semitones above D. The first note is the bass. All fit D major with a raised fourth now and then.
const CHORDS = {
  D: [0, 7, 14, 16, 21], Bm: [-3, 4, 9, 14, 18], G: [-7, 5, 9, 14, 18], A: [-5, 7, 14, 16, 19],
  Em: [2, 9, 14, 17, 19], 'F#m': [4, 7, 11, 16, 21], E: [2, 9, 14, 18, 21],
};
const PROGRESSIONS = [
  ['D', 'Bm', 'G', 'A'], ['D', 'F#m', 'G', 'G'], ['Bm', 'G', 'D', 'A'], ['G', 'D', 'Em', 'Bm'],
  ['D', 'E', 'G', 'D'], ['Em', 'G', 'Bm', 'A'],
];
const SCALE = [0, 2, 4, 7, 9];     // major pentatonic: any note sits well on any of the chords
const D3 = 146.83;
export const hz = (semi) => D3 * 2 ** (semi / 12);

/** Small seeded random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const degree = (n) => SCALE[((n % 5) + 5) % 5] + 12 * Math.floor(n / 5);

/** One passage: { length, notes: [{ t, voice, semi, dur, vel, pan }] } with times in seconds. tier 0..5 adds layers. */
export function compose(seed, tier = 0) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)], notes = [];
  const add = (beat, voice, semi, beats, vel, pan = 0) => notes.push({ t: beat * BEAT, voice, semi, dur: beats * BEAT, vel, pan });
  const first = pick(PROGRESSIONS), second = pick(PROGRESSIONS.filter((p) => p !== first));
  const form = [first, first, second, first, first.slice(0, 1)];

  // The motif: 4 or 5 notes over 6 beats, moving mostly by step.
  const motif = [];
  let at = 0, step = 5 + Math.floor(r() * 3);
  for (let i = 0, n = 4 + (r() < 0.5 ? 1 : 0); i < n; i++) {
    motif.push({ at, step });
    at += pick([1, 1, 1.5, 2]);
    step += pick([-2, -1, -1, 1, 1, 2]);
    step = Math.max(3, Math.min(11, step));
  }

  let beat = 0, chordNo = 0;
  form.forEach((prog, section) => {
    const last = section === form.length - 1;
    prog.forEach((name, i) => {
      const chord = CHORDS[name], swell = section === 2 ? 1 : 0.8;
      chord.slice(1).forEach((s, k) => add(beat + k * 0.12, 'pad', s, BEATS + 1.5, (0.75 - k * 0.09) * swell, (k - 1.5) * 0.4));
      if (section > 0) add(beat, 'bass', chord[0] - 12, BEATS - 0.5, 0.8);

      // Melody: the motif on the first and third chord, an echo of its end or nothing on the others.
      if (!last && section > 0 && i % 2 === 0) {
        const shift = section === 2 ? pick([-1, 1, 2]) : 0;
        motif.forEach((m, k) => {
          if (k > 0 && r() < 0.12) return;
          add(beat + 1 + m.at + (r() - 0.5) * 0.06, 'keys', degree(m.step + shift) + 12, 3, 0.55 + r() * 0.25, -0.15 + r() * 0.3);
        });
      } else if (!last && section > 0 && r() < 0.6) {
        motif.slice(-2).forEach((m, k) => add(beat + 2 + k * 2 + (r() - 0.5) * 0.06, 'keys', degree(m.step - 2) + 12, 4, 0.35 + r() * 0.15, 0.2));
      }
      if (last) add(beat + 1, 'keys', 24, 6, 0.45);

      if (tier >= 2 && section >= 1 && !last) {      // a muted pulse, like machinery a long way off
        const tones = chord.slice(1, 4);
        for (let b = 0; b < BEATS; b += 0.5) {
          if (r() < 0.3) continue;
          add(beat + b, 'pluck', tones[(b * 2) % tones.length] + (b % 2 ? 12 : 0), 0.4, (b % 2 ? 0.2 : 0.32) * (section === 2 ? 1 : 0.7), b % 1 ? 0.5 : -0.5);
        }
      }
      if (tier >= 3 && section >= 2 && !last) add(beat + pick([3, 4, 5]), 'glass', chord[3 + (chordNo % 2)] + 24, 5, 0.3, r() * 1.4 - 0.7);
      if (tier >= 4 && section === 2) add(beat, 'choir', chord[2] + 12, BEATS + 1, 0.5);
      beat += BEATS;
      chordNo++;
    });
  });
  notes.sort((a, b) => a.t - b.t);
  return { length: beat * BEAT + 6, notes };
}

/** An echoing hall, made from decaying noise. */
function hall(ctx, seconds) {
  const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate), r = rng(7);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const x = i / n;
      low += ((r() * 2 - 1) - low) * (0.5 - 0.42 * x);      // the tail gets darker
      d[i] = low * (1 - x) ** 3 * Math.min(1, i / 400);
    }
  }
  const node = ctx.createConvolver();
  node.buffer = buf;
  return node;
}

// How each voice sounds: partials [ratio, level], wave, filter, envelope in seconds, and how much goes to the hall.
const VOICES = {
  pad:   { wave: 'sawtooth', parts: [[0.997, 0.5], [1.003, 0.5]], gain: 0.12, cut: 1250, attack: 2.4, release: 3.5, wet: 0.7 },
  choir: { wave: 'triangle', parts: [[0.996, 0.6], [1.004, 0.6]], gain: 0.075, cut: 1900, attack: 2, release: 3, wet: 0.9 },
  bass:  { wave: 'sine',     parts: [[1, 0.8], [2, 0.4], [3, 0.12]], gain: 0.05, cut: 600, attack: 0.5, release: 1.6, wet: 0.1 },
  keys:  { wave: 'sine',     parts: [[1, 1], [2, 0.3], [3.01, 0.12], [4.02, 0.05]], gain: 0.2, cut: 3400, attack: 0.012, decay: 2.6, wet: 0.55 },
  pluck: { wave: 'triangle', parts: [[1, 1]], gain: 0.12, cut: 1300, attack: 0.006, decay: 0.32, wet: 0.45 },
  glass: { wave: 'sine',     parts: [[1, 1], [2.76, 0.12]], gain: 0.07, cut: 6000, attack: 0.02, decay: 4, wet: 0.95 },
};

/** Builds the instrument chain in `ctx`, playing into `out`. */
export function createInstruments(ctx, out) {
  const dry = ctx.createGain(), wet = ctx.createGain(), verb = hall(ctx, 3.2);
  wet.gain.value = 0.9;
  dry.connect(out); wet.connect(verb); verb.connect(out);
  const play = (note, start) => {
    const v = VOICES[note.voice], g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner();
    const peak = v.gain * note.vel, hold = Math.max(v.attack, note.dur), end = start + (v.decay ? v.attack + v.decay : hold + v.release);
    f.type = 'lowpass'; f.frequency.value = v.cut * (0.7 + 0.5 * note.vel); f.Q.value = 0.3;
    p.pan.value = Math.max(-1, Math.min(1, note.pan));
    g.gain.setValueAtTime(0.00001, start);
    g.gain.linearRampToValueAtTime(peak, start + v.attack);
    if (v.decay) g.gain.exponentialRampToValueAtTime(0.00001, end);
    else { g.gain.setValueAtTime(peak, start + hold); g.gain.linearRampToValueAtTime(0.00001, end); }
    for (const [ratio, level] of v.parts) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = v.wave; o.frequency.value = hz(note.semi) * ratio; og.gain.value = level;
      o.connect(og); og.connect(f); o.start(start); o.stop(end + 0.05);
    }
    const send = ctx.createGain(), direct = ctx.createGain();
    send.gain.value = v.wet; direct.gain.value = 1 - v.wet * 0.6;
    f.connect(g); g.connect(p); p.connect(send); p.connect(direct); send.connect(wet); direct.connect(dry);
  };
  return { play };
}

/** Plays passages one after another with quiet in between. Call pump() every second or so. */
export function createMusic(ctx, out) {
  const { play } = createInstruments(ctx, out);
  let passage = null, start = 0, next = 0, quietUntil = 0, tier = 0;
  let seed = (Math.random() * 2 ** 31) | 0;
  return {
    setTier(t) { tier = t; },
    /** Schedules the notes of the next few seconds, so timers firing late are not heard. */
    pump(ahead = 4) {
      const now = ctx.currentTime;
      if (!passage) {
        if (now < quietUntil) return;
        passage = compose(seed++, tier); start = now + 0.5; next = 0;
      }
      while (next < passage.notes.length && start + passage.notes[next].t < now + ahead) {
        const n = passage.notes[next++], at = start + n.t;
        if (at >= now) play(n, at);                          // skip what was missed while the tab slept
      }
      if (now > start + passage.length) { passage = null; quietUntil = now + 35 + Math.random() * 50; }
    },
  };
}
