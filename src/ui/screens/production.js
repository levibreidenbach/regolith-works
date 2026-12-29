// Statistics: what holds the factory back, what is made and used, and power.
import { ITEMS, BUILDINGS, B, I } from '../../data.js';
import {
  h,
  svg,
  fill,
  gameIcon,
  keyIcon,
  setText,
  rate,
  kw,
  mj,
  duration,
  lower,
  plural,
  manyOf,
  isMass,
} from '../dom.js';
import { findBottlenecks, researchWaits, demandFor } from '../bottleneck.js';
import { recipeFor, bestMachine, nameOf } from '../ratios.js';
import { weakestNetwork } from '../diagnose.js';
import { chart } from './chart.js';

const TABS = [
  ['advice', 'What to fix'],
  ['items', 'Items'],
  ['power', 'Power'],
];
const ADVICE_SHOWN = 8;
let lastTab = 'advice';

export const productionWindow = {
  title: 'Statistics',
  build(ui, body, arg = {}) {
    let tab = arg.tab || (arg.item ? 'items' : lastTab);
    const pane = h('div.pane');
    const views = {
      advice: () => adviceView(ui),
      items: () => itemsView(ui, arg.item),
      power: () => powerView(ui),
    };
    let refresh;
    const buttons = TABS.map(([id, name]) => h('button', { role: 'tab', onclick: () => open(id) }, name));
    const open = (id) => {
      tab = lastTab = id;
      buttons.forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i][0] === id)));
      const view = views[id]();
      refresh = view.refresh;
      fill(pane, view.el);
      refresh();
    };
    body.append(h('div.segments', { role: 'tablist' }, buttons), pane);
    open(tab);
    let tick = 0;
    return () => {
      if (tick++ % 5 === 0) refresh(); // once a second is plenty here
    };
  },
};

// ---------------------------------------------------------------- what to fix

/** One sentence on why, and one on what to do. */
function adviceText(ui, b) {
  const name = nameOf(b.key);
  const wait = `${plural(Math.max(1, Math.round(b.held)), 'machine')} ${Math.round(b.held) > 1 ? 'wait' : 'waits'} for ${b.chain.length ? manyOf(b.chain[0]) : manyOf(b.key)}.`;
  const via =
    b.chain.length > 1
      ? ` ${name}${isMass(b.key) ? ' goes' : 's go'} into ${b.chain
          .slice(1)
          .map((k) => manyOf(k))
          .join(', then ')}.`
      : '';
  const recipe = recipeFor(b.key);
  const def = recipe ? bestMachine(ui.game, recipe.cat) : null;
  if (b.cause === 'none') {
    const how = recipe
      ? `Build ${def.name === 'Assembler' ? 'an' : 'a'} ${lower(def.name)} for it.`
      : 'Put drills or pumps on some.';
    return [`Nothing makes ${manyOf(b.key)}`, `${wait}${via} ${how}`];
  }
  if (b.cause === 'power')
    return [`${name} is slowed by low power`, `${wait}${via} The machines that make it lack power.`];
  if (b.cause === 'delivery') {
    return [
      `${name} does not get where it is needed`,
      `${wait}${via} It is made, but its makers are blocked. Look for a full or missing belt between them.`,
    ];
  }
  if (b.cause === 'core') {
    const back = ui.game.unlocked.has(B.unloader) ? ', or take some back out of it with an unloader' : '';
    return [
      isMass(b.key)
        ? `Too much ${manyOf(b.key)} goes into the Core`
        : `Too many ${manyOf(b.key)} go into the Core`,
      `${wait}${via} The Core gets ${rate(b.stored)} a minute, and your machines want ${rate(b.demand)}. Lead more past the Core${back}.`,
    ];
  }
  const now = `${rate(b.makers.perMin)} a minute at full speed, and ${rate(b.demand)} is wanted.`;
  const maker = recipe ? 'machine' : BUILDINGS[ui.game.ents[b.id]?.type]?.kind === 'drill' ? 'drill' : 'pump';
  const more = `${b.more} more ${maker}${b.more === 1 ? '' : 's'} like the ones you have would cover it.`;
  return [`Not enough ${manyOf(b.key)}`, `${wait}${via} You make ${now} ${more}`];
}

