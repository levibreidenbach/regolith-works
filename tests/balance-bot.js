// node tests/balance-bot.js [--seed 7] [--until rocket] [--quiet]
// Plays normal mode from the starting stock on a generated map, through game.apply and queueTech only.
import { Bot, data } from './bot-kit.js';
const { BUILDINGS, B, I, T } = data;

export class Player extends Bot {
  // Research is queued in this order; the bot goes on building meanwhile, like a player does.
  order = [];
  everySecond() {
    const g = this.g;
    while (this.order.length && g.research.queue.length < 2) {
      const k = this.order[0];
      if (g.techLevel[T[k]] || g.research.queue.includes(T[k])) { this.order.shift(); continue; }
      if (!g.queueTech(T[k])) break;
      this.order.shift();
    }
    this.keepPower();
  }
  done(k) { return this.g.techLevel[T[k]] > 0; }
  tech(k, limit = 5400) { this.until(() => this.done(k), limit, `tech ${k}`); }

  opening() {
    this.order.push('tunnels', 'power', 'assembly');
    this.field('iron_ore', { units: 2, smelter: 'smelter1' });
    this.field('iron_ore', { units: 4, smelter: 'smelter1' });
    this.field('stone', { units: 2 });
    this.field('copper_ore', { units: 4, smelter: 'smelter1' });
    this.field('stone', { units: 3, smelter: 'smelter1' });
    this.field('iron_ore', { units: 4, smelter: 'smelter1' });
    this.tech('power');
  }
  coalPower() {
    const pair = { size: 2, left: { key: 'burner' }, right: { key: 'burner' } };
    this.tech('tunnels'); this.tech('power');
    const L = this.lane('power', Array(6).fill(pair), { near: this.patches.find((p) => p.ore === oreOf('coal')), load: 4 });
    this.mainNet = L.poles[0];
    this.field('coal', { units: 6, to: L });
    this.fill('power', 1);
  }
  asm(recipe) { return { key: this.best('assembler1', 'assembler2', ...(this.stock('processor') > 300 ? ['assembler3'] : [])), recipe }; }
  rows(...pairs) { return pairs.map(([l, r]) => ({ size: 3, left: l && this.asm(l), right: r && this.asm(r) })); }
  firstKits() {
    this.order.push('circuits', 'storage', 'sorting', 'logistics', 'steel', 'electric_mining', 'mining1');
    this.tech('assembly');
    const L = this.lane('basic', this.rows(['gear', 'kit_basic'], ['kit_basic', 'kit_basic'], ['gear', 'kit_basic'], ['kit_basic', 'kit_basic']), {});
    this.field('iron_ore', { units: 5, smelter: 'smelter1', to: L });
    this.field('copper_ore', { units: 3, smelter: 'smelter1', to: L });
    this.fill('basic', 4);
    this.fill('basic', 4);
  }
  logistics() {
    this.tech('sorting');
    this.field('iron_ore', { units: 8, smelter: 'smelter1' });
    this.field('copper_ore', { units: 8, smelter: 'smelter1' });
    this.mall('gears', 'gear', ['iron_plate'], 1, { belt: 'belt1' });
    const L = this.lane('logistic', this.rows(['wire', 'wire'], ['circuit', 'circuit'], ['wire', 'circuit'], ['circuit', 'circuit'], ['kit_logistic', 'kit_logistic'], ['kit_logistic', 'wire'], ['kit_logistic', 'kit_logistic'], ['circuit', 'circuit']), {});
    for (const k of ['brick', 'copper_plate', 'iron_plate']) this.feed(k, L, 'belt1', k === 'iron_plate');
    this.fill('logistic', 8);
    this.field('iron_ore', { units: 8, smelter: 'smelter1' });
    this.fill('logistic', 8);
    this.order.push('annex', 'fast_belts', 'motors', 'fluids', 'oil', 'arc_furnace', 'assembly2', 'core2', 'chem_kits', 'glass', 'smelting1', 'substations');
    for (const [k, n] of [['wire'], ['circuit'], ['kit_logistic', 3]]) this.fill('logistic', n, k);
  }
  motors() {
    this.tech('annex');
    for (let i = 0; i < 4; i++) this.annex();
    this.tech('steel');
    this.field('stone', { units: 6, smelter: 'smelter1' });
    const st = { key: 'smelter1', recipe: 'steel' }, pair = { size: 2, left: st, right: st };
    const L = this.lane('steel', [pair, pair, pair], {});
    this.feed('coal', L);
    this.field('iron_ore', { units: 8, smelter: 'smelter1', to: L });
    this.fill('steel');
    this.tech('fast_belts');
    for (const k of ['logistic', 'steel', 'basic', 'gears']) this.upgradeBelts(this.lanes[k].parts, 'belt2', 'bridge2');
    this.note('upgrade', 'lanes to fast belts');
    this.mall('wires', 'wire', ['copper_plate'], 2);
    this.mall('circuits', 'circuit', ['iron_plate', 'wire'], 3, { solo: true });
    this.fill('logistic');
    this.upgradeTrunks('belt2', 'bridge2');
    this.field('copper_ore', { units: 8, smelter: 'smelter1' });
    this.field('iron_ore', { units: 8, smelter: 'smelter1' });
    this.field('copper_ore', { units: 8, smelter: 'smelter1' });
  }
  oil() {
    this.tech('fluids');
    const seep = this.patches.find((p) => p.ore === oreOf('crude'));
    const chem = (r) => ({ key: 'chem1', recipe: r }), ref = (r) => ({ key: 'refinery', recipe: r }), two = (m, size, ins) => ({ size, left: m, right: m, in: ins });
    const mid = { x: (this.cx + seep.x) / 2, y: (this.cy + seep.y) / 2 };
    const L = this.lane('oil', [
      two(chem('concrete'), 3, ['water', 'water']), two(ref('sulfur'), 4, ['water', 'naphtha']), two(chem('plastic'), 3, ['naphtha', 'naphtha']),
      two(ref('sulfur'), 4, ['naphtha', 'water']), ...this.rows(['kit_chemical', 'kit_chemical'], ['kit_chemical', 'kit_chemical']).map((r) => ({ ...r, left: { ...r.left, key: 'assembler1' }, right: { ...r.right, key: 'assembler1' } })),
    ], { near: mid, gapEvery: 1, solo: true, belt: 'belt2' });
    this.feed('brick', L, 'belt2');
    this.fill('oil', 2, 'concrete');
    const water = L.segments.find((q) => q.fluid === 'water').tiles[0];
    this.pumps(1, water);
    this.supply('oil', 'water', water);
    this.mall('motors', 'motor', ['steel', 'gear', 'wire'], 3);
    for (const k of ['coal', 'motor']) this.feed(k, L, 'belt2');
    this.tech('oil');
    const rf = this.refineries(3, { x: seep.x, y: seep.y });
    this.fluid = { water, crude: rf.crude, naphtha: rf.product };
    this.wells(2, rf.crude);
    this.supply('oil', 'naphtha', rf.product);
    this.fill('oil', 2, 'sulfur'); this.fill('oil', 2, 'plastic'); this.fill('oil', 2, 'sulfur');
    this.tech('chem_kits');
    this.order.push('acid', 'titanium', 'turbines', 'processors', 'express', 'crafting1', 'core3', 'mining2', 'adv_kits');
    this.fill('oil');
  }
  /** One product from parts in the Core. The last item in `feeds` gets half the belt. */
  mall(name, recipe, feeds, pairs, { near, belt = 'belt2', solo = false, out = 'core' } = {}) {
    const L = this.lane(name, this.rows(...Array(pairs).fill([recipe, recipe])), { near, belt, solo, out: out === 'core' ? out : this.lanes[out] });
    feeds.forEach((k, i) => this.feed(k, L, belt, i > 0 && i === feeds.length - 1));
    return this.fill(name);
  }
  /** Keep at least `spare` kW in hand: turbines once there are any, coal before that. */
  ensurePower(spare) {
    const g = this.g;
    this.wait(5);
    for (let n = 0; g.power.capacity < g.power.wanted + spare && n < 6; n++) {
      if (this.done('turbines') && this.fluid) {
        this.wells(2, this.fluid.crude);
        const rf = this.refineries(4, { x: this.fluid.crude[0], y: this.fluid.crude[1] });
        this.link(rf.crude, this.fluid.crude, 'crude');
        const t = this.turbines(4, { x: rf.product[0], y: rf.product[1] });
        this.link(t, rf.product, 'naphtha');
      } else {
        const name = 'coal' + (this.coalLanes = (this.coalLanes || 0) + 1), pair = { size: 2, left: { key: 'burner' }, right: { key: 'burner' } };
        const patch = this.patches.filter((p) => p.ore === oreOf('coal'))[Math.min(this.coalLanes, 3)];
        const L = this.lane(name, Array(8).fill(pair), { near: patch, load: 4 });
        this.field('coal', { units: 8, to: L });
        this.fill(name);
      }
      this.wait(60);
    }
    this.note('power', `${Math.round(g.power.wanted)} of ${Math.round(g.power.capacity)} kW`);
  }
  scale() {
    for (let i = 0; i < 4 && this.corners.length; i++) this.annex();
    this.note('doors', `${this.doors().length} free`);
    this.ensurePower(5000);
    this.tech('assembly2');
    this.upgrade('assembler1', 'assembler2');
    if (this.done('arc_furnace')) this.upgrade('smelter1', 'smelter2', 60);
    this.wells(2, this.fluid.crude);
    this.ensurePower(3000);
  }
  /** Lanes whose machines need a fluid at the back. */
  wet(name, rows, { near, feeds = [], fluids, belt = 'belt2', solo = false }) {
    const L = this.lane(name, rows, { near, gapEvery: 1, belt, solo });
    feeds.forEach((k, i) => this.feed(k, L, belt, i > 0 && i === feeds.length - 1));
    for (const f of fluids) this.supply(name, f, this.fluid[f]);
    return this.fill(name);
  }
  pair(key, recipe, size, first, last = first) { const m = { key, recipe }; return { size, left: m, right: m, in: [first, last] }; }
  moreNaphtha(n, wells) {
    const at = { x: this.fluid.crude[0], y: this.fluid.crude[1] };
    if (wells) this.wells(wells, this.fluid.crude);
    const rf = this.refineries(n, at);
    this.link(rf.crude, this.fluid.crude, 'crude');
    this.link(rf.product, this.fluid.naphtha, 'naphtha');
  }
  /** Kits were short, so double everything behind them. */
  expand() {
    this.note('doors', `${this.doors().length} free`);
    const st = { key: 'smelter2', recipe: 'steel' }, row = { size: 2, left: st, right: st };
    const S = this.lane('steel2', [row, row, row, row], { belt: 'belt2' });
    this.feed('coal', S, 'belt2'); this.feed('iron_plate', S, 'belt2', true);
    this.fill('steel2');
    this.field('iron_ore', { units: 10, smelter: 'smelter2', belt: 'belt2' });
    this.field('iron_ore', { units: 10, smelter: 'smelter2', belt: 'belt2' });
    this.mall('gears2', 'gear', ['iron_plate'], 2);
    this.mall('basic2', 'kit_basic', ['copper_plate', 'gear'], 2);
    // One long line: copper in, wire, iron in, circuits, brick straight from the kilns, kits.
    this.mall('logistic2', 'kit_logistic', [], 3);
    this.field('stone', { units: 6, smelter: 'smelter2', to: this.lanes.logistic2, belt: 'belt2' });
    this.mall('circuits2', 'circuit', [], 3, { out: 'logistic2' });
    this.feed('iron_plate', this.lanes.circuits2, 'belt2');
    this.mall('wires2', 'wire', ['copper_plate'], 2, { out: 'circuits2' });
    this.moreNaphtha(3, 2);
    const near = { x: this.fluid.naphtha[0], y: this.fluid.naphtha[1] };
    this.wet('sulfur', [this.pair('refinery', 'sulfur', 4, 'water', 'naphtha'), this.pair('refinery', 'sulfur', 4, 'naphtha', 'water')], { near, fluids: ['water', 'naphtha'], solo: true });
    this.ensurePower(3000);
  }
  acid() {
    this.tech('acid');
    const chem = (r) => ({ key: 'chem1', recipe: r }), two = (m, ins) => ({ size: 3, left: m, right: m, in: ins }), A = ['acid', 'acid'];
    const L = this.lane('acid', [
      { size: 3, acid: true, left: { ...chem('acid'), away: true }, right: { ...chem('acid'), away: true } },
      two(chem('battery'), A), two(chem('battery'), A), two(chem('processor'), A), two(chem('processor'), A), two(chem('processor'), A),
      ...this.rows(['kit_advanced', 'kit_advanced'], ['kit_advanced', 'kit_advanced'], ['kit_advanced', 'kit_advanced']),
    ], { gapEvery: 1, belt: 'belt2' });
    this.note('doors', `${this.doors().length} free`);
    this.supply('acid', 'water', this.fluid.water);
    this.pumps(2, this.fluid.water);
    this.chain('circuits', 'acid', 'belt2');            // brings circuits and iron
    this.chain('sulfur', 'acid', 'belt2');
    for (const k of ['copper_plate', 'plastic']) this.feed(k, L, 'belt2');
    this.fill('acid', 99, 'acid'); this.fill('acid', 99, 'battery');
    this.tech('titanium');
    this.field('titanium_ore', { units: 8, smelter: 'smelter2', to: L });
    this.field('quartz', { units: 6, smelter: 'smelter2' });
    this.tech('turbines'); this.ensurePower(4000);
    this.tech('processors');
    this.fill('acid', 99, 'processor');
    this.tech('adv_kits');
    this.order.push('assembly3', 'boosters', 'chem_vessel', 'composites', 'propellant', 'control', 'rocketry', 'payloads', 'fusion');
    this.fill('acid');
  }
  /** Acid, and one product that needs it, from Core stock. */
  acidLane(name, recipe, pairs, feeds) {
    const plant = { key: 'chem1', recipe: 'acid', away: true };
    this.wet(name, [{ size: 3, acid: true, left: plant, right: plant }, ...Array.from({ length: pairs }, () => this.pair('chem1', recipe, 3, 'acid'))],
      { feeds, fluids: ['water'] });
    this.pumps(1, this.fluid.water);
  }
  rocket() {
    const oil = { x: this.fluid.naphtha[0], y: this.fluid.naphtha[1] };
    this.demolish('basic'); this.demolish('gears');
    this.mall('circuits3', 'circuit', ['iron_plate', 'wire'], 3);
    this.acidLane('chips', 'processor', 4, ['sulfur', 'plastic', 'circuit']);
    this.acidLane('cells', 'battery', 1, ['sulfur', 'iron_plate', 'copper_plate']);
    this.mall('advanced2', 'kit_advanced', ['battery', 'processor'], 2);
    this.field('titanium_ore', { units: 8, smelter: 'smelter2', to: this.lanes.advanced2 });
    this.tech('boosters');
    for (const k of ['acid', 'acid', 'chips', 'wires']) this.booster(k);
    this.tech('composites', 9000);
    this.moreNaphtha(4, 2);
    this.wet('fiber', [this.pair('chem1', 'fiber', 3, 'naphtha'), this.pair('chem1', 'fiber', 3, 'naphtha'), this.pair('chem1', 'fiber', 3, 'naphtha'), this.pair('chem1', 'plastic', 3, 'naphtha')], { near: oil, fluids: ['naphtha'], solo: true });
    if (!this.field('coal', { units: 8, to: this.lanes.fiber, belt: 'belt2' })) this.feed('coal', this.lanes.fiber, 'belt2');
    this.demolish('basic2');
    this.mall('hull', 'hull_panel', [], 2, { solo: true });
    this.chain('fiber', 'hull', 'belt2');
    this.feed('titanium_plate', this.lanes.hull, 'belt2', true);
    this.upgrade('chem1', 'chem2', 40);
    this.demolish('steel');
    this.tech('control', 9000);
    this.mall('control', 'control_unit', ['battery', 'processor'], 1, { solo: true });
    this.field('quartz', { units: 6, smelter: 'smelter2', to: this.lanes.control, belt: 'belt2' });
    this.tech('rocketry', 12000);
    for (const k of ['acid', 'advanced2']) this.retire(k, 'kit_advanced');      // the silo needs their processors first
    this.wet('rocket_fuel', [this.pair('refinery', 'fuel', 4, 'crude'), this.pair('refinery', 'fuel', 4, 'crude'), this.pair('chem1', 'rocket_fuel', 3, 'naphtha'), this.pair('chem1', 'rocket_fuel', 3, 'naphtha'), this.pair('chem1', 'rocket_fuel', 3, 'naphtha')], { near: oil, fluids: ['crude', 'naphtha'], solo: true });
    const L = this.lane('silo', [{ size: 5, right: { key: 'silo', recipe: 'launch' } }], { belt: 'belt2' });
    this.mall('rocket', 'rocket_part', [], 2, { out: 'silo' });
    this.chain('rocket_fuel', 'rocket', 'belt2');
    this.chain('hull', 'rocket', 'belt2');
    this.chain('control', 'rocket', 'belt2');
    this.ensurePower(5000);
    this.fill('silo');
    for (const k of ['acid', 'advanced2']) this.fill(k);
    this.until(() => this.g.launches > 0, 7200, 'first launch');
  }
  fusion() {
    this.booster('rocket_fuel');
    this.tech('fusion', 9000);
    const lake = { x: this.fluid.water[0], y: this.fluid.water[1] };
    const d = this.refineries(4, lake, 'deuterium');
    this.pumps(4, d.crude);
    this.fluid.deuterium = d.product;
    const e = this.single('reactor', { x: d.product[0], y: d.product[1] });
    this.pipeInto(e, d.product, 'deuterium');
    this.wait(120);
    this.note('power', `${Math.round(this.g.power.wanted)} of ${Math.round(this.g.power.capacity)} kW`);
  }
  /** Load the silo for a mission: two unloaders beside the Core take turns with whatever is still missing. */
  fly(key, limit = 14400) {
    const g = this.g, L = this.lanes.silo, [x, y] = L.machines[0], r = data.RECIPES[data.R[key]];
    this.until(() => g.recipesUnlocked.has(r.id), limit, key);
    const res = g.apply([{ op: 'config', x, y, cfg: { recipe: key } }]);
    if (res.failed) throw new Error(`${key}: ${res.reason}`);
    if (!L.tapList) { L.tapList = []; for (const k of ['glass', 'battery']) { this.feed(k, L, 'belt2'); L.tapList.push(L.taps[k]); } }
    if (r.fin.deuterium && !L.wet) { this.pipeInto(this.at(x, y), this.fluid.deuterium, 'deuterium'); L.wet = true; }
    const t = this.now, before = g.launches;
    this.until(() => {
      const inv = this.at(x, y).inv;
      // The colony ship needs rocket fuel as it is, so stop turning it into parts once there are enough.
      if (r.in.rocket_fuel && !L.saved && inv[I.rocket_part] + this.stock('rocket_part') >= r.in.rocket_part) { L.saved = true; this.retire('rocket', 'rocket_part'); }
      const need = Object.entries(r.in).filter(([k, n]) => inv[I[k]] < n && this.stock(k) > 1).map(([k]) => I[k]);
      L.tapList.forEach(([a, b], i) => { const want = need[i % Math.max(1, need.length)] || 0, u = this.at(a, b); if (u.filter !== want) g.apply([{ op: 'config', x: a, y: b, cfg: { filter: want } }]); });
      return r.mission ? g.missions.has(key) : g.launches > before;
    }, limit, key);
    this.note('flown', `${key} after ${Math.round((this.now - t) / 60)} min of loading`);
  }
  missions() {
    this.demolish('gears2'); this.demolish('steel2');            // plenty in stock
    this.tech('payloads', 9000);
    this.fly('mission_satellite');
    this.fusion();
    this.fly('launch');
    this.fly('mission_station');
    this.fly('launch');
    while (this.stock('orbital_data') < 4000 && !this.done('colony') && !this.g.research.queue.includes(T.colony)) this.fly('launch');
    this.order.push('colony');
    this.tech('colony', 14400);
    this.fly('mission_mirror');
    this.fly('mission_colony');
  }
}
const oreOf = (key) => data.ORES.findIndex((o) => o?.item === key || (o?.fluid && o.fluid === key));

export function play(opts, until) {
  const p = new Player(opts);
  for (const stage of ['opening', 'coalPower', 'firstKits', 'logistics', 'motors', 'oil', 'scale', 'expand', 'acid', 'rocket', 'missions']) { p.note('stage', stage); try { p[stage](); } catch (e) { if (process.argv.includes('--map')) console.log(p.map(48, ...(process.argv[process.argv.indexOf('--map') + 1] || '').split(',').filter(Boolean).map(Number))); console.log(p.report()); const i = process.argv.indexOf('--look'); if (i > 0) console.log(p.look(process.argv[i + 1])); throw e; } if (stage === until) break; }
  return p;
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
  const p = play({ seed: +arg('seed', 7), verbose: !process.argv.includes('--quiet') }, arg('until'));
  console.log(p.report()); console.log(p.waited);
}
