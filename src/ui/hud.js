// The strip along the top: goal and orders, stock, power, problems, speed and menu.
import { GOALS, ITEMS, I } from '../data.js';
import { h, svg, fill, gameIcon, setText, setClass, setHidden, setVar, fmt, kw } from './dom.js';
import { settings, remember } from './settings.js';
import { Orders } from './orders.js';
import { Storm } from './storm.js';
import { LAST_GUIDED } from './guide.js';

const SPEEDS = [0, 1, 2, 4];
/** How many items the stock strip has room for at each width, widest first. */
const STOCK_ROOM = [
  [1700, 8],
  [1430, 6],
  [1240, 3],
  [1120, 2],
  [900, 5], // below 1120 there are no speed buttons beside it
  [780, 4],
  [640, 3],
];
const ONE_ROW = 1120; // from this width on there is a single row
const READOUT_WIDTH = 90; // px a storm or battery readout adds to the strip
const PICK_EVERY = 2; // seconds between choosing what the stock strip shows

export class Hud {
  constructor(ui) {
    this.ui = ui;
    this.orders = new Orders(ui);
    this.storm = new Storm(ui);
    this.brief = this.buildBrief();
    this.stock = h('button.stock', {
      'aria-label': 'Core contents',
      onclick: () => ui.windows.toggle('stock'),
    });

    this.powerText = h('span');
    this.chargeText = h('span');
    this.charge = h('span.charge', { hidden: true }, svg('battery', 20), this.chargeText);
    this.powerBar = h('i.bar');
    this.power = h(
      'button.chip',
      { 'aria-label': 'Power', onclick: () => ui.windows.toggle('production', { tab: 'power' }) },
      svg('bolt', 18),
      this.powerText,
      this.charge,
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
      h('div.readouts', this.storm.el, this.power, this.alert),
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
    this.goalFix = h(
      'button.btn',
      { onclick: () => ui.windows.show('production', { tab: 'advice' }) },
      svg('chart', 18),
      'What holds it back',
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
      h('div.buttons', this.goalFind, this.goalFix, this.goalSpace, this.tips),
    );
    return h(
      'div.brief',
      h('section.goal', { 'aria-label': 'Goal' }, head),
      (this.drop = h('div.drop', more, this.orders.el)),
    );
  }

  reset() {
    this.last = null;
    this.activity = new Float64Array(ITEMS.length);
    this.pickAt = 0;
    this.shown = '';
    this.chips = [];
    this.goalSig = '';
    this.fitFor = '';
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
    const place = guide?.placeForGoal();
    const sig = `${game.goal},${space},${settings.guide},${!!place}`;
    if (this.goalSig !== sig) {
      this.goalSig = sig;
      const reward = Object.entries(goal?.reward || {});
      const chip = ([k, n]) =>
        h('span.cost', { title: ITEMS[I[k]].name }, gameIcon(this.ui, 'item', I[k], 20), String(n));
      setText(this.goalText, goal ? goal.text : 'Every goal done');
      setText(this.goalFull, goal ? goal.text : '');
      fill(this.goalReward, reward.length ? 'Reward' : null, reward.map(chip));
      setHidden(this.goalReward, !reward.length);
      setHidden(this.goalFind, !place);
      setHidden(this.goalFix, goal?.type !== 'rate');
      setHidden(this.goalSpace, !space);
      setHidden(this.tips, !goal || game.goal > LAST_GUIDED);
      setText(this.tips, settings.guide ? 'Hide pointers' : 'Show pointers');
    }
    setText(this.goalHint, goal ? guide?.advice || goal.hint : 'The planet is yours. Keep building.');
    // No need to repeat the goal when the strip has room for all of it. Measured only when that can have changed.
    const fit = `${game.goal},${settings.goalOpen},${this.ui.innerWidth}`;
    if (this.fitFor !== fit) {
      this.fitFor = fit;
      this.wholeWanted = true;
    } else if (this.wholeWanted) {
      this.wholeWanted = false; // one refresh later, once the count beside it is filled in
      setHidden(this.goalFull, this.goalText.scrollWidth <= this.goalText.clientWidth);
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
      this.ui.free = null; // the strip may have grown or shrunk since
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
    // On a wide screen everything shares one row, so the storm and battery readouts take room from the stock.
    const extra = this.ui.compact ? 0 : (this.storm.el.hidden ? 0 : 1) + (this.charge.hidden ? 0 : 1);
    const w = Math.max(this.ui.compact ? 0 : ONE_ROW, this.ui.innerWidth - extra * READOUT_WIDTH);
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

    const full = p.storage > 0 ? p.stored / p.storage : 0;
    setHidden(this.charge, !(p.storage > 0));
    setText(this.chargeText, `${Math.round(full * 100)}%`);
    setClass(this.charge, 'draining', p.flow < -0.5);
    setVar(this.charge, '--full', full.toFixed(2));
    this.storm.refresh();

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
