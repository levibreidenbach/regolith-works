// Boosters. ent.boost is 0, 0.5, 1 or 1.5: how much faster a drill, pump or machine runs because of powered boosters in
// reach. It is worked out again only when a booster, a machine or a booster's power supply changes.
import { BUILDINGS } from '../data.js';

const MAX = 3, DRAW = 0.7;                    // boosters that count, extra power per booster
const HELPED = new Set(['drill', 'pump', 'machine']);
/** Does a booster at this place reach the building? Square reach, measured between footprints. */
export function reaches(b, e, cover = BUILDINGS[b.type].cover) {
  return e.x + e.size > b.x - cover && e.x < b.x + b.size + cover && e.y + e.size > b.y - cover && e.y < b.y + b.size + cover;
}
/** Power a building asks for at full work, in kW. */
export const drawOf = (e) => BUILDINGS[e.type].power * (1 + DRAW * e.boost / 0.5);

export class Boosters {
  constructor(game) { this.game = game; this.list = []; this.on = new Map(); this.dirty = true; }

  /** Called once a tick, after the power update. Costs one comparison per booster. */
  update() {
    const g = this.game;
    if (this.dirty) { this.dirty = false; this.list = g.ents.filter((e) => e && BUILDINGS[e.type].kind === 'booster'); }
    for (const id of this.on.keys()) if (!g.ents[id] || BUILDINGS[g.ents[id].type].kind !== 'booster') this.on.delete(id);
    let changed = null;
    for (const b of this.list) {
      const pw = g.rt[b.id].pw, on = !!pw && pw.sat > 0;
      b.active = on ? pw.sat : 0; b.status = !on ? 3 : pw.sat < 0.995 ? 5 : 0;
      if (on !== (this.on.get(b.id) || false)) { this.on.set(b.id, on); (changed ||= []).push(b); }
    }
    if (changed) for (const b of changed) this.around(b, (e) => this.refresh(e));
  }
  /** After loading: which boosters were running is known from how hard they worked. */
  restore() {
    const g = this.game;
    this.dirty = false; this.list = g.ents.filter((e) => e && BUILDINGS[e.type].kind === 'booster');
    for (const b of this.list) if (b.active > 0) this.on.set(b.id, true);
    if (this.list.length) for (const e of g.ents) if (e) this.refresh(e);
  }
  /** Visit every helped building within reach of a footprint, once each. */
  around(b, visit) {
    const g = this.game, c = BUILDINGS[b.type].cover, seen = new Set();
    for (let y = Math.max(0, b.y - c); y < Math.min(g.H, b.y + b.size + c); y++) for (let x = Math.max(0, b.x - c); x < Math.min(g.W, b.x + b.size + c); x++) {
      const id = g.grid[y * g.W + x];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const e = g.ents[id];
      if (HELPED.has(BUILDINGS[e.type].kind)) visit(e);
    }
  }
  /** Set ent.boost from the boosters that are running now. */
  refresh(e) {
    let n = 0;
    if (HELPED.has(BUILDINGS[e.type].kind)) for (const b of this.list) if (this.on.get(b.id) && this.game.ents[b.id] === b && reaches(b, e) && ++n >= MAX) break;
    const boost = n ? n * BUILDINGS[this.list[0].type].boost : 0;
    if (boost === e.boost) return;
    e.boost = boost;
    this.game.machines.tune(e);
    this.game.changed(e);
  }
  /** A booster is going away: let go of what it helped at once. */
  drop(b) {
    if (!this.on.get(b.id)) return;
    this.on.set(b.id, false);
    this.around(b, (e) => this.refresh(e));
    this.on.delete(b.id);
  }
}
