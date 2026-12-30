// The Game object: world state, the tick, and the public API described in docs/ARCHITECTURE.md.
// The work is done by one class per subject; this file ties them together.
import { BUILDINGS, RECIPES, TECHS, GOALS, B, I, F, T, WORLD, CORE_CAP, START_STOCK, START_UNLOCKS, START_RECIPES } from '../data.js';
import { generate } from './worldgen.js';
import { NITEMS, STATUS } from './constants.js';
import { Belts } from './belts.js';
import { Machines } from './machines.js';
import { Fluids } from './fluids.js';
import { Power } from './power.js';
import { Research } from './research.js';
import { Stats } from './stats.js';
import { Ops } from './ops.js';
import { Boosters } from './boost.js';
import { Orders } from './orders.js';
import { Weather } from './weather.js';
import { Relics } from './relics.js';
import { serialize, restore } from './serialize.js';

export { STATUS };
const GOAL_EVERY = 15, MAX_EVENTS = 20000, CHUNK = 32;

export class Game {
  /** `world` ({terrain, ore, core}) replaces the generated map; tests use it. */
  constructor({ seed = 1, mode = 'normal', world = null, blank = false } = {}) {
    const w = world || generate(seed);
    this.seed = seed; this.mode = mode; this.injected = !!world;
    this.W = WORLD; this.H = WORLD;
    this.terrain = w.terrain; this.ore = w.ore; this.corePos = { x: w.core.x, y: w.core.y };
    this.grid = new Int32Array(this.W * this.H);
    this.ents = [null];
    this.rt = [null];                       // private working state by entity id, see newRt() in machines.js
    this.typeCount = new Int32Array(BUILDINGS.length);
    this.tickCount = 0; this.version = 0;
    this.dirtyChunks = new Set();
    for (let i = 0; i < (this.W / CHUNK) * (this.H / CHUNK); i++) this.dirtyChunks.add(i);
    this.stock = new Float64Array(NITEMS);
    this.delivered = new Float64Array(NITEMS);
    this.loan = new Float64Array(NITEMS);   // taken out of the Core by unloaders and not used up yet
    this.capsules = []; this.ghosts = new Map(); this.events = [];
    this.unlocked = new Set(); this.recipesUnlocked = new Set();
    this.techLevel = new Uint16Array(TECHS.length);
    this.bonus = { mining: 0, smelting: 0, crafting: 0, chem: 0, coreCap: 0, research: 0, power: 0, life: 0 };
    this.goal = 0; this.launches = 0; this.missions = new Set();

    this.belts = new Belts(this);
    this.machines = new Machines(this);
    this.fluids = new Fluids(this);
    this.pow = new Power(this);
    this.boosters = new Boosters(this);
    this.lab = new Research(this);
    this.orderBook = new Orders(this);
    this.stats = new Stats(this);
    this.ops = new Ops(this);
    this.sky = new Weather(this);
    this.wrecks = new Relics(this); this.wrecks.place();
    if (!blank) this.begin();
  }

  begin() {
    for (const k of START_UNLOCKS) this.unlocked.add(B[k]);
    for (const k of START_RECIPES) this.recipesUnlocked.add(RECIPES.findIndex((r) => r.key === k));
    for (const k in START_STOCK) this.stock[I[k]] = START_STOCK[k];
    if (this.mode === 'sandbox') {
      for (const t of TECHS) if (!t.repeat) this.lab.finish(t.id, true);
      BUILDINGS.forEach((b, i) => { if (!b.hidden) this.unlocked.add(i); });
      RECIPES.forEach((r) => this.recipesUnlocked.add(r.id));
      this.stock.fill(this.coreCap, 1);
      this.goal = GOALS.length;
    }
    this.core = this.ops.create(B.core, this.corePos.x, this.corePos.y, 0);
    this.changed(this.core);
  }

