// Research and goals.
import { TECHS, GOALS, BUILDINGS, B, R, I, T, TPS } from '../data.js';

const PER_SEC = 10, QUEUE = 6;

export class Research {
  constructor(game) { this.game = game; this.state = { queue: [], paid: {} }; this.acc = 0; }

  /** After loading: what done techs unlock now, if a newer version of the game gave them more. */
  catchUp() {
    const g = this.game;
    if (g.mode === 'sandbox') for (const t of TECHS) if (!t.repeat && !g.techLevel[t.id]) this.finish(t.id, true);
    for (const t of TECHS) if (g.techLevel[t.id]) { for (const k of t.unlocks) g.unlocked.add(B[k]); for (const k of t.recipes) g.recipesUnlocked.add(R[k]); }
    if (g.mode === 'sandbox') { BUILDINGS.forEach((b, i) => { if (!b.hidden) g.unlocked.add(i); }); g.goal = GOALS.length; }
  }

  cost(id) {
    const t = TECHS[id], k = t.repeat ? t.growth ** this.game.techLevel[id] : 1, out = {};
    for (const key in t.cost) out[I[key]] = Math.ceil(t.cost[key] * k - 1e-9);
    return out;
  }
  isDone(id) { return this.game.techLevel[id] > 0; }
  techState(id) {
    if (this.state.queue.includes(id)) return 'queued';
    if (this.isDone(id) && !TECHS[id].repeat) return 'done';
    return TECHS[id].req.every((k) => this.isDone(T[k]) || this.state.queue.includes(T[k])) ? 'available' : 'locked';
  }
  add(id) {
    if (this.techState(id) !== 'available' || this.state.queue.length >= QUEUE) return false;
    this.state.queue.push(id);
    return true;
  }
  /** Take a tech out of the queue, with anything that depended on it. What was paid goes back to the Core. */
  drop(id) {
    const s = this.state, at = s.queue.indexOf(id);
    if (at < 0) return false;
    if (at === 0) this.refundPaid();
    s.queue.splice(at, 1);
    for (const q of [...s.queue]) if (TECHS[q].req.some((k) => T[k] === id) && !this.isDone(id)) this.drop(q);
    return true;
  }
  refundPaid() { for (const i in this.state.paid) this.game.refund(+i, this.state.paid[i]); this.state.paid = {}; }

  tick() {
    const s = this.state, g = this.game;
    if (!s.queue.length) { this.acc = 0; return; }
    const id = s.queue[0], cost = this.cost(id);
    this.acc += PER_SEC / TPS * (1 + g.bonus.research);
    const n = Math.floor(this.acc + 1e-9);
    if (n < 1) return;
    this.acc = Math.max(0, this.acc - n);
    let left = 0;
    for (const i in cost) {
      const paid = s.paid[i] || 0, pay = Math.min(n, cost[i] - paid, Math.floor(g.stock[i]));
      if (pay > 0) { g.stock[i] -= pay; s.paid[i] = paid + pay; g.stats.add('used', +i, pay); }
      left += Math.max(0, cost[i] - (s.paid[i] || 0));
    }
    if (left > 0) return;
    for (const i in s.paid) if (s.paid[i] > (cost[i] || 0)) g.refund(+i, s.paid[i] - (cost[i] || 0));       // prices went down since
    s.queue.shift(); s.paid = {};
    this.finish(id);
  }
  finish(id, quiet = false) {
    const g = this.game, t = TECHS[id];
    g.techLevel[id]++;
    for (const k of t.unlocks) if (!g.unlocked.has(B[k])) { g.unlocked.add(B[k]); if (!quiet) g.emit({ t: 'unlock', id: B[k] }); }
    for (const k of t.recipes) g.recipesUnlocked.add(R[k]);
    for (const k in t.effect) g.bonus[k] = (g.bonus[k] || 0) + t.effect[k];
    g.machines.retune();
    if (!quiet) g.emit({ t: 'research', id });
  }

  // ---- goals
  goalProgress() {
    const g = this.game, o = GOALS[g.goal];
    if (!o) return { have: 0, need: 0 };
    if (o.type === 'build') return { have: Math.min(o.n, this.owned(o.what)), need: o.n };
    if (o.type === 'deliver') return { have: Math.min(o.n, g.delivered[I[o.what]]), need: o.n };
    if (o.type === 'research') return { have: Math.min(1, g.techLevel[T[o.what]]), need: 1 };
    if (o.type === 'mission') return { have: g.missions.has(o.what) ? 1 : 0, need: 1 };
    if (o.type === 'orders') return { have: Math.min(o.n, g.ordersDone), need: o.n };
    if (o.type === 'rate') return { have: g.stats.rate(I[o.what], 'core', 60), need: o.n };
    return { have: Math.min(o.n, g.launches), need: o.n };
  }
  /** Better tiers count too: a Laser drill is still a drill. */
  owned(key) {
    const stem = key.replace(/\d$/, ''), tier = +key.slice(stem.length) || 0;
    let n = 0;
    BUILDINGS.forEach((b, i) => { const s = b.key.replace(/\d$/, ''); if (s === stem && (+b.key.slice(s.length) || 0) >= tier) n += this.game.typeCount[i]; });
    return n;
  }
  checkGoals() {
    const g = this.game, o = GOALS[g.goal];
    if (!o) return;
    const p = this.goalProgress();
    if (p.have < p.need) return;
    for (const k in o.reward) g.refund(I[k], o.reward[k]);
    g.emit({ t: 'goal', id: g.goal });
    g.goal++;
  }
}
