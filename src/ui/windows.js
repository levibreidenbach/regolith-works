// Toasts, the large windows (one at a time, with a back trail) and small question dialogs.
import { h, svg, setText, setHidden, fill, gameIcon } from './dom.js';

export class Toasts {
  constructor(ui) { this.ui = ui; this.el = h('div.toasts', { role: 'status' }); ui.root.append(this.el); this.keyed = {}; }
  /** opts: icon | building | item, undo, key (replaces the last toast with the same key) */
  show(text, { icon = 'info', building, item, undo, key } = {}) {
    if (key) this.keyed[key]?.remove();
    const el = h('div.toast', building !== undefined ? gameIcon(this.ui, 'building', building, 30) : item ? gameIcon(this.ui, 'item', item, 26) : svg(icon, 20), h('span', text),
      undo ? h('button.link', { onclick: () => { this.ui.history.undo(); el.remove(); } }, 'Undo') : null);
    if (key) this.keyed[key] = el;
    this.el.append(el);
    while (this.el.children.length > 3) this.el.firstChild.remove();
    setTimeout(() => el.remove(), undo ? 6000 : 4500);
  }
}

export class Windows {
  constructor(ui, defs) {
    this.ui = ui; this.defs = defs; this.open = null; this.trail = [];
    this.title = h('h2');
    this.backBtn = h('button.round', { 'aria-label': 'Back', onclick: () => this.back() }, svg('back'));
    this.body = h('div.win-body');
    this.frame = h('section.window', { role: 'dialog', tabIndex: -1 }, h('header', this.backBtn, this.title, h('button.round', { 'aria-label': 'Close', onclick: () => this.closeAll() }, svg('close'))), this.body);
    this.scrim = h('div.scrim', { hidden: true, onpointerdown: (e) => { if (e.target === this.scrim) this.closeAll(); } }, this.frame);
    ui.root.append(this.scrim);
  }
  toggle(name) { if (this.open?.name === name) this.closeAll(); else { this.trail = []; this.mount(name); this.ui.sound('open'); } }
  show(name, arg) { if (this.open) this.trail.push(this.open); this.mount(name, arg); }
  mount(name, arg) {
    const def = this.defs[name];
    this.frame.className = 'window win-' + name;
    fill(this.body); this.body.scrollTop = 0;
    setText(this.title, def.title); this.frame.setAttribute('aria-label', def.title);
    setHidden(this.scrim, false);
    this.open = { name, arg };
    this.open.refresh = def.build(this.ui, this.body, arg);
    setHidden(this.backBtn, !this.trail.length);
    this.frame.focus({ preventScroll: true });
    this.refresh(); this.ui.onWindow();
  }
  back() { const t = this.trail.pop(); if (t) this.mount(t.name, t.arg); else this.closeAll(); }
  closeAll() {
    if (!this.open) return false;
    this.open = null; this.trail = [];
    setHidden(this.scrim, true); fill(this.body);
    this.ui.sound('close'); this.ui.onWindow();
    return true;
  }
  refresh() { this.open?.refresh?.(); }
}

export class Dialogs {
  constructor(ui) { this.ui = ui; this.open = null; }
  /** Resolves to the chosen button's value, or null if dismissed. */
  ask({ title, text, body, buttons }) {
    this.open?.(null);
    return new Promise((resolve) => {
      const finish = (v) => { this.open = null; wrap.remove(); resolve(v); };
      const wrap = h('div.scrim.top', h('section.dialog', { role: 'alertdialog', 'aria-label': title }, h('h2', title), text ? h('p', text) : null, body || null,
        h('div.buttons', buttons.map((b) => h('button.btn' + (b.main ? '.main' : ''), { onclick: () => finish(b.value) }, b.text)))));
      this.open = finish;
      this.ui.root.append(wrap);
      (wrap.querySelector('input,textarea') || wrap.querySelector('.buttons button:last-child')).focus();
    });
  }
}
