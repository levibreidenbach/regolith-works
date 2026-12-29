// Mouse, touch and keyboard on the play area. Decides what a gesture means and hands it to the camera or the tools.
import { BUILDINGS } from '../data.js';
import { SWITCHED } from '../sim/constants.js';
import { MENUS } from './dock.js';
import { settings, remember } from './settings.js';

const DRAG_PX = { mouse: 4, touch: 9 };
const LONG_PRESS = 480;
const EDGE = 46; // px from the edge at which dragging with a tool scrolls the map
const EDGE_SPEED = 520; // px a second at full speed
const EDGE_RAMP = 1.6; // seconds it takes to get there, so that a short nudge stays short

export class Input {
  constructor(ui) {
    this.ui = ui;
    this.pointers = new Map();
    this.mode = null; // null | 'pan' | 'tool' | 'pinch' | 'press' (left button or finger, not decided yet)
    this.mouse = { x: 0, y: 0, over: false };
    this.keys = new Set();
    this.track = []; // recent pan positions, for momentum
    const c = ui.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.cancel(e));
    c.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && !this.mode) {
        this.mouse.over = false;
        ui.tools.leave();
      }
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        ui.camera.zoomBy(Math.exp(-px * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
      },
      { passive: false },
    );
    // Safari on iPhone zooms the page on a pinch unless its own gesture events are stopped.
    for (const t of ['gesturestart', 'gesturechange'])
      document.addEventListener(t, (e) => e.preventDefault());
    addEventListener('keydown', (e) => this.keydown(e));
    addEventListener('keyup', (e) => this.keyup(e));
    addEventListener('blur', () => {
      this.keys.clear();
      this.pasting = false;
      this.altAlone = false;
    });
  }

  // ---------------------------------------------------------------- pointers
  down(e) {
    const { ui } = this;
    const touch = e.pointerType !== 'mouse';
    ui.setTouch(touch);
    document.activeElement?.blur?.();
    try {
      ui.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone */
    }
    const p = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      x0: e.clientX,
      y0: e.clientY,
      touch,
      button: e.button,
      moved: false,
    };
    ui.camera.stop();
    if (touch) {
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) {
        this.beginPinch();
        return;
      }
      if (this.pointers.size > 2) return;
      p.button = 0;
    } else {
      if (this.mode) return;
      this.mouse.over = true;
      this.pointers.set(e.pointerId, p);
    }
    this.lead = p;
    this.pushing = 0;
    ui.tools.mods = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
    // Shift+drag selects from anywhere.
    if (!touch && p.button === 0 && e.shiftKey && !ui.tools.active) ui.tools.select({ kind: 'select' });
    if (p.button === 0 && ui.tools.active) {
      this.mode = 'tool';
      ui.tools.down(p.x, p.y, touch);
    } else {
      this.mode = p.button === 0 ? 'press' : 'pan';
      this.track = [{ x: p.x, y: p.y, t: e.timeStamp }];
      if (touch)
        this.longPress = setTimeout(() => {
          if (this.mode === 'press' && !p.moved && ui.tools.pick(p.x, p.y)) {
            this.mode = 'done';
            navigator.vibrate?.(12);
          }
        }, LONG_PRESS);
    }
  }
  beginPinch() {
    clearTimeout(this.longPress);
    if (this.mode === 'tool') this.ui.tools.abort();
    this.mode = 'pinch';
    if (!settings.pinched) {
      remember({ pinched: true });
      this.ui.dock.sync();
    }
    const [a, b] = [...this.pointers.values()];
    this.pinch = {
      d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      z: this.ui.cam.zoom,
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  }
  move(e) {
    const { ui } = this;
    const p = this.pointers.get(e.pointerId);
    if (e.pointerType === 'mouse') {
      // Browsers may report a mouse that never moved, for instance as the page loads on a phone.
      if (!p && !this.mouse.over && !e.movementX && !e.movementY) return;
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.over = true;
      ui.dock.dodge(e.clientX, e.clientY, e.buttons > 0);
      if (!p) {
        ui.setTouch(false);
        ui.tools.hover(e.clientX, e.clientY);
        return;
      }
    }
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (!p.moved && Math.hypot(p.x - p.x0, p.y - p.y0) > DRAG_PX[p.touch ? 'touch' : 'mouse']) {
      p.moved = true;
      clearTimeout(this.longPress);
      if (this.mode === 'press') {
        this.mode = 'pan';
        ui.camera.panPx(p.x - p.x0 - dx, p.y - p.y0 - dy);
      }
    }
    if (this.mode === 'pinch') {
      const [a, b] = [...this.pointers.values()];
      if (!b) return;
      const g = this.pinch;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ui.camera.panPx(mx - g.mx, my - g.my);
      ui.camera.setZoom((g.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.d, mx, my);
      g.mx = mx;
      g.my = my;
    } else if (p !== this.lead) return;
    else if (this.mode === 'pan' && p.moved) {
      ui.camera.panPx(dx, dy);
      this.track.push({ x: p.x, y: p.y, t: e.timeStamp });
      if (this.track.length > 6) this.track.shift();
      document.body.classList.add('panning');
    } else if (this.mode === 'tool' && p.moved) ui.tools.drag(p.x, p.y);
  }
  up(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    clearTimeout(this.longPress);
    const ui = this.ui;
    if (this.mode === 'pinch') {
      // Lifting one of two fingers must not start a pan.
      if (!this.pointers.size) this.mode = null;
      return;
    }
    if (p !== this.lead) return;
    const mode = this.mode;
    this.mode = null;
    document.body.classList.remove('panning');
    if (mode === 'tool') ui.tools.up(p.x, p.y, p.moved);
    else if (mode === 'press') ui.tapWorld(p.x, p.y);
    else if (mode === 'pan') {
      if (!p.moved && p.button === 2) {
        if (!ui.tools.cancel()) ui.inspector.close();
      } else if (p.moved && p.touch) this.fling(e.timeStamp);
    }
    if (!p.touch) ui.tools.hover(p.x, p.y);
  }
  cancel(e) {
    if (!this.pointers.delete(e.pointerId)) return;
    clearTimeout(this.longPress);
    if (this.mode === 'tool') this.ui.tools.abort();
    if (!this.pointers.size) this.mode = null;
    document.body.classList.remove('panning');
  }
  fling(now) {
    const a = this.track[0];
    const b = this.track[this.track.length - 1];
    const dt = (b.t - a.t) / 1000;
    if (now - b.t > 60 || dt < 0.01) return;
    const z = this.ui.cam.zoom;
    this.ui.camera.vx = -(b.x - a.x) / dt / z;
    this.ui.camera.vy = -(b.y - a.y) / dt / z;
  }

  update(dt) {
    const { ui, keys } = this;
    const held = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);
    const right = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    const down = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp');
    ui.camera.update(dt, right, down);
    if (this.mode === 'tool' && this.lead.moved) this.scrollAtEdge(dt);
    else if (this.mouse.over && !this.mode) {
      ui.tools.hover(this.mouse.x, this.mouse.y); // the map can move under a still mouse
      if (this.pasting) ui.clipboard.sweep(ui.tools.entityAtScreen(this.mouse.x, this.mouse.y));
    }
  }
  /** Dragging a tool towards the edge moves the map. A drag that only starts near an edge does not. */
  scrollAtEdge(dt) {
    const { ui, lead: p } = this;
    // A belt that has reached a building is where it should be. Do not carry the pointer past it.
    const under = ui.tools.def?.kind === 'belt' && ui.tools.entityAtScreen(p.x, p.y);
    if (under && under.size > 1) return;
    const f = ui.freeArea();
    const push = (v, from, lo, hi) => {
      const over = v < lo + EDGE ? v - lo - EDGE : v > hi - EDGE ? v - hi + EDGE : 0;
      const outward = (v - from) * Math.sign(over) > EDGE / 4;
      return over && outward ? Math.max(-1, Math.min(1, over / EDGE)) : 0;
    };
    const ex = push(p.x, p.x0, 0, ui.width);
    const ey = push(p.y, p.y0, f.y, f.y + f.h);
    if (!ex && !ey) {
      this.pushing = 0;
      return;
    }
    this.pushing = Math.min(EDGE_RAMP, (this.pushing || 0) + dt);
    const v = EDGE_SPEED * dt * (0.25 + 0.75 * (this.pushing / EDGE_RAMP) ** 2);
    ui.camera.panPx(-ex * v, -ey * v);
    ui.tools.drag(p.x, p.y);
  }

  // ---------------------------------------------------------------- keyboard

  keydown(e) {
    const { ui } = this;
    const t = e.target;
    const typing = t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable);
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing) t.blur();
      ui.escape();
      return;
    }
    if (typing || ui.dialogs.open) return;
    if (e.key === 'Alt') {
      e.preventDefault();
      this.altAlone = !e.repeat;
      return;
    }
    this.altAlone = false;
    if (e.altKey) return;
    // While a group is selected, keys act on it.
    const group = ui.tools.selecting && ui.tools.sel.size ? ui.tools.sel : null;
    if (e.ctrlKey || e.metaKey) this.controlKey(e, group);
    else if (/^(Key[WASD]|Arrow)/.test(e.code)) this.moveKey(e, group);
    else if (e.key === 'Tab') this.tabKey(e);
    else if (e.key === ' ') this.spaceKey(e);
    else if (/^Digit[1-9]$/.test(e.code)) this.digitKey(e);
    else this.letterKey(e, group);
  }

  controlKey(e, group) {
    const { tools, history, search } = this.ui;
    const key = e.key.toLowerCase();
    if (key === 'c' && String(getSelection())) return; // let the browser copy selected text
    const act = {
      z: () => (e.shiftKey ? history.redo() : history.undo()),
      y: () => history.redo(),
      c: () => (group ? group.copy() : tools.select({ kind: 'copy' })),
      x: () => (group ? group.cut() : tools.select({ kind: 'cut' })),
      v: () => tools.pasteLast(),
      f: () => search.show(),
    }[key];
    if (!act) return;
    e.preventDefault();
    act();
  }
  moveKey(e, group) {
    const { ui } = this;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
    if (ui.windows.open && step) return; // arrows scroll the window
    e.preventDefault();
    if (group && step) {
      group.nudge(...step);
      ui.tools.refresh();
    } else this.keys.add(e.code);
  }
  tabKey(e) {
    // Leave Tab alone while moving through the interface.
    const focused = document.activeElement && document.activeElement !== document.body;
    if (e.shiftKey || focused || this.ui.windows.open) return;
    e.preventDefault();
    this.ui.toggleStatus();
  }
  spaceKey(e) {
    if (document.activeElement?.matches?.('button:focus-visible')) return;
    e.preventDefault();
    document.activeElement?.blur?.();
    if (!e.repeat) this.ui.togglePause();
  }
  digitKey(e) {
    const i = +e.code.slice(-1) - 1;
    e.preventDefault();
    if (!e.shiftKey) this.ui.dock.pickSlot(i);
    else if (MENUS[i]) this.ui.dock.show(MENUS[i].id);
  }

  letterKey(e, group) {
    const { ui } = this;
    const { tools, windows, camera, clipboard } = ui;
    const under = () =>
      (this.mouse.over ? tools.entityAtScreen(this.mouse.x, this.mouse.y) : null) || ui.inspector.current;
    const remove = () => (group ? group.remove() : tools.removeAt(this.mouse.x, this.mouse.y));
    const act = {
      r: () => ui.rotate(e.shiftKey ? -1 : 1),
      q: () => tools.pick(this.mouse.x, this.mouse.y) || tools.cancel(),
      e: () => tools.toggle({ kind: 'select' }),
      g: () => group?.move(),
      c: () => (group ? group.clearItems() : clipboard.copy(under())),
      v: () => this.pasteSettings(group, under()),
      x: () => (group ? group.remove() : tools.toggle({ kind: 'remove' })),
      u: () => (group ? group.upgrade() : tools.toggle({ kind: 'upgrade' })),
      o: () => this.toggleOff(group, under()),
      f: () => tools.flip(),
      h: () => ui.goHome(),
      b: () => windows.toggle('blueprints'),
      p: () => windows.toggle('production'),
      l: () => windows.toggle('planner'),
      t: () => windows.toggle('research'),
      i: () => windows.toggle('items'),
      m: () => windows.toggle('map'),
      '/': () => ui.search.show(),
      delete: remove,
      backspace: remove,
      '+': () => camera.zoomBy(1.3),
      '=': () => camera.zoomBy(1.3),
      '-': () => camera.zoomBy(1 / 1.3),
    }[e.key.toLowerCase()];
    if (!act || e.repeat) return;
    e.preventDefault();
    act();
  }
  toggleOff(group, e) {
    if (group) return group.toggleOff();
    const { tools, game } = this.ui;
    if (e && SWITCHED.has(BUILDINGS[e.type].kind) && game.ents[e.id] === e)
      tools.apply([{ op: 'config', x: e.x, y: e.y, cfg: { off: !e.off } }], 'click');
  }
  /** V sets one building, or a whole selection. Held down, it also sets everything the pointer passes over. */
  pasteSettings(group, e) {
    const { clipboard, game } = this.ui;
    if (group) {
      clipboard.paste([...group.ids.keys()].map((id) => game.ents[id]).filter(Boolean));
      return;
    }
    this.pasting = true;
    clipboard.last = e ? e.id : 0;
    clipboard.paste(e ? [e] : []);
  }

  keyup(e) {
    this.keys.delete(e.code);
    if (e.code === 'KeyV') this.pasting = false;
    if (e.key === 'Alt' && this.altAlone) {
      e.preventDefault();
      this.altAlone = false;
      this.ui.toggleStatus();
    }
  }
}
