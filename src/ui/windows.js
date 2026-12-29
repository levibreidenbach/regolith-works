// Toasts, the large windows (one at a time, with a back trail) and small question dialogs.
import { h, svg, setText, setHidden, fill, gameIcon } from './dom.js';

const MAX_TOASTS = 3;

export class Toasts {
  constructor(ui) {
    this.ui = ui;
    this.el = h('div.toasts', { role: 'status' });
    ui.root.append(this.el);
    this.keyed = {};
  }

  /**
   * opts: icon, building or item for the picture; undo: true for an Undo button; action: { text, run } for another one;
   * key: replaces the last toast with the same key; stay: seconds on screen.
   */
  show(text, { icon = 'info', building, item, undo, action, key, stay } = {}) {
    if (key) this.keyed[key]?.remove();
    const picture =
      building !== undefined
        ? gameIcon(this.ui, 'building', building, 30)
        : item
          ? gameIcon(this.ui, 'item', item, 26)
          : svg(icon, 20);
    if (undo) action = { text: 'Undo', run: () => this.ui.history.undo() };
    const press = () => {
      el.remove();
      action.run();
    };
    const el = h(
      'div.toast',
      picture,
      h('span', text),
      action ? h('button.link', { onclick: press }, action.text) : null,
    );
    if (key) this.keyed[key] = el;
    this.el.append(el);
    while (this.el.children.length > MAX_TOASTS) this.el.firstChild.remove();
    setTimeout(() => el.remove(), (stay || (action ? 7 : 4.5)) * 1000);
  }
}

export class Windows {
  constructor(ui, defs) {
    this.ui = ui;
    this.defs = defs;
    this.open = null;
    this.trail = [];
    this.title = h('h2');
    this.backBtn = h('button.round', { 'aria-label': 'Back', onclick: () => this.back() }, svg('back'));
    this.body = h('div.win-body');
    const close = h('button.round', { 'aria-label': 'Close', onclick: () => this.closeAll() }, svg('close'));
    this.frame = h(
      'section.window',
      { role: 'dialog', tabIndex: -1 },
      h('header', this.backBtn, this.title, close),
      this.body,
    );
    const outside = (e) => {
      if (e.target === this.scrim) this.closeAll();
    };
    this.scrim = h('div.scrim', { hidden: true, onpointerdown: outside }, this.frame);
    ui.root.append(this.scrim);
  }

  /** Opens a window from the main screen, or closes it if it is the one on show. */
  toggle(name, arg) {
    if (this.open?.name === name) {
      this.closeAll();
      return;
    }
    this.trail = [];
    this.mount(name, arg);
    this.ui.sound('open');
  }
  /** Opens a window on top of the one on show, so that Back returns to it. */
  show(name, arg) {
    if (this.open) this.trail.push({ name: this.open.name, arg: this.open.arg, top: this.body.scrollTop });
    else this.ui.sound('open');
    this.mount(name, arg);
  }
  mount(name, arg, top = 0) {
    const def = this.defs[name];
    this.frame.className = 'window win-' + name;
    fill(this.body);
    setText(this.title, def.title);
    this.frame.setAttribute('aria-label', def.title);
    setHidden(this.scrim, false);
    this.open = { name, arg };
    this.open.refresh = def.build(this.ui, this.body, arg);
    setHidden(this.backBtn, !this.trail.length);
    this.frame.focus({ preventScroll: true });
    this.refresh();
    this.body.scrollTop = top;
    this.ui.onWindow();
  }
  back() {
    const t = this.trail.pop();
    if (t) this.mount(t.name, t.arg, t.top);
    else this.closeAll();
  }
  /** Builds the open window again, for one whose content has changed as a whole. */
  rebuild(arg = this.open.arg) {
    this.mount(this.open.name, arg, this.body.scrollTop);
  }
  closeAll() {
    if (!this.open) return false;
    this.open = null;
    this.trail = [];
    setHidden(this.scrim, true);
    fill(this.body);
    this.ui.sound('close');
    this.ui.onWindow();
    return true;
  }
  refresh() {
    this.open?.refresh?.();
  }
}

export class Dialogs {
  constructor(ui) {
    this.ui = ui;
    this.open = null;
  }

  /** Resolves to the chosen button's value, or null if dismissed. */
  ask({ title, text, body, buttons, kind = '' }) {
    this.open?.(null);
    return new Promise((resolve) => {
      const finish = (v) => {
        this.open = null;
        wrap.remove();
        resolve(v);
      };
      const button = (b) =>
        h('button.btn' + (b.main ? '.main' : ''), { onclick: () => finish(b.value) }, b.text);
      const box = h(
        'section.dialog' + kind,
        { role: 'alertdialog', 'aria-label': title },
        h('h2', title),
        text ? h('p', text) : null,
        body || null,
        h('div.buttons', buttons.map(button)),
      );
      const wrap = h('div.scrim.over', box);
      this.open = finish;
      this.ui.root.append(wrap);
      (box.querySelector('input,textarea') || box.querySelector('.buttons button:last-child')).focus({
        preventScroll: true,
      });
    });
  }
}
