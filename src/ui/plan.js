// Turns a drag into a list of placements. Pure functions over the game state: no DOM, so they run in Node tests.
// A plan is { items: [{type, x, y, rot, cfg?, ok, reason}], note? }. Tiles that already hold the right thing are left out.
import { BUILDINGS, B, ORES, ITEMS, FLUIDS } from '../data.js';
import { DX, DY, outPort } from '../geom.js';

const BELTISH = new Set(['belt', 'splitter', 'sorter', 'overflow', 'bridge']);
const JUNCTIONS = new Set(['splitter', 'sorter', 'overflow']);
const MAX_ROW = 80;

export const REASONS = {
  blocked: 'Something is in the way',
  terrain: 'Rock is in the way',
  ore: 'Needs ore under it',
  water: 'Needs a lake',
  bounds: 'Edge of the map',
  fluids: 'Would mix two fluids',
  locked: 'Not researched yet',
};

export function entityAt(game, x, y) {
  if (x < 0 || y < 0 || x >= game.W || y >= game.H) return null;
  const id = game.grid[y * game.W + x];
  return id ? game.ents[id] : null;
}

/** canPlace, except that being short of items is not a failure: the placement queues instead. */
export function check(game, item) {
  const c = game.canPlace(item.type, item.x, item.y, item.rot);
  item.ok = c.ok || c.reason === 'cost';
  item.reason = item.ok ? null : c.reason;
  item.replaces = c.replaces || [];
  return item;
}

/** What a plan costs after refunds for anything it replaces: Map(itemId -> n), n > 0 only. */
export function planCost(game, items) {
  const cost = new Map();
  const add = (def, sign) => {
    for (const k in def.cost) {
      const id = ITEMS.findIndex((d) => d && d.key === k);
      cost.set(id, (cost.get(id) || 0) + sign * def.cost[k]);
    }
  };
  const refunded = new Set();
  for (const it of items) {
    if (!it.ok) continue;
    add(BUILDINGS[it.type], 1);
    for (const id of it.replaces || [])
      if (!refunded.has(id) && game.ents[id]) {
        refunded.add(id);
        add(BUILDINGS[game.ents[id].type], -1);
      }
  }
  for (const [id, n] of cost) if (n <= 0) cost.delete(id);
  return cost;
}

// ---------------------------------------------------------------- L-shaped paths

/** Tiles from a to b, first along `axis` ('h' or 'v'). Each tile faces the way it leads; the corner faces the second leg. */
export function lPath(a, b, axis, rot = 0) {
  const path = [];
  const sx = Math.sign(b.x - a.x),
    sy = Math.sign(b.y - a.y);
  const hd = sx > 0 ? 0 : 2,
    vd = sy > 0 ? 1 : 3;
  if (!sx && !sy) return [{ x: a.x, y: a.y, dir: rot, leg: 0 }];
  let { x, y } = a;
  const legs =
    axis === 'h'
      ? [
          [sx, 0, hd, Math.abs(b.x - a.x)],
          [0, sy, vd, Math.abs(b.y - a.y)],
        ]
      : [
          [0, sy, vd, Math.abs(b.y - a.y)],
          [sx, 0, hd, Math.abs(b.x - a.x)],
        ];
  legs.forEach(([dx, dy, dir, n], leg) => {
    for (let i = 0; i < n; i++) {
      path.push({ x, y, dir, leg });
      x += dx;
      y += dy;
    }
  });
  const last = path[path.length - 1];
  path.push({ x, y, dir: last.dir, leg: last.leg });
  return path;
}

/** Best unlocked member of the tunnel family that is no better than the belt being laid. */
function tunnelFor(game, beltType) {
  const tier = +BUILDINGS[beltType].key.slice(-1) || 1;
  for (let t = tier; t > 0; t--) if (game.unlocked.has(B['bridge' + t])) return B['bridge' + t];
  return -1;
}

