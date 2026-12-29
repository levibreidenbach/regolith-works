// Walks the entity list a slice per frame, so looking over a 20,000-building factory never causes a hitch.
// Keeps counts per building, the pylons, buildings with a problem, and how hard each kind of production works.
import { BUILDINGS, RECIPES, ITEMS } from '../data.js';
import { craftsPerMin } from './ratios.js';
import { drillYield } from './plan.js';
import { missingInputs, pumpPerMin, deadEnd } from './diagnose.js';

const SLICE = 1500;
const PASS_GAP = 0.4; // seconds between passes
const BLEND = 0.25; // how fast the averages follow, about 4 passes
// Waiting for input is normal, and so is a full output unless it leads nowhere; low power shows on the power meter instead.
const PROBLEMS = new Set([3, 4, 6, 7, 8]);
const FIRST_STEPS = 4; // up to this goal the guide leads the player from drill to smelter to Core, one at a time
const IDLE = 1;
const FULL = 2;
const NO_POWER = 3;
const LOW_POWER = 5;

const newGroup = (recipe) => ({
  recipe,
  n: 0,
  perMin: 0,
  busy: 0,
  idle: 0,
  full: 0,
  dark: 0,
  idleId: 0,
  anyId: 0,
});

export class Census {
  constructor() {
    this.reset();
  }

  reset() {
    this.counts = new Int32Array(BUILDINGS.length);
    this.pylons = [];
    this.problems = [];
    this.suspects = new Map();
    /** key -> group. The key is a recipe key, or an ore or fluid key for drills and pumps. Shares are 0..1 averages. */
    this.work = new Map();
    /** item or fluid key -> { n, id }: how many machines stand idle for want of it, and one of them. */
    this.starved = new Map();
    this.tiles = new WeakMap(); // drill -> what it stands on, which never changes
    this.wait = 0;
    this.passes = 0;
    this.begin();
  }

  begin() {
    this.i = 1;
    this.next = {
      counts: new Int32Array(BUILDINGS.length),
      pylons: [],
      problems: [],
      suspects: new Map(),
      work: new Map(),
      starved: new Map(),
    };
  }

  update(game, dt) {
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    const ents = game.ents;
    const end = Math.min(ents.length, this.i + SLICE);
    for (; this.i < end; this.i++) if (ents[this.i]) this.look(game, ents[this.i]);
    if (this.i < ents.length) return;
    this.finish();
    this.begin();
    this.wait = PASS_GAP;
  }

  look(game, e) {
    const next = this.next;
    const def = BUILDINGS[e.type];
    next.counts[e.type]++;
    if (def.kind === 'pylon') next.pylons.push(e);
    if (PROBLEMS.has(e.status) || (e.status === FULL && game.goal > FIRST_STEPS && deadEnd(game, e, def))) {
      next.suspects.set(e.id, e.status);
      if (this.suspects.get(e.id) === e.status) next.problems.push(e.id); // two passes running
    }
    if (def.kind === 'machine' && e.recipe >= 0) this.lookAtMachine(game, e, def);
    else if (def.kind === 'drill') this.lookAtDrill(game, e, def);
    else if (def.kind === 'pump') this.count(def.fluid, null, e, pumpPerMin(game, e, def));
  }

  lookAtMachine(game, e, def) {
    const recipe = RECIPES[e.recipe];
    this.count(recipe.key, recipe, e, craftsPerMin(game, def, recipe) * (1 + (e.boost || 0)));
    if (e.status !== IDLE) return;
    for (const key of missingInputs(e, recipe)) {
      const s = this.next.starved.get(key);
      if (s) s.n++;
      else this.next.starved.set(key, { n: 1, id: e.id });
    }
  }

  lookAtDrill(game, e, def) {
    let under = this.tiles.get(e);
    if (!under || under.type !== e.type) {
      const y = drillYield(game, e.type, e.x, e.y);
      under = { type: e.type, key: y ? ITEMS[y.item].key : null, tiles: y ? y.tiles : 0 };
      this.tiles.set(e, under);
    }
    if (!under.key) return;
    const perMin = under.tiles * def.rate * 60 * (1 + (game.bonus.mining || 0)) * (1 + (e.boost || 0));
    this.count(under.key, null, e, perMin);
  }

  count(key, recipe, e, perMin) {
    if (e.off) return;
    let g = this.next.work.get(key);
    if (!g) this.next.work.set(key, (g = newGroup(recipe)));
    g.n++;
    g.perMin += perMin;
    g.anyId = e.id;
    if (e.status === IDLE) {
      g.idle++;
      g.idleId = e.id;
    } else if (e.status === FULL) g.full++;
    else if (e.status === NO_POWER || e.status === LOW_POWER) g.dark++;
    else g.busy++;
  }

  /** Swaps in the finished pass, blending the shares with the last ones so that they do not flicker. */
  finish() {
    const next = this.next;
    const mix = (was, now) => (was === undefined || this.passes < 2 ? now : was + (now - was) * BLEND);
    for (const [key, g] of next.work) {
      const was = this.work.get(key);
      for (const k of ['busy', 'idle', 'full', 'dark']) g[k] = mix(was?.[k], g[k] / g.n);
    }
    for (const [key, s] of next.starved) s.n = mix(this.starved.get(key)?.n ?? 0, s.n);
    for (const [key, s] of this.starved) {
      if (next.starved.has(key)) continue;
      const n = mix(s.n, 0);
      if (n > 0.2) next.starved.set(key, { n, id: s.id });
    }
    Object.assign(this, next);
    this.passes++;
  }
}
