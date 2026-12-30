// Copy the settings of one building onto others: a recipe, a sorter's item or a launcher's target.
// C copies from the building under the pointer; V pastes, and keeps pasting while it is held.
import { BUILDINGS, RECIPES, ITEMS } from '../data.js';
import { canThrow } from '../sim/machines.js';
import { entityAt } from './plan.js';
import { lower, plural } from './dom.js';
import { productOf, nameOf } from './ratios.js';

const FILTERED = new Set(['sorter', 'unloader']);

/** -> { kind, cat, cfg, text } for a building that has settings, or null. */
export function settingsOf(game, e) {
  const d = BUILDINGS[e.type];
  if (d.kind === 'machine') {
    const r = e.auto ? null : RECIPES[e.recipe];
    if (!r && d.cat !== 'smelt') return null;
    const text = r ? `makes ${lower(r.mission?.name || nameOf(productOf(r)))}` : 'chooses for itself';
    return { kind: 'recipe', cat: d.cat, cfg: { recipe: r ? r.key : null }, text };
  }
  if (FILTERED.has(d.kind)) {
    if (!e.filter) return null;
    const cfg = { filter: e.filter };
    let text = lower(ITEMS[e.filter].name);
    if (d.kind === 'unloader') cfg.keep = e.keep;
    if (e.keep) text += `, keeping ${e.keep}`;
    return { kind: 'filter', cfg, text };
  }
  const to = d.kind === 'launcher' && game.ents[e.link];
  if (to) return { kind: 'target', to: { x: to.x, y: to.y }, text: d.flies ? 'flies to the same airfield' : 'throws to the same launcher' };
  return null;
}

/** The op that gives `e` these settings, or null if they do not suit it or change nothing. */
export function pasteOp(game, copied, e) {
  const d = BUILDINGS[e.type];
  let cfg = null;
  if (copied.kind === 'recipe' && d.kind === 'machine' && d.cat === copied.cat) {
    const now = e.auto || e.recipe < 0 ? null : RECIPES[e.recipe].key;
    if (now !== copied.cfg.recipe) cfg = copied.cfg;
  } else if (copied.kind === 'filter' && FILTERED.has(d.kind)) {
    const keep = d.kind === 'unloader' ? copied.cfg.keep : undefined;
    if (e.filter !== copied.cfg.filter || (keep !== undefined && e.keep !== keep)) cfg = copied.cfg;
  } else if (copied.kind === 'target' && d.kind === 'launcher') {
    const { x, y } = copied.to;
    const same = e.x === x && e.y === y;
    const to = entityAt(game, x, y);
    if (!same && to && canThrow(e, to)) cfg = { linkDx: x - e.x, linkDy: y - e.y };
  }
  return cfg && { op: 'config', x: e.x, y: e.y, cfg };
}

export class Clipboard {
  constructor(ui) {
    this.ui = ui;
    this.copied = null;
    this.last = 0; // building the held paste key touched last
  }
  say(text, sound) {
    this.ui.toasts.show(text, { icon: 'copy', key: 'settings' });
    if (sound) this.ui.sound(sound);
  }

  copy(e) {
    const s = e && settingsOf(this.ui.game, e);
    if (!s) {
      this.say(e ? 'This one has no settings to copy' : 'Point at a building to copy its settings', 'error');
      return;
    }
    this.copied = s;
    this.say(`Settings copied: ${s.text}.${this.ui.touch ? '' : ' Hold V over others to paste.'}`, 'click');
  }
  suits(e) {
    if (!this.copied) return false;
    const d = BUILDINGS[e.type];
    if (this.copied.kind === 'recipe') return d.kind === 'machine' && d.cat === this.copied.cat;
    return this.copied.kind === 'filter' ? FILTERED.has(d.kind) : d.kind === 'launcher';
  }
  /** Pastes onto a list of buildings as one undo step. */
  paste(ents, loud = true) {
    if (!this.copied) {
      if (loud) this.say('Nothing copied yet. C over a building copies its settings.', 'error');
      return;
    }
    const ops = ents.map((e) => pasteOp(this.ui.game, this.copied, e)).filter(Boolean);
    if (ops.length) {
      this.ui.tools.apply(ops, 'click');
      if (ents.length > 1) this.say(`Settings pasted onto ${plural(ops.length, 'building')}`);
      return;
    }
    if (!loud) return;
    const fits = ents.some((e) => this.suits(e));
    this.say(
      fits ? 'Already set that way' : 'Those settings do not suit this building',
      fits ? null : 'error',
    );
  }
  /** Called while the paste key is held, with whatever is under the pointer. */
  sweep(e) {
    const id = e ? e.id : 0;
    if (id && id !== this.last) this.paste([e], false);
    this.last = id;
  }
}
