// Points the way through the goals: a ring round the next button, and a marker on the map for the next place.
// When that place is off screen the marker waits at the edge as an arrow. All of it can be switched off.
import { GOALS, ORES, RECIPES, BUILDINGS, B, T, I, ITEMS } from '../data.js';
import { outPort, DX, DY } from '../geom.js';
import { h, svg, setText, setClass, setHidden, setVar } from './dom.js';
import { settings } from './settings.js';
import { missingChain } from './techs.js';

const THINK_EVERY = 0.5; // seconds
const EDGE = 40; // px an off-screen arrow keeps from the edge
const BUTTONS = 64; // px that the round buttons and their gap take up
const NO_POWER = 3;
const NO_RECIPE = 4;
const NO_FUEL = 6;
const LABEL_REACH = 5; // tiles: closer than this with a tool in hand, the marker's words would only be in the way
/** Goals after this one get no pointers. */
export const LAST_GUIDED = 17;
/** What to dig for each smelted product a goal asks for. */
const ORE_OF = {
  iron_plate: 'iron_ore',
  copper_plate: 'copper_ore',
  brick: 'stone',
  titanium_plate: 'titanium_ore',
};
const PLACE_OF = { drill1: 'iron_ore', burner: 'coal', plastic: 'crude' };
const labelOf = (key) => (key === 'crude' ? 'Oil seep' : ITEMS[I[key]].name);

/** The nearest place to the Core where a small drill sits fully on `key`, an item or fluid key. */
export function nearestOre(game, key) {
  const want = ORES.findIndex((o) => o && (o.item === key || o.fluid === key));
  const { ore, grid, W } = game;
  const cx = game.core.x + 2;
  const cy = game.core.y + 2;
  const good = (i) => ore[i] === want && !grid[i];
  let best = null;
  let near = Infinity;
  for (let i = 0; i < ore.length - W - 1; i++) {
    if (!good(i) || !good(i + 1) || !good(i + W) || !good(i + W + 1)) continue;
    const x = i % W;
    const y = (i / W) | 0;
    const d = (x - cx) ** 2 + (y - cy) ** 2;
    if (d >= near) continue;
    near = d;
    best = { x: x + 1, y: y + 1, tile: i };
  }
  return best;
}

/** The way a building at (x, y) has to face for its output to head for the Core. */
export function towardsCore(game, x, y, size) {
  const c = game.core;
  const dx = c.x + c.size / 2 - (x + size / 2);
  const dy = c.y + c.size / 2 - (y + size / 2);
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3;
}

/** Where a building of this type goes to take in what comes out at `port`, lined up with `from` if it can be. Or null. */
export function siteAt(game, type, port, from) {
  const { size } = BUILDINGS[type];
  const across = DX[port.dir] ? 'y' : 'x';
  const near = {
    x: DX[port.dir] < 0 ? port.x - size + 1 : port.x,
    y: DY[port.dir] < 0 ? port.y - size + 1 : port.y,
  };
  const spots = Array.from({ length: size }, (_, i) => ({ ...near, [across]: port[across] - i }));
  spots.sort((a, b) => Math.abs(a[across] - from[across]) - Math.abs(b[across] - from[across]));
  for (const p of spots) {
    let rot = towardsCore(game, p.x, p.y, size);
    if (rot === (port.dir + 2) % 4) rot = port.dir; // not back into where it came from
    const can = game.canPlace(type, p.x, p.y, rot);
    if (can.ok || can.reason === 'cost') return { type, x: p.x, y: p.y, rot };
  }
  return null;
}

export class Guide {
  constructor(ui) {
    this.ui = ui;
    this.label = h('span');
    this.tile = h('i.marker-tile');
    this.arrow = h('i.marker-arrow', svg('arrow', 24));
    this.el = h(
      'button.marker',
      { hidden: true, tabIndex: -1, 'aria-label': 'Go to the next place', onclick: () => this.go() },
      this.tile,
      h('i.marker-ring'),
      this.arrow,
      this.label,
    );
    ui.root.prepend(this.el);
    this.reset();
  }

  reset() {
    this.patches = new Map();
    this.spot = null;
    this.advice = '';
    this.ringed?.classList.remove('next');
    this.ringed = null;
    this.wait = 0;
  }

  /** Nearest free patch, remembered until something is built on it. */
  patch(key) {
    const was = this.patches.get(key);
    if (was && !this.ui.game.grid[was.tile]) return was;
    const found = nearestOre(this.ui.game, key);
    if (!found) return null;
    const spot = { ...found, label: labelOf(key) };
    if (!ORES.some((o) => o?.fluid === key)) {
      const x = found.x - 1;
      const y = found.y - 1;
      spot.site = { type: B.drill1, x, y, rot: towardsCore(this.ui.game, x, y, 2) };
    }
    this.patches.set(key, spot);
    return spot;
  }
  /** Where "Show me where" leads for the current goal, or null. */
  placeForGoal() {
    if (this.spot) return this.spot;
    const { game } = this.ui;
    const g = GOALS[game.goal];
    if (g?.type === 'deliver' && game.delivered[I[g.what]] > 0) return null; // it is on its way: nothing left to find
    const key = g && (PLACE_OF[g.what] || ORE_OF[g.what]);
    return key ? this.patch(key) : null;
  }

