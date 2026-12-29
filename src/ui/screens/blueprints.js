// Blueprints: layouts that come with the game, the player's own, and codes from other people.
import { BUILDINGS, B, ITEMS, I, TECHS } from '../../data.js';
import { h, svg, fill, keyIcon, setText, setHidden, copyText, plural, fmt } from '../dom.js';
import * as BP from '../blueprint.js';
import { STARTERS, missingFor } from '../starters.js';

const PICTURE = 88; // px
const techNamed = (name) => TECHS.find((t) => t.name === name).id;

/** A small drawing of a blueprint, made from the building icons. */
function picture(ui, bp) {
  const dpr = Math.min(3, Math.ceil(devicePixelRatio || 1));
  const canvas = h('canvas.bp-pic', { width: PICTURE * dpr, height: PICTURE * dpr, 'aria-hidden': 'true' });
  const c = canvas.getContext('2d');
  const tile = (PICTURE * dpr * 0.92) / Math.max(bp.w, bp.h);
  c.translate((canvas.width - bp.w * tile) / 2, (canvas.height - bp.h * tile) / 2);
  for (const it of bp.items) {
    const d = BUILDINGS[B[it.k]];
    const px = d.size * tile;
    c.save();
    c.translate((it.x + d.size / 2) * tile, (it.y + d.size / 2) * tile);
    c.rotate((it.r * Math.PI) / 2);
    try {
      c.drawImage(ui.renderer.icon('building', d.id, Math.max(16, Math.ceil(px))), -px / 2, -px / 2, px, px);
    } catch {
      /* a missing icon must not break the list */
    }
    c.restore();
  }
  return canvas;
}

export const blueprintsWindow = {
  title: 'Blueprints',
  build(ui, body) {
    const g = ui.game;
    const mine = h('div.bps');
    const code = h('textarea', {
      rows: 2,
      placeholder: 'Paste a blueprint code here',
      'aria-label': 'Blueprint code',
    });
    const note = h('p', { role: 'status', hidden: true });
    const say = (text, bad) => {
      setText(note, text);
      setHidden(note, !text);
      note.classList.toggle('bad', !!bad);
    };

    const techLink = (name, i) => [
      i ? ', ' : '',
      h('button.inline', { onclick: () => ui.windows.show('research', { tech: techNamed(name) }) }, name),
    ];
    const row = (bp, buttons, extra) => {
      const missing = missingFor(g, bp);
      const cost = ui.sandbox ? [] : Object.entries(BP.costOf(bp));
      const chip = ([k, n]) =>
        h(
          g.stock[I[k]] < n ? 'span.cost.short' : 'span.cost',
          { title: ITEMS[I[k]].name },
          keyIcon(ui, k, 18),
          fmt(n),
        );
      const place = h(
        'button.btn.main',
        { disabled: missing.length > 0, onclick: () => ui.tools.paste(bp) },
        'Place',
      );
      // The whole row works as the button, for a mouse. The button itself is there for keys and screen readers.
      const press = (e) => {
        if (!missing.length && !e.target.closest('button')) ui.tools.paste(bp);
      };
      return h(
        'section.bp' + (missing.length ? '.locked' : ''),
        { onclick: press },
        picture(ui, bp),
        h(
          'div',
          h('h3', bp.name),
          h('small', `${plural(bp.items.length, 'building')}, ${bp.w} × ${bp.h} tiles`),
          extra,
          missing.length
            ? h('p.bad', 'Research first: ', missing.map(techLink))
            : h('div.costs', cost.map(chip)),
        ),
        h('div.buttons', place, buttons),
      );
    };

    const copyCode = (bp) => async (e) => {
      const button = e.currentTarget;
      const text = BP.encode(bp);
      const ok = await copyText(text);
      if (ok) setText(button, 'Copied');
      else {
        code.value = text;
        code.select();
        say('Copy the code from the box above.');
      }
    };
    const remove = (bp) => async () => {
      const buttons = [
        { text: 'Keep it', value: false },
        { text: 'Delete', value: true, main: true },
      ];
      if (!(await ui.dialogs.ask({ title: `Delete ${bp.name}?`, buttons }))) return;
      BP.library.remove(bp);
      paint();
    };
    const paint = () => {
      const all = BP.library.load();
      const own = (bp) =>
        row(bp, [
          h('button.btn', { onclick: copyCode(bp) }, 'Copy code'),
          h('button.round', { 'aria-label': `Delete ${bp.name}`, onclick: remove(bp) }, svg('trash', 18)),
        ]);
      const none = 'Nothing saved yet. Select a part of your factory, then press Save.';
      fill(mine, all.length ? all.map(own) : h('p.dim', none));
    };
    const add = () => {
      try {
        BP.library.add(BP.decode(code.value));
        code.value = '';
        say('Added to your blueprints.');
        paint();
      } catch (e) {
        say(e.message, true);
      }
    };

    const start = () =>
      h(
        'button.btn',
        { onclick: () => ui.tools.select({ kind: 'select' }) },
        svg('select', 18),
        'Select an area to save',
      );
    const own = [h('h3', 'Yours'), mine, h('div.buttons', start())];
    const builtIn = [
      h('h3', 'Built in'),
      h(
        'p.dim',
        'Working layouts for the first part of the game. Each one has been run and makes what it says.',
      ),
      h(
        'div.bps',
        STARTERS.map((bp) => row(bp, null, h('p', bp.note))),
      ),
    ];
    const byCode = [
      h('h3', 'From a code'),
      code,
      note,
      h('button.btn', { onclick: add }, 'Add this blueprint'),
    ];
    const order = BP.library.load().length ? [own, builtIn, byCode] : [builtIn, own, byCode];
    body.append(...order.flat());
    paint();
  },
};
