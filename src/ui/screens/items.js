// The item guide: how a thing is made, what it goes into and how the factory is doing with it.
import { ITEMS, FLUIDS, TECHS, R, I, BUILDINGS } from '../../data.js';
import { h, svg, fill, keyIcon, gameIcon, setText, rate, fmt } from '../dom.js';
import { recipeFor, usedIn, bestMachine, nameOf, MINED } from '../ratios.js';
import { demandFor } from '../bottleneck.js';

const RAW_TEXT = {
  water: 'Pumped from lakes with a brine pump.',
  crude: 'Pumped from oil seeps with an oil well.',
};

/** A recipe as chips. Every part leads to its own page. */
function recipeLine(ui, r) {
  const chip = ([k, n]) =>
    h(
      'button.cost.tap',
      { onclick: () => ui.windows.show('items', k) },
      keyIcon(ui, k, 24),
      `${fmt(n)} ${nameOf(k)}`,
    );
  const out = Object.entries({ ...r.out, ...r.fout }).map(chip);
  const locked = !ui.game.recipesUnlocked.has(r.id);
  const tech = locked && TECHS.find((t) => t.recipes.includes(r.key));
  const machine = bestMachine(ui.game, r.cat);
  return h(
    'div.recipe-line',
    Object.entries({ ...r.in, ...r.fin }).map(chip),
    svg('arrow', 18),
    r.mission
      ? h(
          'button.cost.tap',
          { onclick: () => ui.windows.show('missions') },
          svg('rocket', 22),
          r.mission.name,
        )
      : out,
    h('span.dim', gameIcon(ui, 'building', machine.id, 22), `${r.time} s in ${machine.name}`),
    tech
      ? h(
          'button.cost.tap.short',
          { onclick: () => ui.windows.show('research', { tech: tech.id }) },
          svg('flask', 18),
          `Needs ${tech.name}`,
        )
      : null,
  );
}

function allItems(ui, body) {
  const pick = (d) =>
    h(
      'button.pick',
      { onclick: () => ui.windows.show('items', d.key) },
      keyIcon(ui, d.key, 32),
      h('span', d.name),
    );
  body.append(
    h('div.grid', ITEMS.filter(Boolean).map(pick)),
    h('h3', 'Fluids'),
    h('div.grid', FLUIDS.filter(Boolean).map(pick)),
  );
}

export const itemsWindow = {
  title: 'Items',
  build(ui, body, key) {
    if (!key) return allItems(ui, body);
    const g = ui.game;
    const r = recipeFor(key);
    const uses = usedIn(key).filter((x) => !x.mission);
    const missions = usedIn(key).filter((x) => x.mission);
    const forTechs = TECHS.filter((t) => t.cost[key] && (t.repeat || !g.techLevel[t.id])).length;
    const forBuildings = BUILDINGS.filter((b) => b.cost[key]);
    const figures = h('div.figures');

    body.append(
      h(
        'div.item-head',
        keyIcon(ui, key, 48),
        h('h2', nameOf(key)),
        h(
          'button.btn.main',
          { onclick: () => ui.windows.show('planner', { key }) },
          svg('plan', 18),
          'Plan production',
        ),
        I[key]
          ? h(
              'button.btn',
              { onclick: () => ui.windows.show('production', { item: key }) },
              svg('chart', 18),
              'Graph',
            )
          : null,
      ),
      figures,
      h('h3', 'How it is made'),
      r ? recipeLine(ui, r) : h('p', MINED.has(key) ? 'Dug out of the ground by drills.' : RAW_TEXT[key]),
    );
    if (uses.length)
      body.append(
        h('h3', 'Used in'),
        h(
          'div.recipes',
          uses.map((x) => recipeLine(ui, x)),
        ),
      );
    const other = [];
    if (forTechs) other.push(`${forTechs} techs left to research`);
    if (missions.length) other.push(`${missions.length} missions`);
    if (other.length) body.append(h('p.dim', `Also for ${other.join(' and ')}.`));
    if (forBuildings.length) {
      const cost = (b) =>
        h('span.cost', { title: b.name }, gameIcon(ui, 'building', b.id, 28), `${b.name}, ${b.cost[key]}`);
      body.append(h('h3', 'Builds'), h('div.costs', forBuildings.map(cost)));
    }
    if (!I[key]) return null;

    const cells = [
      ['In the Core', () => fmt(g.stock[I[key]])],
      ['Made a minute', () => rate(g.stats.rate(I[key], 'made'))],
      ['Used a minute', () => rate(g.stats.rate(I[key], 'used'))],
      ['Machines could use', () => rate(demandFor(ui.census, key))],
    ].map(([name, read]) => ({ read, el: h('b'), name }));
    fill(
      figures,
      cells.map((c) => h('div', c.el, h('small', c.name))),
    );
    return () => cells.forEach((c) => setText(c.el, c.read()));
  },
};