  // ---------------------------------------------------------------- what comes next

  button(key) {
    const menu = BUILDINGS[B[key]].menu;
    return this.ui.dock.menu === menu ? `[data-build="${key}"]` : `[data-menu="${menu}"]`;
  }
  /**
   * Just in front of a building that works on `key`: where its output needs to go. With `next`, a building type, the spot
   * also says exactly where one of those fits. Null if nothing is waiting for that.
   */
  outputOf(key, label, next) {
    const { game } = this.ui;
    for (const e of this.makersOf(key)) {
      const p = outPort(e.x, e.y, e.size, e.rot);
      if (p.x < 0 || p.y < 0 || p.x >= game.W || p.y >= game.H || game.grid[p.y * game.W + p.x]) continue;
      const site = next === undefined ? null : siteAt(game, next, p, e);
      if (next !== undefined && !site) continue;
      return { x: p.x + 0.5, y: p.y + 0.5, dir: p.dir, label, site };
    }
    return null;
  }
  /** Buildings that work on `key`, an ore or a recipe. Only used early on, when there are few to look through. */
  makersOf(key) {
    const { game, census } = this.ui;
    if (!census.work.has(key)) return [];
    return game.ents.filter((e) => {
      if (!e) return false;
      if (e.recipe >= 0) return RECIPES[e.recipe].key === key;
      return BUILDINGS[e.type].kind === 'drill' && census.tiles.get(e)?.key === key;
    });
  }
  /** The first building with this status, or undefined. */
  troubled(status) {
    const { game, census } = this.ui;
    return census.problems.map((id) => game.ents[id]).find((e) => e?.status === status);
  }

  /** -> { sel, spot }: the control to ring and the place to mark. */
  think() {
    const { game, census } = this.ui;
    const g = GOALS[game.goal];
    if (!g || game.goal > LAST_GUIDED) return {};
    if (g.type === 'research') return { sel: this.nextTech(g.what) };
    if (g.type === 'build') {
      if (!game.unlocked.has(B[g.what])) return {};
      if (g.what === 'burner') return this.firstPower();
      const spot =
        g.what === 'smelter1'
          ? this.outputOf('iron_ore', 'Smelter goes here', B.smelter1)
          : this.placeForGoal();
      return { sel: this.button(g.what), spot };
    }
    if (g.type === 'deliver' && ORE_OF[g.what]) {
      const ore = ORE_OF[g.what];
      if (!census.work.has(ore)) return { sel: this.button('drill1'), spot: this.patch(ore) };
      if (!census.work.has(g.what))
        return {
          sel: this.button('smelter1'),
          spot: this.outputOf(ore, 'Smelter goes here', B.smelter1),
          advice: 'Point the drill at a smelter. It works out what to make from what arrives.',
        };
      if (game.delivered[I[g.what]] > 0) return {};
      const spot = this.outputOf(g.what, 'Belt from here to the Core');
      return spot ? { sel: this.button('belt1'), spot } : {};
    }
    if (g.what === 'kit_basic' && g.type === 'deliver') return this.firstKits();
    if (g.what === 'plastic' && !census.counts[B.well]) return { spot: this.placeForGoal() };
    return {};
  }

  /** Coal straight from a drill into the generator is the simplest power there is. */
  firstPower() {
    if (!this.ui.census.work.has('coal'))
      return {
        sel: this.button('drill1'),
        spot: this.patch('coal'),
        advice: 'It burns coal. Start with a drill on the black patch: it can feed the generator directly.',
      };
    return {
      sel: this.button('burner'),
      spot: this.outputOf('coal', 'Generator goes here', B.burner),
      advice: 'Put the generator where the drill points, or bring the coal to it by belt.',
    };
  }
  /** The step up from plates to machines that make parts, one thing at a time. */
  firstKits() {
    const { census } = this.ui;
    const at = (e, label) => ({ x: e.x + e.size / 2, y: e.y + e.size / 2, label });
    if (!census.counts[B.assembler1])
      return {
        sel: this.button('assembler1'),
        advice:
          'Two assemblers do it: one makes gears and points at the next, which makes kits from gears and copper plates. Under Tools, Blueprints has a whole line ready to place.',
      };
    const blank = this.troubled(NO_RECIPE);
    if (blank)
      return {
        spot: at(blank, 'Pick a recipe'),
        advice: 'Open the assembler and choose what it makes. One makes gears, the next one kits.',
      };
    if (!census.counts[B.burner]) return { sel: this.button('burner'), spot: this.patch('coal') };
    const dark = this.troubled(NO_POWER);
    if (dark)
      return {
        sel: this.button('pylon'),
        spot: at(dark, 'Needs power'),
        advice: 'Drag a line of pylons from the generator to the assemblers. They link up by themselves.',
      };
    const cold = this.troubled(NO_FUEL);
    if (cold)
      return {
        spot: at(cold, 'Needs coal'),
        advice: 'Put a drill on coal and point it at the generator, or bring the coal by belt.',
      };
    return {};
  }

