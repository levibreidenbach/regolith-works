// The production planner: pick an item and a rate, get every machine, belt and raw material it takes, set against what
// the factory makes now.
import { ITEMS, FLUIDS, I } from '../../data.js';
import {
  h,
  svg,
  fill,
  keyIcon,
  gameIcon,
  setText,
  setClass,
  setHidden,
  setVar,
  rate,
  kw,
  plural,
} from '../dom.js';
import { plan, recipeFor, beltPerMin, bestBelt, nameOf } from '../ratios.js';

const DEFAULT = { key: 'kit_basic', rate: 60, view: 'totals' };
const PRESETS = [30, 60, 120, 300];
let last = { ...DEFAULT }; // what was planned last, so the planner opens where it was left

const whole = (n) => Math.ceil(n - 1e-6);
/** Share of the time a machine is needed, when the plan does not even fill one. */
const busyText = (n) => (n < 0.95 ? `, ${Math.max(1, Math.round(n * 100))}% busy` : '');

export const plannerWindow = {
  title: 'Production planner',
  build(ui, body, arg) {
    if (arg?.key) last = { ...last, key: arg.key, rate: arg.rate || last.rate };
    const g = ui.game;
    const picker = h('div.grid.planner-items', { hidden: true });
    const chosen = h('button.planner-item', {
      'aria-label': 'Choose what to make',
      onclick: () => setHidden(picker, !picker.hidden),
    });
    const input = h('input', {
      type: 'number',
      min: 1,
      max: 100000,
      value: last.rate,
      inputmode: 'numeric',
      'aria-label': 'How many a minute',
      oninput: () => setRate(+input.value, true),
    });
    const presets = h('div.presets');
    const sum = h('div.figures');
    const segments = ['totals', 'tree'].map((v) =>
      h(
        'button',
        {
          role: 'tab',
          onclick: () => {
            last.view = v;
            draw();
          },
        },
        v === 'totals' ? 'Totals' : 'Step by step',
      ),
    );
    const list = h('div.plan');
    let live = []; // rows that show what is made now

    function setRate(n, typing) {
      last.rate = Math.max(0, Math.min(100000, n || 0));
      if (!typing) input.value = last.rate;
      draw();
    }
    function choose(key) {
      last.key = key;
      setHidden(picker, true);
      draw();
    }
    const option = (d) =>
      h('button.pick', { onclick: () => choose(d.key) }, keyIcon(ui, d.key, 30), h('span', d.name));
    fill(
      picker,
      ITEMS.concat(FLUIDS)
        .filter((d) => d && recipeFor(d.key))
        .map(option),
    );

    /** Picks the machine up with its recipe set, ready to place. */
    const buildIt = (s) => () => {
      ui.dock.show(s.def.menu);
      const smelts = s.recipe?.cat === 'smelt' && Object.keys(s.recipe.in).length === 1;
      ui.tools.build(s.def.id, undefined, s.recipe && !smelts ? { recipe: s.recipe.key } : undefined);
    };
    const machine = (s) => {
      const locked = !g.unlocked.has(s.def.id) || (s.recipe && !g.recipesUnlocked.has(s.recipe.id));
      const text = [
        gameIcon(ui, 'building', s.def.id, 28),
        h('span', h('b', String(whole(s.count))), h('small', s.def.name + busyText(s.count))),
      ];
      if (locked)
        return h('span.plan-machine.locked', { title: 'Not researched yet' }, text, svg('flask', 16));
      return h('button.plan-machine', { onclick: buildIt(s), title: `Build ${s.def.name}` }, text);
    };
    const beltText = (s) => {
      if (s.belts < 0.25) return '';
      return `, ${s.belts.toFixed(1)} ${s.belts > 1.05 ? 'belts' : 'of a belt'}`;
    };
    const nameCell = (s) =>
      h(
        'button.plan-name',
        { onclick: () => ui.windows.show('items', s.key) },
        keyIcon(ui, s.key, 28),
        h('span', nameOf(s.key), h('small', `${rate(s.rate)} a min${beltText(s)}`)),
      );

    function totals(p) {
      const row = (s) => {
        const now = h('small');
        const bar = h('i.bar');
        if (I[s.key]) live.push({ s, now, bar });
        return h('div.plan-row', nameCell(s), h('div.plan-now', now, I[s.key] ? bar : null), machine(s));
      };
      return [p.steps.map(row), p.raw.length ? h('h3', 'Raw materials') : null, p.raw.map(row)];
    }
    function tree(node, depth = 0) {
      const row = h('div.plan-row.branch', { style: { '--depth': depth } }, nameCell(node), machine(node));
      return [row, ...node.children.flatMap((c) => tree(c, depth + 1))];
    }

    function draw() {
      const { key, rate: perMin, view } = last;
      fill(chosen, keyIcon(ui, key, 34), h('span', nameOf(key)), svg('chevron', 18));
      const belt = bestBelt(g);
      const full = beltPerMin(belt);
      const chips = PRESETS.map((n) => [String(n), n]).concat(
        I[key] ? [[`Full ${belt.name.toLowerCase()}`, full]] : [],
      );
      fill(
        presets,
        chips.map(([text, n]) =>
          h('button.btn.slim' + (n === perMin ? '.on' : ''), { onclick: () => setRate(n) }, text),
        ),
      );
      segments.forEach((b, i) => b.setAttribute('aria-selected', String((i ? 'tree' : 'totals') === view)));
      live = [];
      const p = plan(g, key, perMin);
      const machines = p.steps.reduce((n, s) => n + whole(s.count), 0);
      const diggers = p.raw.reduce((n, s) => n + whole(s.count), 0);
      const cells = [
        [machines, machines === 1 ? 'machine' : 'machines'],
        [diggers, 'drills and pumps'],
        [kw(p.power), 'power'],
      ];
      fill(
        sum,
        cells.map(([n, name]) => h('div', h('b', String(n)), h('small', name))),
      );
      fill(list, view === 'totals' ? totals(p) : tree(p.tree));
      refresh();
    }
    function refresh() {
      for (const { s, now, bar } of live) {
        const made = g.stats.rate(I[s.key], 'made');
        const short = s.rate - made;
        setText(
          now,
          !made
            ? 'None made now'
            : short > s.rate * 0.02
              ? `${rate(made)} now, ${rate(short)} short`
              : `${rate(made)} now, enough`,
        );
        setClass(now, 'good', made > 0 && short <= s.rate * 0.02);
        setVar(bar, '--p', Math.min(1, s.rate ? made / s.rate : 1).toFixed(2));
      }
    }

    body.append(
      h('div.planner-head', chosen, h('label.calc', input, 'a minute')),
      picker,
      presets,
      sum,
      h('div.segments', { role: 'tablist' }, segments),
      list,
      h(
        'p.dim',
        `Uses the best machines you have, with your research bonuses, and counts belts as ${plural(beltPerMin(bestBelt(g)), 'item')} a minute. Press a machine to build it.`,
      ),
    );
    draw();
    let tick = 0;
    return () => {
      if (tick++ % 5 === 0) refresh();
    };
  },
};
