// Small shared tables for the simulation. Nothing in src/sim touches the DOM or the clock.
import { ITEMS, RECIPES, BUILDINGS, TPS } from '../data.js';

export const STATUS = {
  WORKING: 0, IDLE: 1, FULL: 2, NO_POWER: 3, NO_RECIPE: 4, LOW_POWER: 5, NO_FUEL: 6, NO_ORE: 7, NO_LINK: 8, OFF: 9,
};

export const NITEMS = ITEMS.length;

// Belt positions are whole numbers: 1 tile = 60 units and items keep 15 units apart. The three belt speeds are then
// exactly 4, 8 and 15 units per tick, so throughput never drifts and saves restore belts bit for bit.
export const TILE = 60;
export const GAP = 15;
export const stepOf = (def) => Math.round(def.speed * TILE / TPS);

// Kinds the player can switch off.
export const SWITCHED = new Set(['drill', 'machine', 'pump']);

// What an entity is to the belt code. 0 = not a belt-like tile.
export const BK = { NONE: 0, BELT: 1, ENTRANCE: 2, EXIT: 3, SPLITTER: 4, SORTER: 5, OVERFLOW: 6 };

// Kinds that a belt or an output port can put items into.
export const TAKES_ITEMS = new Set(['core', 'annex', 'machine', 'generator', 'container', 'launcher']);

// Families of one-tile logistics that may be placed over each other.
export const SWAPPABLE = new Set(['belt', 'bridge', 'junction']);

// Recipes with keys resolved to ids and split into flat arrays, for the inner loops.
export const COMPILED = RECIPES.map((r) => {
  const itemId = (k) => ITEMS.findIndex((d) => d && d.key === k);
  const outKeys = Object.keys(r.out);
  return {
    id: r.id, cat: r.cat, time: r.time,
    inI: Object.keys(r.in).map(itemId), inN: Object.values(r.in),
    outI: outKeys.length ? itemId(outKeys[0]) : 0, outN: outKeys.length ? r.out[outKeys[0]] : 0,
    fin: Object.keys(r.fin), fluidIn: [], fluidInN: Object.values(r.fin), fluidOut: 0, fluidOutN: 0,
  };
});

// Building costs as [itemId, n] pairs.
export const COSTS = BUILDINGS.map((b) => pairs(b.cost));

export function pairs(obj) {
  return Object.entries(obj).map(([k, n]) => [ITEMS.findIndex((d) => d && d.key === k), n]);
}