  nextTech(key) {
    const { game, windows } = this.ui;
    if (game.research.queue.length) return null;
    const next = [...missingChain(game, T[key])].find((id) => game.techState(id) === 'available');
    if (next === undefined) return null;
    return windows.open?.name === 'research' ? `[data-tech-id="${next}"]` : '[data-open="research"]';
  }

  // ---------------------------------------------------------------- showing it

  update(dt) {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = THINK_EVERY;
      this.spot = null;
      const { sel = null, spot = null, advice = '' } = settings.guide ? this.think() : {};
      this.spot = spot;
      this.advice = advice;
      this.ring(this.ui.tools.active ? null : sel);
      if (spot && this.label._text !== spot.label) {
        setText(this.label, spot.label);
        this.labelWidth = 0;
      }
    }
    this.draw();
  }
  ring(sel) {
    const el = sel && this.ui.root.querySelector(sel);
    if (el === this.ringed) return;
    this.ringed?.classList.remove('next');
    el?.classList.add('next');
    this.ringed = el;
  }

  draw() {
    const { ui, spot } = this;
    const show = !!spot && !ui.windows.open && !ui.dialogs.open && !ui.tools.start?.moved;
    setHidden(this.el, !show);
    if (!show) return;
    const p = ui.camera.toScreen(spot.x, spot.y);
    const f = ui.freeArea();
    // The round buttons stand along the sides on a small screen.
    const left = f.x + EDGE + (ui.compact && !f.x ? BUTTONS : 0);
    const right = f.x + f.w - EDGE - (ui.touch ? BUTTONS : 0);
    const x = Math.max(left, Math.min(right, p.x));
    const y = Math.max(f.y + EDGE, Math.min(f.y + f.h - EDGE, p.y));
    const away = p.x < f.x || p.x > f.x + f.w || p.y < f.y || p.y > f.y + f.h; // under a round button is still in sight
    setClass(this.el, 'away', away);
    if (away) setHidden(this.label, false);
    ui.moveTo(this.el, away ? x : p.x, away ? y : p.y);
    const { site } = spot;
    setHidden(this.tile, away || !site);
    setClass(this.el, 'framed', !!site);
    if (site && !away) this.outline(site, p);
    if (!away) this.placeLabel(spot, p);
    else this.label.style.transform = '';
    if (away) {
      this.arrow.style.transform = `rotate(${Math.atan2(p.y - y, p.x - x).toFixed(2)}rad)`;
      setClass(this.el, 'flip', x > ui.width / 2);
    }
  }
  /** The footprint of the building that goes here. The marker's own place on screen is `p`. */
  outline(site, p) {
    const { ui } = this;
    const at = ui.camera.toScreen(site.x, site.y);
    const size = (BUILDINGS[site.type].size * ui.cam.zoom) / ui.scale;
    this.tile.style.transform = `translate(${(at.x - p.x) / ui.scale}px,${(at.y - p.y) / ui.scale}px)`;
    setVar(this.tile, '--size', `${size.toFixed(1)}px`);
  }
  /** Beside the way a building faces instead of on top of it, and never off the side of the screen. */
  placeLabel(spot, p) {
    const { ui } = this;
    const { at, active, start } = ui.tools;
    const busy = active && (start || (at && Math.hypot(at.x - spot.x, at.y - spot.y) < LABEL_REACH));
    setHidden(this.label, !!busy);
    if (busy) return;
    this.labelWidth ||= this.label.offsetWidth;
    const w = this.labelWidth;
    const want = spot.dir === 0 ? -20 : spot.dir === 2 ? 20 - w : -w / 2;
    const left = p.x / ui.scale;
    const x = Math.max(8 - left, Math.min(ui.innerWidth - w - 8 - left, want));
    this.label.style.transform = `translateX(${x.toFixed(1)}px)`;
  }
  go() {
    if (!this.spot) return;
    const { tools, touch } = this.ui;
    if (touch && tools.def && !tools.start) tools.at = { x: this.spot.x, y: this.spot.y }; // the ghost comes along
    this.ui.camera.flyTo(this.spot.x, this.spot.y, Math.max(20, Math.min(32, this.ui.cam.zoom)));
  }
}
