// Wrecks of the expeditions that came first. Where they lie follows from the seed and the terrain, so nothing but what the player
// has found and taken is saved. They are listed from the Core outwards, and their notes are written to be read in that order.
import { I, ORES, WORLD, TERRAIN } from '../data.js';

export const SIGHT = 14;                         // building this close to a relic finds it
const NEAR = 45, FAR = 230;                      // tiles from the Core

export const RELIC_KINDS = {
  probe:   { name: 'Crashed probe',  desc: 'It came to look at the ground and saw it from very close.' },
  pod:     { name: 'Supply pod',     desc: 'Dropped from orbit for people who were some way from here.' },
  lander:  { name: 'Lost lander',    desc: 'Four legs, one ladder and a lot of scorched sand.' },
  rover:   { name: 'Dead rover',     desc: 'Six wheels, two of them still round.' },
  antenna: { name: 'Old antenna',    desc: 'A dish on a mast, tilted at an empty piece of sky.' },
  sign:    { name: 'Town sign',      desc: 'A metal sign on a post, a very long way from any town.' },
};

// kind, what it holds (for one found at 100 tiles; more further out), a permanent bonus for some, and its note.
const STORY = [
  { kind: 'probe', items: { iron_plate: 120, wire: 60 },
    note: 'Survey probe 1. The flight log is in good order down to 40 metres, where it records firm ground 40 metres early.' },
  { kind: 'probe', items: { copper_plate: 100, circuit: 20 }, stat: 'mining', amount: 0.02,
    note: 'Survey probe 2, the first to land in one piece. Its only photograph is of probe 1.' },
  { kind: 'pod', items: { iron_plate: 150, brick: 80 },
    note: 'One pod of five. The list inside covers the whole drop: 600 meals, 40 air filters, one kettle. Beside pod 5\'s landing error somebody has crossed out 300 m and written 9 km.' },
  { kind: 'lander', items: { steel: 40, glass: 40 }, stat: 'power', amount: 0.02,
    note: 'Sol 1. Commander Pellew had practised her first words for a year. The recording has Ortiz instead, asking who packed the ladder.' },
  { kind: 'rover', items: { gear: 70, motor: 8 },
    note: 'Sol 19. The rover did 41 km on a 10 km warranty. The last command in its queue is from Haugland: "Turn around, you are nearly home."' },
  { kind: 'pod', items: { concrete: 60, circuit: 30 },
    note: 'Every box is labelled twice, once by the supplier and once by Ortiz. The one marked FILTERS is also marked TROUSERS.' },
  { kind: 'antenna', items: { wire: 160, circuit: 30 }, stat: 'research', amount: 0.03,
    note: 'Banerjee\'s repair tag: "Points at Earth for eleven hours a day and at that rock for the rest. We have named the rock."' },
  { kind: 'rover', items: { gear: 80, motor: 12 },
    note: 'Sol 88. "Walked the last 6 km because the rover would not," wrote Pellew. "Haugland says it is resting. It has been resting since Tuesday."' },
  { kind: 'pod', items: { steel: 50, brick: 100 },
    note: 'Sol 130. They found pod 5 at last, with the kettle in it. At cabin pressure water boils at 81 degrees, so the tea was bad, and it went on the schedule for every day after.' },
  { kind: 'antenna', items: { copper_plate: 160, circuit: 40 }, stat: 'research', amount: 0.03,
    note: 'Sol 204. Sent to Earth: a list of 212 faults and how to fix them, for whoever comes next. Forty minutes later the answer came back: "Who is coming next?"' },
  { kind: 'pod', items: { steel: 60, glass: 60 },
    note: 'The lid is missing. A tag in its place reads: "Sol 240. Borrowed by Haugland to make a sign. It says POPULATION 4. Pellew has asked him to add the date."' },
  { kind: 'probe', items: { iron_plate: 200, circuit: 40 }, stat: 'mining', amount: 0.03,
    note: 'Banerjee used this wreck as a survey mark and painted on it: "Brine, coal, and ore on every side. If anybody asks where to put a town, tell them the flat bit in the middle."' },
  { kind: 'antenna', items: { wire: 200, plastic: 30 }, stat: 'research', amount: 0.04,
    note: 'Sol 356. From Earth: the program is cancelled, and the last window home opens in nine days. Ortiz has written underneath: "They can\'t cancel the planet."' },
  { kind: 'pod', items: { steel: 80, concrete: 100 },
    note: 'Sol 360. They had nine days to pack and spent three of them labelling. Each crate they left says what is in it, what it fits, and that you are welcome to it.' },
  { kind: 'rover', items: { motor: 25, gear: 100 }, stat: 'crafting', amount: 0.03,
    note: 'This one is not broken. The wheels are chocked, the key is on a string, and Haugland\'s tag says: "Starts first time if you kick the left side. Sorry about the seat."' },
  { kind: 'lander', items: { titanium_plate: 40, steel: 80 }, stat: 'power', amount: 0.04,
    note: 'Sol 365. The return ship stood on these legs. The last line of its checklist is in Pellew\'s writing: "Kettle left on the shelf. Four cups. Wash them before you use them."' },
  { kind: 'antenna', items: { circuit: 60, processor: 10 }, stat: 'research', amount: 0.05,
    note: 'Nobody switched this set off. For nineteen years after they left there is one call a year on the old frequency: Haugland, asking whether anyone is using the kettle yet.' },
  { kind: 'sign', items: { titanium_plate: 40, processor: 15 }, stat: 'crafting', amount: 0.05,
    note: 'The sign says POPULATION 0. Bolted to the post is a tin with a brush, a pot of white paint and four stencils, cut before they left: a 1 and three zeros.' },
];
/** For the ending, if the player has found the sign: the colony ship carries a thousand people. */
export const EPILOGUE = 'Before the ship came down, somebody walked out to the old sign with the brush and the stencils. POPULATION 1000. The kettle is on.';

