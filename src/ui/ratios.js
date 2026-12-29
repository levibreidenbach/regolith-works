// "I want 60 a minute": how many machines of each kind, how much ore and how much power. Pure functions.
import { BUILDINGS, B, RECIPES, ITEMS, FLUIDS, I, F, ORES } from '../data.js';

const BONUS = { smelt: 'smelting', assemble: 'crafting', chem: 'chem', refine: 'chem' };
const PUMPS = { water: 'pump', crude: 'well' };
export const MINED = new Set(ORES.filter((o) => o?.item).map((o) => o.item));

const maker = {};
for (const r of RECIPES) { for (const k in r.out) maker[k] ||= r; for (const k in r.fout) maker[k] ||= r; }
/** The recipe that makes an item or fluid key, or undefined for raw materials. */
export const recipeFor = (key) => maker[key];
export const usedIn = (key) => RECIPES.filter((r) => r.in[key] || r.fin[key]);

/** Best unlocked machine for a recipe category, or the most basic one if none is unlocked yet. */
export function bestMachine(game, cat) {
  const all = BUILDINGS.filter((b) => b.cat === cat).sort((a, b) => a.speed - b.speed);
  return all.filter((b) => game.unlocked.has(b.id)).pop() || all[0];
}
export function machineSpeed(game, def) { return def.speed * (1 + (game.bonus?.[BONUS[def.cat]] || 0)); }
/** Crafts per minute of a recipe in a given machine. */
export const craftsPerMin = (game, def, r) => (60 / r.time) * machineSpeed(game, def);

function bestDrill(game) { return ['drill3', 'drill2', 'drill1'].map((k) => BUILDINGS[B[k]]).find((d) => game.unlocked.has(d.id)) || BUILDINGS[B.drill1]; }

/** Everything needed for `perMin` of an item or fluid key. pick: {cat: buildingKey} overrides the machine choice. */
export function plan(game, key, perMin, pick = {}) {
  const need = new Map(); // key -> per minute
  const depth = new Map();
  const visit = (k, rate, d) => {
    need.set(k, (need.get(k) || 0) + rate);
    depth.set(k, Math.max(depth.get(k) || 0, d));
    const r = maker[k];
    if (!r) return;
    const per = rate / (r.out[k] || r.fout[k]);
    for (const i in r.in) visit(i, per * r.in[i], d + 1);
    for (const f in r.fin) visit(f, per * r.fin[f], d + 1);
  };
  visit(key, perMin, 0);
  const steps = [], raw = [];
  let power = 0;
  const drill = bestDrill(game);
  for (const [k, rate] of [...need].sort((a, b) => depth.get(a[0]) - depth.get(b[0]))) {
    const r = maker[k];
    if (r) {
      const def = pick[r.cat] ? BUILDINGS[B[pick[r.cat]]] : bestMachine(game, r.cat);
      const count = rate / (r.out[k] || r.fout[k]) / craftsPerMin(game, def, r);
      power += count * (def.power || 0);
      steps.push({ key: k, recipe: r, def, rate, count });
    } else {
      const isItem = MINED.has(k);
      const def = isItem ? drill : BUILDINGS[B[PUMPS[k]]];
      const each = isItem ? def.rate * def.size * def.size * (1 + (game.bonus?.mining || 0)) * 60 : def.rate * 60;
      const count = rate / each;
      power += count * (def.power || 0);
      raw.push({ key: k, def, rate, count });
    }
  }
  return { steps, raw, power };
}

export const nameOf = (key) => (I[key] ? ITEMS[I[key]].name : FLUIDS[F[key]].name);
