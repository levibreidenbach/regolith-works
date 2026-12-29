// Search (/ or Ctrl+F): finds buildings, items, fluids, techs and windows by name.
import { BUILDINGS, ITEMS, FLUIDS, TECHS, RECIPES, B } from '../data.js';
import { h, svg, fill, gameIcon, plural, setText } from './dom.js';
import { nameOf } from './ratios.js';

const MAX_RESULTS = 9;
const WINDOWS = [
  { name: 'Research', open: 'research', icon: 'flask', words: 'technology tree' },
  {
    name: 'Production and power figures',
    open: 'production',
    icon: 'chart',
    words: 'statistics bottleneck output graph',
  },
  { name: 'Production planner', open: 'planner', icon: 'plan', words: 'ratio calculator' },
  { name: 'Blueprints', open: 'blueprints', icon: 'library', words: 'library saved layouts' },
  { name: 'Missions', open: 'missions', icon: 'rocket', words: 'space program launch rocket silo' },
  { name: 'Milestones', open: 'milestones', icon: 'medal', words: 'achievements goals progress' },
  {
    name: 'Notes from wrecks',
    open: 'milestones',
    arg: { tab: 'notes' },
    icon: 'book',
    words: 'relics story journal salvage',
  },
  { name: 'Map', open: 'map', icon: 'map', words: 'ore patches' },
  { name: 'Core contents', open: 'stock', icon: 'home', words: 'stock storage' },
  { name: 'Menu, saves and settings', open: 'menu', icon: 'menu', words: 'sound music volume controls keys' },
];

/** Higher is better, 0 is no match: whole name, start of the name, start of a word, anywhere, then in the extra words. */
function score(query, name, extra = '') {
  const n = name.toLowerCase();
  if (n === query) return 100;
  if (n.startsWith(query)) return 80 - n.length * 0.1;
  if (n.includes(' ' + query)) return 60 - n.length * 0.1;
  if (n.includes(query)) return 40 - n.length * 0.1;
  return extra.toLowerCase().includes(query) ? 20 : 0;
}

export class Search {
  constructor(ui) {
    this.ui = ui;
    this.at = 0;
    this.results = [];
    this.input = h('input', {
      type: 'search',
      placeholder: 'Find a building, item or tech',
      'aria-label': 'Search',
      autocomplete: 'off',
      spellcheck: 'false',
      oninput: () => this.find(),
      onkeydown: (e) => this.key(e),
    });
    this.list = h('div.results', { role: 'listbox' });
    const panel = h(
      'section.search',
      { role: 'dialog', 'aria-label': 'Search' },
      h('label.search-box', svg('search'), this.input),
      this.list,
    );
    this.el = h('div.scrim.over.search-scrim', { hidden: true }, panel);
    this.el.addEventListener('pointerdown', (e) => {
      if (e.target === this.el) this.close();
    });
    ui.root.append(this.el);
  }
  get open() {
    return !this.el.hidden;
  }
  show() {
    this.el.hidden = false;
    this.input.value = '';
    this.find();
    this.input.focus();
    this.ui.sound('open');
  }
  close() {
    if (!this.open) return false;
    this.el.hidden = true;
    this.input.blur();
    return true;
  }

  // ---------------------------------------------------------------- what can be found

