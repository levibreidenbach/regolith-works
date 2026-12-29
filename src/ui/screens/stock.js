// What the Core holds, and which items the top bar always shows.
import { ITEMS } from '../../data.js';
import { h, svg, fill, gameIcon, setText, setVar, setClass, fmt, rate } from '../dom.js';
import { settings, remember } from '../settings.js';

const MAX_PINS = 6;

function pinButton(ui, d) {
  const on = settings.pins.includes(d.key);
  const press = () => {
    remember({
      pins: on ? settings.pins.filter((k) => k !== d.key) : [...settings.pins, d.key].slice(-MAX_PINS),
    });
    ui.hud.pickAt = 0;
    ui.windows.refresh();
  };
  const label = `Show ${d.name} in the top bar`;
  return h(
    'button.round' + (on ? '.on' : ''),
    { 'aria-label': label, title: label, 'aria-pressed': on, onclick: press },
    svg('pin', 18),
  );
}

export const stockWindow = {
  title: 'Core contents',
  build(ui, body) {
    const g = ui.game;
    const cap = h('p.dim');
    const grid = h('div.stock-grid');
    body.append(cap, grid);
    let sig = '';
    let cells = [];
    const cell = (d) => {
      const amount = h('b');
      const income = h('small');
      const bar = h('i.bar');
      const open = () => ui.windows.show('items', d.key);
      const main = h(
        'button.flow',
        { onclick: open },
        gameIcon(ui, 'item', d.id, 30),
        h('span', d.name, income),
        amount,
      );
      return { d, amount, income, bar, el: h('div.stock-cell', main, pinButton(ui, d), bar) };
    };
    return () => {
      setText(
        cap,
        `Room for ${fmt(g.coreCap)} of each item. Extra is thrown away. Pin the ones you want in the top bar.`,
      );
      const list = ITEMS.filter((d) => d && (g.stock[d.id] > 0 || g.delivered[d.id] > 0));
      const now = list.map((d) => d.id) + '|' + settings.pins;
      if (now !== sig) {
        sig = now;
        cells = list.map(cell);
        fill(
          grid,
          cells.map((c) => c.el),
        );
      }
      for (const { d, amount, income, bar } of cells) {
        const perMin = g.stats.rate(d.id, 'core');
        const full = g.stock[d.id] >= g.coreCap;
        setText(amount, fmt(g.stock[d.id]));
        setText(income, perMin ? `${rate(perMin)} a minute coming in` : '');
        setVar(bar, '--p', Math.min(1, g.stock[d.id] / g.coreCap).toFixed(2));
        setClass(bar, 'full', full);
      }
    };
  },
};
