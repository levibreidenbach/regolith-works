// The tech tree: columns by dependency, grouped into tiers, joined by curved lines.
import { TECHS, T, BUILDINGS, B, RECIPES, R, ITEMS, FLUIDS, I, F } from '../data.js';
import { h, svg, fill, gameIcon, setText, setClass, setVar, setHidden, fmt, duration } from './dom.js';

const CW = 208, RH = 82, NW = 168, NH = 62, TOP = 40;
const TIERS = ['Starting out', 'Basic kits', 'Logistics kits', 'Chemical kits', 'Advanced kits', 'Orbital data'];

/** Column = longest chain inside the tier, after the previous tier's last column. Row = near the average of what it needs. */
const layout = (() => {
  const col = [], row = [], tierAt = [];
  let base = 0;
  for (let tier = 0; tier < TIERS.length; tier++) {
    const list = TECHS.filter((t) => t.tier === tier);
    const depth = (t) => Math.max(0, ...t.req.map((k) => TECHS[T[k]]).filter((q) => q.tier === tier).map((q) => depth(q) + 1));
    tierAt.push(base);
    list.forEach((t) => { col[t.id] = base + depth(t); });
    base = Math.max(...list.map((t) => col[t.id])) + 1;
  }
  for (let c = 0; c < base; c++) {
    const want = (t) => (t.req.length ? t.req.reduce((s, k) => s + (row[T[k]] ?? 2.5), 0) / t.req.length : t.id);
    const list = TECHS.filter((t) => col[t.id] === c).sort((a, b) => want(a) - want(b));
    let y = c ? Math.max(0, list.reduce((s, t) => s + want(t), 0) / list.length - (list.length - 1) / 2) : 0;
    for (const t of list) { y = Math.max(y, want(t) - 0.8); row[t.id] = y; y += 1; }
  }
  return { col, row, cols: base, rows: Math.max(...row) + 1, tierAt };
})();

export function unlockIcons(ui, t, px) {
  return t.unlocks.map((k) => gameIcon(ui, 'building', B[k], px)).concat(t.recipes.map((k) => { const r = RECIPES[R[k]], o = Object.keys(r.out)[0] || Object.keys(r.fout)[0]; return gameIcon(ui, I[o] ? 'item' : 'fluid', I[o] || F[o], px); }));
}

