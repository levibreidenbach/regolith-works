// Item labels on a built-in blueprint: which belt wants what, and where the product comes out.
// They follow the copy in hand, and stay on one that has been placed until items arrive.
import { ITEMS, I } from '../data.js';
import { h, gameIcon } from './dom.js';
import { entityAt } from './plan.js';

const KEEP = 240; // seconds a placed copy keeps its labels if nothing ever arrives
const MAX_COPIES = 3;
const MIN_ZOOM = 9; // px a tile: below this the labels would run into each other
const CHECK_EVERY = 0.5;

export class Ports {
  constructor(ui) {
    this.ui = ui;
    this.el = h('div.ports', { 'aria-hidden': 'true' });
    ui.root.prepend(this.el);
    this.reset();
  }
  reset() {
    for (const set of this.placed || []) this.drop(set);
    if (this.held) this.drop(this.held);
    this.placed = [];
    this.held = null;
    this.clock = 0;
  }

  make(bp, x, y) {
    const labels = bp.ports.map((p) => {
      const words = `${ITEMS[I[p.item]].name} ${p.out ? 'out' : 'in'}`;
      const el = h('span.port' + (p.out ? '.out' : ''), gameIcon(this.ui, 'item', I[p.item], 20), words);
      this.el.append(el);
      return { p, el };
    });
    return { bp, x, y, labels, left: KEEP };
  }
  drop(set) {
    for (const l of set.labels) l.el.remove();
  }
  /** Called when a copy has been put down at `a`. */
  keep(bp, a) {
    this.placed.push(this.make(bp, a.x, a.y));
    if (this.placed.length > MAX_COPIES) this.drop(this.placed.shift());
  }

  update(dt) {
    const { active, at } = this.ui.tools;
    const bp = active?.kind === 'paste' && active.bp.ports && at ? active.bp : null;
    if (this.held && this.held.bp !== bp) {
      this.drop(this.held);
      this.held = null;
    }
    if (bp) {
      this.held ||= this.make(bp, 0, 0);
      Object.assign(this.held, this.ui.tools.anchor());
      this.place(this.held);
    }
    if (!this.placed.length) return;
    this.clock += dt;
    if (this.clock > CHECK_EVERY) {
      this.placed = this.placed.filter((set) => this.stillWanted(set, this.clock));
      this.clock = 0;
    }
    for (const set of this.placed) this.place(set);
  }
  /** Takes away labels whose belt has items on it, or is gone. */
  stillWanted(set, dt) {
    const { game } = this.ui;
    set.left -= dt;
    set.labels = set.labels.filter(({ p, el }) => {
      const x = set.x + p.x;
      const y = set.y + p.y;
      const e = entityAt(game, x, y);
      const waiting = set.left > 0 && (e ? !game.beltN[e.id] : game.ghosts.has(y * game.W + x));
      if (!waiting) el.remove();
      return waiting;
    });
    return set.labels.length > 0;
  }
  place(set) {
    const { ui } = this;
    const hide = ui.cam.zoom < MIN_ZOOM || !!ui.windows.open;
    for (const { p, el } of set.labels) {
      el.hidden = hide;
      if (hide) continue;
      const at = ui.camera.toScreen(set.x + p.x + 0.5, set.y + p.y + 0.5);
      ui.moveTo(el, at.x, at.y);
    }
  }
}
