// Ties the interface together. main.js calls update() every frame and draws ui.view.
import { TECHS, T, BUILDINGS, B, GOALS } from '../data.js';
import { h, lower, countOf } from './dom.js';
import { settings, remember } from './settings.js';
import { History } from './history.js';
import { Camera } from './camera.js';
import { Census } from './census.js';
import { Tools } from './tools.js';
import { Clipboard } from './clipboard.js';
import { Input } from './input.js';
import { Dock } from './dock.js';
import { Hud } from './hud.js';
import { Guide } from './guide.js';
import { Tooltip } from './tooltip.js';
import { Search } from './search.js';
import { SpaceProgramme } from './missions.js';
import { WorldMap } from './minimap.js';
import { Inspector } from './inspector.js';
import { RelicPanel, relicAt } from './relics.js';
import { Milestones } from './milestones.js';
import { Windows, Dialogs, Toasts } from './windows.js';
import { WINDOWS } from './screens/index.js';
import { library } from './blueprint.js';

const COMPACT_WIDTH = 1120;
const SHORT_HEIGHT = 560;
const WIDE_CARD = 700; // from this width on, a compact window has room for the map beside the goal card

export class UI {
  constructor({ root, canvas, game, renderer, cam, actions }) {
    Object.assign(this, { root, canvas, game, renderer, cam, actions });
    this.view = { ghosts: [], hover: 0, selected: new Set(), box: null, overlay: 'none', grid: false };
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.rocketry = T.rocketry;
    this.lastSpeed = 1;
    this.clock = 0;
    this.slot = 0;
    this.now = 0;
    this.measure();

    this.history = new History(this);
    this.camera = new Camera(this);
    this.census = new Census();
    this.toasts = new Toasts(this);
    this.dialogs = new Dialogs(this);
    this.hud = new Hud(this);
    this.map = new WorldMap(this);
    this.dock = new Dock(this);
    this.inspector = new Inspector(this);
    this.relics = new RelicPanel(this);
    this.milestones = new Milestones(this);
    this.windows = new Windows(this, WINDOWS);
    this.search = new Search(this);
    this.space = new SpaceProgramme(this);
    this.tools = new Tools(this);
    this.clipboard = new Clipboard(this);
    this.input = new Input(this);
    this.guide = new Guide(this);
    this.tooltip = new Tooltip(this);

    addEventListener('resize', () => this.resize());
    // A mouse click should not leave the keyboard focus behind on a button of the main screen.
    root.addEventListener('click', (e) => {
      if (e.detail > 0 && !this.windows.open && !this.dialogs.open && !this.search.open)
        document.activeElement?.blur?.();
    });
    root.classList.toggle('touch', this.touch);
    this.applySettings();
    this.dock.render();
    this.hud.refresh(1);
  }

  get sandbox() {
    return this.game.mode === 'sandbox';
  }
  sound(name) {
    this.actions.sound(name);
  }

  setGame(game) {
    this.game = game;
    this.history.clear();
    this.census.reset();
    this.space.reset();
    this.tools.select(null);
    this.tools.ports.reset();
    this.inspector.close();
    this.relics.close();
    this.milestones.reset();
    this.windows.closeAll();
    this.hud.reset();
    this.guide.reset();
    this.map.reset();
    if (!game.tickCount) this.dock.menu = 'production'; // a new game starts with a drill
    this.dock.render();
    this.hud.refresh(this.now);
  }

  // ---------------------------------------------------------------- frame

  update(dt, timeSec) {
    this.now = timeSec;
    this.input.update(dt);
    this.census.update(this.game, dt);
    this.map.update();
    this.guide.update(dt);
    this.tooltip.update(dt);
    this.tools.ports.update(dt);
    this.space.update(dt);
    this.milestones.update(dt);
    this.clock += dt;
    if (this.clock < 0.05) return;
    this.clock = 0;
    // One part per 50 ms, so each refreshes five times a second and never all in the same frame.
    switch (this.slot++ % 4) {
      case 0:
        this.hud.refresh(timeSec);
        break;
      case 1:
        this.dock.refresh();
        break;
      case 2:
        this.windows.refresh();
        this.inspector.refresh();
        break;
      case 3:
        this.map.refresh();
        this.overlay();
    }
  }
  overlay() {
    const def = this.tools.def;
    const byMenu = { power: 'power', fluids: 'fluid' }[def?.menu];
    // A booster is placed by what it reaches, like a pylon.
    this.view.overlay = byMenu || (def?.kind === 'booster' ? 'power' : settings.status ? 'status' : 'none');
    this.view.grid = !!def;
  }

