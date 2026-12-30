// The active tool: building, box tools (remove, copy, cut, upgrade), pasting and launcher links.
// Input feeds it screen positions; it keeps ui.view up to date and sends finished work to game.apply.
import { BUILDINGS, ITEMS } from '../data.js';
import { anchorFor, outPort } from '../geom.js';
import { h, fill, gameIcon, setHidden, plural, rate, lower, manyOf } from './dom.js';
import { pylonsLinked } from '../sim/power-layout.js';
import * as P from './plan.js';
import * as BP from './blueprint.js';
import { Selection } from './select.js';
import { Ports } from './ports.js';
import { towardsCore } from './guide.js';
import { settings } from './settings.js';
import { recipesFor } from './ratios.js';

const BOX = { remove: 'Remove', copy: 'Copy', cut: 'Cut', upgrade: 'Upgrade' };
const WANTS_POWER = new Set(['drill', 'machine', 'pump', 'launcher', 'generator', 'battery']);
const EMPTY = new Set();
/** Until this goal is reached, drills and smelters turn to face the Core unless the player turns them. */
const LAST_AUTO_TURN = 5;
/** Kinds of building that take items in. Pointing an output at anything else gets nowhere. */
const TAKES_ITEMS = new Set(
  'core annex belt bridge splitter sorter overflow container launcher machine generator'.split(' '),
);

export class Tools {
  constructor(ui) {
    this.ui = ui;
    this.active = null;
    this.rot = 0;
    this.clip = null; // last copied blueprint
    this.at = null; // pointer in world tiles (float)
    this.screen = null;
    this.start = null; // drag in progress: {x, y, axis}
    this.entrance = null; // first tunnel end, waiting for its exit
    this.plan = null;
    this.key = '';
    this.label = h('div.cursor-label', { hidden: true, 'aria-live': 'polite' });
    this.reticle = h('div.reticle', { hidden: true }, h('i'), h('i'), h('i'), h('i'));
    this.mods = {}; // shift / ctrl at the last press
    this.sel = new Selection(this);
    this.ports = new Ports(ui);
    ui.root.append(this.reticle, this.label);
  }
  get game() {
    return this.ui.game;
  }
  get selecting() {
    return this.active?.kind === 'select';
  }
  get def() {
    return this.active?.kind === 'build' ? BUILDINGS[this.active.type] : null;
  }

  // ---------------------------------------------------------------- choosing a tool
  select(tool) {
    this.sel.reset();
    this.active = tool;
    this.start = this.entrance = null;
    this.turned = false;
    this.tail = null; // where the last belt drag ended
    this.key = '';
    if (tool) {
      this.ui.sound('click');
      this.ui.windows.closeAll();
      if (tool.kind !== 'link') this.ui.inspector.close();
      this.ui.relics.close();
      // On touch there is no hovering pointer, so show the ghost mid-screen until the first tap.
      if (this.ui.touch) {
        const f = this.ui.freeArea();
        this.screen = { x: f.x + f.w / 2, y: f.y + f.h / 2 };
      }
      if (this.screen) this.at = this.ui.camera.toWorld(this.screen.x, this.screen.y);
    }
    this.refresh();
    // That ghost is only there to show what is in hand. Where it does not fit it would just look like a mistake.
    if (tool?.kind === 'build' && this.ui.touch && this.plan?.bad) {
      this.at = null;
      this.refresh();
    }
    this.ui.onToolChange();
  }
  toggle(tool) {
    this.select(this.active?.kind === tool.kind ? null : tool);
  }
  build(type, rot, cfg) {
    this.rot = rot ?? this.rot;
    this.select({ kind: 'build', type, cfg: cfg || this.onlyChoice(BUILDINGS[type]) });
    this.turned = rot !== undefined;
  }
  /** A machine that can only make one thing so far is set to it from the start. */
  onlyChoice(def) {
    if (def.kind !== 'machine' || def.cat === 'smelt') return undefined;
    const list = recipesFor(this.game, def);
    return list.length === 1 ? { recipe: list[0].key } : undefined;
  }
  paste(bp) {
    this.clip = bp;
    this.select({ kind: 'paste', bp });
  }
  pasteLast() {
    if (this.clip) this.paste(this.clip);
    else this.ui.toasts.show('Nothing copied yet. Drag a box with Copy first.', { icon: 'copy' });
  }
  /** Steps back once: the drag, then the waiting tunnel exit, then the tool. */
  cancel() {
    if (this.selecting && this.sel.cancel()) {
      this.start = null;
      this.refresh();
      return true;
    }
    if (this.start) {
      this.abort();
      return true;
    }
    if (this.entrance) {
      this.entrance = null;
      this.key = '';
      this.refresh();
      this.ui.onToolChange();
      return true;
    }
    if (!this.active) return false;
    this.select(null);
    return true;
  }
  abort() {
    this.sel.abort();
    // A second finger ends a drag. The half-drawn line should not stay behind as a ghost.
    if (this.start?.touch && this.active?.kind === 'build' && !this.entrance) this.at = null;
    this.start = null;
    this.key = '';
    this.refresh();
  }

