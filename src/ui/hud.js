// The strip along the top (goal, stock, power, problems, speed) and the first-steps guide that highlights the next control.
import { GOALS, ITEMS, I, B, T, BUILDINGS, ORES } from '../data.js';
import { h, svg, fill, gameIcon, setText, setClass, setHidden, setVar, fmt, kw } from './dom.js';
import { settings, remember } from './settings.js';

const SPEEDS = [0, 1, 2, 4];
const ORE_FOR = { drill1: 'iron_ore', copper_plate: 'copper_ore', brick: 'stone', burner: 'coal', titanium_plate: 'titanium_ore', plastic: 'crude' };

export class Hud {
  constructor(ui) {
    this.ui = ui;
    this.goalText = h('strong'); this.goalCount = h('span.count'); this.goalHint = h('p'); this.goalReward = h('div.costs'); this.goalBar = h('i.bar');
    this.goalFind = h('button.btn', { onclick: () => { if (ui.compact) this.toggleGoal(); ui.findOre(ORE_FOR[GOALS[ui.game.goal].what]); } }, 'Show me where');
    this.goal = h('section.goal', { 'aria-label': 'Goal' }, h('button.goal-head', { onclick: () => this.toggleGoal() }, this.goalText, this.goalCount, svg('chevron', 18), this.goalBar), h('div.goal-more', this.goalHint, this.goalReward, this.goalFind));
    this.stock = h('button.stock', { 'aria-label': 'Core contents', onclick: () => ui.windows.toggle('stock') });
    this.powerText = h('span'); this.powerBar = h('i.bar');
    this.power = h('button.chip', { 'aria-label': 'Power', onclick: () => ui.windows.toggle('production') }, svg('bolt', 18), this.powerText, this.powerBar);
    this.alertText = h('span');
    this.alert = h('button.chip.alerts', { 'aria-label': 'Buildings with a problem. Show the next one', onclick: () => this.nextProblem() }, svg('alert', 18), this.alertText);
    this.speedBtns = SPEEDS.map((s) => h('button', { 'aria-label': s ? `Speed ${s}×` : 'Pause', onclick: () => ui.setSpeed(s) }, s ? s + '×' : svg('pause', 18)));
    this.speedOne = h('button.round.speed-one', { 'aria-label': 'Game speed', onclick: () => ui.setSpeed(SPEEDS[(SPEEDS.indexOf(ui.actions.getSpeed()) + 1) % 4]) });
    this.eye = h('button.round.big', { onclick: () => ui.toggleStatus() }, svg('eye', 24), h('span', 'Labels'));
    ui.root.append(h('header.top', h('button.round.menu-btn', { 'aria-label': 'Menu', onclick: () => ui.windows.toggle('menu') }, svg('menu')), this.goal, this.stock, h('div.readouts', this.power, this.alert), h('div.speed', this.speedBtns), this.speedOne),
      h('div.side', h('button.round.big', { onclick: () => ui.windows.toggle('map') }, svg('map', 24), h('span', 'Map')), this.eye));
    this.reset();
  }
  reset() { this.last = null; this.activity = new Float64Array(ITEMS.length); this.pickAt = 0; this.shown = ''; this.chips = []; this.goalSig = -1; this.at = 0; }
  toggleGoal() { remember({ goalOpen: !settings.goalOpen }); this.refresh(0); }