const hash = (seed, k) => {
  let t = (Math.imul(seed | 0, 0x9e3779b1) + Math.imul(k + 1, 0x5bd1e995)) | 0;
  t = Math.imul(t ^ (t >>> 15), 1 | t); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Tiles that can be walked to from the Core. */
function openGround(terrain, start) {
  const W = WORLD, seen = new Uint8Array(W * W), queue = new Int32Array(W * W);
  let n = 1;
  queue[0] = start; seen[start] = 1;
  for (let k = 0; k < n; k++) {
    const i = queue[k], x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * W && !seen[j] && terrain[j] === TERRAIN.GROUND) { seen[j] = 1; queue[n++] = j; }
  }
  return seen;
}

/** Where the wrecks lie: one for each part of the story, spiralling outwards. x, y: the tile at the middle. */
/** Ores that keep wrecks away. Uranium came later, and must not move the wrecks of older games: it makes room for them instead. */
const OLD_ORE = ORES.map((o) => !!o && o.item !== 'uranium_ore');
export function placeRelics(seed, { terrain, ore }, core) {
  const W = WORLD, cx = core.x + 2, cy = core.y + 2, open = openGround(terrain, cy * W + cx), out = [];
  const clear = (x, y, gap, apart) => {
    if (x < 6 || y < 6 || x >= W - 6 || y >= W - 6) return false;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (!open[(y + j) * W + x + i]) return false;
    for (let j = -gap; j <= gap; j++) for (let i = -gap; i <= gap; i++) if (OLD_ORE[ore[(y + j) * W + x + i]]) return false;
    return out.every((r) => Math.hypot(r.x - x, r.y - y) >= apart);
  };
  const turn = hash(seed, 0) * Math.PI * 2;
  STORY.forEach(({ kind }, id) => {
    const share = id / (STORY.length - 1), want = NEAR + 6 + (FAR - NEAR - 16) * share ** 0.9;
    for (let t = 0; t < 600; t++) {
      // First near the planned spot, then wider and wider round the same ring.
      const loose = Math.min(1, t / 150), a = turn + id * 2.39996 + (hash(seed, id * 1000 + t * 2 + 1) - 0.5) * (0.5 + 5.8 * loose);
      const d = Math.min(FAR, Math.max(NEAR, want + (hash(seed, id * 1000 + t * 2 + 2) - 0.5) * (8 + 24 * loose)));
      const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d), far = Math.hypot(x - cx, y - cy);
      if (far < NEAR || far > FAR || !clear(x, y, t < 300 ? 5 : 2, t < 300 ? 30 : 12)) continue;
      out.push({ id, kind, x, y, found: false, taken: false });
      break;
    }
  });
  const uranium = ORES.findIndex((o) => o && o.item === 'uranium_ore');
  for (const r of out) for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) { const k = (r.y + j) * W + r.x + i; if (ore[k] === uranium) ore[k] = 0; }
  return out;
}

export class Relics {
  constructor(game) { this.game = game; this.list = []; this.hidden = 0; }
  /** Called once the terrain and the Core's place are known. */
  place() { this.list = placeRelics(this.game.seed, this.game, this.game.corePos); this.hidden = this.list.length; }
  get(id) { return this.list.find((r) => r.id === id) || null; }

  /** Something was built at x, y: does it bring a relic into view? */
  look(x, y, size, quiet = false) {
    for (const r of this.list) {
      if (r.found) continue;
      const dx = Math.max(x - r.x, 0, r.x - (x + size - 1)), dy = Math.max(y - r.y, 0, r.y - (y + size - 1));
      if (dx * dx + dy * dy <= SIGHT * SIGHT) this.find(r.id, quiet);
    }
  }
  /** Returns true the first time. */
  find(id, quiet = false) {
    const r = this.get(id);
    if (!r || r.found) return false;
    r.found = true; this.hidden--;
    if (!quiet) this.game.emit({ t: 'relic', id, x: r.x, y: r.y });
    return true;
  }
  /** What it holds and says, whether or not it has been taken. */
  info(id) {
    const r = this.get(id), s = STORY[id];
    if (!r) return null;
    const c = this.game.corePos, far = Math.hypot(r.x - c.x - 2, r.y - c.y - 2), reward = {};
    for (const k in s.items) { const n = s.items[k] * (0.5 + far / 200), step = n < 30 ? 1 : 5; reward[k] = Math.round(n / step) * step; }
    return { name: RELIC_KINDS[r.kind].name, desc: RELIC_KINDS[r.kind].desc, reward, ...(s.stat ? { stat: s.stat, amount: s.amount } : {}), note: s.note };
  }
  salvage(id) {
    const g = this.game, r = this.get(id);
    if (!r || r.taken) return null;
    this.find(id);
    r.taken = true;
    const { reward, stat, amount, note } = this.info(id);
    for (const k in reward) g.refund(I[k], reward[k]);
    if (stat) { g.bonus[stat] += amount; g.machines.retune(); }
    return stat ? { reward, stat, amount, note } : { reward, note };
  }

  save() { return { found: this.list.filter((r) => r.found).map((r) => r.id), taken: this.list.filter((r) => r.taken).map((r) => r.id) }; }
  /** An older save knows of no relics: those near the factory count as found. */
  load(o) {
    if (o) { for (const id of o.found) this.find(id, true); for (const id of o.taken) { const r = this.get(id); if (r) r.taken = true; } } else for (const e of this.game.ents) if (e && this.hidden) this.look(e.x, e.y, e.size, true);
  }
}
