// Belts, tunnels, splitters, sorters and overflow gates.
//
// How it works
// - Every belt-like tile is a short queue of up to 4 items; index 0 is nearest the exit. Positions are whole units
//   (60 per tile, items at least 15 apart), so nothing drifts and a saturated belt moves exactly 8, 16 or 30 a second.
// - Tiles are processed from the exits backwards. By the time a tile moves, the one ahead has already made room, so a
//   packed line moves as one and keeps constant spacing.
// - The order and each tile's target are cached. The order is rebuilt lazily on the first tick after the layout changes.
// - A loop has no exit, so one edge of it is cut (the "seam"). The tile before a seam runs before the one it feeds:
//   it works out how far that one is certain to move and leaves its item in a pending slot, which is
//   dropped in place straight after. A completely full loop turns as one ring (see ringTurns).
// - A tile where nothing could move is "settled" and skipped until the tile ahead of it changes.
// - Feeders of one tile take turns. One that is ready but refused sets its bit in `mask`; anyone else yields if a
//   waiting side is due before them. A bit stays until that feeder gets its item in, so sleeping feeders keep their turn.
import { BELT_SLOTS } from '../data.js';
import { DX, DY, outPort } from '../geom.js';
import { BK, TILE, GAP, TAKES_ITEMS } from './constants.js';

const S = BELT_SLOTS;
const END = TILE - 1;          // furthest an item gets while it waits to leave
const NONE = 99;               // "tail position" of an empty tile: any item fits
const INV = 1 / TILE;
const { BELT, ENTRANCE, EXIT, SPLITTER, SORTER } = BK;

// Turn order at a merge. MUST_YIELD[last*32 + side*8 + waitingMask] = 1 if a waiting side is due before `side`.
const MUST_YIELD = new Uint8Array(3 * 32);
for (let last = 0; last < 3; last++) for (let side = 0; side < 3; side++) for (let m = 0; m < 8; m++) {
  const due = (s) => (s - last + 3) % 3 || 3;
  for (let s = 0; s < 3; s++) if (s !== side && (m >> s) & 1 && due(s) < due(side)) MUST_YIELD[last * 32 + side * 8 + m] = 1;
}

/** Side of a tile facing `rot` that something travelling in direction `dir` enters: 0 behind, 1 left, 2 right, 3 front. */
export const entrySide = (dir, rot) => (dir === rot ? 0 : dir === ((rot + 1) & 3) ? 1 : dir === ((rot + 3) & 3) ? 2 : 3);

// [name, type, values per entity, initial value]
const ARRAYS = [
  // public, see docs/ARCHITECTURE.md
  ['n', Uint8Array, 1, 0], ['item', Uint8Array, S, 0], ['pos', Float32Array, S, 0], ['move', Float32Array, S, 0], ['from', Uint8Array, S, 0],
  // private
  ['q', Uint8Array, S, 0],          // position in units; `pos` is always q / 60
  ['kind', Uint8Array, 1, 0],       // BK.*
  ['step', Uint8Array, 1, 0],       // units per tick
  ['slow', Uint8Array, 1, 0],       // 1 = needs the general code path
  ['settled', Uint8Array, 1, 0],
  ['changed', Int32Array, 1, -9],   // last tick anything here moved
  ['tgt', Int32Array, 3, 0],        // targets: [front, left, right]; only junctions use the last two
  ['side', Uint8Array, 3, 0],       // side of the target we enter by
  ['last', Uint8Array, 1, 2],       // side that got the last turn
  ['mask', Uint8Array, 1, 0],       // sides with an item waiting
  ['rr', Uint8Array, 1, 0],         // junctions: next output to try
  ['waiting', Uint8Array, 1, 0],    // junctions: has set bits in its targets' masks
  ['nfeed', Uint8Array, 1, 0],
  ['feed', Int32Array, 3, 0],       // belt-like feeders by side
  ['ord', Int32Array, 1, 0],        // place in the processing order
  ['pItem', Uint8Array, 1, 0], ['pQ', Uint8Array, 1, 0], ['pMove', Uint8Array, 1, 0], ['pFrom', Uint8Array, 1, 0],
];

export class Belts {
  constructor(game) {
    this.game = game;
    this.cap = 0;
    this.grow(4096);
    this.under = new Map();     // tunnel entrance id -> items under ground { len, max, n, item, q }
    this.order = new Int32Array(0);
    this.count = 0;
    this.seams = new Map();     // id of the tile before a seam -> the tiles of its loop, in order of travel
    this.touched = [];          // [tile, side, ...] merges where ringTurns claimed the turn this tick
    this.dirty = true;
    this.tick = 0;
    this.faults = 0;            // broken-invariant counter; tests check it stays 0
  }

