// Select mode: drag a box over buildings, then move, rotate, flip, copy, cut, upgrade, save or delete them as one group.
// Every change is a single game.apply batch, so one undo puts everything back.
import { SWITCHED } from '../sim/constants.js';
import { BUILDINGS, FLUIDS } from '../data.js';
import { plural } from './dom.js';
import * as BP from './blueprint.js';
import * as P from './plan.js';

const kindOf = (e) => BUILDINGS[e.type].kind;

/** Ops that move `ids` so that item i of `bp` (same order) lands at bp's place with its top-left at (x, y). */
export function moveOps(game, bp, ids, x, y) {
  const items = BP.toItems(bp, x, y),
    to = new Map(ids.map((id, i) => [id, items[i]]));
  const where = (id) => to.get(id) || game.ents[id];
  items.forEach((it, i) => {
    const e = game.ents[ids[i]];
    if (kindOf(e) === 'bridge') it.cfg = { ...it.cfg, exit: e.isExit };
    if (kindOf(e) === 'launcher' && it.cfg) {
      // aim at the same launcher as before, wherever either of them went
      delete it.cfg.linkDx;
      delete it.cfg.linkDy;
      if (e.link && game.ents[e.link]) {
        const t = where(e.link);
        it.cfg.linkDx = t.x - it.x;
        it.cfg.linkDy = t.y - it.y;
      }
    }
  });
  const ops = ids.map((id) => ({ op: 'remove', x: game.ents[id].x, y: game.ents[id].y }));
  for (const it of BP.buildOrder(items))
    ops.push({ op: 'place', type: it.type, x: it.x, y: it.y, rot: it.rot, ...(it.cfg && { cfg: it.cfg }) });
  const link = (e) => {
    const p = where(e.id),
      t = where(e.link);
    ops.push({ op: 'config', x: p.x, y: p.y, cfg: { linkDx: t.x - p.x, linkDy: t.y - p.y } });
  };
  // Links are set last, when both ends exist. This also re-aims launchers outside the group at ones inside it.
  for (const e of game.ents)
    if (e && e.link && kindOf(e) === 'launcher' && (to.has(e.id) || to.has(e.link))) link(e);
  return ops;
}

/** Each item of a moved group with ok/reason, treating the group's own old tiles as free. */
export function checkMove(game, bp, ids, x, y) {
  const ignore = new Set(ids);
  return BP.toItems(bp, x, y).map((it) => {
    const c = game.canPlace(it.type, it.x, it.y, it.rot, ignore);
    return { ...it, ok: c.ok, reason: c.reason };
  });
}

export class Selection {
  constructor(tools) {
    this.tools = tools;
    this.ui = tools.ui;
    this.ids = new Map();
    this.reset();
  }
  get game() {
    return this.ui.game;
  }
  get size() {
    return this.ids.size;
  }
  reset() {
    this.ids.clear();
    this.box = null;
    this.carry = null;
    this.pivot = null;
    this.seen = -1;
  }

  // ---------------------------------------------------------------- what is selected
  add(id) {
    const e = this.game.ents[id];
    if (e && id !== this.game.core.id) this.ids.set(id, `${e.type},${e.x},${e.y}`);
  }
  set(ids) {
    this.ids.clear();
    for (const id of ids) this.add(id);
    this.changed();
  }
  /** Ids are reused by the game, so drop any whose building is no longer the one that was picked. */
  prune() {
    if (this.seen === this.game.version) return;
    this.seen = this.game.version;
    const n = this.ids.size;
    for (const [id, was] of this.ids) {
      const e = this.game.ents[id];
      if (!e || `${e.type},${e.x},${e.y}` !== was) this.ids.delete(id);
    }
    if (this.ids.size !== n) {
      this.carry = null;
      this.changed();
    }
  }
  changed() {
    this.pivot = null;
    this.tools.key = '';
    this.ui.onToolChange();
  }

