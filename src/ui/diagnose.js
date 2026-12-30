// Says in plain words what a building is doing and what holds it back. No DOM, so it runs in Node tests.
import { BUILDINGS, RECIPES, ITEMS, FLUIDS, ORES, I, F } from '../data.js';
import { craftsPerMin } from './ratios.js';
import { drillYield } from './plan.js';
import { outPort } from '../geom.js';

const lower = (s) => s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
export const nameOf = (key) => (I[key] ? ITEMS[I[key]].name : FLUIDS[F[key]].name);
const listOf = (keys) => keys.map((k) => lower(nameOf(k))).join(' and ');

const TAKES_NOTHING = new Set([
  'drill',
  'pylon',
  'pump',
  'pipe',
  'pipebridge',
  'booster',
  'battery',
  'unloader',
]);
const WORKING = 0;
const IDLE = 1;
const FULL = 2;
const NO_POWER = 3;
const NO_RECIPE = 4;
const LOW_POWER = 5;
const NO_FUEL = 6;
const NO_ORE = 7;
const NO_LINK = 8;
const OFF = 9;

/** Item and fluid keys a machine does not have enough of for its next craft. */
export function missingInputs(e, recipe) {
  const out = [];
  for (const k in recipe.in) if (!e.inv || e.inv[I[k]] < recipe.in[k]) out.push(k);
  for (const k in recipe.fin) if (!((e.fluidIn?.[F[k]] || 0) >= recipe.fin[k] - 1e-6)) out.push(k);
  return out;
}

/** True for a drill or machine whose output points at nothing, or at something that never takes items. */
export function deadEnd(game, e, d) {
  if ((d.kind !== 'drill' && d.kind !== 'machine') || d.cat === 'refine' || d.cat === 'launch') return false;
  const p = outPort(e.x, e.y, e.size, e.rot);
  const other = game.ents[game.grid[p.y * game.W + p.x]];
  return !other || TAKES_NOTHING.has(BUILDINGS[other.type].kind);
}

/** Why nothing leaves: look at what is in front of the output. */
function blockedBy(game, e, d) {
  const otherwise = 'Lead it away from the arrow side, or use it up faster.';
  if (d.kind !== 'drill' && d.kind !== 'machine') return otherwise;
  const made = Object.keys(RECIPES[e.recipe]?.fout || {})[0];
  if (made) {
    const nets = (game.rt[e.id]?.pout || []).map((q) => game.fluids.nets.get(q.net)).filter(Boolean);
    if (!nets.length) return 'Put a pipe against the side its arrow points to.';
    if (nets.every((n) => n.fluid !== F[made] && (n.amount > 1e-9 || RECIPES[e.recipe].fin[FLUIDS[n.fluid]?.key])))
      return `The pipe at its arrow side carries ${lower(FLUIDS[nets[0].fluid].name)}. Give the ${lower(nameOf(made))} a pipe of its own there.`;
    return 'The pipes are full. Add a tank, or use it up faster.';
  }
  const p = outPort(e.x, e.y, e.size, e.rot);
  const other = game.ents[game.grid?.[p.y * game.W + p.x]];
  if (!other) return 'Nothing is there to take it. Put a belt or another building at its arrow.';
  const { kind, name } = BUILDINGS[other.type];
  if (TAKES_NOTHING.has(kind)) return `It points at a ${lower(name)}, which takes no items. Rotate it.`;
  return kind === 'belt' ? 'The belt in front of it is backed up.' : otherwise;
}

function batteryAtRest(e) {
  if (e.progress > 0.995) return ['Full', 'It steps in when the generators cannot keep up.'];
  if (e.progress < 0.005) return ['Empty', 'It fills when solar arrays make more than is used.'];
  return ['Not needed right now', 'It steps in when the generators cannot keep up.'];
}

