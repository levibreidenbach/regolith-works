// A line chart of the last ten minutes.
import { h, rate } from '../dom.js';

const W = 600;
const H = 150;

/** A round number at or above v, so that the scale is easy to read. */
function niceTop(v) {
  const unit = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * unit).find((k) => k >= v);
}

/** series: arrays of numbers, oldest first. names: their labels. unit: turns a number into text. top: the top of the scale. */
export function chart(series, names, unit = rate, top = niceTop(Math.max(1, ...series.flat()) * 1.05)) {
  const line = (values, i) => {
    const step = W / Math.max(1, values.length - 1);
    const points = values.map((v, k) => `${(k * step).toFixed(1)} ${(H - (v / top) * H).toFixed(1)}`);
    return `<path class="s${i}" d="M${points.join('L')}"/>`;
  };
  const el = h('div.chart');
  const grid = `<path class="base" d="M0 0H${W}M0 ${H / 2}H${W}M0 ${H}H${W}"/>`;
  el.innerHTML = `<svg viewBox="0 -4 ${W} ${H + 8}" preserveAspectRatio="none" aria-hidden="true">${grid}${series.map(line).join('')}</svg>`;
  const key = names.map((n, i) => h('span', h('i.dot.s' + i), n));
  el.append(
    h('span.chart-top', unit(top)),
    h('span.chart-mid', unit(top / 2)),
    h('div.chart-key', key, h('span.dim', 'Last 10 minutes')),
  );
  return el;
}
