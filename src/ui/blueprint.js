// Blueprints: capture, rotate, flip, text codes and the saved library. No DOM.
// { name, w, h, items: [{ k: buildingKey, x, y, r: rot, c?: { recipe, filter, link: [dx, dy] } }] }
import { BUILDINGS, B, RECIPES, R, ITEMS, I } from '../data.js';
import { DX, DY } from '../geom.js';

const PREFIX = 'RWB1.';
const STORE = 'regolith.blueprints';
const MAX_ITEMS = 20000;

/** Entities whose footprint touches the box, Core excluded. Box corners are inclusive tiles. */
export function idsInBox(game, box) {
  const ids = new Set();
  const x0 = Math.max(0, Math.min(box.x0, box.x1)),
    x1 = Math.min(game.W - 1, Math.max(box.x0, box.x1));
  const y0 = Math.max(0, Math.min(box.y0, box.y1)),
    y1 = Math.min(game.H - 1, Math.max(box.y0, box.y1));
  for (let y = y0; y <= y1; y++)
    for (let x = x0, i = y * game.W + x0; x <= x1; x++, i++)
      if (game.grid[i] && game.grid[i] !== game.core.id) ids.add(game.grid[i]);
  return ids;
}

/** The settings a copy of this entity should carry, in game.apply's cfg format. */
export function configOf(game, e) {
  const cfg = {};
  if (e.recipe >= 0 && !e.auto) cfg.recipe = RECIPES[e.recipe].key;
  if (e.filter) cfg.filter = e.filter;
  if (e.keep) cfg.keep = e.keep;
  if (e.off) cfg.off = true;
  if (BUILDINGS[e.type].kind === 'launcher' && e.link && game.ents[e.link]) {
    cfg.linkDx = game.ents[e.link].x - e.x;
    cfg.linkDy = game.ents[e.link].y - e.y;
  }
  return Object.keys(cfg).length ? cfg : undefined;
}

export function capture(game, ids, name = 'Blueprint') {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const ents = [...ids].map((id) => game.ents[id]).filter((e) => e && e.id !== game.core.id);
  if (!ents.length) return null;
  for (const e of ents) {
    x0 = Math.min(x0, e.x);
    y0 = Math.min(y0, e.y);
    x1 = Math.max(x1, e.x + e.size);
    y1 = Math.max(y1, e.y + e.size);
  }
  const items = ents.map((e) => {
    const it = { k: BUILDINGS[e.type].key, x: e.x - x0, y: e.y - y0, r: e.rot };
    const cfg = configOf(game, e);
    if (BUILDINGS[e.type].kind === 'bridge') it.c = { exit: e.isExit };
    if (cfg) {
      it.c = {};
      if (cfg.recipe) it.c.recipe = cfg.recipe;
      if (cfg.filter) it.c.filter = ITEMS[cfg.filter].key;
      if (cfg.keep) it.c.keep = cfg.keep;
      if (cfg.off) it.c.off = true;
      if (cfg.linkDx !== undefined) it.c.link = [cfg.linkDx, cfg.linkDy];
    }
    return it;
  });
  items.sort((p, q) => p.y - q.y || p.x - q.x);
  return { name, w: x1 - x0, h: y1 - y0, items };
}

/** Built-in blueprints say where items go in and come out: ports [{ item, out?, x, y, r }]. */
const movePorts = (bp, move) => (bp.ports ? { ports: bp.ports.map((p) => ({ ...p, ...move(p) })) } : null);

/** A quarter turn clockwise. */
export function rotate(bp) {
  return {
    ...bp,
    w: bp.h,
    h: bp.w,
    ...movePorts(bp, (p) => ({ x: bp.h - p.y - 1, y: p.x, r: (p.r + 1) % 4 })),
    items: bp.items.map((it) => {
      const s = BUILDINGS[B[it.k]].size;
      const o = { ...it, x: bp.h - it.y - s, y: it.x, r: (it.r + 1) % 4 };
      if (it.c?.link) o.c = { ...it.c, link: [-it.c.link[1], it.c.link[0]] };
      return o;
    }),
  };
}
/** Mirror left to right. Buildings with an even width have an off-centre output, so `exact` is false when any are present. */
export function flip(bp) {
  return {
    ...bp,
    ...movePorts(bp, (p) => ({ x: bp.w - p.x - 1, r: p.r % 2 === 0 ? (p.r + 2) % 4 : p.r })),
    items: bp.items.map((it) => {
      const s = BUILDINGS[B[it.k]].size;
      const o = { ...it, x: bp.w - it.x - s, r: it.r % 2 === 0 ? (it.r + 2) % 4 : it.r };
      if (it.c?.link) o.c = { ...it.c, link: [-it.c.link[0], it.c.link[1]] };
      return o;
    }),
  };
}
export const flipIsExact = (bp) =>
  !bp.items.some((it) => {
    const d = BUILDINGS[B[it.k]];
    return d.size % 2 === 0 && ['drill', 'machine', 'container', 'pump'].includes(d.kind);
  });

