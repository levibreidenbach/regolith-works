// Wrecks of earlier expeditions: finding one by looking at it, the panel it opens, and marks on the maps.
import { ITEMS, I } from '../data.js';
import { RELIC_COLOR } from '../render/relic-art.js';
import { h, svg, fill, keyIcon, setHidden, fmt, bonusText, plural, lower } from './dom.js';

const REACH = 2.4; // tiles from the middle of a wreck that still count as touching it
const ICON = 72;

const found = (game) => (game.relics || []).filter((r) => r.found);
export const relicsTaken = (game) => (game.relics || []).filter((r) => r.taken).length;

/** The wreck at a point of the world, or null. */
export function relicAt(game, x, y) {
  for (const r of game.relics || [])
    if (Math.abs(x - r.x - 0.5) <= REACH && Math.abs(y - r.y - 0.5) <= REACH) return r;
  return null;
}

/** One picture of a wreck, as a node of its own. */
export function relicPicture(ui, relic, px = ICON) {
  const c = h('canvas.relic-pic', { width: px * 2, height: px * 2, 'aria-hidden': 'true' });
  c.style.width = c.style.height = `${px}px`;
  try {
    const kind = relic.taken ? `${relic.kind}:taken` : relic.kind;
    c.getContext('2d').drawImage(ui.renderer.icon('relic', kind, px * 2), 0, 0, px * 2, px * 2);
  } catch {
    /* a missing picture must not break the panel */
  }
  return c;
}
/** What a wreck gave: its items, and a bonus for some. */
export function relicGains(ui, info) {
  const chip = ([k, n]) =>
    h(
      'span.cost',
      { title: ITEMS[I[k]].name },
      keyIcon(ui, k, 22),
      `${fmt(n)}`,
      h('small', ITEMS[I[k]].name),
    );
  return [
    h('div.costs', Object.entries(info.reward).map(chip)),
    info.stat ? h('p.good', `${bonusText(info.stat, info.amount)} for good`) : null,
  ];
}

export class RelicPanel {
  constructor(ui) {
    this.ui = ui;
    this.id = -1;
    this.el = h('aside.inspector.relic', { hidden: true, 'aria-label': 'Wreck' });
    ui.root.append(this.el);
  }
  get open() {
    return this.id >= 0;
  }
  relic(id) {
    return this.ui.game.relics?.find((r) => r.id === id);
  }

  show(id) {
    const r = this.relic(id);
    if (!r) return;
    this.ui.inspector.close();
    this.ui.game.findRelic?.(id);
    this.id = id;
    this.build(r);
    setHidden(this.el, false);
    this.ui.onWindow();
    this.ui.sound('open');
    if (!this.ui.camera.glide) this.ui.camera.bringIn(r.x + 0.5, r.y + 0.5, 90);
  }
  close() {
    if (!this.open) return false;
    this.id = -1;
    setHidden(this.el, true);
    this.ui.onWindow();
    return true;
  }
  /** Flies to a wreck and opens its panel. */
  visit(id) {
    const r = this.relic(id);
    if (!r) return;
    const { ui } = this;
    ui.tools.select(null);
    ui.windows.closeAll();
    this.show(id);
    ui.camera.flyTo(r.x + 0.5, r.y + 0.5, Math.max(28, ui.cam.zoom), 0.7);
  }

  build(r) {
    const { ui } = this;
    const { game } = ui;
    const info = game.relicInfo?.(r.id);
    if (!info) return;
    const close = h('button.round', { 'aria-label': 'Close', onclick: () => this.close() }, svg('close'));
    const all = game.relics.length;
    const salvage = () => {
      if (!game.salvage(r.id)) return;
      ui.sound('goal');
      this.build(r);
      ui.milestones?.check();
    };
    const body = r.taken
      ? [
          h('p.relic-note', info.note),
          h('h3', 'What was in it'),
          ...relicGains(ui, info),
          h('p.dim', `${relicsTaken(game)} of ${all} wrecks opened.`),
        ]
      : [h('p', info.desc), h('p.dim', 'Whatever is still good goes to the Core.')];
    const notes = () => ui.windows.show('milestones', { tab: 'notes' });
    fill(
      this.el,
      h('header', relicPicture(ui, r, 44), h('h2', info.name), close),
      h('div.ins-body', body),
      h(
        'footer',
        r.taken
          ? h('button.btn', { onclick: notes }, svg('book', 18), 'All notes')
          : h('button.btn.main', { onclick: salvage }, svg('tools', 18), 'Salvage it'),
      ),
    );
    ui.free = null;
  }

