// Milestones: things worth having done once, in any normal game. What counts is read from the game; the date each one was
// reached is kept in this browser, so the page fills up over several factories.
import { BUILDINGS, ITEMS, TECHS, B, I } from '../data.js';
import { relicsTaken } from './relics.js';

const KEY = 'regolith.milestones';
const CHECK_EVERY = 2; // seconds
const QUIET = 3; // more than this many at once, as when an old save is opened, are told as one

const sumOf = (kinds) => {
  const ids = BUILDINGS.filter((b) => kinds.includes(b.kind)).map((b) => b.id);
  return (ui) => ids.reduce((n, id) => n + ui.census.counts[id], 0);
};
const belts = sumOf(['belt']);
const machines = sumOf(['machine']);
const airfields = (ui) => ui.game.ents.filter((e) => e && e.link && BUILDINGS[e.type].flies).length;
const got = (key) => (ui) => ui.game.delivered[I[key]];
const kits = ITEMS.filter((it) => it?.key.startsWith('kit_')).map((it) => it.id);
const ONCE = TECHS.filter((t) => !t.repeat);

/** pic: [kind, key] of a game icon. count(ui) -> how far along; need: how much it takes. unit: 'kW' shows it as power. */
export const MILESTONES = [
  {
    key: 'plate',
    name: 'First plate',
    desc: 'Get an iron plate into the Core.',
    pic: ['item', 'iron_plate'],
    need: 1,
    count: got('iron_plate'),
  },
  {
    key: 'lights',
    name: 'Lights on',
    desc: 'Generate some power.',
    pic: ['building', 'burner'],
    need: 1,
    count: (ui) => ui.game.power.made,
  },
  {
    key: 'kits',
    name: 'A thousand kits',
    desc: 'Deliver 1,000 research kits of any kind.',
    pic: ['item', 'kit_basic'],
    need: 1000,
    count: (ui) => kits.reduce((n, id) => n + ui.game.delivered[id], 0),
  },
  {
    key: 'belts',
    name: 'The long haul',
    desc: 'Have 1,000 tiles of belt at once.',
    pic: ['building', 'belt1'],
    need: 1000,
    count: belts,
  },
  {
    key: 'machines',
    name: 'Shift work',
    desc: 'Have 100 machines at once.',
    pic: ['building', 'assembler1'],
    need: 100,
    count: machines,
  },
  {
    key: 'orders',
    name: 'Customer service',
    desc: 'Fill 20 orders in one game.',
    pic: ['item', 'motor'],
    need: 20,
    count: (ui) => ui.game.ordersDone || 0,
  },
  {
    key: 'plastic',
    name: 'Out of the ground',
    desc: 'Turn oil into 500 plastic.',
    pic: ['item', 'plastic'],
    need: 500,
    count: got('plastic'),
  },
  {
    key: 'megawatt',
    name: 'Ten megawatts',
    desc: 'Use 10 MW at once.',
    pic: ['building', 'turbine'],
    need: 10000,
    unit: 'kW',
    count: (ui) => ui.game.power.made,
  },
  {
    key: 'storm',
    name: 'Weathered it',
    desc: 'Get through a dust storm on solar and batteries without slowing down.',
    pic: ['building', 'solar'],
    need: 1,
    count: (ui) => (ui.milestones.weathered ? 1 : 0),
  },
  {
    key: 'relics',
    name: 'Finders keepers',
    desc: 'Open 5 wrecks.',
    pic: ['relic', 'pod'],
    need: 5,
    count: (ui) => relicsTaken(ui.game),
  },
  {
    key: 'air',
    name: 'Air mail',
    desc: 'Give an aircraft a route between two airfields.',
    pic: ['building', 'airfield'],
    need: 1,
    count: airfields,
  },
  {
    key: 'titanium',
    name: 'Light metal',
    desc: 'Deliver 5,000 titanium plates.',
    pic: ['item', 'titanium_plate'],
    need: 5000,
    count: got('titanium_plate'),
  },
  {
    key: 'rocket',
    name: 'Lift-off',
    desc: 'Launch a rocket.',
    pic: ['item', 'rocket_part'],
    need: 1,
    count: (ui) => ui.game.launches,
  },
  {
    key: 'pockets',
    name: 'Deep pockets',
    desc: 'Keep 20,000 of one item in the Core.',
    pic: ['building', 'core'],
    need: 20000,
    count: (ui) => Math.max(...ui.game.stock),
  },
  {
    key: 'story',
    name: 'The whole story',
    desc: 'Open every wreck on one map.',
    pic: ['relic', 'sign'],
    need: 18,
    count: (ui) => relicsTaken(ui.game),
  },
  {
    key: 'techs',
    name: 'Nothing left to learn',
    desc: 'Research everything that has an end.',
    pic: ['item', 'orbital_data'],
    need: ONCE.length,
    count: (ui) => ONCE.filter((t) => ui.game.techLevel[t.id]).length,
  },
  {
    key: 'harvest',
    name: 'Green planet',
    desc: 'Grow 1,000 crops for the Core.',
    pic: ['item', 'crops'],
    need: 1000,
    count: got('crops'),
  },
  {
    key: 'wind',
    name: 'Second wind',
    desc: 'Have 20 wind turbines at once.',
    pic: ['building', 'wind'],
    need: 20,
    count: (ui) => ui.census.counts[B.wind],
  },
  {
    key: 'atomic',
    name: 'Hot rocks',
    desc: 'Run a nuclear plant.',
    pic: ['building', 'nuclear'],
    need: 1,
    count: (ui) => (ui.game.ents.some((e) => e && e.type === B.nuclear && e.active > 0) ? 1 : 0),
  },
  {
    key: 'settlers',
    name: 'Neighbours',
    desc: 'Deliver 1,000 settler kits.',
    pic: ['item', 'kit_settler'],
    need: 1000,
    count: got('kit_settler'),
  },
  {
    key: 'colony',
    name: 'Room for a thousand',
    desc: 'Launch the colony ship.',
    pic: ['building', 'silo'],
    need: 1,
    count: (ui) => (ui.game.missions?.has('mission_colony') ? 1 : 0),
  },
  {
    key: 'starship',
    name: 'Onwards',
    desc: 'Launch the starship.',
    pic: ['item', 'control_unit'],
    need: 1,
    count: (ui) => (ui.game.missions?.has('mission_ark') ? 1 : 0),
  },
];