/** Plain words for a status: [what is happening, what to do about it, is it a problem]. */
export function explain(game, e) {
  const d = BUILDINGS[e.type];
  const r = RECIPES[e.recipe];
  switch (e.status) {
    case IDLE: {
      if (d.kind === 'generator') return ['No power needed right now', ''];
      if (d.kind === 'container') return ['Empty', ''];
      if (d.kind === 'battery') return batteryAtRest(e);
      if (d.kind === 'unloader' && e.keep)
        return [`Holding back, to keep ${e.keep.toLocaleString('en-US')}`, 'It starts again when there is more than that.'];
      if (d.liquid)
        return game.rt[e.id].count > 0
          ? ['Filling up', 'It leaves when full, or after 20 seconds with what it has.']
          : ['Waiting for a fluid', game.rt[e.id].hub ? 'Pipe it in from a side or the back. The front gives out what lands here.' : 'Pipe it in from any side.'];
      const missing = r ? missingInputs(e, r) : [];
      if (!missing.length) return ['Waiting for items', ''];
      return [
        `Waiting for ${listOf(missing)}`,
        missing.every((k) => F[k])
          ? 'Pipe it in from any side.'
          : 'Bring more of it in from any side.',
      ];
    }
    case FULL:
      if (d.kind === 'unloader') return ['Nothing more is needed', 'What it feeds is full at the moment.'];
      if (d.kind === 'launcher') return ['Waiting for room', 'The other end is still full. Empty it faster.'];
      return ['Output is blocked', blockedBy(game, e, d)];
    case NO_POWER:
      if (e.pnet) return ['The network has no power', 'Its generators need fuel.', true];
      return ['Not connected to power', 'Place a pylon within 4 tiles.', true];
    case NO_RECIPE:
      if (d.kind === 'unloader') return ['Nothing chosen to pull out', 'Pick an item below.', true];
      return ['Nothing chosen to make', 'Pick a recipe below.', true];
    case LOW_POWER:
      return [
        `Slowed to ${Math.round(e.active * 100)}% by low power`,
        'Build more generators, or feed the ones you have.',
        true,
      ];
    case NO_FUEL:
      if (d.burnsFluid) return ['Out of fuel', `Pipe in ${listOf(Object.keys(d.burnsFluid))}.`, true];
      return ['Out of fuel', 'Bring in coal or solid fuel by belt.', true];
    case NO_ORE:
      return ['No ore underneath', 'Move it onto a patch.', true];
    case OFF:
      return ['Switched off', 'It uses no power and holds what it has.'];
    case NO_LINK:
      if (d.kind === 'annex')
        return ['Not joined to the Core', 'Place it against the Core or another annex.', true];
      if (d.kind === 'launcher')
        return d.flies
          ? ['No route', 'Choose an airfield to fly to, or leave it for others to land at.', true]
          : ['No target', 'Choose a launcher to throw to, or leave it as a receiver.', true];
      return ['Missing its other end', 'Place the matching end in line with it.', true];
    default:
      if (d.kind === 'annex') return ['Part of the Core', 'Whatever arrives here goes into the Core.'];
      if (d.kind === 'battery')
        return game.powerNets.get(e.pnet)?.flow > 0
          ? ['Filling up', 'It takes solar power that nobody is using.']
          : ['Giving power', 'The generators cannot keep up at the moment.'];
      if (d.kind === 'booster') return ['Boosting what is near', ''];
      if (d.kind === 'generator') return ['Making power', ''];
      if (d.cat === 'launch')
        return [r?.mission ? `Preparing the ${lower(r.mission.name)}` : 'Preparing a rocket', ''];
      if (e.auto && e.recipe < 0) return ['Waiting for ore', 'It works out what to make from what arrives.'];
      return ['Working', ''];
  }
}

/** Follows one building for a few seconds, so that a verdict rests on averages and not on a single moment. */
export class Watch {
  constructor(span = 40) {
    this.span = span; // samples, taken five times a second
    this.samples = [];
  }

  add(e) {
    const r = RECIPES[e.recipe];
    this.samples.push({
      status: e.status,
      active: e.active,
      missing: e.status === IDLE && r ? missingInputs(e, r) : null,
    });
    if (this.samples.length > this.span) this.samples.shift();
  }

