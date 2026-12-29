// A small note about whatever a resting mouse points at: a building and what it is doing, a queued building, or ground.
import { BUILDINGS, RECIPES, ITEMS, ORES, TERRAIN, I } from '../data.js';
import { h, fill, gameIcon, keyIcon, setHidden, lower, fmt } from './dom.js';
import { explain } from './diagnose.js';
import { productOf, nameOf } from './ratios.js';
import { relicAt } from './relics.js';

const DELAY = 0.4; // seconds the pointer has to rest
const REFRESH = 0.25;

export class Tooltip {
  constructor(ui) {
    this.ui = ui;
    this.el = h('div.tip', { hidden: true });
    ui.root.append(this.el);
    this.key = '';
    this.rest = 0;
  }

  /** What is under the pointer: { key, draw } or null. */
  target() {
    const { ui } = this;
    const { mouse, mode } = ui.input;
    if (ui.touch || mode || !mouse.over || ui.tools.active || ui.windows.open || ui.dialogs.open) return null;
    const g = ui.game;
    const p = ui.camera.toWorld(mouse.x, mouse.y);
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= g.W || y >= g.H) return null;
    const at = y * g.W + x;
    const e = g.ents[g.grid[at]];
    if (e) return e.id === ui.inspector.id ? null : { key: 'e' + e.id, draw: () => this.building(e) };
    const q = g.ghosts.size ? this.ghostAt(x, y) : null;
    if (q) return { key: `q${q.x},${q.y}`, draw: () => this.queued(q) };
    if (ui.cam.zoom < 10) return null;
    const relic = relicAt(g, p.x, p.y);
    if (relic && relic.id !== ui.relics.id)
      return { key: `r${relic.id}${relic.found}`, draw: () => this.relic(relic) };
    if (g.ore[at]) return { key: 'o' + g.ore[at], draw: () => this.ground(ORES[g.ore[at]]) };
    if (g.terrain[at] === TERRAIN.WATER)
      return { key: 'w', draw: () => [h('strong', 'Lake'), h('p', 'Brine pumps go on the shore.')] };
    if (g.terrain[at] === TERRAIN.ROCK)
      return { key: 'r', draw: () => [h('strong', 'Rock'), h('p', 'Nothing can be built here.')] };
    return null;
  }
  ghostAt(x, y) {
    for (const q of this.ui.game.ghosts.values()) {
      const s = BUILDINGS[q.type].size;
      if (x >= q.x && y >= q.y && x < q.x + s && y < q.y + s) return q;
    }
    return null;
  }

  building(e) {
    const { ui } = this;
    const d = BUILDINGS[e.type];
    if (d.kind === 'core') return [h('strong', 'Core'), h('p', 'Click to see what it holds.')];
    const [what, , bad] = explain(ui.game, e);
    const r = RECIPES[e.recipe];
    const makes = r && productOf(r);
    const name = r?.mission?.name || (makes && nameOf(makes)) || (e.filter && ITEMS[e.filter].name);
    const icon = makes ? keyIcon(ui, makes, 22) : e.filter ? gameIcon(ui, 'item', e.filter, 22) : null;
    const quiet = ['belt', 'pylon', 'pipe'].includes(d.kind) && !bad;
    return [
      h('strong', d.name),
      name ? h('div.cost', icon, name) : null,
      quiet ? null : h(bad ? 'p.bad' : 'p', what),
      e.boost ? h('p.good', `Boosted, ${Math.round(e.boost * 100)}% faster`) : null,
    ];
  }
  queued(q) {
    const { ui } = this;
    const d = BUILDINGS[q.type];
    const short = Object.keys(d.cost).filter((k) => ui.game.stock[I[k]] < d.cost[k]);
    const line = (k) =>
      h('span.cost.short', keyIcon(ui, k, 18), `${fmt(ui.game.stock[I[k]])} of ${d.cost[k]}`);
    return [
      h('strong', `${d.name}, queued`),
      short.length ? h('p', 'Waiting for') : h('p', 'Next in line'),
      short.length ? h('div.costs', short.map(line)) : null,
    ];
  }
  relic(r) {
    if (!r.found) return [h('strong', 'Something in the sand'), h('p', 'Click for a closer look.')];
    const { name } = this.ui.game.relicInfo(r.id);
    return [
      h('strong', name),
      h('p', r.taken ? 'Opened. Click to read its note again.' : 'Click to open it.'),
    ];
  }
  ground(o) {
    if (o.fluid) return [h('strong', 'Oil seep'), h('p', 'Oil wells go here.')];
    return [
      h('div.cost', keyIcon(this.ui, o.item, 22), h('strong', ITEMS[I[o.item]].name)),
      h('p', `Drills dig ${lower(ITEMS[I[o.item]].name)} here.`),
    ];
  }

  update(dt) {
    const t = this.target();
    const key = t?.key || '';
    if (key !== this.key) {
      this.key = key;
      // Moving straight from one building to the next keeps the note up.
      this.rest = this.el.hidden || !key ? 0 : DELAY;
      this.stale = 0;
      if (!key) setHidden(this.el, true);
    }
    if (!t) return;
    this.rest += dt;
    if (this.rest < DELAY) return;
    this.stale -= dt;
    if (this.stale <= 0) {
      this.stale = REFRESH;
      fill(this.el, t.draw());
      setHidden(this.el, false);
      this.size = { w: this.el.offsetWidth * this.ui.scale, h: this.el.offsetHeight * this.ui.scale };
    }
    this.ui.putBeside(this.el, this.ui.input.mouse, this.size);
  }
}