export class Milestones {
  constructor(ui) {
    this.ui = ui;
    /** key -> { at: ms since 1970, ticks: how far into its game } */
    this.earned = {};
    try {
      Object.assign(this.earned, JSON.parse(localStorage.getItem(KEY) || '{}'));
    } catch {
      /* kept for this visit only */
    }
    this.reset();
  }
  reset() {
    this.wait = 3; // give the census time for a first look round
    this.first = true;
    this.weathered = false;
    this.storm = null;
  }

  update(dt) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = CHECK_EVERY;
    this.watchStorm();
    this.check();
  }
  check() {
    const { ui } = this;
    if (ui.sandbox) return;
    const fresh = MILESTONES.filter((m) => !this.earned[m.key] && m.count(ui) >= m.need);
    const opening = this.first;
    this.first = false;
    if (!fresh.length) return;
    for (const m of fresh) this.earned[m.key] = { at: Date.now(), ticks: ui.game.tickCount };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.earned));
    } catch {
      /* fine */
    }
    const look = { text: 'See all', run: () => ui.windows.show('milestones') };
    if (opening && fresh.length > 1) {
      ui.toasts.show(`${fresh.length} milestones already behind you`, { icon: 'medal', action: look });
      return;
    }
    if (fresh.length > QUIET) {
      ui.toasts.show(`${fresh.length} milestones reached`, { icon: 'medal', action: look });
      return;
    }
    for (const m of fresh)
      ui.toasts.show(`Milestone: ${m.name}`, { icon: 'medal', key: `milestone ${m.key}`, action: look });
    ui.sound('order');
  }

  /** Follows one storm from start to end: solar in use, batteries on the network, and nothing slowed down. */
  watchStorm() {
    const { game, census } = this.ui;
    const w = game.weather;
    if (!w) return;
    const p = game.power;
    if (w.phase === 'storm') {
      this.storm ||= { ok: census.counts[B.solar] > 0 && p.storage > 0 };
      if (p.wanted > p.made * 1.01 + 1 || !(p.sun > 0)) this.storm.ok = false;
    } else if (this.storm) {
      if (w.phase === 'clear' && this.storm.ok) this.weathered = true;
      this.storm = null;
    }
  }
}