/** Bridges runs of obstacles. cells: [{x,y,dir,leg,state}] where state is 'free' | 'keep' | 'cross'. Marks 'in' / 'out' / 'under'. */
function bridgeRuns(cells, range, allowed) {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].state !== 'cross') continue;
    let j = i;
    const leg = cells[i].leg;
    const cross = (k) => cells[k] && cells[k].leg === leg && cells[k].state === 'cross';
    while (cross(j + 1) || cross(j + 2)) j++;
    const a = cells[i - 1],
      b = cells[j + 1];
    // The tile before a run at the start of the second leg is the last tile of the first leg, which faces the wrong way.
    const good =
      allowed &&
      a &&
      b &&
      a.state === 'free' &&
      b.state === 'free' &&
      a.leg === leg &&
      b.leg === leg &&
      a.dir === b.dir &&
      j + 1 - (i - 1) <= range;
    if (good) {
      a.state = 'in';
      b.state = 'out';
      for (let k = i; k <= j; k++) cells[k].state = 'under';
    } else for (let k = i; k <= j; k++) if (cells[k].state === 'cross') cells[k].state = 'bad';
    i = j;
  }
}

function classifyBelt(game, type, path, trimEnd, carryOn) {
  const cells = path.map((p) => ({ ...p, state: 'free' }));
  const bridge = tunnelFor(game, type);
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const e = entityAt(game, c.x, c.y);
    const isLast = i === cells.length - 1;
    if (!e) {
      check(game, Object.assign(c, { type, rot: c.dir }));
      if (!c.ok) c.state = 'cross';
      continue;
    }
    const kind = BUILDINGS[e.type].kind;
    if (kind === 'belt') {
      const corner = i > 0 && cells[i - 1].dir !== c.dir;
      if (e.rot === c.dir) c.state = 'free';
      else if (cells.length === 1) c.state = 'free';
      else if (i === 0) c.state = !carryOn && startsBranch(game, e, c.dir) ? 'branch' : 'free';
      else if (isLast && trimEnd)
        c.state = (e.rot + 2) % 4 === c.dir && cells[i - 1].reversed ? 'free' : 'drop';
      else if ((e.rot + 2) % 4 === c.dir) {
        c.state = 'free';
        c.reversed = true;
      } else c.state = corner ? 'free' : 'cross';
    } else if (kind === 'bridge' && e.rot === c.dir) {
      c.state = 'keep';
      c.upgrade =
        bridge >= 0 && bridge !== e.type && BUILDINGS[bridge].speed > BUILDINGS[e.type].speed ? bridge : -1;
      const partner = e.link && !e.isExit ? game.ents[e.link] : null;
      if (partner) {
        const j = cells.findIndex(
          (q, k) => k > i && q.x === partner.x && q.y === partner.y && q.leg === c.leg,
        );
        if (j > 0) {
          for (let k = i + 1; k < j; k++) cells[k].state = 'under';
          i = j - 1;
        }
      }
    } else if (JUNCTIONS.has(kind) && cells.length > 1) c.state = isLast ? 'drop' : 'keep';
    else if (JUNCTIONS.has(kind))
      c.state = 'free'; // a single belt put on a splitter takes its place
    else c.state = isLast && kind === 'bridge' ? 'drop' : 'cross';
  }
  // Skipped cells keep the state set above; bridge what is left.
  bridgeRuns(cells, bridge >= 0 ? BUILDINGS[bridge].range : 0, bridge >= 0);
  return { cells, bridge };
}

/** Dragging sideways off a belt that is already feeding something branches it with a splitter instead of breaking the line. */
function startsBranch(game, e, dir) {
  if ((e.rot + dir) % 2 === 0 || !game.unlocked.has(B.splitter)) return false;
  const next = entityAt(game, e.x + DX[e.rot], e.y + DY[e.rot]);
  if (!next) return false;
  return !(BELTISH.has(BUILDINGS[next.type].kind) && next.rot === (e.rot + 2) % 4);
}

const inside = (e, p) => p.x >= e.x && p.y >= e.y && p.x < e.x + e.size && p.y < e.y + e.size;

/**
 * A belt from tile a to tile b. `axis` is the way the drag set off; the other bend is used when it avoids an obstacle.
 * Starting on a machine starts from its output, ending on a building stops at its edge.
 * `carryOn` is true when `a` is where the last drag ended: the line then simply goes on from there, round a corner if need be.
 */