  /** Takes up the building under the pointer, with its settings. */
  pick(sx, sy) {
    const e = this.entityAtScreen(sx, sy);
    if (!e || e.id === this.game.core.id) return false;
    this.pickEntity(e);
    return true;
  }
  pickEntity(e) {
    const def = BUILDINGS[e.type];
    this.ui.dock.show(def.menu);
    this.build(
      e.type,
      def.kind === 'pipebridge' && e.isExit ? (e.rot + 2) % 4 : e.rot,
      BP.configOf(this.game, e),
    );
  }
  rotate(d) {
    const t = this.active;
    if (!t) return false;
    if (t.kind === 'select') {
      this.sel.rotate(d);
      this.refresh();
      return true;
    }
    if (t.kind === 'paste') {
      let bp = t.bp;
      for (let i = 0; i < (d + 4) % 4; i++) bp = BP.rotate(bp); // a counter-clockwise turn is three clockwise ones
      t.bp = this.clip = bp;
    } else if (t.kind === 'build') {
      if (this.start?.moved && this.start.axis)
        this.start.axis = this.start.axis === 'h' ? 'v' : 'h'; // mid-drag, R swaps which way the bend goes
      else {
        this.rot = (this.rot + d + 4) % 4;
        this.turned = true;
      }
    } else return false;
    this.ui.sound('rotate');
    this.key = '';
    this.refresh();
    this.ui.onToolChange();
    return true;
  }
  flip() {
    const t = this.active;
    if (t?.kind === 'select') {
      this.sel.flip();
      this.refresh();
      return;
    }
    if (t?.kind !== 'paste') return;
    if (!BP.flipIsExact(t.bp))
      this.ui.toasts.show(
        'Flipped. Drills and other even-sized buildings have off-centre outputs, so check what they feed.',
        { icon: 'flip' },
      );
    t.bp = this.clip = BP.flip(t.bp);
    this.ui.sound('rotate');
    this.key = '';
    this.refresh();
  }