  grow(min) {
    if (min <= this.cap) return;
    let cap = this.cap || 4096;
    while (cap < min) cap *= 2;
    for (const [name, Type, per, init] of ARRAYS) {
      const next = new Type(cap * per);
      if (this[name]) next.set(this[name]);
      if (init) next.fill(init, this.cap * per);
      this[name] = next;
    }
    this.cap = cap;
  }

  /** Forget everything about an id (it has just been created or freed). */
  reset(id) {
    for (const [name, , per, init] of ARRAYS) this[name].fill(init, id * per, id * per + per);
    this.under.delete(id);
  }

  // ------------------------------------------------------------------ layout

  setTarget(id, slot, x, y, dir) {
    const g = this.game, k = id * 3 + slot;
    this.tgt[k] = 0; this.side[k] = 0;
    if (x < 0 || y < 0 || x >= g.W || y >= g.H) return;
    const t = g.grid[y * g.W + x];
    if (!t || t === id) return;
    const e = g.ents[t];
    if (this.kind[t]) {
      const s = entrySide(dir, e.rot);
      if (s === 3 || this.kind[t] === EXIT) return;
      this.tgt[k] = t; this.side[k] = s;
    } else if (TAKES_ITEMS.has(g.def(e).kind)) this.tgt[k] = t;
  }

  /** Recompute where an entity sends its items. */
  relink(e) {
    const kind = this.kind[e.id];
    this.dirty = true;
    this.tgt.fill(0, e.id * 3, e.id * 3 + 3);
    if (kind === ENTRANCE) { this.tgt[e.id * 3] = e.link; return; }
    if (kind) {
      this.setTarget(e.id, 0, e.x + DX[e.rot], e.y + DY[e.rot], e.rot);
      if (kind >= SPLITTER) for (const [slot, turn] of [[1, 3], [2, 1]]) {
        const d = (e.rot + turn) & 3;
        this.setTarget(e.id, slot, e.x + DX[d], e.y + DY[d], d);
      }
      return;
    }
    const p = outPort(e.x, e.y, e.size, e.rot);
    this.setTarget(e.id, 0, p.x, p.y, p.dir);
  }

  feeds(id, t) { const k = id * 3, a = this.tgt; return a[k] === t || a[k + 1] === t || a[k + 2] === t; }

  /** 0 straight, 1 fed from its left only, 2 from its right only. Only belt-like feeders bend a belt. */
  bendOf(e) {
    if (this.kind[e.id] !== BELT) return 0;
    const g = this.game;
    const fed = (d) => {
      const x = e.x + DX[d & 3], y = e.y + DY[d & 3];
      if (x < 0 || y < 0 || x >= g.W || y >= g.H) return false;
      const id = g.grid[y * g.W + x];
      return id > 0 && this.kind[id] > 0 && this.feeds(id, e.id);
    };
    if (fed(e.rot + 2)) return 0;
    const l = fed(e.rot + 3), r = fed(e.rot + 1);
    return l === r ? 0 : l ? 1 : 2;
  }

  setUnder(id, distance) {
    if (distance <= 1) { this.under.delete(id); return; }
    const max = S * (distance - 1);
    this.under.set(id, { len: (distance - 1) * TILE, max, n: 0, item: new Uint8Array(max), q: new Int16Array(max) });
  }