export function planBelt(game, type, a, b, axis = 'h', rot = 0, carryOn = false) {
  const from = entityAt(game, a.x, a.y),
    to = entityAt(game, b.x, b.y);
  const solid = (e) => e && !BELTISH.has(BUILDINGS[e.type].kind);
  let start = a;
  if (solid(from) && !(to && to.id === from.id) && from.id !== game.core.id) {
    const p = outPort(from.x, from.y, from.size, from.rot);
    start = { x: p.x, y: p.y };
    if (start.x === b.x && start.y === b.y) rot = p.dir;
  }
  const build = (ax) => {
    let path = lPath(start, b, ax, rot);
    if (solid(from) && from.id === game.core.id) path = path.filter((p) => !inside(from, p));
    if (solid(to) && path.length > 1) path = path.filter((p) => !inside(to, p));
    if (from && BUILDINGS[from.type].kind !== 'belt' && !solid(from) && path.length > 1) path.shift();
    const { cells, bridge } = classifyBelt(game, type, path, true, carryOn);
    const items = [];
    let bad = 0,
      note = null;
    for (const c of cells) {
      if (c.state === 'under' || c.state === 'drop') continue;
      if (c.state === 'keep') {
        if (c.upgrade >= 0) items.push(check(game, { type: c.upgrade, x: c.x, y: c.y, rot: c.dir }));
        continue;
      }
      if (c.state === 'bad') {
        bad++;
        items.push({
          type,
          x: c.x,
          y: c.y,
          rot: c.dir,
          ok: false,
          reason: c.reason || 'blocked',
          replaces: [],
        });
        continue;
      }
      let t = type,
        r = c.dir;
      const e = entityAt(game, c.x, c.y);
      if (c.state === 'in' || c.state === 'out') {
        t = bridge;
        note = 'Tunnels under what is in the way';
      }
      if (c.state === 'branch') {
        t = B.splitter;
        r = e.rot;
        note = 'Branches off with a splitter';
      }
      if (e && e.type === t && e.rot === r) continue;
      const it = check(game, { type: t, x: c.x, y: c.y, rot: r });
      if (!it.ok) bad++;
      items.push(it);
    }
    if (bad && bridge < 0 && items.some((i) => i.reason === 'blocked'))
      note = 'Research tunnels to cross this';
    return { items, bad, note };
  };
  const first = build(axis);
  if (!first.bad || a.x === b.x || a.y === b.y) return first;
  const other = build(axis === 'h' ? 'v' : 'h');
  return other.bad < first.bad ? other : first;
}

/** A pipe tunnel end joins pipes on one side only, away from where it leads. Is `p` on that side of it? */
function joinsTunnel(e, p) {
  if (!e || BUILDINGS[e.type].kind !== 'pipebridge') return true;
  return p.x === e.x - DX[e.rot] && p.y === e.y - DY[e.rot];
}

/** Pipes: like belts without direction. Existing pipes are reused, obstacles are tunnelled under. */
export function planPipe(game, type, a, b, axis = 'h') {
  const isPipe = (e) => e && BUILDINGS[e.type].kind === 'pipe';
  const from = entityAt(game, a.x, a.y),
    to = entityAt(game, b.x, b.y);
  const bridge = game.unlocked.has(B.pipe_bridge) ? B.pipe_bridge : -1;
  const build = (ax) => {
    let path = lPath(a, b, ax);
    if (path.length > 1)
      path = path.filter(
        (p) => !(from && !isPipe(from) && inside(from, p)) && !(to && !isPipe(to) && inside(to, p)),
      );
    const cells = path.map((p) => {
      const e = entityAt(game, p.x, p.y);
      const c = check(game, { ...p, type, rot: 0 });
      c.state = isPipe(e) ? 'keep' : c.ok || c.reason === 'fluids' ? 'free' : 'cross';
      return c;
    });
    bridgeRuns(cells, bridge >= 0 ? BUILDINGS[bridge].range : 0, bridge >= 0);
    const items = [],
      nets = new Set();
    let bad = 0,
      note = null;
    for (const c of cells) {
      if (c.state === 'under') continue;
      if (c.state === 'keep') {
        touchFluid(game, c, nets, true);
        continue;
      }
      let it = { type, x: c.x, y: c.y, rot: 0, ok: c.ok, reason: c.reason, replaces: c.replaces || [] };
      if (c.state === 'in' || c.state === 'out') {
        it = check(game, { type: bridge, x: c.x, y: c.y, rot: c.state === 'in' ? c.dir : (c.dir + 2) % 4 });
        note = 'Tunnels under what is in the way';
      } else touchFluid(game, c, nets, false);
      if (c.state === 'bad') it.ok = false;
      if (!it.ok) bad++;
      items.push(it);
    }
    const fluids = new Set([...nets].map((n) => game.nets.get(n)?.fluid).filter(Boolean));
    if (fluids.size > 1) {
      // each tile is fine alone, but together they would join two networks
      for (const it of items) {
        it.ok = false;
        it.reason = 'fluids';
      }
      bad = items.length;
      note = `Would mix ${[...fluids].map((f) => FLUIDS[f].name.toLowerCase()).join(' and ')}`;
    }
    // Starting or ending on a tunnel end from the wrong side looks joined up, but nothing would flow.
    const loose =
      path.length > 0 && (!joinsTunnel(from, path[0]) || !joinsTunnel(to, path[path.length - 1])) && !bad;
    if (loose) note = 'The tunnel end does not join on this side';
    return { items, bad, note, loose };
  };
  const first = build(axis);
  if ((!first.bad && !first.loose) || a.x === b.x || a.y === b.y) return first;
  const other = build(axis === 'h' ? 'v' : 'h');
  return other.bad < first.bad || (first.loose && !other.bad && !other.loose) ? other : first;
}
function touchFluid(game, p, nets, self) {
  if (self) {
    const e = entityAt(game, p.x, p.y);
    if (e?.net) nets.add(e.net);
    return;
  }
  for (let d = 0; d < 4; d++) {
    const e = entityAt(game, p.x + DX[d], p.y + DY[d]);
    if (e?.net && BUILDINGS[e.type].kind === 'pipe') nets.add(e.net);
  }
}