  get ready() {
    return this.samples.length >= 8;
  }
  /** Average speed, 0..1. */
  get active() {
    return this.samples.reduce((sum, s) => sum + s.active, 0) / (this.samples.length || 1);
  }
  share(status) {
    return this.samples.filter((s) => s.status === status).length / (this.samples.length || 1);
  }
  /** What it most often waited for. */
  shortOf() {
    const count = {};
    for (const s of this.samples) for (const k of s.missing || []) count[k] = (count[k] || 0) + 1;
    const keys = Object.keys(count).sort((a, b) => count[b] - count[a]);
    return keys.filter((k) => count[k] > count[keys[0]] * 0.6);
  }
}

/**
 * What limits this building: { title, help, bad, short: [keys], busy }.
 * `better` is the name of a faster version the player could upgrade to, if there is one.
 */
export function verdict(game, e, watch, better) {
  const d = BUILDINGS[e.type];
  const [title, help, bad] = explain(game, e);
  const plain = { title, help, bad: !!bad, short: [], busy: watch.active };
  const measured = (d.kind === 'machine' && d.cat !== 'launch') || d.kind === 'drill';
  if (!watch.ready || !measured || bad || e.off) return plain;

  const pct = `${Math.round(watch.active * 100)}%`;
  const idle = watch.share(IDLE);
  const full = watch.share(FULL);
  if (idle < 0.06 && full < 0.06) {
    const more = better ? `Upgrade to ${lower(better)} for more.` : 'Add another beside it if you need more.';
    return { ...plain, title: 'Running flat out', help: more };
  }
  if (idle >= full) {
    const short = watch.shortOf();
    if (!short.length) return plain;
    return {
      ...plain,
      short,
      title: `Short of ${listOf(short)}`,
      help: `Busy ${pct} of the time. More of it would speed this up.`,
    };
  }
  return {
    ...plain,
    title: 'Output is blocked',
    help: `Busy ${pct} of the time. What it makes is not taken away fast enough.`,
  };
}

/** A brine pump always gives its full rate; an oil well gives less the less of it stands on the seep. */
export function pumpPerMin(game, e, def) {
  const full = def.rate * 60 * (1 + (e.boost || 0));
  if (def.fluid === 'water') return full;
  let on = 0;
  for (let y = e.y; y < e.y + e.size; y++) {
    for (let x = e.x; x < e.x + e.size; x++) if (ORES[game.ore[y * game.W + x]]?.fluid === def.fluid) on++;
  }
  return (full * on) / (e.size * e.size);
}

/** What a building makes and uses each minute at full speed: { outs: [[key, perMin]], ins: [...] } or null. */
export function ratesOf(game, e) {
  const d = BUILDINGS[e.type];
  const boost = 1 + (e.boost || 0);
  if (d.kind === 'drill') {
    const y = drillYield(game, e.type, e.x, e.y);
    return y ? { outs: [[ITEMS[y.item].key, y.perSec * 60 * boost]], ins: [] } : null;
  }
  if (d.kind === 'pump') return { outs: [[d.fluid, pumpPerMin(game, e, d)]], ins: [] };
  const r = RECIPES[e.recipe];
  if (d.kind !== 'machine' || !r) return null;
  const crafts = craftsPerMin(game, d, r) * boost;
  const per = (map) => Object.entries(map).map(([k, n]) => [k, n * crafts]);
  return { ins: per({ ...r.in, ...r.fin }), outs: per({ ...r.out, ...r.fout }) };
}
export { WORKING, IDLE, FULL };

/** Belts have no status of their own: say whether things move. `flow` is items a minute, averaged. */
export function beltState(game, e, flow) {
  if (e.status === NO_LINK) return null;
  const n = game.beltN[e.id];
  if (flow > 5) return ['Moving', ''];
  if (n >= 4) return ['Backed up', 'What it leads to is full, or it leads nowhere.'];
  return n ? ['Standing still', ''] : ['Empty', ''];
}

/** The power network that is shortest of power: { id, made, wanted } where id is one of its pylons. Null if all have enough. */
export function weakestNetwork(game) {
  let worst = null;
  for (const [id, n] of game.powerNets) {
    if (n.wanted < 1 || n.made > n.wanted * 0.995) continue;
    if (!worst || n.wanted - n.made > worst.wanted - worst.made)
      worst = { id, made: n.made, wanted: n.wanted };
  }
  return worst;
}