  // ---------------------------------------------------------------- pointer
  point(sx, sy) {
    this.screen = { x: sx, y: sy };
    this.at = this.ui.camera.toWorld(sx, sy);
  }
  hover(sx, sy) {
    this.point(sx, sy);
    this.refresh();
  }
  leave() {
    if (!this.start) {
      this.at = this.screen = null;
      this.refresh();
    }
  }
  down(sx, sy, touch) {
    this.point(sx, sy);
    this.start = { ...this.anchor(), touch, moved: false, axis: null };
    if (this.selecting) this.sel.down(this.at, this.anchor(), this.mods);
    this.refresh();
  }
  drag(sx, sy) {
    this.point(sx, sy);
    const s = this.start;
    if (!s) return;
    s.moved = true;
    if (this.selecting) {
      this.sel.drag(this.at, this.anchor());
      this.refresh();
      return;
    }
    const a = this.anchor(),
      dx = Math.abs(a.x - s.x),
      dy = Math.abs(a.y - s.y);
    if (dx + dy === 0)
      s.axis = null; // back at the start: choose the direction again
    else if (!s.axis && dx !== dy) s.axis = dx > dy ? 'h' : 'v';
    this.refresh();
  }
  up(sx, sy, moved) {
    if (!this.start) return;
    this.point(sx, sy);
    if (this.selecting) {
      this.sel.up(moved, this.anchor());
      this.start = null;
      this.key = '';
      this.refresh();
      return;
    }
    this.refresh();
    const touch = this.start.touch;
    const s = this.start,
      a = this.anchor();
    const single = s.x === a.x && s.y === a.y;
    if (this.active.kind === 'paste') {
      this.start = null;
      if (!touch) this.placePaste(); // on touch a tap only moves the preview; Place confirms it
      this.key = '';
      this.refresh();
      return;
    }
    // Tapping something solid with a building in hand looks at it instead.
    if (single && this.active.kind === 'build' && !this.entrance && this.plan?.items.length <= 1) {
      const e = this.entityAtScreen(sx, sy),
        it = this.plan.items[0];
      const same = e && it?.ok && e.type === it.type && e.x === it.x && e.y === it.y && e.rot === it.rot;
      if (e && (!it || same || it.reason === 'blocked')) {
        this.start = null;
        this.key = '';
        if (touch) this.at = null;
        this.refresh();
        this.ui.inspector.show(e.id);
        return;
      }
    }
    this.commit(single, moved);
    this.start = null;
    this.key = '';
    if (touch && !this.entrance && this.active?.kind !== 'link') this.at = null; // no finger, no ghost
    this.refresh();
  }