// ---------------------------------------------------------------- rows, pylons, tunnels

/** A gapless row or column of any other building, from anchor a towards anchor b. */
export function planRow(game, type, a, b, rot, cfg) {
  const s = BUILDINGS[type].size;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const n = Math.min(MAX_ROW, Math.floor((Math.abs(horizontal ? dx : dy) + s * 0.5) / s) + 1);
  const step = Math.sign(horizontal ? dx : dy) * s;
  const items = [];
  for (let i = 0; i < n; i++) {
    const x = a.x + (horizontal ? step * i : 0),
      y = a.y + (horizontal ? 0 : step * i);
    const e = entityAt(game, x, y);
    if (e && e.type === type && e.x === x && e.y === y && e.rot === rot && n > 1) continue;
    items.push(check(game, { type, x, y, rot, cfg }));
  }
  return { items, bad: items.filter((i) => !i.ok).length, note: null };
}

/** Furthest spacing at which two pylons of this type still link and their covered squares still touch. */
export function pylonSpacing(def) {
  return Math.min(def.link, def.cover * 2 + def.size);
}

/** Pylons from a to b, round whichever corner leaves them a free way. */
export function planPylons(game, type, a, b, axis, rot = 0) {
  const first = pylonLine(game, type, a, b, axis, rot);
  if (!first.bad || a.x === b.x || a.y === b.y) return first;
  const other = pylonLine(game, type, a, b, axis === 'h' ? 'v' : 'h', rot);
  return other.bad < first.bad ? other : first;
}
/** Pylons along an L path as far apart as they can be, stepping back when the ideal tile is taken. */
function pylonLine(game, type, a, b, axis, rot) {
  const def = BUILDINGS[type],
    gap = pylonSpacing(def);
  const path = lPath(a, b, axis);
  if (path.length === 1) {
    const items = [check(game, { type, x: a.x, y: a.y, rot })];
    return { items, bad: items[0].ok ? 0 : 1, note: null };
  }
  const items = [];
  const dist = (p, q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));
  const near = (p, q) => dist(p, q) <= gap && Math.hypot(p.x - q.x, p.y - q.y) <= Math.max(gap, def.link);
  const free = (p) => {
    for (const it of items) if (dist(it, p) < def.size) return null;
    const it = check(game, { type, x: p.x, y: p.y, rot });
    return it.ok ? it : null;
  };
  const start = entityAt(game, a.x, a.y);
  let at = 0,
    last = path[0];
  if (!(start && BUILDINGS[start.type].kind === 'pylon')) {
    let i = 0,
      it = null;
    while (i < path.length && !(it = free(path[i]))) i++;
    if (!it) return { items: [check(game, { type, x: a.x, y: a.y, rot })], bad: 1, note: null };
    items.push(it);
    at = i;
    last = path[i];
  }
  while (at < path.length - 1) {
    let far = at;
    while (far + 1 < path.length && near(path[far + 1], last)) far++;
    const end = far === path.length - 1;
    if (end && dist(path[far], last) <= def.cover) break; // the end is covered already
    let i = far,
      it = null;
    while (i > at && !(it = free(path[i]))) i--;
    if (!it) {
      items.push({ type, x: path[far].x, y: path[far].y, rot, ok: false, reason: 'blocked', replaces: [] });
      return { items, bad: 1, note: 'No free tile within reach of the last pylon' };
    }
    items.push(it);
    at = i;
    last = path[i];
    if (end) break;
  }
  return { items, bad: items.filter((i) => !i.ok).length, note: null };
}

