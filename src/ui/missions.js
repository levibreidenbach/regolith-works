// The space programme: launches, the missions window's rows, and the screens shown after big launches.
// The renderer plays a rocket for several seconds, so every dialog here waits until it is out of sight.
import { RECIPES, BUILDINGS, ITEMS, I, TPS } from '../data.js';
import { EPILOGUE } from '../sim/relics.js';
import { h, svg, keyIcon, fmt, bonusText, duration, plural } from './dom.js';

const ROCKET_SECONDS = 8.5;
const LONGEST_DELAY = 10; // seconds more to wait for a slow rocket

export const MISSIONS = RECIPES.filter((r) => r.mission);
export const missionDone = (game, r) => !!game.missions?.has(r.key);

const isSilo = (e) => e && BUILDINGS[e.type].cat === 'launch';
export const silosOf = (game) => game.ents.filter(isSilo);

export class SpaceProgramme {
  constructor(ui) {
    this.ui = ui;
    this.waiting = []; // [{ left: seconds, run }]
  }
  /** A new game: forget anything still waiting to be shown. */
  reset() {
    this.waiting = [];
  }
  /** Counts in frame time, as the rocket does, so a slow or hidden page does not get ahead of it. */
  later(seconds, run) {
    this.waiting.push({ left: seconds, run });
  }
  update(dt) {
    if (!this.waiting.length) return;
    // On a slow machine the rocket may still be climbing when the time is up.
    const flying = this.ui.renderer.launch?.list?.some((rocket) => rocket.on);
    for (const w of this.waiting) w.left -= dt;
    const isDue = (w) => w.left <= (flying ? -LONGEST_DELAY : 0);
    const due = this.waiting.filter(isDue);
    this.waiting = this.waiting.filter((w) => !isDue(w));
    for (const w of due) w.run();
  }

  /** Busy means building, reading or dragging: then the camera is left alone. */
  get busy() {
    const { tools, windows, dialogs, input, inspector } = this.ui;
    const inSilo = inspector.id && isSilo(inspector.ref);
    return !!(
      tools.active ||
      windows.open ||
      dialogs.open ||
      input.mode ||
      input.keys.size ||
      (inspector.id && !inSilo)
    );
  }
  watch(ev) {
    const e = this.ui.game.ents[ev.id];
    const x = e ? e.x + e.size / 2 : ev.x;
    const y = e ? e.y + e.size / 2 : ev.y;
    if (x === undefined) return;
    const go = () => this.ui.camera.flyTo(x, y, Math.min(24, Math.max(14, this.ui.cam.zoom)), 1.4);
    if (!this.busy) {
      this.ui.inspector.close();
      go();
      return;
    }
    this.ui.toasts.show('A rocket is lifting off', {
      icon: 'rocket',
      key: 'launch',
      stay: 6,
      action: { text: 'Watch', run: go },
    });
  }

  onLaunch(ev) {
    const { game, toasts } = this.ui;
    if (game.launches <= 1) {
      this.watch(ev);
      return;
    }
    toasts.show(`Rocket ${game.launches} launched`, { icon: 'rocket', key: 'launch' });
  }
  onFirst() {
    this.later(ROCKET_SECONDS, () => this.showFirst());
  }
  onMission(ev) {
    const r = RECIPES.find((x) => x.key === ev.key);
    if (!r) return;
    this.watch(ev);
    if (r.mission.final) return; // the finale has a screen of its own
    this.later(ROCKET_SECONDS, () => {
      const gain = Object.entries(r.mission.bonus || {}).map(([k, v]) => bonusText(k, v));
      const text = `${r.mission.name} is done${gain.length ? '. ' + gain.join(' and ') + ' for good' : ''}.`;
      this.ui.toasts.show(text, {
        icon: 'rocket',
        stay: 9,
        action: { text: 'What next', run: () => this.ui.windows.show('missions') },
      });
    });
  }
  onFinale() {
    this.later(ROCKET_SECONDS, () => this.showFinale());
  }

  // ---------------------------------------------------------------- the two big screens

  tally() {
    const { game } = this.ui;
    let made = 0;
    game.delivered.forEach((n, i) => {
      if (i) made += n;
    });
    const buildings = game.ents.reduce((n, e) => n + (e ? 1 : 0), 0) - 1;
    const cells = [
      [duration(game.tickCount / TPS), 'played'],
      [fmt(buildings), 'buildings'],
      [fmt(made), 'items delivered'],
      [fmt(game.launches), game.launches === 1 ? 'rocket' : 'rockets'],
    ];
    if (game.ordersDone) cells.push([fmt(game.ordersDone), 'orders filled']);
    return h(
      'dl.tally',
      cells.map(([n, name]) => h('div', h('dd', n), h('dt', name))),
    );
  }

  async showFirst() {
    const { ui } = this;
    const next = MISSIONS.length
      ? 'Its orbital data pays for upgrades that never run out. The silo can carry missions now, and the last of them is a colony ship.'
      : 'Its orbital data pays for upgrades that never run out, and there are bigger goals waiting.';
    const choice = await ui.dialogs.ask({
      kind: '.grand',
      title: 'You reached orbit',
      text: next,
      body: this.tally(),
      buttons: [
        MISSIONS.length ? { text: 'See the missions', value: 'missions' } : null,
        { text: 'Keep building', value: 'go', main: true },
      ].filter(Boolean),
    });
    if (choice === 'missions') ui.windows.show('missions');
  }

  /** A last line for those who found out what happened to the people before them. */
  epilogue() {
    const sign = this.ui.game.relics?.find((r) => r.kind === 'sign');
    return sign?.taken ? h('p.relic-note', EPILOGUE) : null;
  }
  async showFinale() {
    const { ui } = this;
    await ui.dialogs.ask({
      kind: '.grand.finale',
      title: 'The colony ship is on its way',
      text: 'You landed with 200 iron plates and a few gears. Now a whole colony has left from here. That was the last mission, but the factory is yours for as long as you like.',
      body: h('div', h('div.ship', svg('rocket', 72)), this.epilogue(), this.tally()),
      buttons: [{ text: 'Keep building', value: 1, main: true }],
    });
  }
}

/** What a mission or a launch takes, as chips. `stocked` shows how much of each the Core has. */
export function needsOf(ui, r, stocked) {
  const { game } = ui;
  const chip = ([k, n]) => {
    const have = I[k] ? game.stock[I[k]] : Infinity;
    const text = stocked && I[k] && have < n ? `${fmt(have)} of ${fmt(n)}` : fmt(n);
    return h(
      'button.cost.tap' + (stocked && have < n ? '.short' : ''),
      { onclick: () => ui.windows.show('items', k), title: I[k] ? ITEMS[I[k]].name : k },
      keyIcon(ui, k, 24),
      text,
      h('span.dim', I[k] ? ITEMS[I[k]].name : k),
    );
  };
  return h('div.costs', Object.entries({ ...r.in, ...r.fin }).map(chip));
}
export const countDone = (game) => MISSIONS.filter((r) => missionDone(game, r)).length;
export const progressText = (game) => `${countDone(game)} of ${plural(MISSIONS.length, 'mission')} done`;