/** Placement ops with the blueprint's top-left at (x, y). */
export function toItems(bp, x, y) {
  return bp.items.map((it) => {
    const p = { type: B[it.k], x: x + it.x, y: y + it.y, rot: it.r };
    if (it.c) {
      p.cfg = {};
      if (it.c.exit !== undefined) p.cfg.exit = it.c.exit;
      if (it.c.recipe) p.cfg.recipe = it.c.recipe;
      if (it.c.filter) p.cfg.filter = I[it.c.filter];
      if (it.c.keep > 0) p.cfg.keep = it.c.keep;
      if (it.c.off) p.cfg.off = true;
      if (it.c.link) {
        p.cfg.linkDx = it.c.link[0];
        p.cfg.linkDy = it.c.link[1];
      }
    }
    return p;
  });
}

/** Tunnel ends pair with whatever is behind them, so entrances go down before exits: sort along the direction of travel. */
export function buildOrder(items) {
  const along = (it) => it.x * DX[it.rot] + it.y * DY[it.rot];
  const isTunnel = (it) => BUILDINGS[it.type].kind === 'bridge';
  const tunnels = items.filter(isTunnel).sort((p, q) => along(p) - along(q));
  const launchers = items.filter((it) => BUILDINGS[it.type].kind === 'launcher');
  return [
    ...items.filter((it) => !isTunnel(it) && BUILDINGS[it.type].kind !== 'launcher'),
    ...tunnels,
    ...launchers,
  ];
}

export function costOf(bp) {
  const cost = {};
  for (const it of bp.items) {
    const c = BUILDINGS[B[it.k]].cost;
    for (const k in c) cost[k] = (cost[k] || 0) + c[k];
  }
  return cost;
}

// ---------------------------------------------------------------- text codes

const toB64 = (s) => {
  const b = new TextEncoder().encode(s);
  let o = '';
  for (let i = 0; i < b.length; i++) o += String.fromCharCode(b[i]);
  return btoa(o);
};
const fromB64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export function encode(bp) {
  const keys = [...new Set(bp.items.map((i) => i.k))];
  const items = bp.items.map((i) =>
    i.c ? [keys.indexOf(i.k), i.x, i.y, i.r, i.c] : [keys.indexOf(i.k), i.x, i.y, i.r],
  );
  return PREFIX + toB64(JSON.stringify({ n: bp.name, w: bp.w, h: bp.h, k: keys, i: items }));
}

/** Throws an Error with a message fit to show the player. Everything is checked, since codes come from other people. */
export function decode(text) {
  const t = String(text).replace(/\s+/g, '');
  if (!t.startsWith(PREFIX)) throw new Error(`That is not a blueprint code. They start with ${PREFIX}`);
  let o;
  try {
    o = JSON.parse(fromB64(t.slice(PREFIX.length)));
  } catch {
    throw new Error('The code is damaged or cut short. Copy it again in full.');
  }
  if (!o || !Array.isArray(o.k) || !Array.isArray(o.i) || !o.i.length)
    throw new Error('The blueprint is empty.');
  if (o.i.length > MAX_ITEMS) throw new Error('That blueprint is too big.');
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  let w = 0,
    h = 0;
  const items = o.i.map((a) => {
    const k = Array.isArray(a) && typeof o.k[a[0]] === 'string' ? o.k[a[0]] : '';
    if (!Object.hasOwn(B, k) || k === 'core' || !int(a[1], 0, 511) || !int(a[2], 0, 511) || !int(a[3], 0, 3))
      throw new Error('The blueprint has something in it this version does not know.');
    const it = { k, x: a[1], y: a[2], r: a[3] };
    const c = a[4];
    if (c && typeof c === 'object') {
      it.c = {};
      if (typeof c.exit === 'boolean') it.c.exit = c.exit;
      if (typeof c.recipe === 'string' && Object.hasOwn(R, c.recipe)) it.c.recipe = c.recipe;
      if (typeof c.filter === 'string' && Object.hasOwn(I, c.filter)) it.c.filter = c.filter;
      if (Array.isArray(c.link) && int(c.link[0], -512, 512) && int(c.link[1], -512, 512))
        it.c.link = [c.link[0], c.link[1]];
    }
    const s = BUILDINGS[B[k]].size;
    w = Math.max(w, it.x + s);
    h = Math.max(h, it.y + s);
    return it;
  });
  return { name: String(o.n || 'Blueprint').slice(0, 40), w, h, items };
}

// ---------------------------------------------------------------- library

export const library = {
  list: null,
  load() {
    if (this.list) return this.list;
    this.list = [];
    try {
      const raw = JSON.parse(localStorage.getItem(STORE) || '[]');
      for (const code of raw) {
        try {
          this.list.push(decode(code));
        } catch {
          /* skip one bad entry, keep the rest */
        }
      }
    } catch {
      /* storage is blocked: the library lasts for this visit only */
    }
    return this.list;
  },
  /** False if the browser would not store it. */
  save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.list.map(encode)));
      return true;
    } catch {
      return false;
    }
  },
  add(bp) {
    this.load().unshift(bp);
    return this.save();
  },
  remove(bp) {
    this.list = this.load().filter((b) => b !== bp);
    return this.save();
  },
};