  refreshGoal() {
    const { game } = this.ui, goal = GOALS[game.goal];
    setClass(this.goal, 'open', settings.goalOpen);
    if (this.goalSig !== game.goal) {
      this.goalSig = game.goal;
      const r = Object.entries(goal?.reward || {});
      setText(this.goalText, goal ? goal.text : 'Every goal done');
      fill(this.goalReward, r.length ? 'Reward' : null, r.map(([k, n]) => h('span.cost', gameIcon(this.ui, 'item', I[k], 20), String(n))));
      setHidden(this.goalFind, !goal || !ORE_FOR[goal.what]);
    }
    setText(this.goalHint, goal ? goal.hint : 'The planet is yours. Keep building.');
    const p = goal ? game.goalProgress() : { have: 1, need: 1 };
    setText(this.goalCount, p.need > 1 ? `${fmt(Math.min(p.have, p.need))}/${fmt(p.need)}` : '');
    setVar(this.goalBar, '--p', Math.min(1, p.have / (p.need || 1)).toFixed(3));
  }
  /** Pinned items first, then whatever has been moving most lately. */
  refreshStock(now) {
    const g = this.ui.game, act = this.activity;
    if (now > this.pickAt) {
      this.pickAt = now + 2;
      if (this.last) for (let i = 1; i < ITEMS.length; i++) act[i] = act[i] * 0.9 + Math.abs(g.stock[i] - this.last[i]);
      this.last = Float64Array.from(g.stock);
      const w = this.ui.width, n = w >= 1500 ? 8 : w >= 1180 ? 6 : w >= 700 ? 5 : 3;
      const pins = settings.pins.map((k) => I[k]).filter(Boolean);
      const rest = ITEMS.map((_, i) => i).filter((i) => i && !pins.includes(i) && g.stock[i] > 0).sort((a, b) => act[b] - act[a] || g.stock[b] - g.stock[a]);
      const list = pins.concat(rest).slice(0, n).sort((a, b) => a - b);
      if (list.join() !== this.shown) {
        this.shown = list.join();
        this.chips = list.map((i) => { const t = h('span'); return { i, t, el: h('span.stock-item', { title: ITEMS[i].name }, gameIcon(this.ui, 'item', i, 22), t) }; });
        fill(this.stock, this.chips.map((c) => c.el), svg('chevron', 16));
      }
    }
    for (const c of this.chips) setText(c.t, fmt(g.stock[c.i]));
  }
  nextProblem() {
    const list = this.ui.census.problems, e = this.ui.game.ents[list[this.at++ % list.length]];
    if (!e) return;
    this.ui.tools.select(null); this.ui.inspector.show(e.id);
    this.ui.camera.flyTo(e.x + e.size / 2, e.y + e.size / 2, Math.max(28, this.ui.cam.zoom));
  }
  refresh(now) {
    this.refreshGoal(); this.refreshStock(now); this.guide();
    const p = this.ui.game.power, low = p.wanted > p.made + 0.5;
    setHidden(this.power, !(p.capacity > 0 || p.wanted > 0));
    setText(this.powerText, low ? `${kw(p.made)} of ${kw(p.wanted)}` : kw(p.made));
    setVar(this.powerBar, '--p', (p.capacity ? Math.min(1, p.wanted / p.capacity) : 1).toFixed(2));
    setClass(this.power, 'low', low);
    const n = this.ui.census.problems.length;
    setHidden(this.alert, !n); setText(this.alertText, n);
    const s = this.ui.actions.getSpeed();
    if (s !== this.speedShown) { this.speedShown = s; this.speedBtns.forEach((b, i) => setClass(b, 'on', SPEEDS[i] === s)); fill(this.speedOne, s ? s + '×' : svg('play', 20)); setClass(this.speedOne, 'on', !s); }
    setClass(this.eye, 'on', this.ui.view.overlay === 'status');
  }
  /** Puts a ring round the control the current goal needs next. */
  guide() {
    const { game, tools, windows } = this.ui, g = GOALS[game.goal];
    let sel = null;
    if (g && game.goal < 14 && !tools.active) {
      const build = (k) => (this.ui.dock.menu === BUILDINGS[B[k]].menu ? `[data-build="${k}"]` : `[data-menu="${BUILDINGS[B[k]].menu}"]`);
      if (g.type === 'research' && !game.research.queue.length && game.techState(T[g.what]) !== 'locked') sel = windows.open?.name === 'research' ? `[data-tech="${g.what}"]` : '[data-open="research"]';
      else if (g.type === 'build' && game.unlocked.has(B[g.what])) sel = build(g.what);
      else if (g.what === 'iron_plate' && !this.ui.census.counts[B.belt1]) sel = build('belt1');
    }
    const el = sel && this.ui.root.querySelector(sel);
    if (el !== this.next) { this.next?.classList.remove('next'); el?.classList.add('next'); this.next = el; }
  }
}

/** Nearest tile of an ore or seep to the Core. key: item key or fluid key. */
export function nearestOre(game, key) {
  const want = ORES.findIndex((o) => o && (o.item === key || o.fluid === key));
  let best = null, bd = Infinity;
  for (let i = 0; i < game.ore.length; i++) if (game.ore[i] === want) { const x = i % game.W, y = (i / game.W) | 0, d = (x - game.core.x) ** 2 + (y - game.core.y) ** 2; if (d < bd) { bd = d; best = { x, y }; } }
  return best;
}