  onEvent(ev) {
    const handler = {
      research: () => this.onResearch(TECHS[ev.id]),
      unlock: () => this.dock.render(),
      goal: () => this.onGoal(GOALS[ev.id ?? this.game.goal - 1]),
      order: () => this.hud.orders.onDone(ev),
      launch: () => this.space.onLaunch(ev),
      win: () => this.space.onFirst(),
      mission: () => this.space.onMission(ev),
      finale: () => this.space.onFinale(),
      storm: () => this.hud.storm.onPhase(ev.phase),
      relic: () => this.relics.onFound(ev),
    }[ev.t];
    handler?.();
  }
  onResearch(t) {
    this.dock.render();
    if (!t || this.windows.open?.name === 'research') return; // the tree shows it already
    const news = t.unlocks.map((k) => lower(BUILDINGS[B[k]].name));
    const idle = !this.game.research.queue.length;
    this.toasts.show(`${t.name} researched${news.length ? '. New: ' + news.join(', ') : ''}`, {
      icon: 'flask',
      action: idle ? { text: 'Pick the next', run: () => this.windows.show('research') } : undefined,
    });
  }
  onGoal(goal) {
    if (!goal) return;
    const gifts = Object.entries(goal.reward || {}).map(([k, n]) => countOf(n, k));
    this.toasts.show(
      `Goal done: ${lower(goal.text)}${gifts.length ? '. The Core gets ' + gifts.join(' and ') : ''}`,
      {
        icon: 'check',
      },
    );
  }

  // ---------------------------------------------------------------- layout

  /** width and height are the window in CSS pixels, as the camera uses them. innerWidth is what panels have to fit in. */
  measure() {
    this.scale = settings.scale;
    this.width = innerWidth;
    this.height = innerHeight;
    this.innerWidth = this.width / this.scale;
    this.innerHeight = this.height / this.scale;
    this.compact = this.innerWidth < COMPACT_WIDTH || this.innerHeight < SHORT_HEIGHT;
    this.short = this.innerHeight < SHORT_HEIGHT;
  }
  resize() {
    this.measure();
    const s = this.scale;
    Object.assign(this.root.style, {
      width: s === 1 ? '' : `${100 / s}%`,
      height: s === 1 ? '' : `${100 / s}%`,
      transform: s === 1 ? '' : `scale(${s})`,
    });
    this.root.classList.toggle('compact', this.compact);
    this.root.classList.toggle('ui-wide', !this.compact);
    this.root.classList.toggle('short', this.short);
    this.hud.pickAt = 0;
    this.map.sig = '';
    this.map.small.hidden = this.compact;
    this.free = null;
    this.dock.sync();
  }
  /** Applies what the settings screen can change. */
  applySettings() {
    const { particles, shadows, motion } = settings;
    Object.assign((this.renderer.settings ||= {}), { particles, shadows, motion });
    this.root.classList.toggle('still', !motion);
    this.resize();
  }
  setTouch(on) {
    if (on === this.touch) return;
    this.touch = on;
    this.root.classList.toggle('touch', on);
    this.dock.sync();
  }
  /** The part of the window not under the top strip, the console or the inspector, in CSS pixels. */
  freeArea() {
    if (this.free) return this.free;
    // On a phone the stock and the readouts have rows of their own under the first.
    const strip = this.innerWidth < 640 && !this.short ? this.hud.top : this.hud.menuBtn;
    const y = strip.getBoundingClientRect().bottom;
    let x = 0;
    let w = this.width;
    let bottom = this.dock.el.getBoundingClientRect().top;
    const panel = this.inspector.id ? this.inspector.el : this.relics.open ? this.relics.el : null;
    if (panel) {
      const r = panel.getBoundingClientRect();
      if (r.width > this.width * 0.8) bottom = Math.min(bottom, r.top);
      else w = r.left;
    } else if (this.compact && this.innerWidth >= WIDE_CARD) {
      // The open goal card hangs over the left of the map. It is 0 wide while folded away.
      x = this.hud.drop.getBoundingClientRect().right;
    }
    return (this.free = { x, y, w: w - x, h: Math.max(80, bottom - y) });
  }
  /** Moves an element that lies at the top left of the interface to a point given in CSS pixels. */
  moveTo(el, x, y) {
    el.style.transform = `translate(${(x / this.scale).toFixed(1)}px,${(y / this.scale).toFixed(1)}px)`;
  }
  /** Puts a note of a given size next to a point, wherever there is room. */
  putBeside(el, p, size) {
    const f = this.freeArea();
    let y = p.y + 22;
    if (y + size.h > f.y + f.h) y = p.y - size.h - 14;
    const x = Math.min(p.x + 20, this.width - size.w - 8);
    this.moveTo(el, Math.max(8, Math.round(x)), Math.max(8, Math.round(y)));
  }
  onWindow() {
    this.free = null;
    this.root.classList.toggle('has-inspector', !!this.inspector.id || !!this.relics?.open);
    this.root.classList.toggle('has-window', !!this.windows?.open);
  }
  onToolChange() {
    this.dock.sync();
    this.root.classList.toggle('has-tool', !!this.tools.active);
    this.free = null;
    this.overlay();
  }