/** A card about the network that is shortest of power, or null if none is. */
function powerAdvice(ui) {
  const net = weakestNetwork(ui.game);
  if (!net) return null;
  const { power, ents } = ui.game;
  const speed = Math.round((net.made / net.wanted) * 100);
  let title = 'Not enough power';
  let text = `Generators give ${kw(net.made)} of the ${kw(net.wanted)} wanted, so machines run at ${speed}%.`;
  if (power.capacity >= power.wanted) {
    // There would be enough for everyone, if the networks were joined.
    title = 'Part of the factory is cut off from power';
    text = `One network gets ${kw(net.made)} of the ${kw(net.wanted)} it wants, while another has some to spare. Join them with pylons.`;
  } else if (net.made < 1)
    text = `Machines on one network want ${kw(net.wanted)}, and no generator there is running.`;
  const show = () => ents[net.id] && ui.showEntity(ents[net.id]);
  const card = () =>
    h(
      'section.fix',
      svg('bolt', 40),
      h('div', h('h3', title), h('p', text)),
      h('div.buttons', h('button.btn', { onclick: show }, svg('target', 18), 'Show')),
    );
  return { text, card };
}

function adviceView(ui) {
  const el = h('div.advice');
  let sig = null;
  const show = (id) => () => {
    const e = ui.game.ents[id];
    if (e) ui.showEntity(e);
  };
  const card = (b) => {
    const [title, text] = adviceText(ui, b);
    return h(
      'section.fix',
      keyIcon(ui, b.key, 40),
      h('div', h('h3', title), h('p', text)),
      h(
        'div.buttons',
        h(
          'button.btn',
          { onclick: show(b.cause === 'none' || b.cause === 'core' ? b.waiting : b.id) },
          svg('target', 18),
          'Show',
        ),
        h(
          'button.btn',
          { onclick: () => ui.windows.show('planner', { key: b.key, rate: Math.ceil(b.demand) || 60 }) },
          svg('plan', 18),
          'Plan',
        ),
      ),
    );
  };
  const research = (w) =>
    h(
      'section.fix',
      gameIcon(ui, 'item', w.id, 40),
      h(
        'div',
        h('h3', `Research waits for ${manyOf(ITEMS[w.id].key)}`),
        h(
          'p',
          w.perMin ? `${rate(w.perMin)} a minute reach the Core.` : 'None reach the Core at the moment.',
        ),
      ),
      h(
        'div.buttons',
        h(
          'button.btn',
          { onclick: () => ui.windows.show('planner', { key: ITEMS[w.id].key }) },
          svg('plan', 18),
          'Plan',
        ),
      ),
    );
  const refresh = () => {
    const { census, game } = ui;
    const intoCore = (key) => (I[key] ? game.stats.rate(I[key], 'core') : 0);
    const list = findBottlenecks(census, intoCore).slice(0, ADVICE_SHOWN);
    const waits = researchWaits(game);
    const dark = powerAdvice(ui);
    const now = JSON.stringify([
      list.map((b) => [
        b.key,
        b.cause,
        b.more,
        Math.round(b.held),
        b.chain.length,
        Math.round(b.stored / 10),
      ]),
      waits.map((w) => [w.id, Math.round(w.perMin / 5)]),
      dark?.text,
    ]);
    if (now === sig) return;
    sig = now;
    const parts = [];
    if (dark) parts.push(dark.card());
    parts.push(...list.map(card), ...waits.map(research));
    if (!parts.length) {
      const any = census.work.size > 0;
      parts.push(
        h(
          'p.empty',
          any
            ? 'Nothing is short right now. Every machine has what it needs.'
            : 'Nothing is running yet. Once machines work, this page says what holds them back.',
        ),
      );
    }
    fill(el, parts);
  };
  return { el, refresh };
}

// ---------------------------------------------------------------- items