  // ---------------------------------------------------------------- planning
  entityAtScreen(sx, sy) {
    const p = this.ui.camera.toWorld(sx, sy);
    return P.entityAt(this.game, Math.floor(p.x), Math.floor(p.y));
  }
  /** Top-left tile the pointer stands for with the current tool. */
  anchor() {
    const t = this.active,
      p = this.at;
    if (t?.kind === 'build') {
      const a = anchorFor(p.x, p.y, this.def.size);
      return this.suggested(a) || a;
    }
    if (t?.kind === 'paste') return { x: Math.round(p.x - t.bp.w / 2), y: Math.round(p.y - t.bp.h / 2) };
    return { x: Math.floor(p.x), y: Math.floor(p.y) };
  }
  /** Close to the place the guide points at, the building in hand jumps to it. A row being dragged does not. */
  suggested(a) {
    const site = this.ui.guide?.spot?.site;
    if (!site || site.type !== this.active.type || this.turned) return null;
    const near = (q) => Math.abs(q.x - site.x) <= 1 && Math.abs(q.y - site.y) <= 1;
    if (!near(a) || (this.start && !near(this.start))) return null;
    return { x: site.x, y: site.y };
  }
  /** While the first goals are on, a drill or smelter faces the Core until the player turns it. */
  turnToCore(a) {
    const { def, game } = this;
    if (this.turned || this.start?.moved || !settings.guide) return;
    const helps = (def.kind === 'drill' || def.cat === 'smelt') && game.goal < LAST_AUTO_TURN;
    if (this.suggested(a)) this.rot = this.ui.guide.spot.site.rot;
    else if (helps) this.rot = towardsCore(game, a.x, a.y, def.size);
  }
  refresh() {
    this.ui.view.removing = this.active?.kind === 'remove' || this.active?.kind === 'cut';
    const v = this.ui.view,
      t = this.active,
      g = this.game;
    if (t?.kind === 'select') {
      const a = this.at && this.anchor(),
        c = this.sel.carry && this.at ? this.sel.spot(this.at) : a;
      const key = `sel${a?.x},${a?.y},${c?.x},${c?.y},${g.version}`;
      if (key !== this.key) {
        this.key = key;
        this.setLabel(this.sel.draw(this.at));
      }
      this.hoverOnly();
      this.placeLabel();
      return;
    }
    if (!t || !this.at) {
      if (this.key === 'off') return void this.hoverOnly();
      this.key = 'off';
      this.plan = null;
      v.ghosts = [];
      v.box = null;
      v.selected = this.ui.inspector.selection();
      setHidden(this.label, true);
      setHidden(this.reticle, true);
      return void this.hoverOnly();
    }
    v.hover = 0;
    const a = this.anchor(),
      s = this.start;
    const key = `${a.x},${a.y},${s ? s.x + ',' + s.y + s.axis : ''},${this.rot},${g.version},${g.ghosts.size}`;
    if (key !== this.key) {
      this.key = key;
      if (t.kind === 'build') this.planBuild(a);
      else if (t.kind === 'paste') this.planPaste(a);
      else if (t.kind === 'link') this.planLink(a);
      else this.planBox(a);
    }
    this.placeLabel();
  }
  hoverOnly() {
    const v = this.ui.view;
    const e =
      this.at && !this.ui.touch ? P.entityAt(this.game, Math.floor(this.at.x), Math.floor(this.at.y)) : null;
    v.hover = e ? e.id : 0;
  }
  planBuild(a) {
    this.turnToCore(a);
    const g = this.game,
      t = this.active,
      def = this.def,
      s = this.start || a,
      axis = this.start?.axis || 'h';
    let plan;
    if (def.kind === 'bridge' || def.kind === 'pipebridge') {
      if (this.entrance) {
        const n = this.entrance,
          aim = P.aimExit(g, t.type, n, n.rot, a),
          items = [aim.exit];
        // Heading off another way: turn the entrance to match, in the same step.
        if (aim.rot !== n.rot) items.unshift(P.check(g, { type: t.type, x: n.x, y: n.y, rot: aim.rot }));
        plan = { items, bad: aim.exit.ok ? 0 : 1, note: aim.exit.ok ? 'Exit' : aim.note };
        if (def.kind === 'bridge') {
          if (items.length > 1) items[0].cfg = { exit: false };
          aim.exit.cfg = { exit: true };
        }
      } else {
        plan = P.planTunnel(g, t.type, s, a, this.rot);
        if (plan.items.length === 1 && !plan.bad) plan.note = 'Entrance';
      }
    } else if (def.kind === 'belt')
      plan = P.planBelt(g, t.type, s, a, axis, this.rot, s.x === this.tail?.x && s.y === this.tail?.y);
    else if (def.kind === 'pipe' && def.size === 1) plan = P.planPipe(g, t.type, s, a, axis);
    else if (def.kind === 'pylon') plan = P.planPylons(g, t.type, s, a, axis, this.rot);
    else plan = P.planRow(g, t.type, s, a, this.rot, t.cfg);
    if (t.cfg) for (const it of plan.items) if (it.type === t.type) it.cfg = { ...t.cfg, ...it.cfg };
    this.plan = plan;
    this.showGhosts(plan.items);
    this.ui.view.box = null;
    this.ui.view.selected = EMPTY;
    this.setLabel(this.describe(plan, def));
  }
  describe(plan, def) {
    const g = this.game,
      bad = plan.items.find((i) => !i.ok);
    const lines = [],
      placed = plan.items.filter((i) => i.ok);
    if (bad) lines.push({ text: plan.note || P.REASONS[bad.reason] || 'Cannot go here', bad: true });
    else if (plan.note) lines.push({ text: plan.note, bad: plan.loose });
    if (!bad && plan.items.length === 1) {
      const it = plan.items[0];
      if (def.kind === 'drill') {
        const y = P.drillYield(g, it.type, it.x, it.y);
        if (y) lines.push({ text: `${ITEMS[y.item].name}, ${rate(y.perSec * 60)} a minute` });
      }
      const wall = this.facing(it, def);
      if (wall) lines.push({ text: `Its output faces a ${lower(wall.name)}. R turns it`, bad: true });
      if (WANTS_POWER.has(def.kind) && (def.power || !def.cat) && def.key !== 'drill1') {
        const first = def.kind === 'generator' && !this.ui.census.pylons.length; // pylons come after it
        if (!first && !P.isPowered(this.ui.census.pylons, it.x, it.y, def.size))
          lines.push({ text: 'No pylon reaches here yet' });
      }
      if (def.kind === 'pylon' && this.standsAlone(it, def))
        lines.push({ text: 'Too far from the other pylons to link', bad: true });
    } else if (placed.length > 1)
      lines.push({
        text: this.isLine(def) ? plural(placed.length, 'tile') : `${placed.length} × ${lower(def.name)}`,
      });
    return { lines, cost: this.costChips(placed) };
  }
  /** A pylon that would link to none of those already there. */
  standsAlone(it, def) {
    const { pylons } = this.ui.census;
    const here = { type: it.type, x: it.x, y: it.y, size: def.size };
    return pylons.length > 0 && !it.replaces?.length && !pylons.some((p) => pylonsLinked(p, here));
  }
  /** What stands in front of the output and takes nothing, or null. */
  facing(it, def) {
    if (def.kind !== 'drill' && def.kind !== 'machine') return null;
    const p = outPort(it.x, it.y, def.size, it.rot);
    const e = P.entityAt(this.game, p.x, p.y);
    const other = e && BUILDINGS[e.type];
    return other && !TAKES_ITEMS.has(other.kind) ? other : null;
  }
  isLine(def) {
    return def.kind === 'belt' || (def.kind === 'pipe' && def.size === 1);
  }
  costChips(items) {
    if (this.ui.sandbox) return [];
    return [...P.planCost(this.game, items)].map(([id, n]) => ({ id, n, short: this.game.stock[id] < n }));
  }
  planPaste(a) {
    const g = this.game,
      { bp } = this.active;
    const items = [];
    for (const it of BP.toItems(bp, a.x, a.y)) {
      const e = P.entityAt(g, it.x, it.y);
      if (e && e.type === it.type && e.x === it.x && e.y === it.y && e.rot === it.rot) {
        if (it.cfg) items.push({ ...it, ok: true, same: true });
        continue;
      }
      items.push(P.check(g, it));
    }
    const bad = items.filter((i) => !i.ok);
    const fresh = items.filter((i) => !i.same);
    this.plan = { items, bad: bad.length, note: null };
    this.showGhosts(items);
    this.ui.view.box = null;
    this.ui.view.selected = EMPTY;
    const lines = [];
    if (bad.length)
      lines.push({
        text:
          bad.length === items.length
            ? P.REASONS[bad[0].reason] || 'Cannot go here'
            : `${bad.length} of ${items.length} will not fit. ${P.REASONS[bad[0].reason] || ''}`,
        bad: true,
      });
    else lines.push({ text: fresh.length ? plural(fresh.length, 'building') : 'Already built here' });
    this.setLabel({ lines, cost: this.costChips(fresh.filter((i) => i.ok)) });
  }
  planBox(a) {
    const g = this.game,
      kind = this.active.kind,
      s = this.start;
    const box = s
      ? { x0: Math.min(s.x, a.x), y0: Math.min(s.y, a.y), x1: Math.max(s.x, a.x), y1: Math.max(s.y, a.y) }
      : { x0: a.x, y0: a.y, x1: a.x, y1: a.y };
    let ids = BP.idsInBox(g, box),
      upgrades = null,
      ghosts = [];
    if (kind === 'upgrade') {
      upgrades = [...ids].map((id) => this.upgradeFor(g.ents[id])).filter(Boolean);
      ids = new Set(upgrades.map((u) => u.id));
    }
    if (kind === 'remove')
      for (const q of g.ghosts.values()) {
        const z = BUILDINGS[q.type].size;
        if (q.x + z > box.x0 && q.x <= box.x1 && q.y + z > box.y0 && q.y <= box.y1) ghosts.push(q);
      }
    this.plan = { ids, upgrades, queued: ghosts };
    this.ui.view.ghosts = [];
    this.ui.view.box = s ? { x0: box.x0, y0: box.y0, x1: box.x1 + 1, y1: box.y1 + 1 } : null;
    this.ui.view.selected = ids;
    const n = ids.size + ghosts.length;
    if (!s && !n) return this.setLabel(null);
    const text = n
      ? `${BOX[kind]} ${ids.size === 1 && !ghosts.length ? lower(BUILDINGS[g.ents[[...ids][0]].type].name) : plural(n, 'building')}`
      : kind === 'upgrade'
        ? 'Nothing to upgrade here'
        : 'Drag over buildings';
    this.setLabel({
      lines: [{ text }],
      cost: upgrades ? this.costChips(upgrades.map((u) => ({ ...u, ok: true, replaces: [u.id] }))) : [],
    });
  }
  /** The best unlocked member of a building's family, if it is better than what is there. */
  upgradeFor(e) {
    const def = BUILDINGS[e.type];
    if (!def.family || def.family === 'junction') return null;
    let best = -1;
    for (const d of BUILDINGS)
      if (d.family === def.family && d.size === def.size && this.game.unlocked.has(d.id))
        best = Math.max(best, d.id);
    return best > e.type ? { id: e.id, type: best, x: e.x, y: e.y, rot: e.rot } : null;
  }
  planLink(a) {
    const g = this.game,
      from = g.ents[this.active.id];
    if (!from || BUILDINGS[from.type].kind !== 'launcher') {
      this.select(null);
      return;
    }
    const e = P.entityAt(g, a.x, a.y),
      { range = Infinity, flies, liquid } = BUILDINGS[from.type];
    let text = flies ? `Pick the ${liquid ? 'tanker' : 'cargo'} airfield to fly to` : 'Tap the launcher to throw to',
      bad = false,
      ok = false;
    if (
      e &&
      e.id !== from.id &&
      BUILDINGS[e.type].kind === 'launcher' &&
      !BUILDINGS[e.type].flies === !flies &&
      !BUILDINGS[e.type].liquid === !liquid
    ) {
      const d = Math.hypot(e.x - from.x, e.y - from.y);
      ok = d <= range;
      bad = !ok;
      text = ok
        ? `${flies ? 'Fly' : 'Throw'} to this one, ${Math.round(d)} tiles away`
        : `Too far: ${Math.round(d)} tiles, and the limit is ${range}`;
    }
    this.plan = { target: ok ? e : null };
    this.ui.view.ghosts = [];
    this.ui.view.box = null;
    this.ui.view.selected = new Set(ok ? [from.id, e.id] : [from.id]);
    this.setLabel({ lines: [{ text, bad }], cost: [] });
  }
  showGhosts(items) {
    this.ui.view.ghosts = items
      .filter((i) => !i.same)
      .map((i) => ({ type: i.type, x: i.x, y: i.y, rot: i.rot, ok: i.ok }));
  }