  // ---------------------------------------------------------------- commands

  tapWorld(sx, sy) {
    const e = this.tools.entityAtScreen(sx, sy);
    const p = this.camera.toWorld(sx, sy);
    const relic = e ? null : relicAt(this.game, p.x, p.y);
    if (relic && relic.id !== this.relics.id) this.relics.show(relic.id);
    else if (e && e.id !== this.inspector.id) this.inspector.show(e.id);
    else {
      this.inspector.close();
      this.relics.close();
    }
  }
  /** Goes to a building and opens its panel. */
  showEntity(e) {
    this.tools.select(null);
    this.windows.closeAll();
    this.inspector.show(e.id);
    this.camera.flyTo(e.x + e.size / 2, e.y + e.size / 2, Math.max(28, this.cam.zoom));
  }
  rotate(d) {
    if (this.tools.rotate(d)) return;
    const hovered = this.touch ? null : this.game.ents[this.view.hover];
    const e = this.inspector.id ? this.inspector.ref : hovered;
    if (!e || e.id === this.game.core.id) return;
    this.tools.apply([{ op: 'rotate', x: e.x, y: e.y, rot: (e.rot + d + 4) % 4 }], 'rotate');
  }
  setSpeed(s) {
    if (s) this.lastSpeed = s;
    this.actions.setSpeed(s);
    this.hud.refresh(this.now);
    this.sound('click');
  }
  togglePause() {
    this.setSpeed(this.actions.getSpeed() ? 0 : this.lastSpeed);
  }
  toggleStatus() {
    remember({ status: !settings.status });
    this.overlay();
  }
  /** Escape steps back one thing at a time, and opens the menu when there is nothing left to leave. */
  escape() {
    if (this.dialogs.open) this.dialogs.open(null);
    else if (this.search.close() || this.tools.cancel() || this.windows.closeAll() || this.inspector.close())
      return;
    else if (this.relics.close()) return;
    else this.windows.toggle('menu');
  }
  goHome() {
    const c = this.game.core;
    this.camera.flyTo(c.x + c.size / 2, c.y + c.size / 2, Math.max(20, Math.min(36, this.cam.zoom)));
  }
  researchProgress() {
    const g = this.game;
    const id = g.research.queue[0];
    if (id === undefined) return 0;
    let need = 0;
    let paid = 0;
    const cost = g.techCost(id);
    for (const k in cost) {
      need += cost[k];
      paid += Math.min(cost[k], g.research.paid[k] || 0);
    }
    return need ? paid / need : 0;
  }
  async saveBlueprint(bp) {
    const name = h('input', {
      type: 'text',
      maxlength: 40,
      value: bp.name === 'Blueprint' ? '' : bp.name,
      placeholder: 'Name',
      'aria-label': 'Blueprint name',
    });
    const buttons = [
      { text: 'Cancel', value: false },
      { text: 'Save', value: true, main: true },
    ];
    if (!(await this.dialogs.ask({ title: 'Save this blueprint', body: name, buttons }))) return;
    const { w, h: height, items } = bp;
    const ok = library.add({ name: name.value.trim() || 'Blueprint', w, h: height, items });
    this.toasts.show(
      ok
        ? 'Saved to your blueprints'
        : 'Saved for this visit only: this browser blocks storage. Copy its code to keep it.',
      { icon: 'library', action: { text: 'Open', run: () => this.windows.toggle('blueprints') } },
    );
  }
}