  building(d) {
    const { ui } = this;
    const { game } = ui;
    const n = ui.census.counts[d.id];
    const known = game.unlocked.has(d.id);
    const tech = TECHS.find((t) => t.unlocks.includes(d.key));
    return {
      name: d.name,
      icon: gameIcon(ui, 'building', d.id, 32),
      note: known
        ? n
          ? `${plural(n, 'built', 'built')}. Pick it up`
          : 'Pick it up'
        : `Needs ${tech ? tech.name.toLowerCase() : 'research'}`,
      dim: !known,
      run: () => {
        if (!known) return tech && ui.windows.toggle('research', { tech: tech.id });
        ui.dock.show(d.menu);
        ui.tools.build(d.id);
      },
      also: n ? { text: 'Show', run: () => this.showNext(d) } : null,
    };
  }
  /** Flies to one building of this kind after another. */
  showNext(d) {
    const list = this.ui.game.ents.filter((e) => e && e.type === d.id);
    if (!list.length) return;
    this.seen = this.seenType === d.id ? this.seen + 1 : 0;
    this.seenType = d.id;
    this.ui.showEntity(list[this.seen % list.length]);
  }
  tech(t) {
    const state = this.ui.game.techState(t.id);
    const word = {
      done: 'Researched',
      queued: 'In the queue',
      available: 'Ready to research',
      locked: 'Needs other techs first',
    }[state];
    return {
      name: t.name,
      icon: svg('flask', 26),
      note: word,
      dim: state === 'locked',
      run: () => this.ui.windows.toggle('research', { tech: t.id }),
    };
  }
  matches(query) {
    const { ui } = this;
    const { game } = ui;
    const out = [];
    const offer = (s, make) => s > 0 && out.push({ s, make });
    for (const d of BUILDINGS)
      if (!d.hidden) offer(score(query, d.name, d.desc) * 1.02, () => this.building(d));
    for (const [kind, list] of [
      ['item', ITEMS],
      ['fluid', FLUIDS],
    ]) {
      for (const d of list) {
        if (!d) continue;
        const run = () => ui.windows.toggle('items', d.key);
        const stock =
          kind === 'item'
            ? `Item. ${Math.floor(game.stock[d.id]).toLocaleString('en-US')} in the Core`
            : 'Fluid';
        offer(score(query, d.name), () => ({
          name: d.name,
          icon: gameIcon(ui, kind, d.id, 30),
          note: stock,
          run,
        }));
      }
    }
    for (const t of TECHS) {
      const gives = t.unlocks.map((k) => BUILDINGS[B[k]].name).concat(t.recipes.map(recipeName));
      offer(score(query, t.name, gives.join(' ') + t.desc) * 0.98, () => this.tech(t));
    }
    for (const w of WINDOWS) {
      if (w.open === 'missions' && !game.techLevel[ui.rocketry]) continue;
      offer(score(query, w.name, w.words), () => ({
        name: w.name,
        icon: svg(w.icon, 26),
        note: 'Open',
        run: () => ui.windows.toggle(w.open, w.arg),
      }));
    }
    return out
      .sort((a, b) => b.s - a.s)
      .slice(0, MAX_RESULTS)
      .map((o) => o.make());
  }

  // ---------------------------------------------------------------- list and keys

  find() {
    const query = this.input.value.trim().toLowerCase();
    this.at = 0;
    if (!query) {
      this.results = WINDOWS.filter(
        (w) => w.open !== 'missions' || this.ui.game.techLevel[this.ui.rocketry],
      ).map((w) => ({
        name: w.name,
        icon: svg(w.icon, 26),
        note: '',
        run: () => this.ui.windows.toggle(w.open, w.arg),
      }));
    } else this.results = this.matches(query);
    if (!this.results.length) {
      const none = h('p.dim');
      setText(none, `Nothing called "${this.input.value.trim()}".`);
      fill(this.list, none);
      return;
    }
    this.rows = this.results.map((r, i) => {
      const main = h(
        'button.result-main',
        { onclick: () => this.run(r), onpointermove: () => this.at !== i && this.mark(i) },
        h('span.result-icon', r.icon),
        h('span', r.name, r.note ? h('small', r.note) : null),
      );
      const also =
        r.also &&
        h(
          'button.btn',
          {
            onclick: () => {
              this.close();
              r.also.run();
            },
          },
          svg('target', 18),
          r.also.text,
        );
      return h('div.result' + (r.dim ? '.dimmed' : ''), main, also);
    });
    fill(this.list, this.rows);
    this.mark(0);
  }
  mark(i) {
    this.rows[this.at]?.classList.remove('on');
    this.at = i;
    this.rows[i]?.classList.add('on');
    this.rows[i]?.scrollIntoView({ block: 'nearest' });
  }
  run(r) {
    this.close();
    r.run();
  }
  key(e) {
    const n = this.results.length;
    if (e.key === 'ArrowDown' && n) this.mark((this.at + 1) % n);
    else if (e.key === 'ArrowUp' && n) this.mark((this.at + n - 1) % n);
    else if (e.key === 'Enter' && n) this.run(this.results[this.at]);
    else return;
    e.preventDefault();
  }
}

function recipeName(key) {
  const r = RECIPES.find((x) => x.key === key);
  if (!r) return '';
  const product = Object.keys(r.out)[0] || Object.keys(r.fout)[0];
  return r.mission?.name || (product ? nameOf(product) : '');
}
