// The menu: saving, settings and the list of controls.
import { GOALS, TPS } from '../../data.js';
import { h, svg, fill, setText, setHidden, copyText, duration, ago, toggle, plural } from '../dom.js';
import { settings, remember, SCALES } from '../settings.js';

const embedded = window.self !== window.top; // downloads do nothing inside another page

const KEYS = [
  [
    'Moving around',
    [
      ['W A S D or drag', 'Move the map'],
      ['Wheel', 'Zoom'],
      ['H', 'Go to the Core'],
      ['M', 'Map'],
      ['Space', 'Pause'],
      ['Alt', 'Labels over buildings'],
    ],
  ],
  [
    'Building',
    [
      ['1 to 9', 'Choose a building. Shift+1 to 5 changes the tab'],
      ['R', 'Rotate, or swap the bend while dragging a belt'],
      ['Q', 'Pick up the building under the pointer'],
      ['X or Del', 'Remove'],
      ['Ctrl+Z, Ctrl+Y', 'Undo, redo'],
      ['C, V', 'Copy the settings of a building, paste them onto others. Hold V and sweep to set many'],
      ['Right click, Esc', 'Put down what you hold'],
    ],
  ],
  [
    'Areas',
    [
      ['E, or Shift+drag', 'Select an area'],
      ['Drag, arrows', 'Move the selection'],
      ['R, F, U', 'Rotate, flip, upgrade it'],
      ['C, V', 'Clear its conveyors and pipes, paste settings onto it'],
      ['O', 'Switch its machines off or on. Also works on one machine'],
      ['Del', 'Delete it'],
      ['Ctrl+C, X, V', 'Copy, cut, paste'],
    ],
  ],
  [
    'Windows',
    [
      ['/ or Ctrl+F', 'Search'],
      ['T, P, L', 'Research, statistics, planner'],
      ['I, B', 'Items, blueprints'],
    ],
  ],
];
const TOUCH_HELP = [
  ['Drag', 'Move the map. With a building chosen, drag to draw a line of them'],
  ['Two fingers', 'Zoom and move, also while building'],
  ['Tap a building', 'See what it does and change its settings'],
  ['Hold a building', 'Pick up another one like it'],
  ['Hold a slot', 'Read about a building before placing it'],
];

const TABS = [
  ['game', 'Game'],
  ['settings', 'Settings'],
  ['controls', 'Controls'],
];

export const menuWindow = {
  title: 'Regolith Works',
  build(ui, body, arg = {}) {
    const pane = h('div.pane');
    const views = {
      game: () => gameView(ui),
      settings: () => settingsView(ui),
      controls: () => controlsView(ui),
    };
    let refresh = null;
    const buttons = TABS.map(([id, name]) => h('button', { role: 'tab', onclick: () => open(id) }, name));
    function open(id) {
      if (ui.windows.open) ui.windows.open.arg = { tab: id };
      buttons.forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i][0] === id)));
      const view = views[id]();
      fill(pane, view.el);
      refresh = view.refresh;
      refresh?.();
    }
    body.append(h('div.segments', { role: 'tablist' }, buttons), pane);
    open(arg.tab || 'game');
    return () => refresh?.();
  },
};

// ---------------------------------------------------------------- game: saves and codes

const played = (ticks) => duration((ticks || 0) / TPS);

