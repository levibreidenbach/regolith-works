// Dust storms. The whole timetable follows from the seed: storm k has its own waiting time, length and wind, so all that is saved
// is which storm is next and when the wait for it began. Storms start once solar power is researched, since that is what they touch.
import { T, TPS } from '../data.js';

const GAP = [20 * 60, 35 * 60], GAP_SANDBOX = [45 * 60, 75 * 60];   // seconds of clear sky before a storm, its warning included
const LENGTH = [90, 150];
export const WARNING = 60, RISE = 14, FALL = 20;                    // seconds
export const SUN_LOST = 0.75;                                       // share of solar output lost at full strength

const smooth = (v) => { const t = v < 0 ? 0 : v > 1 ? 1 : v; return t * t * (3 - 2 * t); };

export class Weather {
  constructor(game) {
    this.game = game;
    this.n = 0; this.since = null;               // storms seen so far; tick the present clear spell began, null = storms have not started
    this.state = { storm: 0, phase: 'clear', left: Infinity, dir: 0 };
    this.plan();
  }
  /** One of a few random numbers for storm n. */
  roll(k) {
    let t = (Math.imul(this.game.seed | 0, 0x2545f491) + Math.imul(this.n * 8 + k + 1, 0x6d2b79f5)) | 0;
    t = Math.imul(t ^ (t >>> 15), 1 | t); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Look up the storm that comes next. */
  plan() {
    const gap = this.game.mode === 'sandbox' ? GAP_SANDBOX : GAP, pick = ([a, b], k) => Math.round((a + (b - a) * this.roll(k)) * TPS);
    this.start = this.since + pick(gap, 0);
    this.end = this.start + pick(LENGTH, 1);
    this.state.dir = (this.roll(2) < 0.35 ? Math.PI : 0) + (this.roll(3) - 0.5) * 1.1;   // mostly from the west, never straight up or down
  }
  /** Share of full solar output. */
  get sun() { return 1 - SUN_LOST * this.state.storm; }

  /** Share of full output a wind turbine gives: 25 to 55% in clear weather, all of it at the height of a storm. */
  get gust() {
    const t = this.game.tickCount / TPS, calm = 0.4 + 0.1 * Math.sin(t / 37) + 0.05 * Math.sin(t / 11 + 2);
    return calm + (1 - calm) * this.state.storm;
  }

  tick(now) {
    const s = this.state;
    if (this.since === null) {
      if (!this.game.techLevel[T.glass]) return;
      this.since = now; this.plan();
    }
    if (now >= this.end) { this.n++; this.since = this.end; this.plan(); }
    const phase = now >= this.start ? 'storm' : now >= this.start - WARNING * TPS ? 'warning' : 'clear';
    s.storm = phase === 'storm' ? Math.min(smooth((now - this.start) / (RISE * TPS)), smooth((this.end - now) / (FALL * TPS))) : 0;
    s.left = ((phase === 'storm' ? this.end : phase === 'warning' ? this.start : this.start - WARNING * TPS) - now) / TPS;
    if (phase === s.phase) return;
    s.phase = phase;
    this.game.emit({ t: 'storm', phase });
  }

  /** For tests and trying things out: put the game `into` seconds into the next storm (negative: before it). */
  force(into = 0) { this.since = (this.since ?? 0) + this.game.tickCount - this.start - Math.round(into * TPS); this.plan(); this.tick(this.game.tickCount); }

  save() { return { n: this.n, since: this.since }; }
  /** Without `o` (an older save) the first clear spell begins now. */
  load(o) {
    if (o) { this.n = o.n; this.since = o.since; this.plan(); }
    const held = this.game.events.length;
    this.tick(this.game.tickCount);              // the state is as it was, without announcing it again
    this.game.events.length = held;
  }
}
