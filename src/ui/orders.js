// Orders: parts the Core is asked for. Each one filled gives a small bonus for good. Shown under the goal.
import { ITEMS } from '../data.js';
import { h, svg, fill, gameIcon, setText, setHidden, setVar, setClass, fmt, bonusText } from './dom.js';
import { settings, remember } from './settings.js';

/** Seconds until an order may be swapped again. The game offers this as a number or a function. */
const skipWait = (game) =>
  Math.ceil(typeof game.skipReady === 'function' ? game.skipReady() : game.skipReady || 0);

export class Orders {
  constructor(ui) {
    this.ui = ui;
    this.sig = '';
    this.rows = [];
    this.list = h('div.order-list');
    this.done = h('span.count');
    const head = h(
      'button.order-head',
      { onclick: () => this.toggle(), 'aria-label': 'Orders' },
      svg('order', 18),
      h('strong', 'Orders'),
      this.done,
      svg('chevron', 18),
    );
    this.el = h('section.orders', { hidden: true, 'aria-label': 'Orders' }, head, this.list);
  }

  get isOpen() {
    return settings.ordersOpen ?? !this.ui.compact;
  }
  toggle() {
    remember({ ordersOpen: !this.isOpen });
    this.refresh();
  }

  row(order, i) {
    const { ui } = this;
    const item = ITEMS[order.item];
    const count = h('b');
    const bar = h('i.bar');
    const main = h(
      'button.order-main',
      { onclick: () => ui.windows.show('items', item.key), 'aria-label': `${item.name}: how to make it` },
      gameIcon(ui, 'item', order.item, 28),
      h('span', h('span.order-name', item.name, count), h('small', bonusText(order.stat, order.amount))),
      bar,
    );
    const skip = h(
      'button.order-skip',
      { 'aria-label': `Swap the order for ${item.name}`, onclick: () => this.skip(i) },
      svg('skip', 18),
    );
    return { count, bar, skip, el: h('div.order', main, skip) };
  }

  skip(i) {
    const wait = skipWait(this.ui.game);
    if (wait > 0) {
      this.ui.toasts.show(`You can swap another order in ${wait} s.`, { icon: 'order', key: 'skip' });
      return;
    }
    if (this.ui.game.skipOrder?.(i)) this.ui.sound('rotate');
    this.refresh();
  }

  refresh() {
    const { game } = this.ui;
    const orders = game.orders || [];
    setHidden(this.el, !orders.length);
    if (!orders.length) return;
    setClass(this.el, 'open', this.isOpen);
    setText(this.done, game.ordersDone ? `${game.ordersDone} filled` : '');
    const sig = orders.map((o) => `${o.item},${o.n},${o.stat}`).join('|');
    if (sig !== this.sig) {
      this.sig = sig;
      this.rows = orders.map((o, i) => this.row(o, i));
      fill(
        this.list,
        this.rows.map((r) => r.el),
      );
    }
    const wait = skipWait(game);
    this.rows.forEach((r, i) => {
      const o = orders[i];
      setText(r.count, `${fmt(Math.min(o.have, o.n))}/${fmt(o.n)}`);
      setVar(r.bar, '--p', Math.min(1, o.have / o.n).toFixed(3));
      setClass(r.skip, 'wait', wait > 0);
    });
  }

  onDone(ev) {
    const item = ITEMS[ev.item];
    this.ui.toasts.show(
      `Order filled: ${item.name.toLowerCase()}. ${bonusText(ev.stat, ev.amount)} for good.`,
      { item: ev.item },
    );
  }
}
