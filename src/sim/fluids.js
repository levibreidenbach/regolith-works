// Fluid networks: touching pipes, tanks and pipe tunnel ends pool one fluid. Placing merges at once; removing marks the
// network, and flush() splits it when the batch is over (or before the next question about it).
import { BUILDINGS } from '../data.js';
import { sideTiles } from '../geom.js';

const DRY = 1e-9;
/** asked: what machines wanted last tick. share: how much of that there is for each of them now. */
export const newNet = (fluid, amount, asked = 0) => ({ fluid, amount, volume: 0, asked, share: 1, call: 0 });
const isPipe = (def) => def.kind === 'pipe' || def.kind === 'pipebridge';

export class Fluids {
  constructor(game) { this.game = game; this.nets = new Map(); this.members = new Map(); this.next = 1; this.torn = new Set(); this.calls = 0; }

  /** Entity across one side of a footprint, if it is a pipe that joins on that side. */
  around(x, y, size, only) {
    const g = this.game, out = [];
    for (let d = 0; d < 4; d++) {
      if (only !== undefined && only !== d) continue;
      for (const [tx, ty] of sideTiles(x, y, size, d)) {
        if (tx < 0 || ty < 0 || tx >= g.W || ty >= g.H) continue;
        const p = g.ents[g.grid[ty * g.W + tx]];
        if (!p || !isPipe(BUILDINGS[p.type]) || out.includes(p)) continue;
        // A tunnel end only opens on the side opposite its direction, which must face us.
        if (BUILDINGS[p.type].kind === 'pipebridge' && ((p.rot + 2) & 3) !== ((d + 2) & 3)) continue;
        out.push(p);
      }
    }
    return out;
  }
  joins(def, x, y, rot, link) {
    const out = this.around(x, y, def.size, def.kind === 'pipebridge' ? (rot + 2) & 3 : undefined);
    if (link) out.push(this.game.ents[link]);
    return out;
  }
  /** Would a pipe here connect two different fluids? */
  conflict(def, x, y, rot, link) {
    this.flush();
    let fluid = 0;
    for (const p of this.joins(def, x, y, rot, link)) {
      const n = this.nets.get(p.net);
      if (!n || n.amount <= DRY) continue;
      if (fluid && fluid !== n.fluid) return true;
      fluid = n.fluid;
    }
    return false;
  }

  create(fluid = 0, amount = 0) { const id = this.next++; this.nets.set(id, newNet(fluid, amount)); this.members.set(id, new Set()); return id; }
  addTo(id, e) { this.members.get(id).add(e.id); this.nets.get(id).volume += BUILDINGS[e.type].volume; e.net = id; }

  add(e) {
    this.addTo(this.create(), e);
    for (const p of this.joins(BUILDINGS[e.type], e.x, e.y, e.rot, e.link)) this.merge(e.net, p.net);
  }
  merge(a, b) {
    if (a === b) return;
    const sa = this.members.get(a).size, sb = this.members.get(b).size;
    if (sb > sa || (sb === sa && b < a)) [a, b] = [b, a];
    const na = this.nets.get(a), nb = this.nets.get(b);
    if (na.amount <= DRY && nb.fluid) na.fluid = nb.amount > DRY || !na.fluid ? nb.fluid : na.fluid;
    na.amount += nb.amount; na.volume += nb.volume; na.asked += nb.asked;
    for (const id of this.members.get(b)) { this.members.get(a).add(id); this.game.ents[id].net = a; }
    if (this.torn.delete(b)) this.torn.add(a);
    this.nets.delete(b); this.members.delete(b);
  }
  remove(e) {
    const n = this.nets.get(e.net), m = this.members.get(e.net), v = BUILDINGS[e.type].volume;
    n.amount -= n.amount * v / n.volume; n.volume -= v;
    m.delete(e.id);
    if (!m.size) { this.nets.delete(e.net); this.members.delete(e.net); this.torn.delete(e.net); } else this.torn.add(e.net);
    e.net = 0;
  }
  tear(e) { this.torn.add(e.net); }

  flush() {
    if (!this.torn.size) return;
    const g = this.game;
    for (const id of [...this.torn].sort((a, b) => a - b)) {
      const old = this.nets.get(id), todo = this.members.get(id), { amount, volume } = old;
      let into = id, first = true;
      const ids = [...todo].sort((a, b) => a - b), done = new Set();
      for (const start of ids) {
        if (done.has(start)) continue;
        if (!first) into = this.create(old.fluid);
        else { this.members.set(id, new Set()); old.volume = 0; first = false; }
        const stack = [start];
        done.add(start);
        while (stack.length) {
          const e = g.ents[stack.pop()];
          this.addTo(into, e);
          for (const p of this.joins(BUILDINGS[e.type], e.x, e.y, e.rot, e.link)) if (!done.has(p.id)) { done.add(p.id); stack.push(p.id); }
        }
        const n = this.nets.get(into);
        n.amount = amount * n.volume / volume;
      }
    }
    this.torn.clear();
  }

  /** Pipes touching a building: any of them may supply it, those at its front also take what it makes. */
  ports(e) {
    const front = this.around(e.x, e.y, e.size, e.rot), rest = [];
    for (let d = 1; d < 4; d++) for (const p of this.around(e.x, e.y, e.size, (e.rot + d) & 3)) if (!rest.includes(p)) rest.push(p);
    const side = rest.slice();
    for (const p of front) if (!rest.includes(p)) rest.push(p);
    return { front, side, all: rest };
  }
  /** Called before machines take anything. When a fluid is short everyone gets the same share, not just the oldest machines. */
  ration() { for (const n of this.nets.values()) { n.share = n.asked > n.amount ? n.amount / n.asked : 1; n.asked = 0; } }
  /** Take a machine's share of a fluid. */
  draw(rt, fluid, want) {
    let got = 0;
    const call = ++this.calls;
    for (const p of rt.pin) {
      const n = this.nets.get(p.net);
      if (!n || n.fluid !== fluid || n.call === call) continue;
      n.call = call; n.asked += want - got;
      const take = Math.min(n.amount, (want - got) * n.share);
      n.amount -= take; got += take;
      if (got >= want) break;
    }
    return got;
  }
  /** For generators, which do not wait for a share: a shortage must not take the power down with it. */
  pull(rt, fluid, want) {
    let got = 0;
    for (const p of rt.pin) {
      const n = this.nets.get(p.net);
      if (!n || n.fluid !== fluid) continue;
      const take = Math.min(n.amount, want - got);
      n.amount -= take; got += take;
      if (got >= want) break;
    }
    return got;
  }
  /** `needs`: what the building runs on. A supply line that has run dry for a moment stays a supply line. */
  push(rt, fluid, amount, needs) {
    let sent = 0;
    for (const p of rt.pout) {
      const n = this.nets.get(p.net);
      if (!n || (n.fluid !== fluid && (n.amount > DRY || needs?.includes(n.fluid)))) continue;
      const put = Math.min(n.volume - n.amount, amount - sent);
      if (put <= 0) continue;
      n.fluid = fluid; n.amount += put; sent += put;
      if (sent >= amount) break;
    }
    return sent;
  }
}
export { isPipe };