  /** Work out the processing order. `keepTurns` is for loading a save, where waiting turns must survive. */
  rebuild(keepTurns = false) {
    const { kind, tgt, side, feed, nfeed, slow, settled, ord, mask, waiting } = this;
    const top = this.game.ents.length;
    this.dirty = false;
    this.seams.clear();
    if (this.order.length < top) this.order = new Int32Array(Math.max(1024, top * 2));
    const order = this.order;
    const left = new Uint8Array(top);       // outgoing belt edges not yet dealt with
    feed.fill(0, 0, top * 3);
    for (const a of [nfeed, settled, ord]) a.fill(0, 0, top);
    if (!keepTurns) { mask.fill(0, 0, top); waiting.fill(0, 0, top); }
    let total = 0;
    for (let id = 1; id < top; id++) {
      const k = kind[id];
      slow[id] = k > EXIT || (k === ENTRANCE && this.under.has(id)) ? 1 : 0;
      if (k) total++;
      const slots = k >= SPLITTER ? 3 : 1;
      for (let s = 0; s < slots; s++) {
        const t = tgt[id * 3 + s];
        if (!t || !kind[t]) continue;
        nfeed[t]++;
        if (k) { left[id]++; feed[t * 3 + side[id * 3 + s]] = id; }
      }
    }
    // Peel tiles whose targets are all done. A stack follows each line upstream, which keeps memory access local.
    const stack = new Int32Array(total + 1);
    const cut = new Map();                  // id -> bitmask of cut slots
    const isCut = (id, slot) => cut.size > 0 && (((cut.get(id) || 0) >> slot) & 1) === 1;
    let sp = 0, n = 0;
    for (let id = top - 1; id > 0; id--) if (kind[id] && !left[id]) stack[sp++] = id;
    const drain = () => {
      while (sp) {
        const t = stack[--sp];
        order[n++] = t; ord[t] = n;
        for (let s = 0; s < 3; s++) {
          const f = feed[t * 3 + s];
          if (!f) continue;
          if (cut.size) { const k = f * 3; if (isCut(f, tgt[k] === t ? 0 : tgt[k + 1] === t ? 1 : 2)) continue; }
          if (--left[f] === 0) stack[sp++] = f;
        }
      }
    };
    drain();
    // Whatever is left sits on or upstream of a loop.
    const seen = n < total ? new Int32Array(top) : null;
    for (let id = 1, walk = 0; n < total;) {
      while (!kind[id] || ord[id]) id++;
      walk++;
      const path = [], slots = [];
      let at = id;
      const open = (a, s) => { const t = tgt[a * 3 + s]; return t && kind[t] && !ord[t] && !isCut(a, s); };
      while (seen[at] !== walk) {
        seen[at] = walk;
        let s = 0;
        while (!open(at, s)) s++;
        path.push(at); slots.push(s);
        at = tgt[at * 3 + s];
      }
      const start = path.indexOf(at), len = path.length - start;
      // Best place to cut: between two plain belts where nothing else merges in.
      let best = start, bestScore = -1;
      for (let i = start; i < path.length && bestScore < 3; i++) {
        const a = path[i], b = path[start + (i - start + 1) % len];
        const score = kind[a] === BELT ? (kind[b] === BELT ? 2 : 1) + (nfeed[b] === 1 ? 1 : 0) : 0;
        if (score > bestScore) { bestScore = score; best = i; }
      }
      const src = path[best], dst = tgt[src * 3 + slots[best]];
      const loop = new Int32Array(len);
      for (let i = 0; i < len; i++) loop[i] = path[start + (best - start + 1 + i) % len];
      this.seams.set(src, loop);
      cut.set(src, (cut.get(src) || 0) | (1 << slots[best]));
      slow[src] = 1; slow[dst] = 1;
      if (--left[src] === 0) stack[sp++] = src;
      drain();
    }
    this.count = n;
  }

  // ------------------------------------------------------------------ putting items in

  /** Append an item at the tail. The caller has checked that there is room. */
  enter(t, side, item, q, moved) {
    const k = t * S + this.n[t]++;
    this.item[k] = item; this.q[k] = q; this.pos[k] = q * INV; this.move[k] = moved * INV; this.from[k] = side;
    this.last[t] = side;
    this.mask[t] &= ~(1 << side);
    this.settled[t] = 0;
    this.changed[t] = this.tick;
  }

  yields(t, side) { return MUST_YIELD[this.last[t] * 32 + side * 8 + this.mask[t]] === 1; }
  tail(t) { const n = this.n[t]; return n ? this.q[t * S + n - 1] : NONE; }

  /**
   * A building (drill, machine, unloader...) offers an item to a belt. Refusal joins the queue for the next gap.
   * `maxQ` is how far in the item may start; a packed belt then gets exactly one item per 15 units.
   */
  offer(t, side, item, maxQ = END) {
    const tail = this.tail(t);
    if (this.n[t] >= S || tail < GAP || this.yields(t, side)) { this.mask[t] |= 1 << side; return false; }
    const q = Math.min(maxQ, this.step[t] - 1, tail - GAP);
    this.enter(t, side, item, q, q);
    return true;
  }

  /** The feeder `id` no longer has anything to offer. */
  unwait(id) {
    for (let k = id * 3; k < id * 3 + 3; k++) { const t = this.tgt[k]; if (t && this.kind[t]) this.mask[t] &= ~(1 << this.side[k]); }
  }

