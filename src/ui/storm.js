// Dust storms in the top strip: a small readout that counts down to the storm, then through it.
import { BUILDINGS } from '../data.js';
import { h, svg, setText, setClass, setHidden, setVar } from './dom.js';

const WARNING = 60; // seconds of notice, as in sim/weather.js
const SOLAR = BUILDINGS.filter((b) => b.kind === 'generator' && !b.burns && !b.burnsFluid).map((b) => b.id);

/** 95 -> "1:35". */
const clock = (sec) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class Storm {
  constructor(ui) {
    this.ui = ui;
    this.words = h('span.storm-words');
    this.time = h('b');
    this.bar = h('i.bar');
    this.el = h(
      'button.chip.storm',
      { hidden: true, onclick: () => ui.windows.toggle('production', { tab: 'power' }) },
      svg('wind', 18),
      this.words,
      this.time,
      this.bar,
    );
    this.length = WARNING;
  }

  refresh() {
    const w = this.ui.game.weather;
    const on = !!w && w.phase !== 'clear' && Number.isFinite(w.left);
    setHidden(this.el, !on);
    if (!on) {
      this.length = 0;
      return;
    }
    const here = w.phase === 'storm';
    if (this.phase !== w.phase || this.length < w.left) this.length = here ? w.left : WARNING;
    this.phase = w.phase;
    setText(this.words, here ? 'Dust storm' : 'Storm in');
    setText(this.time, clock(w.left));
    setClass(this.el, 'here', here);
    setVar(this.bar, '--p', Math.min(1, w.left / this.length).toFixed(3));
    const label = here ? `Dust storm, ${clock(w.left)} left` : `A dust storm arrives in ${clock(w.left)}`;
    if (this.el.title !== label) this.el.title = label;
  }

  /** A warning in words, for players who have something to lose. */
  onPhase(phase) {
    const { census, game, toasts } = this.ui;
    if (phase !== 'warning' || !SOLAR.some((id) => census.counts[id])) return;
    const covered = game.power.storage > 0;
    toasts.show(
      `A dust storm arrives in a minute. Solar arrays give a quarter of their power while it lasts, wind turbines give their most${covered ? ', and the batteries step in' : ''}.`,
      { icon: 'wind', key: 'storm', stay: 9 },
    );
  }
}
