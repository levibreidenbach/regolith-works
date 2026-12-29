// Orders: the Core asks for parts the player can make, and pays with small permanent bonuses.
// Everything here follows from the seed and the state of the game, so a reloaded game goes on the same way.
import { ITEMS, RECIPES, BUILDINGS, ORES, I, T } from '../data.js';

const OPEN = 3, SKIP_EVERY = 120, EVERY = 30;                      // seconds, seconds, ticks
const STATS = ['mining', 'smelting', 'crafting', 'chem', 'power', 'research'];
export const ORDER_BONUS = 0.02;
const NEVER = new Set(['orbital_data', ...ORES.filter((o) => o?.item).map((o) => o.item)]);
const ORE_ITEMS = ORES.filter((o) => o?.item).map((o) => o.item);

/** Round to a number a person would write: 1, 2 or 5 significant steps. */
export function neat(n) {
  if (n <= 10) return Math.max(5, Math.round(n));
  const p = 10 ** Math.floor(Math.log10(n)), step = n / p < 2 ? p / 10 : p / 2;
  return Math.round(n / step) * step;
}

export class Orders {
  constructor(game) { this.game = game; this.open = []; this.done = 0; this.rolls = 0; this.skipAt = 0; this.recent = []; }
  get active() { const g = this.game; return g.mode !== 'sandbox' && g.techLevel[T.circuits] > 0; }

  /** Items that can be made start to finish with what is unlocked, each with its recipe. */
  makeable() {
    const g = this.game, have = new Set(ORE_ITEMS), fluids = new Set(), out = new Map();
    const cats = new Set();
    for (const id of g.unlocked) { const b = BUILDINGS[id]; if (b.cat) cats.add(b.cat); if (b.fluid) fluids.add(b.fluid); }
    for (let grew = true; grew;) {
      grew = false;
      for (const id of g.recipesUnlocked) {
        const r = RECIPES[id];
        if (r.cat === 'launch' || !cats.has(r.cat) || !Object.keys(r.in).every((k) => have.has(k)) || !Object.keys(r.fin).every((k) => fluids.has(k))) continue;
        for (const k in r.fout) if (!fluids.has(k)) { fluids.add(k); grew = true; }
        for (const k in r.out) if (!have.has(k)) { have.add(k); out.set(I[k], r); grew = true; }
      }
    }
    return out;
  }
  /** A random number that depends only on the seed and how many were drawn before. */
  roll() {
    let t = (Math.imul(this.game.seed | 0, 0x9e3779b1) + Math.imul(++this.rolls, 0x6d2b79f5)) | 0;
    t = Math.imul(t ^ (t >>> 15), 1 | t); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Items a minute the player has been sending to the Core lately. */
  flow(item) {
    const g = this.game, sec = Math.max(60, Math.min(600, g.stats.sec));
    return Math.max(g.stats.rate(item, 'core', 600) * 600 / sec, sec >= 120 ? g.stats.rate(item, 'core', 60) * 0.5 : 0);
  }
  create() {
    const list = [...this.makeable()].filter(([i]) => !NEVER.has(ITEMS[i].key) && !this.open.some((o) => o.item === i) && !this.recent.includes(i)).sort((a, b) => a[0] - b[0]);
    if (!list.length) return null;
    // Later parts are more interesting, and parts already being delivered are fair to ask for.
    const weight = ([i, r]) => { const depth = Math.min(4, Object.keys(r.in).length + Object.keys(r.fin).length); return depth * (this.flow(i) > 0 ? 3 : 1); };
    let pick = this.roll() * list.reduce((n, x) => n + weight(x), 0), k = 0;
    while (k < list.length - 1 && (pick -= weight(list[k])) >= 0) k++;
    const [item, r] = list[k];
    // About 6 to 9 minutes of present deliveries, growing slowly to half as much again. For something not delivered
    // yet: what two basic machines make in the time.
    const minutes = (6 + 3 * this.roll()) * Math.min(1.5, 1 + this.done * 0.02);
    const basic = 2 * 60 * r.out[ITEMS[item].key] / r.time * 0.5;
    const stats = STATS.filter((s) => !this.open.some((o) => o.stat === s) && (s !== 'chem' || this.game.recipesUnlocked.has(RECIPES.findIndex((q) => q.cat === 'chem'))));
    const stat = stats[Math.floor(this.roll() * stats.length)];
    const flow = this.flow(item);
    return { item, n: neat(minutes * (flow > basic * 0.25 ? flow : basic * 0.5)), have: 0, stat, amount: ORDER_BONUS };
  }

  tick(tick) {
    if (tick % EVERY || !this.active) return;
    while (this.open.length < OPEN) { const o = this.create(); if (!o) break; this.open.push(o); }
  }
  /** Net deliveries to the Core count towards every open order for the item. */
  deliver(item, n) {
    for (let k = 0; k < this.open.length; k++) {
      const o = this.open[k];
      if (o.item !== item) continue;
      o.have += n;
      if (o.have < o.n) continue;
      const g = this.game;
      this.done++;
      g.bonus[o.stat] += o.amount; g.machines.retune();
      g.emit({ t: 'order', item: o.item, stat: o.stat, amount: o.amount });
      this.replace(k);
    }
  }
  replace(k) {
    this.recent = [...this.recent, this.open[k].item].slice(-2);
    const next = this.create();
    if (next) this.open[k] = next; else this.open.splice(k, 1);
  }
  get skipReady() { return Math.max(0, (this.skipAt - this.game.tickCount) / 30); }
  skip(k) {
    if (!this.open[k] || this.skipReady > 0) return false;
    this.skipAt = this.game.tickCount + SKIP_EVERY * 30;
    this.replace(k);
    return true;
  }
  save() { return { open: this.open.map((o) => ({ ...o })), done: this.done, rolls: this.rolls, skipAt: this.skipAt, recent: [...this.recent] }; }
  load(o) { if (o) { this.open = o.open.map((q) => ({ ...q })); this.done = o.done; this.rolls = o.rolls; this.skipAt = o.skipAt; this.recent = [...o.recent]; } }
}
