// Ties the interface together. main.js calls update() every frame and draws ui.view.
import { TECHS, BUILDINGS, B, GOALS, ITEMS, I } from '../data.js';
import { h, lower } from './dom.js';
import { settings, remember } from './settings.js';
import { History } from './history.js';
import { Camera } from './camera.js';
import { Census } from './census.js';
import { Tools } from './tools.js';
import { Input } from './input.js';
import { Dock } from './dock.js';
import { Hud, nearestOre } from './hud.js';
import { WorldMap, mapWindow } from './minimap.js';
import { Inspector } from './inspector.js';
import { Windows, Dialogs, Toasts } from './windows.js';
import { researchWindow } from './research.js';
import { stockWindow, productionWindow, itemsWindow, blueprintsWindow, menuWindow } from './screens.js';
import { library } from './blueprint.js';

export class UI {
  constructor({ root, canvas, game, renderer, cam, actions }) {
    Object.assign(this, { root, canvas, game, renderer, cam, actions });
    this.view = { ghosts: [], hover: 0, selected: new Set(), box: null, overlay: 'none', grid: false };
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.lastSpeed = 1; this.clock = 0; this.slot = 0; this.now = 0;
    this.history = new History(this);
    this.camera = new Camera(this);
    this.census = new Census();
    this.toasts = new Toasts(this);
    this.dialogs = new Dialogs(this);
    this.hud = new Hud(this);
    this.map = new WorldMap(this);
    this.dock = new Dock(this);
    this.inspector = new Inspector(this);
    this.windows = new Windows(this, { research: researchWindow, production: productionWindow, items: itemsWindow, stock: stockWindow, blueprints: blueprintsWindow, map: mapWindow, menu: menuWindow });
    this.tools = new Tools(this);
    this.input = new Input(this);
    addEventListener('resize', () => this.resize());
    root.classList.toggle('touch', this.touch);
    this.resize();
    this.dock.render();
    this.hud.refresh(1);
  }
  get sandbox() { return this.game.mode === 'sandbox'; }
  sound(name) { this.actions.sound(name); }

  setGame(game) {
    this.game = game;
    this.history.clear(); this.census.reset();
    this.tools.select(null); this.inspector.close(); this.windows.closeAll();
    this.hud.reset(); this.map.reset(); this.dock.render(); this.hud.refresh(this.now);
  }

  // ---------------------------------------------------------------- frame
  update(dt, timeSec) {
    this.now = timeSec;
    this.input.update(dt);
    this.census.update(this.game, dt);
    this.map.update();
    this.clock += dt;
    if (this.clock < 0.05) return;
    this.clock = 0;
    // One part per 50 ms, so each refreshes five times a second and never all in the same frame.
    switch (this.slot++ % 4) {
      case 0: this.hud.refresh(timeSec); break;
      case 1: this.dock.refresh(); break;
      case 2: this.windows.refresh(); this.inspector.refresh(); break;
      case 3: this.map.refresh(); this.overlay();
    }
  }
  overlay() {
    const m = this.tools.def?.menu, k = this.tools.def?.kind;
    this.view.overlay = m === 'power' ? 'power' : m === 'fluids' ? 'fluid' : settings.status ? 'status' : 'none';
    this.view.grid = !!this.tools.active && k !== undefined;
  }
  onEvent(ev) {
    if (ev.t === 'research') {
      const t = TECHS[ev.id];
      this.dock.render();
      if (t) this.toasts.show(`${t.name} researched${t.unlocks.length ? '. New: ' + t.unlocks.map((k) => lower(BUILDINGS[B[k]].name)).join(', ') : ''}`, { icon: 'flask' });
    } else if (ev.t === 'unlock') this.dock.render();
    else if (ev.t === 'goal') {
      const g = GOALS[ev.id ?? this.game.goal - 1], r = Object.entries(g?.reward || {});
      if (g) this.toasts.show(`Goal done: ${lower(g.text)}${r.length ? '. The Core gets ' + r.map(([k, n]) => `${n} ${lower(ITEMS[I[k]].name)}`).join(' and ') : ''}`, { icon: 'check' });
    } else if (ev.t === 'win') this.win();
    else if (ev.t === 'launch' && this.game.launches > 1) this.toasts.show(`Rocket ${this.game.launches} launched`, { item: I.rocket_part });
  }
  win() {
    const hours = this.game.tickCount / 30 / 3600;
    this.dialogs.ask({ title: 'You reached orbit', text: `Your first rocket left the planet after ${hours < 1 ? Math.round(hours * 60) + ' minutes' : hours.toFixed(1) + ' hours'}. Its orbital data pays for upgrades that never run out, and there are bigger goals waiting.`, buttons: [{ text: 'Keep building', value: 1, main: true }] });
  }