  // ---------------------------------------------------------------- doing it
  commit(single, moved) {
    const t = this.active,
      g = this.game;
    if (t.kind === 'link') {
      if (this.plan.target) {
        const f = g.ents[t.id];
        this.apply(
          [
            {
              op: 'config',
              x: f.x,
              y: f.y,
              cfg: { linkDx: this.plan.target.x - f.x, linkDy: this.plan.target.y - f.y },
            },
          ],
          'click',
        );
        this.select(null);
        this.ui.inspector.show(f.id);
      } else this.ui.sound('error');
      return;
    }
    if (t.kind !== 'build') return this.commitBox(t.kind);
    const def = this.def,
      items = this.plan.items.filter((i) => i.ok);
    if (!items.length || (this.entrance && this.plan.bad)) {
      if (this.plan.items.length) this.ui.sound('error');
      return;
    }
    const guided = def.kind === 'bridge' || def.kind === 'pipebridge';
    this.placeItems(items);
    if (guided) {
      if (this.entrance) {
        this.entrance = null;
        this.rot = items[0].rot;
      } else if (items.length === 1 && this.plan.items.length === 1) {
        const it = items[0],
          e = P.entityAt(g, it.x, it.y);
        if (!e?.link) this.entrance = { x: it.x, y: it.y, rot: it.rot }; // the sim may have paired it already as the exit of an older entrance
      } else this.rot = items[0].rot;
      this.ui.onToolChange();
    } else if (def.kind === 'belt') {
      this.tail = items[items.length - 1];
      if (items.length < 2) return;
      this.rot = this.tail.rot;
      this.ui.onToolChange();
    }
  }
  commitBox(kind) {
    const g = this.game,
      { ids, upgrades, queued } = this.plan;
    if (!ids.size && !queued?.length) {
      this.ui.sound('error');
      return;
    }
    if (kind === 'copy' || kind === 'cut') {
      const bp = BP.capture(g, ids);
      if (!bp) return;
      if (kind === 'cut') this.removeIds(ids);
      this.paste(bp);
      this.at = null; // the next pointer move brings the ghost up
      if (this.ui.touch && this.screen) this.at = this.ui.camera.toWorld(this.screen.x, this.screen.y);
    } else if (kind === 'remove') this.removeIds(ids, queued);
    else {
      const r = this.apply(
        upgrades.map(({ type, x, y, rot }) => ({ op: 'place', type, x, y, rot })),
        'place',
      );
      this.ui.toasts.show(
        r.queued
          ? `Upgrading ${plural(upgrades.length, 'building')}. ${r.queued} wait for materials.`
          : `Upgraded ${plural(upgrades.length, 'building')}`,
        { icon: 'upgrade', undo: true },
      );
    }
  }
  removeIds(ids, queued = []) {
    const g = this.game;
    const ops = [...ids]
      .map((id) => ({ op: 'remove', x: g.ents[id].x, y: g.ents[id].y }))
      .concat(queued.map((q) => ({ op: 'remove', x: q.x, y: q.y })));
    if (!ops.length) return;
    this.apply(ops, 'remove');
    if (ops.length >= 8)
      this.ui.toasts.show(`Removed ${plural(ops.length, 'building')}. The Core has the materials back.`, {
        icon: 'trash',
        undo: true,
      });
  }
  removeAt(sx, sy) {
    const e = this.entityAtScreen(sx, sy);
    if (e && e.id !== this.game.core.id) {
      if (this.ui.inspector.id === e.id) this.ui.inspector.close();
      this.removeIds(new Set([e.id]));
    }
  }
  /** Puts the copy down. When parts of it do not fit, nothing is placed until the player says to place the rest. */
  placePaste() {
    const all = this.plan?.items || [];
    const items = all.filter((i) => i.ok);
    const bad = all.length - items.length;
    if (!items.length || (bad && !this.mods.shift)) {
      this.ui.sound('error');
      if (items.length) {
        this.ui.toasts.show(`${bad} of ${all.length} do not fit here.`, {
          icon: 'copy',
          key: 'paste',
          action: { text: 'Place the rest', run: () => this.placeItems(items) },
        });
      }
      return;
    }
    this.placeItems(items);
    this.key = '';
    this.refresh();
  }
  placeItems(items) {
    const bp = this.active?.kind === 'paste' ? this.active.bp : null;
    if (bp?.ports) this.ports.keep(bp, this.anchor());
    const r = this.apply(
      BP.buildOrder(items).map((i) =>
        i.same
          ? { op: 'config', x: i.x, y: i.y, cfg: i.cfg }
          : { op: 'place', type: i.type, x: i.x, y: i.y, rot: i.rot, ...(i.cfg && { cfg: i.cfg }) },
      ),
      'place',
    );
    if (r.queued) {
      const short = [...P.planCost(this.game, items)]
        .filter(([id, n]) => this.game.stock[id] < n)
        .map(([id]) => manyOf(ITEMS[id].key))
        .slice(0, 2);
      this.ui.toasts.show(
        `Queued ${plural(r.queued, 'building')}. ${r.queued === 1 ? 'It builds' : 'They build'} once the Core has ${short.length ? 'more ' + short.join(' and ') : 'the materials'}.`,
        { icon: 'save', key: 'queued' },
      );
    }
    return r;
  }
  /** The one route by which the interface changes the world, so that everything can be undone. */
  apply(ops, sound) {
    const r = this.game.apply(ops, { ghosts: true });
    this.ui.history.push(r.inverse);
    this.ui.sound(r.done || r.queued ? sound : 'error');
    this.ui.guide.wait = 0; // point at the next thing straight away
    return r;
  }

