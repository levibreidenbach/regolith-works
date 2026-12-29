// The strip along the top: goal and orders, stock, power, problems, speed and menu.
import { GOALS, ITEMS, I } from '../data.js';
import { h, svg, fill, gameIcon, setText, setClass, setHidden, setVar, fmt, kw } from './dom.js';
import { settings, remember } from './settings.js';
import { Orders } from './orders.js';
import { LAST_GUIDED } from './guide.js';

const SPEEDS = [0, 1, 2, 4];
/** How many items the stock strip has room for at each width, widest first. */
const STOCK_ROOM = [
  [1700, 8],
  [1430, 6],
  [1240, 3],
  [1120, 2],
  [700, 5], // below 1120 the strip has a row of its own
];
const PICK_EVERY = 2; // seconds between choosing what the stock strip shows

export class Hud {
  constructor(ui) {
    this.ui = ui;
    this.orders = new Orders(ui);
    this.brief = this.buildBrief();
    this.stock = h('button.stock', {
      'aria-label': 'Core contents',
      onclick: () => ui.windows.toggle('stock'),
    });

    this.powerText = h('span');
    this.powerBar = h('i.bar');
    this.power = h(
      'button.chip',
      { 'aria-label': 'Power', onclick: () => ui.windows.toggle('production', { tab: 'power' }) },
      svg('bolt', 18),
      this.powerText,
      this.powerBar,
    );
    this.alertText = h('span');
    this.alert = h(
      'button.chip.alerts',
      { 'aria-label': 'Buildings with a problem. Show the next one', onclick: () => this.nextProblem() },
      svg('alert', 18),
      this.alertText,
    );

    const speedButton = (s) =>
      h(
        'button',
        { 'aria-label': s ? `Speed ${s}×` : 'Pause', onclick: () => ui.setSpeed(s) },
        s ? s + '×' : svg('pause', 18),
      );
    this.speedBtns = SPEEDS.map(speedButton);
    this.speedOne = h('button.round.speed-one', {
      'aria-label': 'Game speed',
      onclick: () => ui.setSpeed(SPEEDS[(SPEEDS.indexOf(ui.actions.getSpeed()) + 1) % SPEEDS.length]),
    });
    const find = h(
      'button.round.search-btn',
      { 'aria-label': 'Search', title: 'Search (/)', onclick: () => ui.search.show() },
      svg('search'),
    );
    this.menuBtn = h(
      'button.round.menu-btn',
      { 'aria-label': 'Menu', title: 'Menu (Esc)', onclick: () => ui.windows.toggle('menu') },
      svg('menu'),
      svg('check'),
    );
    this.eye = h(
      'button.round.big',
      { onclick: () => ui.toggleStatus() },
      svg('eye', 24),
      h('span', 'Labels'),
    );
    const map = h(
      'button.round.big',
      { onclick: () => ui.windows.toggle('map') },
      svg('map', 24),
      h('span', 'Map'),
    );

    this.top = h(
      'header.top',
      this.menuBtn,
      this.brief,
      this.stock,
      h('div.readouts', this.power, this.alert),
      find,
      h('div.speed', this.speedBtns),
      this.speedOne,
    );
    ui.root.append(this.top, h('div.side', map, this.eye));
    this.reset();
  }

  /** The goal, and the orders under it. On a small screen the goal's button folds both away. */
  buildBrief() {
    const { ui } = this;
    this.goalText = h('strong');
    this.goalCount = h('span.count');
    this.goalFull = h('strong.goal-full'); // the strip cuts long goals short on a phone
    this.goalHint = h('p');
    this.goalReward = h('div.costs');
    this.goalBar = h('i.bar');
    this.goalFind = h('button.btn', { onclick: () => this.showWhere() }, 'Show me where');
    this.goalSpace = h(
      'button.btn',
      { onclick: () => ui.windows.show('missions') },
      svg('rocket', 18),
      'Missions',
    );
    this.tips = h('button.link', { onclick: () => this.toggleTips() });
    const head = h(
      'button.goal-head',
      { onclick: () => this.toggleGoal() },
      this.goalText,
      this.goalCount,
      svg('chevron', 18),
      this.goalBar,
    );
    const more = h(
      'div.goal-more',
      this.goalFull,
      this.goalHint,
      this.goalReward,
      h('div.buttons', this.goalFind, this.goalSpace, this.tips),
    );
    return h(
      'div.brief',
      h('section.goal', { 'aria-label': 'Goal' }, head),
      h('div.drop', more, this.orders.el),
    );
  }

  reset() {
    this.last = null;
    this.activity = new Float64Array(ITEMS.length);
    this.pickAt = 0;
    this.shown = '';
    this.chips = [];
    this.goalSig = '';
    this.at = 0;
  }

  // ---------------------------------------------------------------- goal

