// The simpler windows: Core stock, production figures, item guide with a ratio calculator, blueprints and the menu.
import { ITEMS, FLUIDS, I, F } from '../data.js';
import { h, svg, fill, gameIcon, setText, setVar, fmt, rate, kw, copyText } from './dom.js';
import { settings, remember } from './settings.js';
import * as ratios from './ratios.js';
import * as BP from './blueprint.js';

const icon = (ui, k, px) => gameIcon(ui, I[k] ? 'item' : 'fluid', I[k] || F[k], px);
const embedded = window.self !== window.top; // downloads do nothing inside another page

export const stockWindow = { title: 'Core contents', build(ui, body) {
  const g = ui.game, cap = h('p.dim'), grid = h('div.stock-grid');
  body.append(cap, grid);
  let sig = '', cells = [];
  return () => {
    setText(cap, `Room for ${fmt(g.coreCap)} of each item. Extra is thrown away.`);
    const list = ITEMS.filter((d) => d && (g.stock[d.id] > 0 || g.delivered[d.id] > 0)), s = list.map((d) => d.id) + '|' + settings.pins;
    if (s !== sig) {
      sig = s;
      cells = list.map((d) => { const n = h('b'), r = h('small'), bar = h('i.bar'), on = settings.pins.includes(d.key); return { d, n, r, bar, el: h('div.stock-cell', h('button.flow', { onclick: () => ui.windows.show('items', d.key) }, gameIcon(ui, 'item', d.id, 30), h('span', d.name, r), n), h('button.round' + (on ? '.on' : ''), { 'aria-label': `Pin ${d.name} to the top bar`, 'aria-pressed': on, onclick: () => { remember({ pins: on ? settings.pins.filter((k) => k !== d.key) : [...settings.pins, d.key].slice(-6) }); ui.hud.pickAt = 0; ui.windows.refresh(); } }, svg('pin', 18)), bar) }; });
      fill(grid, cells.map((c) => c.el));
    }
    for (const c of cells) { const v = g.stats.rate(c.d.id, 'core'); setText(c.n, fmt(g.stock[c.d.id])); setText(c.r, v ? `${rate(v)} a min in` : ''); setVar(c.bar, '--p', Math.min(1, g.stock[c.d.id] / g.coreCap).toFixed(2)); }
  };
} };

function chart(series, names) {
  const W = 600, H = 150, top = Math.max(1, ...series.flat()) * 1.1;
  const line = (s, i) => `<path class="s${i}" d="M${s.map((v, k) => `${(k / Math.max(1, s.length - 1) * W).toFixed(1)} ${(H - v / top * H).toFixed(1)}`).join('L')}"/>`;
  const el = h('div.chart');
  el.innerHTML = `<svg viewBox="0 -4 ${W} ${H + 8}" preserveAspectRatio="none" aria-hidden="true"><path class="base" d="M0 ${H}H${W}"/>${series.map(line).join('')}</svg>`;
  el.append(h('div.chart-key', names.map((n, i) => h('span', h('i.dot.s' + i), n)), h('span.dim', 'Last 10 minutes')));
  return el;
}

export const productionWindow = { title: 'Production', build(ui, body) {
  const g = ui.game, graph = h('div'), table = h('div.table'), hint = h('p.dim');
  let chosen = 0, sort = 'made', tick = 0;
  const head = h('div.row.head', [['name', 'Item'], ['made', 'Made a min'], ['used', 'Used a min']].map(([k, n]) => h('button', { onclick: () => { sort = k; tick = 0; ui.windows.refresh(); } }, n)));
  body.append(graph, hint, head, table);
  return () => {
    if (tick++ % 5) return; // once a second is plenty here
    const rows = ITEMS.filter(Boolean).map((d) => ({ d, made: g.stats.rate(d.id, 'made'), used: g.stats.rate(d.id, 'used') })).filter((r) => r.made || r.used);
    rows.sort((a, b) => (sort === 'name' ? a.d.name.localeCompare(b.d.name) : b[sort] - a[sort]));
    const short = rows.filter((r) => r.used > r.made * 1.05 + 0.5 && r.made + r.used > 1);
    setText(hint, !rows.length ? 'Nothing made yet. Figures appear once machines run.' : short.length ? `${short.map((r) => r.d.name).join(', ')} ${short.length === 1 ? 'is' : 'are'} used faster than made. Add machines there first.` : 'Everything is made at least as fast as it is used.');
    const focus = document.activeElement?.dataset?.item;
    fill(table, rows.map((r) => h('button.row' + (chosen === r.d.id ? '.on' : ''), { 'data-item': r.d.id, onclick: () => { chosen = chosen === r.d.id ? 0 : r.d.id; tick = 0; ui.windows.refresh(); } }, h('span', gameIcon(ui, 'item', r.d.id, 24), r.d.name), h('b', rate(r.made)), h(short.includes(r) ? 'b.bad' : 'b', rate(r.used)))));
    if (focus) table.querySelector(`[data-item="${focus}"]`)?.focus();
    if (chosen) fill(graph, h('h3', ITEMS[chosen].name), chart([[...g.stats.series(chosen, 'made')], [...g.stats.series(chosen, 'used')]], ['Made', 'Used']), h('button.btn', { onclick: () => ui.windows.show('items', ITEMS[chosen].key) }, 'How it is made'));
    else { const p = [...g.stats.powerSeries()]; fill(graph, h('h3', 'Power'), chart([p.map((v) => v.made), p.map((v) => v.wanted)], ['Made', 'Wanted'])); }
  };
} };

