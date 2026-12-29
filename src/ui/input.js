// Mouse, touch and keyboard on the play area. Decides what a gesture means and hands it to the camera or the tools.
import { MENUS } from './dock.js';

const DRAG_PX = { mouse: 4, touch: 9 };
const LONG_PRESS = 480;
const EDGE = 46; // px from the edge at which dragging with a tool scrolls the map

export class Input {
  constructor(ui) {
    this.ui = ui;
    this.pointers = new Map();
    this.mode = null;           // null | 'pan' | 'tool' | 'pinch' | 'press' (left button or finger, not decided yet)
    this.mouse = { x: 0, y: 0, over: false };
    this.keys = new Set();
    this.track = [];            // recent pan positions, for momentum
    const c = ui.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.cancel(e));
    c.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !this.mode) { this.mouse.over = false; ui.tools.leave(); } });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      ui.camera.zoomBy(Math.exp(-px * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
    }, { passive: false });
    // Safari on iPhone zooms the page on a pinch unless its own gesture events are stopped.
    for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault());
    addEventListener('keydown', (e) => this.keydown(e));
    addEventListener('keyup', (e) => this.keyup(e));
    addEventListener('blur', () => { this.keys.clear(); this.altAlone = false; });
  }

  // ---------------------------------------------------------------- pointers
  down(e) {
    const ui = this.ui, touch = e.pointerType !== 'mouse';
    ui.setTouch(touch);
    document.activeElement?.blur?.();
    try { ui.canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const p = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, touch, button: e.button, moved: false };
    ui.camera.stop();
    if (touch) {
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) { this.beginPinch(); return; }
      if (this.pointers.size > 2) return;
      p.button = 0;
    } else {
      if (this.mode) return;
      this.mouse.over = true;
      this.pointers.set(e.pointerId, p);
    }
    this.lead = p;
    ui.tools.mods = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
    if (!touch && p.button === 0 && e.shiftKey && !ui.tools.active) ui.tools.select({ kind: 'select' }); // Shift+drag selects from anywhere
    if (p.button === 0 && ui.tools.active) {
      this.mode = 'tool';
      ui.tools.down(p.x, p.y, touch);
    } else {
      this.mode = p.button === 0 ? 'press' : 'pan';
      this.track = [{ x: p.x, y: p.y, t: e.timeStamp }];
      if (touch) this.longPress = setTimeout(() => {
        if (this.mode === 'press' && !p.moved && ui.tools.pick(p.x, p.y)) { this.mode = 'done'; navigator.vibrate?.(12); }
      }, LONG_PRESS);
    }
  }
  beginPinch() {
    clearTimeout(this.longPress);
    if (this.mode === 'tool') this.ui.tools.abort();
    this.mode = 'pinch';
    const [a, b] = [...this.pointers.values()];
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: this.ui.cam.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  move(e) {
    const ui = this.ui, p = this.pointers.get(e.pointerId);
    if (e.pointerType === 'mouse') {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.over = true;
      if (!p) { ui.setTouch(false); ui.tools.hover(e.clientX, e.clientY); return; }
    }
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (!p.moved && Math.hypot(p.x - p.x0, p.y - p.y0) > DRAG_PX[p.touch ? 'touch' : 'mouse']) {
      p.moved = true;
      clearTimeout(this.longPress);
      if (this.mode === 'press') { this.mode = 'pan'; ui.camera.panPx(p.x - p.x0 - dx, p.y - p.y0 - dy); }
    }
    if (this.mode === 'pinch') {
      const [a, b] = [...this.pointers.values()];
      if (!b) return;
      const g = this.pinch, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      ui.camera.panPx(mx - g.mx, my - g.my);
      ui.camera.setZoom(g.z * Math.hypot(a.x - b.x, a.y - b.y) / g.d, mx, my);
      g.mx = mx; g.my = my;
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
    if (this.mode === 'pinch') { if (!this.pointers.size) this.mode = null; return; } // lifting one of two fingers must not start a pan
    if (p !== this.lead) return;
    const mode = this.mode;
    this.mode = null;
    document.body.classList.remove('panning');
    if (mode === 'tool') ui.tools.up(p.x, p.y, p.moved);
    else if (mode === 'press') ui.tapWorld(p.x, p.y);
    else if (mode === 'pan') {
      if (!p.moved && p.button === 2) { if (!ui.tools.cancel()) ui.inspector.close(); }
      else if (p.moved && p.touch) this.fling(e.timeStamp);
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
    const a = this.track[0], b = this.track[this.track.length - 1];
    const dt = (b.t - a.t) / 1000;
    if (now - b.t > 60 || dt < 0.01) return;
    const z = this.ui.cam.zoom;
    this.ui.camera.vx = -(b.x - a.x) / dt / z; this.ui.camera.vy = -(b.y - a.y) / dt / z;
  }

  update(dt) {
    const k = this.keys;
    const on = (...c) => c.some((x) => k.has(x));
    this.ui.camera.update(dt, (on('KeyD', 'ArrowRight') ? 1 : 0) - (on('KeyA', 'ArrowLeft') ? 1 : 0), (on('KeyS', 'ArrowDown') ? 1 : 0) - (on('KeyW', 'ArrowUp') ? 1 : 0));
    if (this.mode === 'tool' && this.lead.moved) {
      const p = this.lead, f = this.ui.freeArea();
      const push = (v, lo, hi) => (v < lo + EDGE ? (v - lo - EDGE) / EDGE : v > hi - EDGE ? (v - hi + EDGE) / EDGE : 0);
      const cl = (v) => Math.max(-1, Math.min(1, v));
      const ex = cl(push(p.x, 0, this.ui.width)), ey = cl(push(p.y, f.y, f.y + f.h));
      if (ex || ey) { this.ui.camera.panPx(-ex * 520 * dt, -ey * 520 * dt); this.ui.tools.drag(p.x, p.y); }
    } else if (this.mouse.over && !this.mode) this.ui.tools.hover(this.mouse.x, this.mouse.y); // the map can move under a still mouse
  }

  // ---------------------------------------------------------------- keyboard
  keydown(e) {
    const ui = this.ui, t = e.target;
    const typing = t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable);
    if (e.key === 'Escape') { e.preventDefault(); if (typing) t.blur(); ui.escape(); return; }
    if (typing || ui.dialogs.open) return;
    const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (e.key === 'Alt') { e.preventDefault(); this.altAlone = !e.repeat; return; }
    this.altAlone = false;
    if (e.altKey) return;
    const sel = ui.tools.selecting && ui.tools.sel.size ? ui.tools.sel : null; // a group is selected: keys act on it
    if (ctrl) {
      const act = { z: () => (e.shiftKey ? ui.history.redo() : ui.history.undo()), y: () => ui.history.redo(), c: () => (sel ? sel.copy() : ui.tools.select({ kind: 'copy' })), x: () => (sel ? sel.cut() : ui.tools.select({ kind: 'cut' })), v: () => ui.tools.pasteLast() }[key];
      if (act && !(key === 'c' && String(getSelection()))) { e.preventDefault(); act(); }
      return;
    }
    if (/^(Key[WASD]|Arrow)/.test(e.code)) {
      if (ui.windows.open && e.code.startsWith('Arrow')) return;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
      if (sel && step) { e.preventDefault(); sel.nudge(...step); ui.tools.refresh(); return; }
      this.keys.add(e.code); e.preventDefault(); return;
    }
    if (e.key === 'Tab') {
      if (e.shiftKey || (document.activeElement && document.activeElement !== document.body) || ui.windows.open) return; // leave Tab alone while moving through the interface
      e.preventDefault(); ui.toggleStatus(); return;
    }
    if (e.key === ' ') {
      if (document.activeElement?.matches?.('button:focus-visible')) return;
      e.preventDefault(); document.activeElement?.blur?.();
      if (!e.repeat) ui.togglePause();
      return;
    }
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) {
      if (e.shiftKey) { if (MENUS[digit[1] - 1]) ui.dock.show(MENUS[digit[1] - 1].id); } else ui.dock.pickSlot(digit[1] - 1);
      e.preventDefault(); return;
    }
    const act = {
      r: () => ui.rotate(e.shiftKey ? -1 : 1),
      q: () => { if (!ui.tools.pick(this.mouse.x, this.mouse.y)) ui.tools.cancel(); },
      e: () => ui.tools.toggle({ kind: 'select' }),
      g: () => sel?.move(),
      c: () => sel?.clearItems(),
      x: () => (sel ? sel.remove() : ui.tools.toggle({ kind: 'remove' })),
      u: () => (sel ? sel.upgrade() : ui.tools.toggle({ kind: 'upgrade' })),
      b: () => ui.windows.toggle('blueprints'),
      f: () => ui.tools.flip(),
      p: () => ui.windows.toggle('production'),
      t: () => ui.windows.toggle('research'),
      i: () => ui.windows.toggle('items'),
      m: () => ui.windows.toggle('map'),
      delete: () => (sel ? sel.remove() : ui.tools.removeAt(this.mouse.x, this.mouse.y)),
      backspace: () => (sel ? sel.remove() : ui.tools.removeAt(this.mouse.x, this.mouse.y)),
      '+': () => ui.camera.zoomBy(1.3), '=': () => ui.camera.zoomBy(1.3), '-': () => ui.camera.zoomBy(1 / 1.3),
    }[key];
    if (act && !e.repeat) { e.preventDefault(); act(); }
  }
  keyup(e) {
    this.keys.delete(e.code);
    if (e.key === 'Alt' && this.altAlone) { e.preventDefault(); this.altAlone = false; this.ui.toggleStatus(); }
  }
}
