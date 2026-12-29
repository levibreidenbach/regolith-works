// Blueprints that come with the game. They are worked out from building sizes and output ports (geom.js) instead of
// being drawn by hand, so they stay right if a size changes. tests/ui-starters.test.js runs every one of them.
import { BUILDINGS, B, R, TECHS } from '../data.js';
import { outPort } from '../geom.js';

const EAST = 0;
const SOUTH = 1;
const WEST = 2;

const sizeOf = (key) => BUILDINGS[B[key]].size;
const put = (k, x, y, r = EAST, c) => (c ? { k, x, y, r, c } : { k, x, y, r });

/** Belts from (x, y) towards `r`, `n` tiles long. */
function belts(x, y, r, n) {
  const dx = r === EAST ? 1 : r === WEST ? -1 : 0;
  const dy = r === SOUTH ? 1 : 0;
  return Array.from({ length: n }, (_, i) => put('belt1', x + dx * i, y + dy * i, r));
}

/** A line running east that ends at its last splitter, with a splitter at every x in `taps`. */
function feedLine(y, from, taps) {
  const items = [];
  for (let x = from; x <= taps[taps.length - 1]; x++)
    items.push(put(taps.includes(x) ? 'splitter' : 'belt1', x, y));
  return items;
}

/**
 * Machines side by side between two feed lines. Each one passes its output into the gap beside it, where a tunnel takes
 * it under the lower line to a belt that collects everything.
 */
function twoLineRow({ machine, recipe, count, x0 = 0, y0 = 0, upperFrom = 0, lowerFrom = 0 }) {
  const size = sizeOf(machine);
  const pitch = size + 1;
  const lower = y0 + size + 1;
  const collect = lower + 2;
  const items = [];
  const taps = [];
  for (let i = 0; i < count; i++) {
    const x = x0 + i * pitch;
    const out = outPort(x, y0 + 1, size, EAST);
    taps.push(x + ((size - 1) >> 1));
    items.push(put(machine, x, y0 + 1, EAST, { recipe }));
    items.push(...belts(out.x, out.y, SOUTH, lower - 1 - out.y));
    items.push(put('bridge1', out.x, lower - 1, SOUTH, { exit: false }));
    items.push(put('bridge1', out.x, lower + 1, SOUTH, { exit: true }));
  }
  const first = x0 + size;
  const last = x0 + count * pitch;
  items.push(...feedLine(y0, upperFrom, taps), ...feedLine(lower, lowerFrom, taps));
  items.push(...belts(first, collect, EAST, last - first + 1));
  return { items, lower, collect, last };
}

function smeltingColumn() {
  const size = sizeOf('smelter1');
  const pairs = 4;
  const height = pairs * size;
  const middle = size + 1;
  const right = middle + 1;
  const items = [];
  for (let i = 0; i < pairs; i++) {
    const y = i * size;
    items.push(put('smelter1', 1, y, WEST), put('smelter1', right, y, EAST));
    items.push(put('splitter', middle, y, SOUTH));
    if (i < pairs - 1) items.push(...belts(middle, y + 1, SOUTH, size - 1));
  }
  const far = right + size;
  items.push(...belts(0, 0, SOUTH, height), ...belts(far, 0, SOUTH, height));
  items.push(...belts(0, height, EAST, middle), ...belts(far, height, WEST, far - middle));
  items.push(put('belt1', middle, height, SOUTH));
  return {
    name: 'Smelting column',
    note: 'Ore goes in at the top centre, plates come out at the bottom. Makes 300 plates a minute.',
    inputs: [{ item: 'iron_ore', x: middle, y: 0, r: SOUTH }],
    output: { item: 'iron_plate', x: middle, y: height, r: SOUTH, rate: 300 },
    items,
  };
}

function basicKitLine() {
  const gearSize = sizeOf('assembler1');
  const row = twoLineRow({
    machine: 'assembler1',
    recipe: 'kit_basic',
    count: 3,
    x0: gearSize + 2,
    lowerFrom: gearSize + 1,
  });
  // The gear assembler stands so that its output port runs straight into the lower line.
  const gearY = row.lower - ((gearSize - 1) >> 1);
  return {
    name: 'Basic kit line',
    note: 'Copper plates go into the upper belt, iron plates into the lower one. Makes 60 kits a minute.',
    inputs: [
      { item: 'copper_plate', x: 0, y: 0, r: EAST },
      { item: 'iron_plate', x: 0, y: row.lower, r: EAST },
    ],
    output: { item: 'kit_basic', x: row.last, y: row.collect, r: EAST, rate: 60 },
    items: [
      ...row.items,
      put('belt1', 0, row.lower),
      put('assembler1', 1, gearY, EAST, { recipe: 'gear' }),
      put('pylon', gearSize + 1, row.lower + 1),
      put('pylon', gearSize + 8, row.lower + 1),
    ],
  };
}