export const itemsWindow = { title: 'Items', build(ui, body, key) {
  const g = ui.game, go = (k) => ui.windows.show('items', k);
  if (!key) { body.append(h('div.grid', ITEMS.concat(FLUIDS).filter(Boolean).map((d) => h('button.pick', { onclick: () => go(d.key) }, icon(ui, d.key, 32), h('span', d.name))))); return; }
  const r = ratios.recipeFor(key), chip = (k, n) => h('button.cost', { onclick: () => go(k) }, icon(ui, k, 24), n ? `${n} ` : '', ratios.nameOf(k));
  const recipe = (x) => h('div.recipe-line', Object.entries({ ...x.in, ...x.fin }).map(([k, n]) => chip(k, n)), svg('arrow', 18), Object.entries({ ...x.out, ...x.fout }).map(([k, n]) => chip(k, n)), h('span.dim', `${x.time} s in a ${ratios.bestMachine(g, x.cat).name.toLowerCase()}`));
  const uses = ratios.usedIn(key), result = h('div.table'), input = h('input', { type: 'number', value: 60, min: 1, max: 100000, inputmode: 'numeric', 'aria-label': 'How many a minute' });
  const calc = () => {
    const p = ratios.plan(g, key, Math.max(0, +input.value || 0));
    fill(result, [...p.steps, ...p.raw].map((s) => h('div.row', h('span', icon(ui, s.key, 24), ratios.nameOf(s.key), h('small', rate(s.rate) + ' a min')), h('b', gameIcon(ui, 'building', s.def.id, 26), `${Math.ceil(s.count - 1e-6)} × ${s.def.name}`))), h('p.dim', p.power ? `Uses about ${kw(p.power)} with everything running.` : 'Needs no power.'));
  };
  input.addEventListener('input', calc);
  body.append(h('div.item-head', icon(ui, key, 48), h('h2', ratios.nameOf(key))), h('h3', 'How it is made'), r ? recipe(r) : h('p', I[key] ? 'Dug out of the ground by drills.' : key === 'water' ? 'Pumped from lakes with a brine pump.' : 'Pumped from oil seeps with an oil well.'),
    h('h3', 'Used in'), uses.length ? uses.map(recipe) : h('p', 'Research and building only.'), h('h3', 'What it takes'), h('label.calc', 'To make', input, 'a minute'), result);
  calc();
} };

export const blueprintsWindow = { title: 'Blueprints', build(ui, body) {
  const code = h('textarea', { rows: 3, placeholder: 'Paste a blueprint code here', 'aria-label': 'Blueprint code' }), err = h('p.bad'), list = h('div.table');
  const paint = () => { const all = BP.library.load(); fill(list, all.length ? all.map((b) => h('div.row', h('span', b.name, h('small', `${b.items.length} buildings, ${b.w} × ${b.h}`)), h('span', h('button.btn.main', { onclick: () => ui.tools.paste(b) }, 'Place'), h('button.btn', { onclick: async (e) => { code.value = BP.encode(b); setText(e.target, (await copyText(code.value, code)) ? 'Copied' : 'Select and copy above'); } }, 'Copy code'), h('button.round', { 'aria-label': `Delete ${b.name}`, onclick: async () => { if (await ui.dialogs.ask({ title: `Delete ${b.name}?`, buttons: [{ text: 'Keep it', value: false }, { text: 'Delete', value: true, main: true }] })) { BP.library.remove(b); paint(); } } }, svg('trash', 18))))) : h('p', 'Nothing saved. Copy a part of your factory, then press Save.')); };
  body.append(code, err, h('button.btn', { onclick: () => { try { BP.library.add(BP.decode(code.value)); code.value = ''; setText(err, ''); paint(); } catch (e) { setText(err, e.message); } } }, 'Add from code'), list);
  paint();
} };