  tick() {
    this.tickCount++;
    this.sky.tick(this.tickCount);
    this.pow.update();
    this.boosters.update();
    this.belts.update(this.tickCount);
    this.machines.update();
    this.lab.tick();
    this.ops.buildGhosts();
    if (this.tickCount % GOAL_EVERY === 0) this.lab.checkGoals();
    this.orderBook.tick(this.tickCount);
    this.stats.tick(this.tickCount);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS / 2);
  }

  // ---- state the renderer and UI read
  get beltN() { return this.belts.n; }
  get beltItem() { return this.belts.item; }
  get beltPos() { return this.belts.pos; }
  get beltMove() { return this.belts.move; }
  get beltFrom() { return this.belts.from; }
  get nets() { return this.fluids.nets; }
  get powerNets() { return this.pow.nets; }
  get power() { return this.pow.total; }
  get coreCap() { return CORE_CAP + this.bonus.coreCap; }
  get research() { return this.lab.state; }

  // ---- progress
  techId(id) { return typeof id === 'string' ? T[id] : id; }
  techCost(id) { return this.lab.cost(this.techId(id)); }
  techState(id) { return this.lab.techState(this.techId(id)); }
  queueTech(id) { return this.lab.add(this.techId(id)); }
  unqueueTech(id) { return this.lab.drop(this.techId(id)); }
  get orders() { return this.orderBook.open; }
  get ordersDone() { return this.orderBook.done; }
  get skipReady() { return this.orderBook.skipReady; }
  skipOrder(i) { return this.orderBook.skip(i); }
  get weather() { return this.sky.state; }
  get relics() { return this.wrecks.list; }
  /** Mark a relic as found, as when the player taps it. */
  findRelic(id) { return this.wrecks.find(id); }
  relicInfo(id) { return this.wrecks.info(id); }
  salvage(id) { return this.wrecks.salvage(id); }
  goalProgress() { return this.lab.goalProgress(); }

  // ---- changing the world
  canPlace(type, x, y, rot, ignore) { return this.ops.canPlace(type, x, y, rot, ignore); }
  apply(ops, options) { return this.ops.apply(ops, options); }
  accepts(id, item) { const e = this.ents[id]; return !!e && (this.belts.kind[id] ? this.belts.kind[id] !== 3 : this.machines.accepts(e, item)); }

  // ---- used by the subsystems
  def(e) { return BUILDINGS[e.type]; }
  at(x, y) { return this.ops.locate(x, y); }
  fluidId(key) { return F[key]; }
  emit(ev) { this.events.push(ev); }
  insert(id, item) { return this.machines.insert(this.ents[id], item); }
  /** Items arriving at the Core. Above the cap the excess is thrown away. */
  deliver(item, n) {
    // What an unloader took out and a belt brought straight back is not a new delivery.
    const back = Math.min(n, this.loan[item]), net = n - back;
    this.loan[item] -= back;
    if (net) {
      this.delivered[item] += net;
      this.stats.add('core', item, net);
      this.orderBook.deliver(item, net);
    }
    if (this.stock[item] < this.coreCap) this.stock[item] = Math.min(this.coreCap, this.stock[item] + n);
  }
  /** Items given back or awarded. These may go over the cap, so removing and undoing never lose anything. */
  refund(item, n) { this.stock[item] += n; this.usedUp(item, n); }
  /** Loaned items were consumed, or handed back. */
  usedUp(item, n) { if (this.loan[item] > 0) this.loan[item] = Math.max(0, this.loan[item] - n); }
  launched(e, c) {
    if (c.outI) { this.stats.add('made', c.outI, c.outN); this.deliver(c.outI, c.outN); }
    this.launches++;
    const { key, mission } = RECIPES[c.id];
    this.emit({ t: 'launch', id: e.id, x: e.x, y: e.y });
    if (this.launches === 1) this.emit({ t: 'win' });
    if (!mission || this.missions.has(key)) return;
    this.missions.add(key);
    for (const k in mission.bonus) this.bonus[k] += mission.bonus[k];
    this.machines.retune();
    this.emit({ t: 'mission', key, id: e.id, x: e.x, y: e.y });
    if (mission.final) this.emit({ t: 'finale' });
    this.ops.endMission(c.id, e);
  }
  /** Tell the renderer that an entity looks different. */
  changed(e) {
    this.version++;
    const n = this.W / CHUNK, last = e.size - 1;
    for (let cy = e.y >> 5; cy <= (e.y + last) >> 5; cy++) for (let cx = e.x >> 5; cx <= (e.x + last) >> 5; cx++) this.dirtyChunks.add(cy * n + cx);
  }

  serialize() { return serialize(this); }
  static load(obj) { return restore(obj, (options) => new Game(options)); }
}
