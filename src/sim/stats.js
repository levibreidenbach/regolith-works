// Production statistics: one-second buckets for the last minute, ten-second samples for the last ten minutes.
import { TPS } from '../data.js';
import { NITEMS } from './constants.js';

const KINDS = ['made', 'used', 'core'], N = 60;

export class Stats {
  constructor(game) {
    this.game = game;
    this.now = {}; this.ten = {}; this.secs = {}; this.tens = {};
    for (const k of KINDS) {
      this.now[k] = new Float64Array(NITEMS);        // counts in the current second
      this.ten[k] = new Float64Array(NITEMS);        // counts in the current ten seconds
      this.secs[k] = new Float64Array(NITEMS * N);
      this.tens[k] = new Float64Array(NITEMS * N);
    }
    this.sec = 0;                                    // seconds elapsed; the rings are indexed by it
    this.pw = { made: 0, wanted: 0 };                // kW, summed over the current ten seconds
    this.power = [];
  }
  add(kind, item, n) { this.now[kind][item] += n; }

  tick(tick) {
    this.pw.made += this.game.power.made; this.pw.wanted += this.game.power.wanted;
    if (tick % TPS) return;
    const s = this.sec % N, t = Math.floor(this.sec / 10) % N, tenDone = this.sec % 10 === 9;
    for (const k of KINDS) for (let i = 1; i < NITEMS; i++) {
      this.secs[k][s * NITEMS + i] = this.now[k][i];
      this.ten[k][i] += this.now[k][i]; this.now[k][i] = 0;
      if (tenDone) { this.tens[k][t * NITEMS + i] = this.ten[k][i]; this.ten[k][i] = 0; }
    }
    if (tenDone) {
      this.power.push({ made: this.pw.made / (TPS * 10), wanted: this.pw.wanted / (TPS * 10), charge: this.charge() });
      if (this.power.length > N) this.power.shift();
      this.pw.made = this.pw.wanted = 0;
    }
    this.sec++;
  }

  /** Items per minute over the last `windowSec` seconds (up to 600). */
  rate(item, kind, windowSec = 60) {
    const fine = windowSec <= N, per = fine ? 1 : 10, ring = fine ? this.secs[kind] : this.tens[kind];
    const count = Math.max(1, Math.min(N, Math.round(windowSec / per))), end = Math.floor(this.sec / per);
    let sum = 0;
    for (let i = 1; i <= count && i <= end; i++) sum += ring[((end - i) % N) * NITEMS + item];
    return sum * 60 / (count * per);
  }
  /** The last 60 ten-second samples, oldest first, per minute. */
  series(item, kind) {
    const end = Math.floor(this.sec / 10), out = [];
    for (let i = N; i >= 1; i--) out.push(end - i < 0 ? 0 : this.tens[kind][((end - i) % N) * NITEMS + item] * 6);
    return out;
  }
  /** How full the batteries are, 0..1. */
  charge() { const p = this.game.power; return p.storage > 0 ? p.stored / p.storage : 0; }
  /** The last 60 ten-second samples, oldest first: kW made and wanted, and the batteries' charge at the end of each. */
  powerSeries() { return Array.from({ length: N }, (_, i) => this.power[this.power.length - N + i] || { made: 0, wanted: 0, charge: 0 }); }

  save() {
    const out = { sec: this.sec, pw: [this.pw.made, this.pw.wanted], power: this.power.map((p) => (p.charge ? [p.made, p.wanted, +p.charge.toFixed(3)] : [p.made, p.wanted])) };
    for (const part of ['now', 'ten', 'secs', 'tens']) out[part] = KINDS.map((k) => {
      const flat = [];                               // only the non-zero cells, as index, value pairs
      this[part][k].forEach((v, i) => { if (v) flat.push(i, v); });
      return flat;
    });
    return out;
  }
  /** `items` is how many kinds of item there were when the game was saved. */
  load(o, items = NITEMS) {
    this.sec = o.sec; [this.pw.made, this.pw.wanted] = o.pw; this.power = o.power.map(([made, wanted, charge = 0]) => ({ made, wanted, charge }));
    for (const part of ['now', 'ten', 'secs', 'tens']) KINDS.forEach((k, j) => { const f = o[part][j]; for (let i = 0; i < f.length; i += 2) this[part][k][Math.floor(f[i] / items) * NITEMS + f[i] % items] = f[i + 1]; });
  }
}
