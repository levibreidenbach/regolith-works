// "I want 60 a minute": how many machines of each kind, how many belts, how much ore and how much power. Pure functions.
import { BUILDINGS, B, RECIPES, ITEMS, FLUIDS, I, F, ORES } from '../data.js';

const BONUS = { smelt: 'smelting', assemble: 'crafting', chem: 'chem', refine: 'chem', grow: 'life', settle: 'life' };
const PUMPS = { water: 'pump', crude: 'well' };
export const MINED = new Set(ORES.filter((o) => o?.item).map((o) => o.item));

const maker = {};
for (const r of RECIPES) {
  for (const k in r.out) maker[k] ||= r;
  for (const k in r.fout) maker[k] ||= r;
}
/** The recipe that makes an item or fluid key, or undefined for raw materials. */
export const recipeFor = (key) => maker[key];
export const usedIn = (key) => RECIPES.filter((r) => r.in[key] || r.fin[key]);
/** The item or fluid key a recipe is known by, or null for a mission that brings nothing back. */
export const productOf = (r) => Object.keys(r.out)[0] || Object.keys(r.fout)[0] || null;
export const nameOf = (key) => (I[key] ? ITEMS[I[key]].name : FLUIDS[F[key]].name);

/** Items the player can have met: in the Core, or part of a recipe that is unlocked. */
export function knownItems(game) {
  const known = new Set();
  for (const r of RECIPES) {
    if (!game.recipesUnlocked.has(r.id)) continue;
    for (const k in r.in) known.add(k);
    for (const k in r.out) known.add(k);
  }
  return ITEMS.filter(
    (it) => it && (known.has(it.key) || game.stock[it.id] > 0 || game.delivered[it.id] > 0),
  );
}
/** Recipes a kind of machine can be set to at the moment. Launches are chosen at the silo. */
export const recipesFor = (game, def) =>
  RECIPES.filter((r) => r.cat === def.cat && r.cat !== 'launch' && game.recipesUnlocked.has(r.id));

const best = (game, list) => list.filter((b) => game.unlocked.has(b.id)).pop() || list[0];

/** Best unlocked machine for a recipe category, or the most basic one if none is unlocked yet. */
export function bestMachine(game, cat) {
  return best(
    game,
    BUILDINGS.filter((b) => b.cat === cat).sort((a, b) => a.speed - b.speed),
  );
}
export const bestBelt = (game) =>
  best(
    game,
    BUILDINGS.filter((b) => b.kind === 'belt'),
  );
const bestDrill = (game) =>
  best(
    game,
    BUILDINGS.filter((b) => b.kind === 'drill'),
  );

/** Items a minute on a full belt. */
export const beltPerMin = (def) => def.speed * 4 * 60;
export function machineSpeed(game, def) {
  return def.speed * (1 + (game.bonus?.[BONUS[def.cat]] || 0));
}
/** Crafts per minute of a recipe in a given machine. */
export const craftsPerMin = (game, def, r) => (60 / r.time) * machineSpeed(game, def);

/** One line of a plan: `rate` a minute of `key`, made by `count` machines (a fraction) of `def`. */
function step(game, key, rate, pick) {
  const recipe = maker[key];
  let def;
  let each;
  if (recipe) {
    def = pick[recipe.cat] ? BUILDINGS[B[pick[recipe.cat]]] : bestMachine(game, recipe.cat);
    each = (recipe.out[key] || recipe.fout[key]) * craftsPerMin(game, def, recipe);
  } else if (MINED.has(key)) {
    def = bestDrill(game);
    each = def.rate * def.size * def.size * (1 + (game.bonus?.mining || 0)) * 60;
  } else {
    def = BUILDINGS[B[PUMPS[key]]];
    each = def.rate * 60;
  }
  const count = rate / each;
  return {
    key,
    recipe,
    def,
    rate,
    count,
    power: count * (def.power || 0),
    belts: I[key] ? rate / beltPerMin(bestBelt(game)) : 0,
  };
}

/** Everything needed for `perMin` of an item or fluid key, as a tree: each step has `children`. */
export function planTree(game, key, perMin, pick = {}) {
  const node = step(game, key, perMin, pick);
  const r = node.recipe;
  node.children = [];
  if (r) {
    const crafts = perMin / (r.out[key] || r.fout[key]);
    for (const [k, n] of Object.entries({ ...r.in, ...r.fin }))
      node.children.push(planTree(game, k, n * crafts, pick));
  }
  return node;
}

/** The same, added up per item. pick: {cat: buildingKey} overrides the machine choice. */
export function plan(game, key, perMin, pick = {}) {
  const need = new Map(); // key -> { rate, depth }
  const visit = (node, depth) => {
    const n = need.get(node.key) || { rate: 0, depth: 0 };
    need.set(node.key, { rate: n.rate + node.rate, depth: Math.max(n.depth, depth) });
    for (const c of node.children) visit(c, depth + 1);
  };
  const tree = planTree(game, key, perMin, pick);
  visit(tree, 0);
  const all = [...need].sort((a, b) => a[1].depth - b[1].depth).map(([k, n]) => step(game, k, n.rate, pick));
  return {
    tree,
    steps: all.filter((s) => s.recipe),
    raw: all.filter((s) => !s.recipe),
    power: all.reduce((sum, s) => sum + s.power, 0),
  };
}