  // ------------------------------------------------------------------ the tick

  update(tick) {
    if (this.dirty) this.rebuild();
    this.tick = tick;
    const { n: N, q: Q, item: I, pos: P, move: M, from: FR, step, slow, settled, changed, tgt, side, last, mask, kind, order } = this;
    const game = this.game, count = this.count, recent = tick - 1;
    for (let i = 0; i < count; i++) {
      const b = order[i];
      if (slow[b]) { this.updateSlow(b); continue; }
      let n = N[b];
      if (n === 0) continue;
      const t = tgt[b * 3];
      if (settled[b] && (t === 0 || changed[t] < recent)) continue;

      // The common case: a plain belt whose target has already moved this tick.
      const base = b * S, st = step[b], q0 = Q[base], want = q0 + st;
      const belt = t !== 0 && kind[t] !== 0;
      let lead = 0, moved = false, gone = false;
      if (want >= TILE) {
        if (belt) {
          const tn = N[t], tail = tn ? Q[t * S + tn - 1] : NONE, sd = side[b * 3];
          if (tail >= GAP && MUST_YIELD[last[t] * 32 + sd * 8 + mask[t]] === 0) {
            const p = want - TILE < tail - GAP ? want - TILE : tail - GAP;
            const k = t * S + tn;
            N[t] = tn + 1; I[k] = I[base]; Q[k] = p; P[k] = p * INV; M[k] = (TILE - q0 + p) * INV; FR[k] = sd;
            last[t] = sd; mask[t] &= ~(1 << sd); settled[t] = 0; changed[t] = tick;
            gone = true; lead = TILE + p;
          } else mask[t] |= 1 << sd;
        } else if (t !== 0 && game.insert(t, I[base])) { gone = true; lead = TILE + NONE; }
      }
      let k = base;
      if (gone) {
        moved = true;
        N[b] = --n;
        for (let j = base, end = base + n; j < end; j++) { I[j] = I[j + 1]; Q[j] = Q[j + 1]; FR[j] = FR[j + 1]; }
      } else {
        let lim = END;
        if (belt) { const tn = N[t]; if (tn) { const l = TILE - GAP + Q[t * S + tn - 1]; if (l < lim) lim = l; } }
        let q = want < lim ? want : lim;
        if (q <= q0) { q = q0; M[base] = 0; } else { moved = true; Q[base] = q; P[base] = q * INV; M[base] = (q - q0) * INV; }
        lead = q; k++;
      }
      for (const end = base + n; k < end; k++) {
        const o = Q[k];
        let q = o + st;
        if (q > lead - GAP) q = lead - GAP;
        if (q <= o) { q = o; M[k] = 0; } else { moved = true; Q[k] = q; M[k] = (q - o) * INV; }
        P[k] = q * INV;
        lead = q;
      }
      if (moved) changed[b] = tick;
      // Buildings can start accepting at any moment, so a belt facing one keeps asking.
      settled[b] = !moved && (belt || t === 0) ? 1 : 0;
    }
    const w = this.touched;
    for (let i = 0; i < w.length; i += 2) mask[w[i]] &= ~(1 << w[i + 1]);
    w.length = 0;
  }

  /** Junctions, tunnels with an underground part, and both ends of a loop's seam. */
  updateSlow(b) {
    const kind = this.kind[b];
    const u = kind === ENTRANCE ? this.under.get(b) : undefined;
    if (u) this.tunnel(b, u);
    else if (this.n[b]) {
      if (kind >= SPLITTER) this.junction(b);
      else {
        const base = b * S, q0 = this.q[base], g = this.seamRoom(b);
        this.finish(b, q0, this.send(b, 0, this.item[base], q0, TILE, g), g);
      }
    }
    if (this.pItem[b]) this.dropPending(b);
  }

  /**
   * Move an item at `q0`, on a stretch `len` long, into the target in `slot` if it gets that far this tick.
   * Returns where it now is on this stretch (>= len once it has left), or -1 if it wants to leave and cannot.
   */
  send(b, slot, item, q0, len, g) {
    const k = b * 3 + slot, t = this.tgt[k], want = q0 + this.step[b];
    if (want < len) return want;
    if (!t) return -1;
    if (!this.kind[t]) return this.game.insert(t, item) ? len + NONE : -1;
    const late = this.ord[t] > this.ord[b], sd = this.side[k];
    const tail = late && this.pItem[t] ? 0 : this.tail(t) + g;
    if (tail < GAP || this.yields(t, sd)) return -1;
    const p = Math.min(want - len, tail - GAP), moved = len - q0 + p;
    if (late) {
      this.pItem[t] = item; this.pQ[t] = p; this.pMove[t] = moved; this.pFrom[t] = sd;
      this.last[t] = sd; this.mask[t] &= ~(1 << sd); this.settled[t] = 0;
    } else this.enter(t, sd, item, p, moved);
    return len + p;
  }