const CONTROLS = [['W A S D', 'Move'], ['Wheel', 'Zoom'], ['1 to 9', 'Choose a building'], ['R', 'Rotate, or swap the bend while dragging'], ['Q', 'Copy the building under the pointer'], ['E', 'Select an area. Shift+drag also starts it'], ['With a selection', 'Drag or arrows move, R rotates, F flips, U upgrades, C clears items off conveyors, Del deletes'], ['X', 'Remove'], ['Ctrl C, X, V', 'Copy, cut, paste an area'], ['Ctrl Z, Y', 'Undo, redo'], ['U', 'Upgrade an area'], ['F', 'Flip what you are pasting'], ['Alt', 'Show recipes and problems'], ['Space', 'Pause'], ['T, P, I, B, M', 'Research, production, items, blueprints, map']];
export const menuWindow = { title: 'Regolith Works', build(ui, body) {
  const a = ui.actions, note = h('p', { role: 'status' }), code = h('textarea', { rows: 3, 'aria-label': 'Save code', placeholder: 'Save code' });
  const say = (t) => setText(note, t), run = (f) => async () => { try { await f(); } catch (e) { say(e?.message || 'That did not work.'); } };
  const load = async (text) => {
    if (!text.trim()) return say('Paste a save code first.');
    if (await ui.dialogs.ask({ title: 'Replace this factory?', text: 'The saved factory takes its place. Copy a code for the current one first if you want it back.', buttons: [{ text: 'Cancel', value: false }, { text: 'Load it', value: true, main: true }] })) { await a.importCode(text.trim()); ui.windows.closeAll(); ui.toasts.show('Save loaded', { icon: 'save' }); }
  };
  const file = h('input', { type: 'file', accept: '.txt', hidden: true, onchange: run(async () => { if (file.files[0]) await load(await file.files[0].text()); }) });
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: a.getVolume(), 'aria-label': 'Sound volume', oninput: () => a.setVolume(+vol.value) });
  body.append(h('div.buttons', h('button.btn.main', { onclick: () => ui.windows.closeAll() }, 'Resume'), h('button.btn', { onclick: run(async () => { await a.save(); say('Saved in this browser.'); }) }, 'Save now'), h('button.btn', { onclick: () => newGame(ui) }, 'New game'), h('button.btn', { onclick: () => ui.windows.show('items') }, 'Item guide')), note,
    h('label.calc', svg('sound'), 'Sound', vol), h('h3', 'Move your factory to another device'), code,
    h('div.buttons', h('button.btn', { onclick: run(async () => { code.value = await a.exportCode(); say((await copyText(code.value, code)) ? 'Code copied. Paste it on the other device.' : 'Select the code above and copy it.'); }) }, 'Copy save code'), h('button.btn', { onclick: run(() => load(code.value)) }, 'Load this code'), h('button.btn', { onclick: () => file.click() }, 'Load a file'),
      embedded ? null : h('button.btn', { onclick: run(async () => { const url = URL.createObjectURL(new Blob([await a.exportCode()], { type: 'text/plain' })); h('a', { href: url, download: 'regolith-works.txt' }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }) }, 'Download a file'), file),
    h('h3', 'Controls'), h('p', 'On a phone: drag to move, pinch to zoom, hold a building to copy it. With a building chosen, tap or drag to place it.'), h('dl.controls', CONTROLS.map(([k, t]) => [h('dt', k), h('dd', t)])));
} };
async function newGame(ui) {
  const seed = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'Random', 'aria-label': 'Map seed' });
  const mode = await ui.dialogs.ask({ title: 'Start a new game?', text: 'This replaces the current factory. In sandbox everything is unlocked and free.', body: h('label.calc', 'Map seed', seed), buttons: [{ text: 'Cancel', value: null }, { text: 'Sandbox', value: 'sandbox' }, { text: 'Normal game', value: 'normal', main: true }] });
  if (mode) { ui.windows.closeAll(); ui.actions.newGame({ mode, ...(/^\d+$/.test(seed.value.trim()) && { seed: +seed.value }) }); }
}
