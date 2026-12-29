// Walks the entity list a slice per frame, so counting a 20,000-building factory never causes a hitch.
import { BUILDINGS } from '../data.js';
const SLICE = 2500, PASS_GAP = 0.4;
// Waiting for input and a full output are normal; low power shows on the power meter instead.
const PROBLEMS = new Set([3, 4, 6, 7, 8]);

export class Census {
  constructor() { this.reset(); }
  reset() { this.counts = new Int32Array(BUILDINGS.length); this.pylons = []; this.problems = []; this.suspects = new Map(); this.wait = 0; this.begin(); }
  begin() { this.i = 1; this.next = { counts: new Int32Array(BUILDINGS.length), pylons: [], problems: [], suspects: new Map() }; }
  update(game, dt) {
    if (this.wait > 0) { this.wait -= dt; return; }
    const ents = game.ents, end = Math.min(ents.length, this.i + SLICE), n = this.next;
    for (; this.i < end; this.i++) {
      const e = ents[this.i];
      if (!e) continue;
      n.counts[e.type]++;
      if (BUILDINGS[e.type].kind === 'pylon') n.pylons.push(e);
      if (PROBLEMS.has(e.status)) { n.suspects.set(e.id, e.status); if (this.suspects.get(e.id) === e.status) n.problems.push(e.id); } // two passes running
    }
    if (this.i < ents.length) return;
    Object.assign(this, n);
    this.begin(); this.wait = PASS_GAP;
  }
}
