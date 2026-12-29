// Finds what holds the factory back. Starts from machines that stand idle, asks what they lack, then follows that item
// back through whoever makes it until it reaches the real cause. No DOM.
import { ORES } from '../data.js';
import { recipeFor, usedIn } from './ratios.js';

const RAW_FLUIDS = new Set(
  ORES.filter((o) => o?.fluid)
    .map((o) => o.fluid)
    .concat('water'),
);
const WORTH_TELLING = 5; // items a minute into the Core
const MIN_IDLE = 0.75; // machines, on average, before something counts as short
const isDug = (key) => !recipeFor(key) || RAW_FLUIDS.has(key);

/** Everything that makes `key`: its share of machines busy, idle, blocked and without power, and the most it can make. */
function makersOf(census, key) {
  const recipe = recipeFor(key);
  const g = census.work.get(isDug(key) ? key : recipe.key);
  if (!g) return null;
  const each = isDug(key) ? 1 : recipe.out[key] || recipe.fout[key];
  return { ...g, perMin: g.perMin * each };
}

/** What every machine that uses `key` could take in a minute at full speed. */
export function demandFor(census, key) {
  let sum = 0;
  for (const r of usedIn(key)) {
    if (r.cat === 'launch') continue;
    const g = census.work.get(r.key);
    if (g) sum += g.perMin * (r.in[key] || r.fin[key]);
  }
  return sum;
}

function causeOf(census, key, seen) {
  const m = makersOf(census, key);
  if (!m) return { key, cause: 'none', chain: seen };
  if (m.dark > 0.3) return { key, cause: 'power', makers: m, chain: seen };
  if (m.idle > 0.25 && !isDug(key)) {
    const recipe = recipeFor(key);
    const short = Object.keys({ ...recipe.in, ...recipe.fin })
      .filter((k) => census.starved.get(k)?.n >= MIN_IDLE * 0.5 && !seen.includes(k) && k !== key)
      .sort((a, b) => census.starved.get(b).n - census.starved.get(a).n)[0];
    if (short) return causeOf(census, short, [...seen, key]);
  }
  if (m.full > 0.4) return { key, cause: 'delivery', makers: m, chain: seen };
  return { key, cause: 'capacity', makers: m, chain: seen };
}

/**
 * -> [{ key, cause, held, demand, makers, more, chain, id }], worst first.
 * cause: 'none' nobody makes it, 'power' its makers lack power, 'delivery' it is made but does not get there,
 * 'capacity' its makers run flat out, 'core' enough is made but the Core takes it first. held: machines waiting because of it. more: extra makers that would cover demand.
 * intoCore(key): items a minute that end up in the Core.
 * chain: the items between it and the machines that wait. id: a building to look at.
 */
export function findBottlenecks(census, intoCore = () => 0) {
  const found = new Map();
  for (const [key, s] of census.starved) {
    if (s.n < MIN_IDLE) continue;
    const c = causeOf(census, key, []);
    const old = found.get(c.key);
    if (old) {
      old.held += s.n;
      if (c.chain.length > old.chain.length) old.chain = c.chain;
      continue;
    }
    const demand = demandFor(census, c.key);
    const each = c.makers ? c.makers.perMin / c.makers.n : 0;
    const gap = demand - (c.makers?.perMin || 0);
    const stored = intoCore(c.key);
    if (c.cause === 'capacity' && stored > Math.max(WORTH_TELLING, gap)) c.cause = 'core';
    found.set(c.key, {
      ...c,
      stored,
      held: s.n,
      demand,
      more: each > 0 ? Math.max(1, Math.ceil(gap / each - 0.05)) : 0,
      id: c.cause === 'none' ? s.id : c.makers.anyId,
      waiting: s.id,
    });
  }
  return [...found.values()].sort((a, b) => b.held - a.held);
}

/** Kits the active research is short of: [{ id, perMin }]. */
export function researchWaits(game) {
  const tech = game.research.queue[0];
  if (tech === undefined) return [];
  const cost = game.techCost(tech);
  return Object.keys(cost)
    .map(Number)
    .filter((id) => game.stock[id] < 1 && (game.research.paid[id] || 0) < cost[id])
    .map((id) => ({ id, perMin: game.stats.rate(id, 'core') }));
}