function gameView(ui) {
  const a = ui.actions;
  const saved = h('p.dim');
  const note = h('p', { role: 'status', hidden: true });
  const slots = h('div.slots-list');
  const code = h('textarea', { rows: 2, 'aria-label': 'Save code', placeholder: 'Paste a save code here' });
  const say = (text, bad) => {
    setText(note, text);
    setHidden(note, !text);
    note.classList.toggle('bad', !!bad);
  };
  /** Runs something that may fail with a message meant for the player. */
  const run = (f) => async () => {
    try {
      await f();
    } catch (e) {
      say(e?.message || 'That did not work.', true);
    }
  };
  const sure = (title, text, yes) =>
    ui.dialogs.ask({
      title,
      text,
      buttons: [
        { text: 'Cancel', value: false },
        { text: yes, value: true, main: true },
      ],
    });

  const saveNow = async () => {
    const r = await a.save();
    if (!r?.ok) throw new Error(r?.error || 'Saving failed.');
    say(
      r.where === 'memory'
        ? 'This browser does not keep saves here. Copy a save code to be safe.'
        : 'Saved in this browser.',
    );
  };

  // Three slots of the player's own, next to the autosave.
  const saveSlot = (s) => async () => {
    if (
      !s.empty &&
      !(await sure(
        `Save over slot ${s.slot}?`,
        `It holds a factory from ${played(s.ticks)} of play.`,
        'Save over it',
      ))
    )
      return;
    const r = await a.slots.save(s.slot, ui.game);
    if (!r.ok) throw new Error(r.error);
    ui.sound('save');
    say(`Saved in slot ${s.slot}.`);
    await paintSlots();
  };
  const loadSlot = (s) => async () => {
    if (
      !(await sure(
        `Load slot ${s.slot}?`,
        'It takes the place of the factory you are playing now.',
        'Load it',
      ))
    )
      return;
    const game = await a.slots.load(s.slot);
    a.loadGame(game);
    ui.toasts.show(`Slot ${s.slot} loaded`, { icon: 'save' });
  };
  const clearSlot = (s) => async () => {
    if (!(await sure(`Empty slot ${s.slot}?`, 'This cannot be undone.', 'Empty it'))) return;
    await a.slots.clear(s.slot);
    await paintSlots();
  };
  const slotRow = (s) => {
    const goal = s.launches
      ? plural(s.launches, 'rocket') + ' launched'
      : GOALS[s.goal]?.text || 'every goal done';
    const about = s.empty
      ? 'Empty'
      : `${s.mode === 'sandbox' ? 'Sandbox' : goal}. ${played(s.ticks)} played, saved ${ago(s.savedAt)}`;
    return h(
      'div.save-slot',
      h('span', h('strong', `Slot ${s.slot}`), h('small', about)),
      h('button.btn', { onclick: run(saveSlot(s)) }, 'Save here'),
      s.empty ? null : h('button.btn', { onclick: run(loadSlot(s)) }, 'Load'),
      s.empty
        ? null
        : h(
            'button.round',
            { 'aria-label': `Empty slot ${s.slot}`, onclick: run(clearSlot(s)) },
            svg('trash', 18),
          ),
    );
  };
  const paintSlots = async () => fill(slots, (await a.slots.list()).map(slotRow));
  if (a.slots) paintSlots();

  const load = async (text) => {
    if (!text.trim()) throw new Error('Paste a save code first.');
    if (
      !(await sure('Replace this factory?', 'Save it in a slot first if you want it back.', 'Load the code'))
    )
      return;
    await a.importCode(text.trim());
    ui.windows.closeAll();
    ui.toasts.show('Factory loaded', { icon: 'save' });
  };
  const copyCode = async () => {
    code.value = await a.exportCode();
    const ok = await copyText(code.value, code);
    say(ok ? 'Code copied. Paste it on the other device.' : 'Select the code in the box and copy it.');
  };
  const file = h('input', {
    type: 'file',
    accept: '.txt',
    hidden: true,
    onchange: run(async () => {
      if (file.files[0]) await load(await file.files[0].text());
    }),
  });
  const download = async () => {
    const url = URL.createObjectURL(new Blob([await a.exportCode()], { type: 'text/plain' }));
    h('a', { href: url, download: 'regolith-works.txt' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const button = (text, press, main) => h('button.btn' + (main ? '.main' : ''), { onclick: press }, text);
  const el = h(
    'div.pane',
    h(
      'div.buttons',
      button('Keep playing', () => ui.windows.closeAll(), true),
      button('Save now', run(saveNow)),
      button('New game', () => newGame(ui)),
      button('Milestones', () => ui.windows.show('milestones')),
      button('Item guide', () => ui.windows.show('items')),
      ui.touch ? button('Search', () => ui.search.show()) : null,
    ),
    saved,
    note,
    h('h3', 'Your saves'),
    slots,
    h('h3', 'Move to another device'),
    h('p.dim', 'A save code holds the whole factory as text.'),
    code,
    h(
      'div.buttons',
      button('Copy save code', run(copyCode)),
      button(
        'Load this code',
        run(() => load(code.value)),
      ),
      button('Load a file', () => file.click()),
      embedded ? null : button('Download a file', run(download)),
      file,
    ),
  );
  const refresh = () => {
    const s = a.lastSave?.();
    if (!s) setText(saved, 'Saves by itself as you build, and when you leave.');
    else if (!s.ok) setText(saved, 'The last autosave failed. Copy a save code to be safe.');
    else if (s.where === 'memory')
      setText(saved, 'This browser does not keep saves here. Copy a save code before you leave.');
    else setText(saved, `Autosaved ${ago(s.savedAt)}. It also saves when you leave.`);
  };
  return { el, refresh };
}

async function newGame(ui) {
  const seed = h('input', {
    type: 'text',
    inputmode: 'numeric',
    placeholder: 'Random',
    'aria-label': 'Map seed',
  });
  const mode = await ui.dialogs.ask({
    title: 'Start a new game?',
    text: 'This takes the place of the factory you are playing now. Save it in a slot first if you want it back. In sandbox everything is unlocked and free.',
    body: h('label.calc', 'Map seed', seed),
    buttons: [
      { text: 'Cancel', value: null },
      { text: 'Sandbox', value: 'sandbox' },
      { text: 'Normal game', value: 'normal', main: true },
    ],
  });
  if (!mode) return;
  ui.windows.closeAll();
  const typed = seed.value.trim();
  ui.actions.newGame({ mode, ...(/^\d+$/.test(typed) && { seed: +typed }) });
}

// ---------------------------------------------------------------- settings

/** Raised with every release, so that a player can tell whether the page is up to date. */
const VERSION = '3.5';

function settingsView(ui) {
  const a = ui.actions;
  const slider = (label, icon, get, set, sample) => {
    const out = h('span.count');
    const show = () => setText(out, `${Math.round(input.value * 100)}%`);
    const input = h('input', {
      type: 'range',
      min: 0,
      max: 1,
      step: 0.05,
      'aria-label': label,
      oninput: () => {
        set(+input.value);
        show();
      },
      onchange: () => sample && ui.sound(sample),
    });
    input.value = get();
    show();
    return h('label.slider', svg(icon), h('span', label), input, out);
  };
  const look = (label, key) =>
    toggle(label, settings[key], (on) => {
      remember({ [key]: on });
      ui.applySettings();
    });
  const scales = h('div.segments.inline-segments', { role: 'group', 'aria-label': 'Size of the interface' });
  const paintScales = () =>
    fill(
      scales,
      SCALES.map((s) => {
        const pick = () => {
          remember({ scale: s });
          ui.applySettings();
          paintScales();
        };
        return h(
          'button',
          { 'aria-selected': String(s === settings.scale), onclick: pick },
          `${Math.round(s * 100)}%`,
        );
      }),
    );
  paintScales();
  const el = h(
    'div.pane.settings',
    h('h3', 'Sound'),
    slider('Effects', 'sound', a.getVolume, a.setVolume, 'place'),
    a.getMusicVolume ? slider('Music', 'music', a.getMusicVolume, a.setMusicVolume) : null,
    h('h3', 'Picture'),
    h('div.setting', h('span', 'Size of the interface'), scales),
    look('Smoke and sparks', 'particles'),
    look('Shadows', 'shadows'),
    look('Movement and camera shake', 'motion'),
    h('h3', 'Help'),
    toggle('Pointers for the first goals', settings.guide, (on) => {
      remember({ guide: on });
      ui.hud.goalSig = '';
    }),
    toggle('Labels over buildings', settings.status, () => ui.toggleStatus()),
    h('p.dim', `Version ${VERSION}`),
  );
  return { el };
}

// ---------------------------------------------------------------- controls

function controlsView(ui) {
  const list = (rows) =>
    h(
      'dl.controls',
      rows.map(([k, text]) => [h('dt', k), h('dd', text)]),
    );
  const touch = [h('h3', 'On a touch screen'), list(TOUCH_HELP)];
  const keys = KEYS.map(([title, rows]) => [h('h3', title), list(rows)]);
  return { el: h('div.pane', ui.touch ? [touch, keys] : [keys, touch]) };
}