  /** The sim found one: something was built nearby. */
  onFound(ev) {
    if (this.id === ev.id) return;
    const name = this.ui.game.relicInfo?.(ev.id)?.name || 'Wreck';
    this.ui.toasts.show(`${name} found nearby`, {
      icon: 'target',
      stay: 9,
      action: { text: 'Take a look', run: () => this.visit(ev.id) },
    });
    this.ui.map.sig = '';
  }

  // ---------------------------------------------------------------- on the maps

  /** The nearest mark to a point of a map view `v`, for tapping it. `reach` is in tiles. */
  markAt(x, y, reach) {
    let best = null;
    let near = reach;
    for (const r of found(this.ui.game)) {
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < near) [best, near] = [r, d];
    }
    return best;
  }
  /**
   * Draws found wrecks on a map showing `v`. Unopened ones are diamonds, and wait at the edge as arrows when they lie
   * outside it; opened ones are small dots, on the big map only.
   */
  drawMarks(c, v, size, { edge }) {
    const k = size / v.size;
    const unit = size / 100;
    for (const r of found(this.ui.game)) {
      let x = (r.x + 0.5 - v.x) * k;
      let y = (r.y + 0.5 - v.y) * k;
      const inside = x >= 0 && y >= 0 && x <= size && y <= size;
      if (r.taken) {
        if (edge) continue;
        c.fillStyle = '#ffffff90';
        c.beginPath();
        c.arc(x, y, unit * 0.7, 0, 7);
        c.fill();
        continue;
      }
      if (!inside && !edge) continue;
      const pad = unit * 4.5;
      x = Math.max(pad, Math.min(size - pad, x));
      y = Math.max(pad, Math.min(size - pad, y));
      const s = (edge ? 3.6 : 1.9) * unit;
      c.beginPath();
      if (inside) {
        c.moveTo(x, y - s);
        c.lineTo(x + s, y);
        c.lineTo(x, y + s);
        c.lineTo(x - s, y);
      } else {
        const a = Math.atan2(r.y - v.y - v.size / 2, r.x - v.x - v.size / 2);
        for (const turn of [0, 2.5, -2.5]) c.lineTo(x + Math.cos(a + turn) * s, y + Math.sin(a + turn) * s);
      }
      c.closePath();
      c.fillStyle = RELIC_COLOR;
      c.strokeStyle = '#33240a';
      c.lineWidth = unit * 0.7;
      c.stroke();
      c.fill();
    }
  }
}

/** For the notes page: every wreck in the order of the story. */
export function storyRows(ui) {
  const { game } = ui;
  const list = game.relics || [];
  const taken = list.filter((r) => r.taken);
  const waiting = list.filter((r) => r.found && !r.taken);
  const visit = (r) => () => ui.relics.visit(r.id);
  const row = (r) => {
    const info = game.relicInfo(r.id);
    return h(
      'section.story',
      relicPicture(ui, r, 56),
      h(
        'div',
        h('h3', info.name),
        h('p', info.note),
        info.stat ? h('p.good', bonusText(info.stat, info.amount)) : null,
      ),
      h(
        'button.round',
        { 'aria-label': `Show the ${lower(info.name)}`, onclick: visit(r) },
        svg('target', 18),
      ),
    );
  };
  const open = (r) =>
    h('button.btn', { onclick: visit(r) }, svg('target', 18), `${game.relicInfo(r.id).name}, not opened yet`);
  const intro = taken.length
    ? `${taken.length} of ${plural(list.length, 'wreck')} opened.`
    : 'Somebody was here before you. Their wrecks lie further out: build near one, or tap it, and it can be salvaged.';
  return [h('p.dim', intro), waiting.length ? h('div.buttons', waiting.map(open)) : null, taken.map(row)];
}
