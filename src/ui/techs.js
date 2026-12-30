// Working things out about the tech tree: where each tech is drawn, what it still needs, and how long it will take.
import { TECHS, T, I } from '../data.js';

export const TIERS = [
  'Starting out',
  'Basic kits',
  'Logistics kits',
  'Chemical kits',
  'Advanced kits',
  'Space and settlers',
];
export const QUEUE_MAX = 6;
const PAY_PER_SEC = 10;

/** Column = longest chain inside the tier, after the previous tier's last column. Row = near the average of what it needs. */
export const layout = (() => {
  const col = [];
  const row = [];
  const tierAt = [];
  let base = 0;
  for (let tier = 0; tier < TIERS.length; tier++) {
    const list = TECHS.filter((t) => t.tier === tier);
    const inTier = (t) => t.req.map((k) => TECHS[T[k]]).filter((q) => q.tier === tier);
    const depth = (t) => Math.max(0, ...inTier(t).map((q) => depth(q) + 1));
    tierAt.push(base);
    for (const t of list) col[t.id] = base + depth(t);
    base = Math.max(base, ...list.map((t) => col[t.id] + 1));
  }
  for (let c = 0; c < base; c++) {
    const want = (t) =>
      t.req.length ? t.req.reduce((s, k) => s + (row[T[k]] ?? 2.5), 0) / t.req.length : t.id;
    const list = TECHS.filter((t) => col[t.id] === c).sort((a, b) => want(a) - want(b));
    const middle = list.reduce((s, t) => s + want(t), 0) / list.length;
    let y = c ? Math.max(0, middle - (list.length - 1) / 2) : 0;
    for (const t of list) {
      y = Math.max(y, want(t) - 0.8);
      row[t.id] = y;
      y += 1;
    }
  }
  return { col, row, cols: base, rows: Math.max(...row) + 1, tierAt };
})();

/** The tech and everything it still needs that is neither done nor queued, in an order they can be researched. */
export function missingChain(game, id) {
  const out = new Set();
  const visit = (t) => {
    const state = game.techState(t);
    if (state === 'done' || state === 'queued' || out.has(t)) return;
    for (const k of TECHS[t].req) if (!game.techLevel[T[k]]) visit(T[k]);
    out.add(t);
  };
  visit(id);
  return out;
}

/** Queues a tech with whatever it needs first. -> { added, left }: how many went in and how many did not fit. */
export function queueWithNeeds(game, id) {
  const chain = [...missingChain(game, id)];
  let added = 0;
  for (const t of chain) {
    if (!game.queueTech(t)) break;
    added++;
  }
  return { added, left: chain.length - added };
}

/**
 * How long a set of techs takes from now, at the rate kits reach the Core at present:
 * { seconds, slowest: itemId | 0, income } where slowest is the kit it waits for. seconds is Infinity if none arrive.
 */
export function timeFor(game, ids) {
  const need = {};
  const active = game.research.queue[0];
  for (const id of ids) {
    const cost = game.techCost(id);
    for (const key in cost) {
      const item = +key || I[key];
      const paid = id === active ? game.research.paid[item] || 0 : 0;
      need[item] = (need[item] || 0) + cost[key] - paid;
    }
  }
  const speed = PAY_PER_SEC * (1 + (game.bonus.research || 0));
  let seconds = 0;
  let slowest = 0;
  for (const key in need) {
    const item = +key;
    const short = need[item] - game.stock[item];
    const wait = short > 0 ? short / (game.stats.rate(item, 'core', 120) / 60) : 0;
    const t = Math.max(need[item] / speed, wait);
    if (t > seconds) {
      seconds = t;
      slowest = wait > need[item] / speed ? item : 0;
    }
  }
  return { seconds, slowest, income: slowest ? game.stats.rate(slowest, 'core', 120) : 0 };
}