  toggleGoal(open = !settings.goalOpen) {
    remember({ goalOpen: open });
    this.refreshGoal();
    this.ui.free = null;
  }
  toggleTips() {
    remember({ guide: !settings.guide });
    this.ui.guide.wait = 0;
    this.goalSig = '';
    this.refreshGoal();
  }
  showWhere() {
    const place = this.ui.guide.placeForGoal();
    if (this.ui.compact) this.toggleGoal(false);
    if (place) this.ui.camera.flyTo(place.x, place.y, Math.max(20, Math.min(32, this.ui.cam.zoom)));
  }
  refreshGoal() {
    const { game, guide } = this.ui;
    const goal = GOALS[game.goal];
    setClass(this.brief, 'open', settings.goalOpen);
    const space = game.techLevel[this.ui.rocketry] > 0;
    const sig = `${game.goal},${space},${settings.guide}`;
    if (this.goalSig !== sig) {
      this.goalSig = sig;
      const reward = Object.entries(goal?.reward || {});
      const chip = ([k, n]) =>
        h('span.cost', { title: ITEMS[I[k]].name }, gameIcon(this.ui, 'item', I[k], 20), String(n));
      setText(this.goalText, goal ? goal.text : 'Every goal done');
      setText(this.goalFull, goal ? goal.text : '');
      setText(this.goalHint, goal ? goal.hint : 'The planet is yours. Keep building.');
      fill(this.goalReward, reward.length ? 'Reward' : null, reward.map(chip));
      setHidden(this.goalReward, !reward.length);
      setHidden(this.goalFind, !guide?.placeForGoal());
      setHidden(this.goalSpace, !space);
      setHidden(this.tips, !goal || game.goal > LAST_GUIDED);
      setText(this.tips, settings.guide ? 'Hide pointers' : 'Show pointers');
    }
    const p = goal ? game.goalProgress() : { have: 1, need: 1 };
    setText(this.goalCount, p.need > 1 ? `${fmt(Math.min(p.have, p.need))}/${fmt(p.need)}` : '');
    setVar(this.goalBar, '--p', Math.min(1, p.have / (p.need || 1)).toFixed(3));
  }

  // ---------------------------------------------------------------- stock

  /** Pinned items first, then whatever has been moving most lately. */
  refreshStock(now) {
    const g = this.ui.game;
    if (now > this.pickAt) {
      this.pickAt = now + PICK_EVERY;
      this.pickStock(g);
    }
    for (const c of this.chips) {
      setText(c.text, fmt(g.stock[c.id]));
      setClass(c.el, 'full', g.stock[c.id] >= g.coreCap);
    }
  }
  pickStock(g) {
    const act = this.activity;
    if (this.last) {
      for (let i = 1; i < ITEMS.length; i++) act[i] = act[i] * 0.9 + Math.abs(g.stock[i] - this.last[i]);
    }
    this.last = Float64Array.from(g.stock);
    const w = this.ui.innerWidth;
    const room = this.ui.short ? (w >= 1000 ? 4 : 2) : (STOCK_ROOM.find(([min]) => w >= min) || [0, 4])[1];
    const pins = settings.pins.map((k) => I[k]).filter(Boolean);
    const rest = ITEMS.map((_, i) => i)
      .filter((i) => i && !pins.includes(i) && g.stock[i] > 0)
      .sort((a, b) => act[b] - act[a] || g.stock[b] - g.stock[a]);
    const list = pins
      .concat(rest)
      .slice(0, room)
      .sort((a, b) => a - b);
    if (list.join() === this.shown) return;
    this.shown = list.join();
    this.chips = list.map((id) => {
      const text = h('span');
      return {
        id,
        text,
        el: h('span.stock-item', { title: ITEMS[id].name }, gameIcon(this.ui, 'item', id, 22), text),
      };
    });
    fill(
      this.stock,
      this.chips.map((c) => c.el),
      svg('chevron', 16),
    );
  }

  // ---------------------------------------------------------------- power, problems, speed

  nextProblem() {
    const { ui } = this;
    const list = ui.census.problems;
    const e = ui.game.ents[list[this.at++ % list.length]];
    if (!e) return;
    ui.showEntity(e);
  }
  refresh(now) {
    this.refreshGoal();
    this.orders.refresh();
    this.refreshStock(now);

    const p = this.ui.game.power;
    const low = p.wanted > p.made + 0.5;
    setHidden(this.power, !(p.capacity > 0 || p.wanted > 0));
    setText(this.powerText, low ? `${kw(p.made)} of ${kw(p.wanted)}` : kw(p.made));
    setVar(this.powerBar, '--p', (p.capacity ? Math.min(1, p.wanted / p.capacity) : 1).toFixed(2));
    setClass(this.power, 'low', low);

    const n = this.ui.census.problems.length;
    setHidden(this.alert, !n);
    setText(this.alertText, n);

    const s = this.ui.actions.getSpeed();
    if (s !== this.speedShown) {
      this.speedShown = s;
      this.speedBtns.forEach((b, i) => setClass(b, 'on', SPEEDS[i] === s));
      fill(this.speedOne, s ? s + '×' : svg('play', 20));
      setClass(this.speedOne, 'on', !s);
    }
    setClass(this.eye, 'on', this.ui.view.overlay === 'status');
    this.showSaved();
  }
  /** The menu button turns into a tick for a moment after each save. */
  showSaved() {
    const s = this.ui.actions.lastSave?.();
    setClass(this.menuBtn, 'saved', !!s?.ok && Date.now() - s.savedAt < 1600);
  }
}