  dropPending(b) {
    const q = this.pQ[b];
    if (this.n[b] < S && this.tail(b) >= q + GAP) this.enter(b, this.pFrom[b], this.pItem[b], q, this.pMove[b]);
    else { this.faults++; this.game.refund(this.pItem[b], 1); }   // cannot happen; never lose an item if it does
    this.pItem[b] = 0;
  }

  /** Where a blocked or travelling head may stand, given the tail of the belt in front of it. */
  headLimit(b, len, g) {
    const t = this.tgt[b * 3];
    if (!t || !this.kind[t] || this.kind[b] >= SPLITTER) return len - 1;
    return Math.min(len - 1, len - GAP + this.tail(t) + g);
  }

  /** Apply the result of send() to the head of tile b, then close up the rest behind it. */
  finish(b, q0, at, g, limit = this.headLimit(b, TILE, g)) {
    const base = b * S, st = this.step[b];
    let n = this.n[b], k = base, lead = at, moved = false;
    if (at < 0) { const t = this.tgt[b * 3]; if (this.kind[b] < SPLITTER && !this.under.has(b) && t && this.kind[t]) this.mask[t] |= 1 << this.side[b * 3]; }
    if (at >= TILE) {
      moved = true;
      this.n[b] = --n;
      for (let j = base; j < base + n; j++) { this.item[j] = this.item[j + 1]; this.q[j] = this.q[j + 1]; this.from[j] = this.from[j + 1]; }
    } else {
      lead = Math.max(q0, Math.min(at < 0 ? TILE : at, limit));
      this.place(k++, q0, lead);
      moved = lead > q0;
    }
    for (; k < base + n; k++) {
      const o = this.q[k], q = Math.max(o, Math.min(o + st, lead - GAP));
      this.place(k, o, q);
      if (q > o) moved = true;
      lead = q;
    }
    if (moved) this.changed[b] = this.tick;
  }
  place(k, from, to) { this.q[k] = to; this.pos[k] = to * INV; this.move[k] = (to - from) * INV; }

  tunnel(b, u) {
    const st = this.step[b];
    if (u.n) {
      const g = this.seamRoom(b), q0 = u.q[0];
      const at = this.send(b, 0, u.item[0], q0, u.len, g);
      let lead = at, k = 0;
      if (at >= u.len) {
        u.n--;
        u.item.copyWithin(0, 1, u.n + 1); u.q.copyWithin(0, 1, u.n + 1);
      } else { lead = Math.max(q0, Math.min(at < 0 ? u.len : at, this.headLimit(b, u.len, g))); u.q[0] = lead; k = 1; }
      for (; k < u.n; k++) lead = u.q[k] = Math.max(u.q[k], Math.min(u.q[k] + st, lead - GAP));
    }
    if (!this.n[b]) return;
    const base = b * S, q0 = this.q[base], want = q0 + st, tail = u.n ? u.q[u.n - 1] : NONE;
    let at = want;
    if (want >= TILE) {
      if (tail >= GAP && u.n < u.max) { const p = Math.min(want - TILE, tail - GAP); u.item[u.n] = this.item[base]; u.q[u.n++] = p; at = TILE + p; } else at = -1;
    }
    this.finish(b, q0, at, 0, Math.min(END, TILE - GAP + tail));
  }

  /** Outputs a junction's item may use, as slots 0 front, 1 left, 2 right. Never back out of the side it came in by. */
  allowed(b, item, from, slot) {
    if (slot && slot === from) return false;
    if (this.kind[b] !== SORTER) return true;
    const f = this.game.ents[b].filter;
    return (!f || f === item) === (slot === 0);       // no filter set: everything goes straight on
  }

