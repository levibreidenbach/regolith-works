// Points the way through the goals: a ring round the next button, and a marker on the map for the next place.
// When that place is off screen the marker waits at the edge as an arrow. All of it can be switched off.
import { GOALS, ORES, BUILDINGS, B, T, I, ITEMS } from '../data.js';
import { outPort } from '../geom.js';
import { h, svg, setText, setClass, setHidden } from './dom.js';
import { settings } from './settings.js';
import { missingChain } from './techs.js';

const THINK_EVERY = 0.5; // seconds
const EDGE = 40; // px an off-screen arrow keeps from the edge
const NO_RECIPE = 4;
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

export class Guide {
  constructor(ui) {
    this.ui = ui;
    this.label = h('span');
    this.arrow = h('i.marker-arrow', svg('arrow', 24));
    this.el = h(
      'button.marker',
      { hidden: true, tabIndex: -1, 'aria-label': 'Go to the next place', onclick: () => this.go() },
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
    this.patches.set(key, spot);
    return spot;
  }
  /** Where "Show me where" leads for the current goal, or null. */
  placeForGoal() {
    const g = GOALS[this.ui.game.goal];
    const key = g && (PLACE_OF[g.what] || ORE_OF[g.what]);
    return key ? this.patch(key) : null;
  }

  // ---------------------------------------------------------------- what comes next

  button(key) {
    const menu = BUILDINGS[B[key]].menu;
    return this.ui.dock.menu === menu ? `[data-build="${key}"]` : `[data-menu="${menu}"]`;
  }
  /** Just in front of a building that works on `key`: where its output needs to go. Null if something is there already. */
  outputOf(key, label) {
    const { game, census } = this.ui;
    const e = game.ents[census.work.get(key)?.anyId || 0];
    if (!e) return null;
    const p = outPort(e.x, e.y, e.size, e.rot);
    if (game.grid[p.y * game.W + p.x]) return null;
    return { x: p.x + 0.5, y: p.y + 0.5, label };
  }

  /** -> { sel, spot }: the control to ring and the place to mark. */
  think() {
    const { game, census } = this.ui;
    const g = GOALS[game.goal];
    if (!g || game.goal > LAST_GUIDED) return {};
    if (g.type === 'research') return { sel: this.nextTech(g.what) };
    if (g.type === 'build') {
      if (!game.unlocked.has(B[g.what])) return {};
      const spot =
        g.what === 'smelter1' ? this.outputOf('iron_ore', 'Smelter goes here') : this.placeForGoal();
      return { sel: this.button(g.what), spot };
    }
    if (g.type === 'deliver' && ORE_OF[g.what]) {
      const ore = ORE_OF[g.what];
      if (!census.work.has(ore)) return { sel: this.button('drill1'), spot: this.patch(ore) };
      if (!census.work.has(g.what))
        return { sel: this.button('smelter1'), spot: this.outputOf(ore, 'Smelter goes here') };
      if (game.delivered[I[g.what]] > 0) return {};
      const spot = this.outputOf(g.what, 'Belt from here to the Core');
      return spot ? { sel: this.button('belt1'), spot } : {};
    }
    if (g.what === 'kit_basic' && g.type === 'deliver' && !census.work.has('kit_basic')) {
      const blank = game.ents[census.problems.find((id) => game.ents[id]?.status === NO_RECIPE)];
      if (blank)
        return {
          spot: { x: blank.x + blank.size / 2, y: blank.y + blank.size / 2, label: 'Tap to pick a recipe' },
        };
      return { sel: this.button('assembler1') };
    }
    if (g.what === 'plastic' && !census.counts[B.well]) return { spot: this.placeForGoal() };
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
      const { sel = null, spot = null } = settings.guide ? this.think() : {};
      this.spot = spot;
      this.ring(this.ui.tools.active ? null : sel);
      if (spot) setText(this.label, spot.label);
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
    const show = !!spot && !ui.windows.open && !ui.dialogs.open;
    setHidden(this.el, !show);
    if (!show) return;
    const p = ui.camera.toScreen(spot.x, spot.y);
    const f = ui.freeArea();
    const x = Math.max(f.x + EDGE, Math.min(f.x + f.w - EDGE, p.x));
    const y = Math.max(f.y + EDGE, Math.min(f.y + f.h - EDGE, p.y));
    const away = Math.abs(x - p.x) > EDGE || Math.abs(y - p.y) > EDGE;
    setClass(this.el, 'away', away);
    ui.moveTo(this.el, away ? x : p.x, away ? y : p.y);
    if (away) {
      this.arrow.style.transform = `rotate(${Math.atan2(p.y - y, p.x - x).toFixed(2)}rad)`;
      setClass(this.el, 'flip', x > ui.width / 2);
    }
  }
  go() {
    if (this.spot)
      this.ui.camera.flyTo(this.spot.x, this.spot.y, Math.max(20, Math.min(32, this.ui.cam.zoom)));
  }
}
