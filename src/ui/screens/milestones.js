// Milestones, and beside them the notes found in wrecks.
import { B, I, TPS } from '../../data.js';
import { h, svg, fill, gameIcon, setText, setVar, fmt, kw, duration } from '../dom.js';
import { MILESTONES } from '../milestones.js';
import { relicPicture, storyRows } from '../relics.js';

const TABS = [
  ['done', 'Milestones'],
  ['notes', 'Notes from wrecks'],
];

const picture = (ui, [kind, key]) =>
  kind === 'relic'
    ? relicPicture(ui, { kind: key }, 40)
    : gameIcon(ui, kind, kind === 'item' ? I[key] : B[key], 40);

/** "28 Dec, 1.5 h in". */
function when({ at, ticks }) {
  const day = new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${day}, ${duration(ticks / TPS)} into a game`;
}

function milestonesView(ui) {
  const { earned } = ui.milestones;
  const bars = [];
  const card = (m) => {
    const done = earned[m.key];
    const now = h('small');
    const bar = h('i.bar');
    if (!done) bars.push({ m, now, bar });
    return h(
      'section.milestone' + (done ? '.done' : ''),
      h('span.medal', picture(ui, m.pic), done ? h('i.tick', svg('check', 14)) : null),
      h('div', h('h3', m.name), h('p', m.desc), done ? h('small', when(done)) : [bar, now]),
    );
  };
  const n = MILESTONES.filter((m) => earned[m.key]).length;
  const list = [...MILESTONES].sort((a, b) => !!earned[b.key] - !!earned[a.key]);
  const el = h(
    'div.pane',
    h('p.dim', `${n} of ${MILESTONES.length} reached, over all your normal games in this browser.`),
    h('div.milestones', list.map(card)),
  );
  const figure = (v, m) => (m.unit === 'kW' ? kw(v) : fmt(v));
  const refresh = () => {
    for (const { m, now, bar } of bars) {
      const have = ui.sandbox ? 0 : Math.min(m.need, m.count(ui));
      setText(now, m.need > 1 ? `${figure(have, m)} of ${figure(m.need, m)}` : 'Not yet');
      setVar(bar, '--p', (have / m.need).toFixed(3));
    }
  };
  return { el, refresh };
}

export const milestonesWindow = {
  title: 'Milestones',
  build(ui, body, arg = {}) {
    const pane = h('div.pane');
    let refresh = null;
    const buttons = TABS.map(([id, name]) => h('button', { role: 'tab', onclick: () => open(id) }, name));
    function open(id) {
      if (ui.windows.open) ui.windows.open.arg = { tab: id };
      buttons.forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i][0] === id)));
      const view = id === 'notes' ? { el: h('div.pane', storyRows(ui)) } : milestonesView(ui);
      fill(pane, view.el);
      refresh = view.refresh;
      refresh?.();
    }
    body.append(h('div.segments', { role: 'tablist' }, buttons), pane);
    open(arg.tab || 'done');
    return () => refresh?.();
  },
};