  junction(b) {
    const base = b * S, item = this.item[base], from = this.from[base], q0 = this.q[base];
    let at = q0 + this.step[b];
    if (at >= TILE) {
      at = -1;
      const kind = this.kind[b], r = this.rr[b];
      for (let i = 0; i < 3 && at < 0; i++) {
        // Splitters rotate over all three outputs; sorters and overflow gates try the front, then alternate sides.
        const slot = kind === SPLITTER ? (r + i) % 3 : i === 0 ? 0 : 1 + ((r + i - 1) & 1);
        if (!this.allowed(b, item, from, slot)) continue;
        at = this.send(b, slot, item, q0, TILE, 0);
        if (at >= 0 && (kind === SPLITTER || slot)) this.rr[b] = kind === SPLITTER ? (slot + 1) % 3 : slot & 1;
      }
      if (at >= 0) { if (this.waiting[b]) { this.unwait(b); this.waiting[b] = 0; } } else {
        for (let slot = 0; slot < 3; slot++) {
          const t = this.tgt[b * 3 + slot];
          if (t && this.kind[t] && this.allowed(b, item, from, slot)) this.mask[t] |= 1 << this.side[b * 3 + slot];
        }
        this.waiting[b] = 1;
      }
    }
    this.finish(b, q0, at, 0, END);
  }

  // ------------------------------------------------------------------ loops

  /** For the tile before a seam: how many units the tail of its (not yet moved) target is certain to advance. */
  seamRoom(b) {
    const loop = this.seams.get(b);
    if (!loop) return 0;
    const g = this.lookahead(loop[0], b);
    return g < this.step[b] && this.n[b] === S ? Math.max(g, this.ringTurns(loop)) : g;
  }

  /** Follow the line ahead of tile t until the gaps found guarantee movement, or something uncertain is reached. */
  lookahead(t, seam) {
    let k = this.n[t] - 1;
    if (k < 0) return 0;
    const { q: Q, step } = this;
    let gaps = 0, best = step[t];
    for (;;) {
      const q = Q[t * S + k];
      if (k > 0) gaps += Q[t * S + --k] - q - GAP;
      else {
        const next = this.tgt[t * 3];
        if (t === seam) return Math.max(0, Math.min(best, gaps));
        if (this.kind[t] !== BELT || !next || !this.kind[next]) return Math.max(0, Math.min(best, gaps + END - q));
        if (this.nfeed[next] > 1) return Math.max(0, Math.min(best, gaps + Math.max(0, TILE - GAP - q)));
        if (!this.n[next]) return Math.max(0, best);
        k = this.n[next] - 1; t = next;
        gaps += TILE - GAP + Q[t * S + k] - q;
      }
      if (gaps >= best) return Math.max(0, best);
      best = Math.min(best, gaps + step[t]);
    }
  }

  /** A completely packed loop has no gap to work with, so it turns as a whole. Returns the units it turns by, or 0. */
  ringTurns(loop) {
    let g = TILE;
    for (let i = 0; i < loop.length; i++) {
      const t = loop[i], next = loop[(i + 1) % loop.length], q = this.q[t * S];
      if (this.n[t] !== S) return 0;
      const u = this.kind[t] === ENTRANCE ? this.under.get(t) : undefined;
      if (u) {
        if (u.n !== u.max || u.q[u.n - 1] + TILE - GAP !== q || this.tail(next) + u.len - GAP !== u.q[0]) return 0;
      } else if (this.tail(next) + TILE - GAP !== q) return 0;
      if (this.kind[t] >= SPLITTER) {
        let ok = false;
        for (let s = 0; s < 3; s++) if (this.tgt[t * 3 + s] === next && this.allowed(t, this.item[t * S], this.from[t * S], s)) ok = true;
        if (!ok) return 0;
      }
      g = Math.min(g, this.step[t]);
    }
    // Side feeders must not slip into the ring while it turns: give the ring the next turn at every merge.
    for (let i = 0; i < loop.length; i++) {
      const t = loop[i], next = loop[(i + 1) % loop.length];
      if (this.nfeed[next] < 2) continue;
      for (let s = 0; s < 3; s++) if (this.tgt[t * 3 + s] === next) {
        const sd = this.side[t * 3 + s];
        this.last[next] = (sd + 2) % 3; this.mask[next] |= 1 << sd;
        this.touched.push(next, sd);
      }
    }
    return g;
  }

  // ------------------------------------------------------------------ contents

  /** Hand every item in tile b (and under ground) to `take`, and empty it. */
  empty(b, take) {
    for (let k = 0; k < this.n[b]; k++) take(this.item[b * S + k], 1);
    this.n[b] = 0;
    this.emptyUnder(b, take);
  }
  emptyUnder(b, take) {
    const u = this.under.get(b);
    if (u) { for (let k = 0; k < u.n; k++) take(u.item[k], 1); u.n = 0; }
  }
}