export const researchWindow = { title: 'Research', build(ui, body) {
  const g = ui.game, { col, row, cols, rows, tierAt } = layout;
  const at = (id) => [col[id] * CW + 16, row[id] * RH + TOP + 8];
  const W = cols * CW + 16, H = rows * RH + TOP;
  let chosen = g.research.queue[0] ?? TECHS.find((t) => g.techState(t.id) === 'available')?.id ?? 0;
  const lines = TECHS.flatMap((t) => t.req.map((k) => { const [x0, y0] = at(T[k]), [x1, y1] = at(t.id), a = x0 + NW, m = (a + x1) / 2; return `<path data-to="${t.id}" data-from="${T[k]}" d="M${a} ${y0 + NH / 2}C${m} ${y0 + NH / 2} ${m} ${y1 + NH / 2} ${x1} ${y1 + NH / 2}"/>`; }));
  const wires = h('div.wires'); wires.innerHTML = `<svg width="${W}" height="${H}" fill="none">${lines.join('')}</svg>`;
  const nodes = TECHS.map((t) => { const [x, y] = at(t.id); return h('button.tech', { 'data-tech': t.key, style: { left: x + 'px', top: y + 'px' }, onclick: () => { chosen = t.id; detail(); paint(); } }, h('span.tech-pics', unlockIcons(ui, t, 24).slice(0, 4)), h('span.tech-name', t.name), h('i.bar')); });
  const tree = h('div.tree', h('div.tree-in', { style: { width: W + 'px', height: H + 'px' } }, wires, TIERS.map((n, i) => h('span.tier', { style: { left: tierAt[i] * CW + 16 + 'px' } }, n)), nodes));
  const info = h('div.tech-info'), queue = h('div.queue');
  body.append(queue, tree, info);
  let down = null; // drag to pan with a mouse; touch scrolls natively
  tree.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') down = [e.clientX + tree.scrollLeft, e.clientY + tree.scrollTop]; });
  tree.addEventListener('pointermove', (e) => { if (down && e.buttons) { tree.scrollLeft = down[0] - e.clientX; tree.scrollTop = down[1] - e.clientY; } });
  tree.addEventListener('wheel', (e) => { if (!e.shiftKey && !e.deltaX && tree.scrollHeight <= tree.clientHeight + 2) tree.scrollLeft += e.deltaY; }, { passive: true });
  let button, costs, time;
  const detail = () => {
    const t = TECHS[chosen], st = g.techState(chosen);
    costs = h('div.costs'); time = h('p.dim');
    const missing = t.req.filter((k) => !g.techLevel[T[k]]).map((k) => TECHS[T[k]].name);
    button = h('button.btn.main', { onclick: () => { if (g.techState(chosen) === 'queued') g.unqueueTech(chosen); else g.queueTech(chosen); ui.sound('click'); detail(); paint(); } });
    const names = t.unlocks.map((k) => BUILDINGS[B[k]].name).concat(t.recipes.map((k) => ITEMS[I[k]]?.name || FLUIDS[F[k]]?.name || 'Rocket launches'));
    fill(info, h('div', h('h3', t.name), h('p', t.desc), names.length ? h('p.dim', `Unlocks ${names.join(', ')}`) : null, missing.length ? h('p.bad', `Needs ${missing.join(' and ')} first`) : null), h('div.tech-pay', costs, time, button));
    setHidden(button, st === 'done' || st === 'locked'); setText(button, st === 'queued' ? 'Take off the queue' : g.research.queue.length ? 'Add to queue' : 'Start research');
    button.disabled = st === 'available' && g.research.queue.length >= 6;
  };
  let sig = '';
  const paint = () => {
    const s = TECHS.map((t) => g.techState(t.id)[0] + g.techLevel[t.id]).join('') + chosen + g.research.queue;
    if (s === sig) return;
    sig = s;
    TECHS.forEach((t, i) => { const st = g.techState(i); nodes[i].className = `tech ${st}${i === chosen ? ' on' : ''}`; nodes[i].setAttribute('aria-label', `${t.name}, ${st}`); });
    for (const p of wires.querySelectorAll('path')) p.setAttribute('class', g.techLevel[p.dataset.from] ? 'lit' : '');
    fill(queue, h('span.dim', g.research.queue.length ? 'Queue' : 'Nothing being researched. Pick something below.'), g.research.queue.map((id) => h('button.btn', { 'aria-label': `Remove ${TECHS[id].name} from the queue`, onclick: () => { g.unqueueTech(id); detail(); paint(); } }, TECHS[id].name, svg('close', 14))));
    detail();
  };
  const c = col[chosen] * CW;
  requestAnimationFrame(() => tree.scrollTo({ left: c - tree.clientWidth / 2 + NW / 2, top: row[chosen] * RH - tree.clientHeight / 2 + NH }));
  return () => {
    paint();
    const cost = g.techCost(chosen), active = g.research.queue[0] === chosen;
    let sec = 0;
    const speed = 10 * (1 + (g.bonus.research || 0));
    const s = Object.entries(cost).map(([k, n]) => { const id = +k || I[k], left = n - (active ? g.research.paid[id] || 0 : 0), short = left - g.stock[id], inc = g.stats.rate(id, 'core') / 60; sec = Math.max(sec, left / speed, short > 0 ? short / inc : 0); return [id, n, left, short > 0]; });
    const key = s.map((x) => [x[0], Math.floor(x[2]), x[3]]).join('|');
    if (costs.sig !== key) { costs.sig = key; fill(costs, s.map(([id, n, left, short]) => h(short ? 'span.cost.short' : 'span.cost', { title: ITEMS[id].name }, gameIcon(ui, 'item', id, 22), active ? `${fmt(n - left)} of ${n}` : String(n)))); }
    const d = duration(sec);
    setText(time, g.techState(chosen) === 'done' ? 'Researched' : d ? `About ${d}` : 'The Core needs more of these items');
    nodes.forEach((n, i) => setVar(n.lastChild, '--p', g.research.queue[0] === i ? ui.researchProgress().toFixed(2) : 0));
  };
} };