function itemsView(ui, startKey) {
  const g = ui.game;
  const graph = h('div');
  const table = h('div.table');
  let chosen = startKey ? I[startKey] : 0;
  let sort = 'made';
  const columns = [
    ['name', 'Item'],
    ['made', 'Made'],
    ['used', 'Used'],
    ['want', 'Wanted'],
  ];
  const heads = columns.map(([k, n]) =>
    h(
      'button',
      {
        onclick: () => {
          sort = k;
          refresh();
        },
      },
      n,
    ),
  );
  const note = h('p.dim', 'All a minute. Wanted is what your machines would use at full speed.');

  const row = (r) => {
    const press = () => {
      chosen = chosen === r.d.id ? 0 : r.d.id;
      refresh();
    };
    return h(
      'button.row' + (chosen === r.d.id ? '.on' : ''),
      { 'data-item': r.d.id, onclick: press },
      h('span', gameIcon(ui, 'item', r.d.id, 24), r.d.name),
      h('b', rate(r.made)),
      h('b', rate(r.used)),
      h(r.want > r.made * 1.05 + 0.5 ? 'b.bad' : 'b', rate(r.want)),
    );
  };
  const refresh = () => {
    const rows = ITEMS.filter(Boolean)
      .map((d) => ({
        d,
        made: g.stats.rate(d.id, 'made'),
        used: g.stats.rate(d.id, 'used'),
        want: demandFor(ui.census, d.key),
      }))
      .filter((r) => r.made || r.used || r.want || r.d.id === chosen);
    rows.sort((a, b) => (sort === 'name' ? a.d.name.localeCompare(b.d.name) : b[sort] - a[sort]));
    heads.forEach((b, i) => b.classList.toggle('on', columns[i][0] === sort));
    const focus = document.activeElement?.dataset?.item;
    fill(
      table,
      rows.length ? rows.map(row) : h('p.empty', 'Nothing made yet. Figures appear once machines run.'),
    );
    if (focus) table.querySelector(`[data-item="${focus}"]`)?.focus();
    if (!chosen) {
      fill(graph, h('p.dim', 'Pick an item for its last ten minutes.'));
      return;
    }
    const { key, name } = ITEMS[chosen];
    fill(
      graph,
      h(
        'div.graph-head',
        gameIcon(ui, 'item', chosen, 28),
        h('h3', name),
        h('button.btn', { onclick: () => ui.windows.show('items', key) }, 'How it is made'),
      ),
      chart([[...g.stats.series(chosen, 'made')], [...g.stats.series(chosen, 'used')]], ['Made', 'Used']),
    );
  };
  return { el: h('div.pane', graph, note, h('div.row.head', heads), table), refresh };
}

// ---------------------------------------------------------------- power

function powerView(ui) {
  const g = ui.game;
  const graph = h('div');
  const text = h('p');
  const trouble = h('div');
  const charge = h('div.pane');
  const table = h('div.table');
  /** What the batteries hold and how long that lasts, with a chart of their own, since charge is not power. */
  const showCharge = (series) => {
    const { stored, storage, flow } = g.power;
    if (!(storage > 0)) {
      fill(charge);
      return;
    }
    const left = duration(flow < 0 ? stored / -flow : (storage - stored) / flow);
    const trend =
      flow < -0.5 ? `, empty in ${left} at this rate` : flow > 0.5 ? `, full in ${left} at this rate` : '';
    const percent = (v) => `${Math.round(v * 100)}%`;
    fill(
      charge,
      h('p', `Batteries hold ${mj(stored)} of ${mj(storage)}${trend}.`),
      chart([series.map((v) => v.charge || 0)], ['Battery charge'], percent, 1),
    );
  };
  const refresh = () => {
    const p = [...g.stats.powerSeries()];
    fill(graph, chart([p.map((v) => v.made), p.map((v) => v.wanted)], ['Made', 'Wanted'], kw));
    const { made, wanted, capacity } = g.power;
    showCharge(p);
    if (!capacity && !wanted) setText(text, 'No generators yet.');
    else if (wanted > capacity && made >= wanted * 0.995)
      setText(
        text,
        `Generators can give ${kw(capacity)} and ${kw(wanted)} is wanted. Batteries cover the rest.`,
      );
    else if (wanted > capacity)
      setText(
        text,
        `Generators can give ${kw(capacity)}, and ${kw(wanted)} is wanted. Everything runs at ${Math.round((made / wanted) * 100)}%.`,
      );
    else setText(text, `Using ${kw(wanted)} of ${kw(capacity)}. ${kw(capacity - wanted)} to spare.`);
    const advice = powerAdvice(ui);
    if (trouble.sig !== advice?.text) {
      trouble.sig = advice?.text;
      fill(trouble, advice?.card());
    }
    // Where the power goes: every machine of a kind at full speed.
    const rows = BUILDINGS.map((d) => ({ d, n: ui.census.counts[d.id] }))
      .filter((r) => r.n && (r.d.power || r.d.gen))
      .map((r) => ({ ...r, kw: r.n * (r.d.gen ? r.d.gen * (1 + (g.bonus.power || 0)) : -r.d.power) }))
      .sort((a, b) => b.kw - a.kw);
    const row = (r) =>
      h(
        'div.row',
        h('span', gameIcon(ui, 'building', r.d.id, 28), r.d.name, h('small', `${r.n} built`)),
        h(r.kw > 0 ? 'b.good' : 'b', r.kw > 0 ? `makes ${kw(r.kw)}` : `uses ${kw(-r.kw)}`),
      );
    fill(table, rows.map(row));
  };
  return { el: h('div.pane', text, trouble, graph, charge, h('p.dim', 'At full speed:'), table), refresh };
}