  /** Snapshot of the group: its blueprint, ids in the same order, position and centre. */
  group() {
    this.prune();
    const g = this.game,
      ids = new Set(this.ids.keys()),
      bp = BP.capture(g, ids, 'Selection');
    if (!bp) return null;
    let x = Infinity,
      y = Infinity;
    for (const id of ids) {
      x = Math.min(x, g.ents[id].x);
      y = Math.min(y, g.ents[id].y);
    }
    return { bp, x, y, order: bp.items.map((it) => g.grid[(y + it.y) * g.W + x + it.x]) };
  }

  // ---------------------------------------------------------------- pointer
  down(at, tile, mods) {
    if (this.carry) return; // a carried group drops when the button comes up
    const e = P.entityAt(this.game, tile.x, tile.y);
    if (e && this.ids.has(e.id) && !mods.shift && !mods.ctrl) this.press = { at: { ...at }, id: e.id };
    else
      this.box = {
        x0: tile.x,
        y0: tile.y,
        x1: tile.x,
        y1: tile.y,
        mode: mods.ctrl ? 'less' : mods.shift ? 'more' : 'new',
      };
  }
  drag(at, tile) {
    if (this.box) {
      this.box.x1 = tile.x;
      this.box.y1 = tile.y;
    } else if (this.press && !this.carry) this.lift(this.press.at, false);
  }
  up(moved, tile) {
    if (this.carry) {
      this.press = null;
      this.drop();
      return;
    }
    if (this.press) {
      const id = this.press.id;
      this.press = null;
      if (!moved) this.set([id]);
      return;
    }
    const b = this.box;
    if (!b) return;
    this.box = null;
    b.x1 = tile.x;
    b.y1 = tile.y;
    const hit = BP.idsInBox(this.game, b);
    if (b.mode === 'new') this.ids.clear();
    const single = !moved && hit.size === 1;
    for (const id of hit) {
      if (b.mode === 'less' || (single && b.mode === 'more' && this.ids.has(id))) this.ids.delete(id);
      else this.add(id);
    }
    if (hit.size) this.ui.sound('click');
    this.changed();
  }
  abort() {
    this.box = this.press = null;
    if (this.carry && !this.carry.sticky) this.carry = null;
  }
  /** One step back: put the group down, then clear the selection. False when there is nothing left to cancel. */
  cancel() {
    if (this.carry || this.box) {
      this.carry = this.box = this.press = null;
      this.changed();
      return true;
    }
    if (this.ids.size) {
      this.ids.clear();
      this.changed();
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- moving
  /** Picks the group up. Sticky: it follows the pointer until the next click. */
  lift(at, sticky = true) {
    const s = this.group();
    if (!s) return false;
    const off = at ? { x: at.x - s.x, y: at.y - s.y } : { x: s.bp.w / 2, y: s.bp.h / 2 };
    this.carry = { ...s, sticky, off, turned: false };
    this.tools.key = '';
    this.ui.onToolChange();
    return true;
  }
  move() {
    if (this.carry) {
      this.carry = null;
      this.changed();
    } else {
      this.lift(null, true);
      this.tools.refresh();
    }
  }
  spot(at) {
    const c = this.carry;
    return { x: Math.round(at.x - c.off.x), y: Math.round(at.y - c.off.y) };
  }
  drop() {
    const c = this.carry,
      at = this.tools.at;
    if (!c || !at) return;
    const p = this.spot(at);
    if (!c.turned && p.x === c.x && p.y === c.y) {
      this.carry = null;
      this.changed();
      return;
    }
    if (this.place(c.bp, c.order, p.x, p.y)) this.carry = null;
    else if (!c.sticky) {
      this.carry = null;
      this.tools.key = '';
    } // a drag that cannot land springs back
    this.ui.onToolChange();
  }
  place(bp, order, x, y) {
    const g = this.game,
      bad = checkMove(g, bp, order, x, y).find((i) => !i.ok);
    if (bad) {
      this.ui.sound('error');
      this.say(P.REASONS[bad.reason] || 'It does not fit there');
      return false;
    }
    const r = g.apply(moveOps(g, bp, order, x, y), { ghosts: true });
    if ((r.failed?.length ?? r.failed) || r.queued) {
      // joining two different fluids only shows up when it is tried
      g.apply(r.inverse, { ghosts: true });
      this.reselect(this.bpTiles(bp, order, null));
      this.ui.sound('error');
      this.say('That would join pipes carrying different fluids');
      return false;
    }
    this.ui.history.push(r.inverse);
    this.ui.sound('place');
    const pivot = this.pivot;
    this.set(bp.items.map((it) => g.grid[(y + it.y) * g.W + x + it.x]));
    this.pivot = pivot;
    return true;
  }
  bpTiles() {
    return [...this.ids.values()].map((s) => s.split(',').map(Number));
  }
  reselect(list) {
    const g = this.game;
    this.set(list.map(([, x, y]) => g.grid[y * g.W + x]).filter(Boolean));
  }
  nudge(dx, dy) {
    const s = this.carry ? null : this.group();
    if (s) this.place(s.bp, s.order, s.x + dx, s.y + dy);
    return !!s;
  }

  /** Turns or mirrors the group: in the hand if it is being carried, otherwise where it stands. */
  turn(fn, swap) {
    if (this.carry) {
      const c = this.carry,
        w = c.bp.w,
        h = c.bp.h;
      c.bp = fn(c.bp);
      c.turned = true;
      c.off = swap ? { x: h - c.off.y, y: c.off.x } : { x: w - c.off.x, y: c.off.y };
      this.tools.key = '';
      return true;
    }
    const s = this.group();
    if (!s) return false;
    const mid = this.pivot || { x: s.x + s.bp.w / 2, y: s.y + s.bp.h / 2 }; // kept between turns, so four of them end where they began
    const bp = fn(s.bp),
      x = Math.floor(mid.x - bp.w / 2 + 0.001),
      y = Math.floor(mid.y - bp.h / 2 + 0.001);
    if (checkMove(this.game, bp, s.order, x, y).every((i) => i.ok)) {
      this.pivot = mid;
      return this.place(bp, s.order, x, y);
    }
    // No room to turn on the spot: hand it to the player already turned.
    this.carry = { ...s, bp, sticky: true, off: { x: bp.w / 2, y: bp.h / 2 }, turned: true };
    this.say('No room to turn here. Click a free spot to put it down.');
    this.tools.key = '';
    this.ui.onToolChange();
    return true;
  }
  rotate(d) {
    return this.turn((bp) => {
      for (let i = 0; i < (d + 4) % 4; i++) bp = BP.rotate(bp);
      return bp;
    }, true);
  }
  flip() {
    const s = this.carry || this.group();
    if (!s) return;
    if (!BP.flipIsExact(s.bp))
      this.say(
        'Flipped. Drills and other even-sized buildings have off-centre outputs, so check what they feed.',
      );
    this.turn(BP.flip, false);
  }

  // ---------------------------------------------------------------- everything else
  say(text) {
    this.ui.toasts.show(text, { icon: 'tools', key: 'select' });
  }
  copy() {
    const s = this.group();
    if (s) this.tools.paste({ ...s.bp, name: 'Copy' });
  }
  cut() {
    const s = this.group();
    if (s) {
      this.tools.removeIds(new Set(s.order));
      this.tools.paste({ ...s.bp, name: 'Copy' });
    }
  }
  save() {
    const s = this.group();
    if (s) this.ui.saveBlueprint(s.bp);
  }
  remove() {
    this.prune();
    if (!this.ids.size) return;
    this.carry = null;
    this.tools.removeIds(new Set(this.ids.keys()));
    this.prune();
    this.ui.onToolChange();
  }
  /** Empties every conveyor in the group. Machines and containers keep what they hold. */
  clearItems() {
    this.prune();
    const g = this.game,
      sum = () => g.stock.reduce((a, b) => a + b, 0),
      before = sum();
    const list = [...this.ids.keys()].map((id) => g.ents[id]);
    const belts = list.filter((e) => ['belt', 'bridge', 'splitter', 'sorter', 'overflow'].includes(kindOf(e)));
    const pipes = list.filter((e) => ['pipe', 'pipebridge'].includes(kindOf(e)));
    const ops = [...belts, ...pipes].map((e) => ({ op: 'empty', x: e.x, y: e.y }));
    if (!ops.length) {
      this.ui.sound('error');
      this.say('No conveyors or pipes selected');
      return;
    }
    const drained = new Map();
    for (const { fluid, amount } of this.tools.apply(ops, 'remove').inverse)
      if (amount) drained.set(fluid, (drained.get(fluid) || 0) + amount);
    const n = Math.round(sum() - before);
    const said = [];
    if (n) said.push(`Cleared ${plural(n, 'item')}. ${n === 1 ? 'It is' : 'They are'} in the Core now.`);
    if (drained.size) {
      const amounts = [...drained].map(
        ([f, a]) => `${Math.max(1, Math.round(a)).toLocaleString('en-US')} ${FLUIDS[f].name.toLowerCase()}`,
      );
      said.push(`Drained ${amounts.join(' and ')}, with everything connected.`);
    }
    this.say(said.join(' ') || 'There is nothing in these');
  }
  /** Switches the group's drills, machines and pumps off, or back on if they all are off. */
  toggleOff() {
    this.prune();
    const g = this.game;
    const list = [...this.ids.keys()].map((id) => g.ents[id]).filter((e) => SWITCHED.has(kindOf(e)));
    if (!list.length) {
      this.ui.sound('error');
      this.say('Nothing here can be switched off');
      return;
    }
    const off = list.some((e) => !e.off);
    const change = list.filter((e) => e.off !== off);
    this.tools.apply(change.map((e) => ({ op: 'config', x: e.x, y: e.y, cfg: { off } })), 'click');
    this.say(`Switched ${plural(change.length, 'building')} ${off ? 'off' : 'on'}`);
  }
  upgrade() {
    this.prune();
    const g = this.game,
      ups = [...this.ids.keys()].map((id) => this.tools.upgradeFor(g.ents[id])).filter(Boolean);
    if (!ups.length) {
      this.ui.sound('error');
      this.say('Everything here is already the best you have');
      return;
    }
    const at = this.bpTiles();
    const r = this.tools.apply(
      ups.map(({ type, x, y, rot }) => ({ op: 'place', type, x, y, rot })),
      'place',
    );
    this.reselect(at);
    this.ui.toasts.show(
      r.queued
        ? `Upgrading ${plural(ups.length, 'building')}. ${r.queued} wait for materials.`
        : `Upgraded ${plural(ups.length, 'building')}`,
      { icon: 'upgrade', undo: true },
    );
  }

  /** Fills ui.view and returns the label for the pointer. */
  draw(at) {
    this.prune();
    const v = this.ui.view,
      b = this.box;
    v.ghosts = [];
    v.box = null;
    v.selected = new Set(this.ids.keys());
    if (b) {
      const x0 = Math.min(b.x0, b.x1),
        y0 = Math.min(b.y0, b.y1),
        x1 = Math.max(b.x0, b.x1),
        y1 = Math.max(b.y0, b.y1);
      v.box = { x0, y0, x1: x1 + 1, y1: y1 + 1 };
      const hit = BP.idsInBox(this.game, b);
      if (b.mode === 'new') v.selected = hit;
      else for (const id of hit) b.mode === 'less' ? v.selected.delete(id) : v.selected.add(id);
      return { lines: [{ text: plural(v.selected.size, 'building') }], cost: [] };
    }
    if (this.carry && at) {
      const p = this.spot(at),
        items = checkMove(this.game, this.carry.bp, this.carry.order, p.x, p.y),
        bad = items.find((i) => !i.ok);
      this.tools.showGhosts(items);
      return {
        lines: [
          bad
            ? { text: P.REASONS[bad.reason] || 'It does not fit here', bad: true }
            : { text: `Move ${plural(items.length, 'building')}` },
        ],
        cost: [],
      };
    }
    return null;
  }
}