  // ---------------------------------------------------------------- layout
  resize() {
    this.width = innerWidth; this.height = innerHeight;
    this.compact = innerWidth < 1000 || innerHeight < 560;
    this.root.classList.toggle('compact', this.compact);
    this.root.classList.toggle('short', innerHeight < 560);
    this.hud.pickAt = 0; this.map.sig = '';
    this.free = null;
  }
  setTouch(on) { if (on !== this.touch) { this.touch = on; this.root.classList.toggle('touch', on); this.dock.sync(); } }
  /** The part of the screen not under the top strip, the console or the inspector. */
  freeArea() {
    if (this.free) return this.free;
    const y = this.root.querySelector('.top').getBoundingClientRect().bottom, ins = this.inspector.id ? this.inspector.el.getBoundingClientRect() : null;
    let w = this.width, bottom = this.dock.el.getBoundingClientRect().top;
    if (ins) { if (ins.width > this.width * 0.8) bottom = Math.min(bottom, ins.top); else w = ins.left; }
    return (this.free = { x: 0, y, w, h: Math.max(80, bottom - y) });
  }
  onWindow() { this.free = null; this.root.classList.toggle('has-inspector', !!this.inspector.id); this.root.classList.toggle('has-window', !!this.windows?.open); }
  onToolChange() { this.dock.sync(); this.root.classList.toggle('has-tool', !!this.tools.active); this.overlay(); }

  // ---------------------------------------------------------------- commands
  tapWorld(sx, sy) { const e = this.tools.entityAtScreen(sx, sy); if (e && e.id !== this.inspector.id) this.inspector.show(e.id); else this.inspector.close(); }
  rotate(d) {
    if (this.tools.rotate(d)) return;
    const e = this.inspector.id ? this.inspector.ref : this.touch ? null : this.game.ents[this.view.hover];
    if (e && e.id !== this.game.core.id) this.tools.apply([{ op: 'rotate', x: e.x, y: e.y, rot: (e.rot + d + 4) % 4 }], 'rotate');
  }
  setSpeed(s) { if (s) this.lastSpeed = s; this.actions.setSpeed(s); this.hud.refresh(this.now); this.sound('click'); }
  togglePause() { this.setSpeed(this.actions.getSpeed() ? 0 : this.lastSpeed); }
  toggleStatus() { remember({ status: !settings.status }); this.overlay(); }
  escape() { if (this.dialogs.open) this.dialogs.open(null); else if (!this.tools.cancel() && !this.windows.closeAll() && !this.inspector.close()) this.windows.toggle('menu'); }
  findOre(key) { const p = nearestOre(this.game, key); if (p) this.camera.flyTo(p.x, p.y, Math.max(20, Math.min(32, this.cam.zoom))); }
  researchProgress() {
    const g = this.game, id = g.research.queue[0];
    if (id === undefined) return 0;
    let need = 0, paid = 0;
    const cost = g.techCost(id);
    for (const k in cost) { need += cost[k]; paid += Math.min(cost[k], g.research.paid[k] || 0); }
    return need ? paid / need : 0;
  }
  async saveBlueprint(bp) {
    const name = h('input', { type: 'text', maxlength: 40, value: bp.name === 'Blueprint' ? '' : bp.name, placeholder: 'Name', 'aria-label': 'Blueprint name' });
    if (!(await this.dialogs.ask({ title: 'Save this blueprint', body: name, buttons: [{ text: 'Cancel', value: false }, { text: 'Save', value: true, main: true }] }))) return;
    const ok = library.add({ ...bp, name: name.value.trim() || 'Blueprint' });
    this.toasts.show(ok ? 'Saved to your blueprints' : 'Saved for this visit only: this browser blocks storage. Copy its code to keep it.', { icon: 'library' });
  }
}