function circuitBlock() {
  const size = sizeOf('assembler1');
  const pitch = size + 1;
  const count = 3;
  const shift = size; // wire assemblers above, circuit assemblers below, joined port to side
  const lower = 1 + 2 * size;
  const items = [];
  const taps = [];
  for (let i = 0; i < count; i++) {
    const x = i * pitch;
    const out = outPort(x, 1 + shift, size, EAST);
    taps.push(x + 1);
    items.push(put('assembler1', x, 1, SOUTH, { recipe: 'wire' }));
    items.push(put('assembler1', x, 1 + shift, EAST, { recipe: 'circuit' }));
    items.push(...belts(out.x, out.y, SOUTH, lower - 1 - out.y));
    items.push(put('bridge1', out.x, lower - 1, SOUTH, { exit: false }));
    items.push(put('bridge1', out.x, lower + 1, SOUTH, { exit: true }));
  }
  items.push(...feedLine(0, 0, taps), ...feedLine(lower, 0, taps));
  items.push(...belts(size, lower + 2, EAST, count * pitch - size + 1));
  items.push(put('pylon', size, 3), put('pylon', size + 2 * pitch, 3));
  return {
    name: 'Circuit block',
    note: 'Copper plates go into the upper belt, iron plates into the lower one. Makes 150 circuits a minute.',
    inputs: [
      { item: 'copper_plate', x: 0, y: 0, r: EAST },
      { item: 'iron_plate', x: 0, y: lower, r: EAST },
    ],
    output: { item: 'circuit', x: count * pitch, y: lower + 2, r: EAST, rate: 150 },
    items,
  };
}

function steelRow() {
  const row = twoLineRow({ machine: 'smelter1', recipe: 'steel', count: 6 });
  return {
    name: 'Steel row',
    note: 'Iron plates go into the upper belt, coal into the lower one. Makes 90 steel a minute.',
    inputs: [
      { item: 'iron_plate', x: 0, y: 0, r: EAST },
      { item: 'coal', x: 0, y: row.lower, r: EAST },
    ],
    output: { item: 'steel', x: row.last, y: row.collect, r: EAST, rate: 90 },
    items: row.items,
  };
}

function logisticsKitRow() {
  const row = twoLineRow({ machine: 'assembler1', recipe: 'kit_logistic', count: 4 });
  return {
    name: 'Logistics kit row',
    note: 'Circuits go into the upper belt, bricks into the lower one. Makes 60 kits a minute.',
    inputs: [
      { item: 'circuit', x: 0, y: 0, r: EAST },
      { item: 'brick', x: 0, y: row.lower, r: EAST },
    ],
    output: { item: 'kit_logistic', x: row.last, y: row.collect, r: EAST, rate: 60 },
    items: [...row.items, put('pylon', 5, row.lower + 1), put('pylon', 13, row.lower + 1)],
  };
}

function coalPowerRow() {
  const size = sizeOf('burner');
  const pairs = 4;
  const line = size + 1;
  const items = [];
  const taps = [];
  for (let i = 0; i < pairs; i++) {
    const x = i * size;
    taps.push(x);
    items.push(put('burner', x, 1), put('burner', x, line + 1));
  }
  items.push(...feedLine(line, 0, taps), put('pylon', 2, 0), put('pylon', 7, 0));
  return {
    name: 'Coal power row',
    note: 'Coal goes into the belt on the left. Makes up to 2.4 MW from 36 coal a minute.',
    inputs: [{ item: 'coal', x: 0, y: line, r: EAST }],
    items,
  };
}

function finish(bp) {
  let w = 0;
  let h = 0;
  for (const it of bp.items) {
    w = Math.max(w, it.x + sizeOf(it.k));
    h = Math.max(h, it.y + sizeOf(it.k));
  }
  const ports = (bp.inputs || []).map(({ item, x, y, r }) => ({ item, x, y, r }));
  if (bp.output) ports.push({ ...bp.output, out: true });
  return { ...bp, w, h, ports, builtin: true };
}

export const STARTERS = [
  smeltingColumn(),
  coalPowerRow(),
  basicKitLine(),
  circuitBlock(),
  steelRow(),
  logisticsKitRow(),
].map(finish);

/** What still has to be researched before a blueprint can be placed: tech names, in the order of the tree. */
export function missingFor(game, bp) {
  const buildings = new Set(bp.items.map((it) => it.k).filter((k) => !game.unlocked.has(B[k])));
  const recipes = new Set(
    bp.items
      .map((it) => it.c?.recipe)
      .filter((k) => k && R[k] !== undefined && !game.recipesUnlocked.has(R[k])),
  );
  if (!buildings.size && !recipes.size) return [];
  return TECHS.filter(
    (t) => t.unlocks.some((k) => buildings.has(k)) || t.recipes.some((k) => recipes.has(k)),
  ).map((t) => t.name);
}