/** The exit for a tunnel whose entrance is at `a` facing rot: the pointer is snapped to the line and to the range. */
export function snapExit(def, a, rot, p) {
  const along = (p.x - a.x) * DX[rot] + (p.y - a.y) * DY[rot];
  const d = Math.max(1, Math.min(def.range, along));
  return { x: a.x + DX[rot] * d, y: a.y + DY[rot] * d };
}
/** Belt tunnel ends both face the way items travel. Pipe tunnel ends face each other. */
export function exitRot(def, rot) {
  return def.kind === 'pipebridge' ? (rot + 2) % 4 : rot;
}

/**
 * Where a tunnel from `a` comes up when the player points at `p`. It heads whichever way the pointer is (or `rot` if it is
 * on the entrance), and if that tile is taken it carries on under the obstacle to the first free one in range.
 */
export function aimExit(game, type, a, rot, p) {
  const def = BUILDINGS[type],
    dx = p.x - a.x,
    dy = p.y - a.y;
  if (dx || dy) rot = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3;
  const first = snapExit(def, a, rot, p),
    d0 = Math.abs(first.x - a.x) + Math.abs(first.y - a.y);
  let exit = null;
  for (let d = d0; d <= def.range; d++) {
    const it = check(game, { type, x: a.x + DX[rot] * d, y: a.y + DY[rot] * d, rot: exitRot(def, rot) });
    exit ||= it;
    if (it.ok) return { rot, exit: it, note: null };
    if (it.reason !== 'blocked' && it.reason !== 'terrain') break;
  }
  return {
    rot,
    exit,
    note:
      exit.reason === 'blocked' || exit.reason === 'terrain'
        ? `No free tile in reach. This tunnel goes under ${def.range - 1} tiles`
        : null,
  };
}

export function planTunnel(game, type, a, b, rot) {
  if (a.x !== b.x || a.y !== b.y) {
    const aim = aimExit(game, type, a, rot, b);
    const items = [check(game, { type, x: a.x, y: a.y, rot: aim.rot }), aim.exit];
    return { items, bad: items.filter((i) => !i.ok).length, note: aim.note, rot: aim.rot };
  }
  const items = [check(game, { type, x: a.x, y: a.y, rot })];
  return { items, bad: items[0].ok ? 0 : 1, note: null, rot };
}

// ---------------------------------------------------------------- hints for a single building

/** What a drill placed here would dig: { item, perSec } or null. Uses the most common ore under it. */
export function drillYield(game, type, x, y) {
  const def = BUILDINGS[type],
    count = {};
  for (let j = 0; j < def.size; j++)
    for (let i = 0; i < def.size; i++) {
      if (x + i < 0 || y + j < 0 || x + i >= game.W || y + j >= game.H) continue;
      const o = game.ore[(y + j) * game.W + x + i];
      if (o && ORES[o].item) count[o] = (count[o] || 0) + 1;
    }
  const best = Object.keys(count).sort((p, q) => count[q] - count[p])[0];
  return best
    ? {
        item: ITEMS.findIndex((d) => d && d.key === ORES[best].item),
        tiles: count[best],
        perSec: count[best] * def.rate * (1 + (game.bonus?.mining || 0)),
      }
    : null;
}

/** True if any pylon covers the footprint. Pylon list is passed in so callers can cache it. */
export function isPowered(pylons, x, y, size) {
  for (const p of pylons) {
    const c = BUILDINGS[p.type].cover;
    if (x + size > p.x - c && x < p.x + p.size + c && y + size > p.y - c && y < p.y + p.size + c) return true;
  }
  return false;
}