  // ---------------------------------------------------------------- the label by the pointer
  setLabel(d) {
    if (!d || (!d.lines.length && !d.cost.length)) {
      setHidden(this.label, true);
      return;
    }
    fill(
      this.label,
      d.lines.map((l) => h(l.bad ? 'p.bad' : 'p', l.text)),
      d.cost.length
        ? h(
            'div.costs',
            d.cost
              .slice(0, 5)
              .map((c) =>
                h(
                  c.short ? 'span.cost.short' : 'span.cost',
                  gameIcon(this.ui, 'item', c.id, 18),
                  String(c.n),
                ),
              ),
          )
        : null,
    );
    setHidden(this.label, false);
    this.labelSize = null;
  }
  placeLabel() {
    const { ui } = this;
    if (this.label.hidden || !this.screen) {
      setHidden(this.reticle, true);
      return;
    }
    if (!this.labelSize) {
      this.labelSize = { w: this.label.offsetWidth * ui.scale, h: this.label.offsetHeight * ui.scale };
    }
    if (ui.touch) this.placeTouchLabel(this.labelSize);
    else {
      setHidden(this.reticle, true);
      ui.putBeside(this.label, this.screen, this.labelSize);
    }
  }
  /** Above the finger and clear of the ghost, with a cross showing which tile is meant. */
  placeTouchLabel({ w, h: height }) {
    const { ui } = this;
    // Between touches the map may have moved under the ghost, so go by where the ghost is and not by the last touch.
    const p = this.start ? this.screen : ui.camera.toScreen(this.at.x, this.at.y);
    const a = this.anchor();
    const c = ui.camera.toScreen(a.x, a.y);
    const size = this.active.kind === 'build' ? this.def.size : this.active.kind === 'paste' ? 0 : 1;
    const f = ui.freeArea();
    let y = (size ? Math.min(c.y, p.y) : p.y) - height - 52;
    if (y < f.y) y = p.y + 64;
    const x = Math.max(8, Math.min(ui.width - w - 8, p.x - w / 2));
    ui.moveTo(this.label, Math.round(x), Math.max(8, Math.min(f.y + f.h - height - 8, y)));

    setHidden(this.reticle, !size || (this.start && this.active.kind !== 'build'));
    if (!size) return;
    ui.moveTo(this.reticle, c.x, c.y);
    this.reticle.style.width = this.reticle.style.height = `${(size * ui.cam.zoom) / ui.scale}px`;
  }
}
