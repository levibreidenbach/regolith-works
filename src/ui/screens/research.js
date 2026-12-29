// The tech tree: columns by dependency, grouped into tiers, joined by curved lines, with the chosen tech beside it.
import { TECHS, GOALS, T, BUILDINGS, B, RECIPES, R, ITEMS, I } from '../../data.js';
import {
  h,
  svg,
  fill,
  gameIcon,
  keyIcon,
  setText,
  setVar,
  fmt,
  duration,
  bonusText,
  plural,
} from '../dom.js';
import { layout, TIERS, QUEUE_MAX, missingChain, queueWithNeeds, timeFor } from '../techs.js';
import { productOf, nameOf } from '../ratios.js';

// Sizes of the drawing in pixels: column width, row height, and the box of one tech.
const COL = 204;
const ROW = 80;
const NODE_W = 172;
const NODE_H = 64;
const TOP = 40;
const LEFT = 16;

const STATE_WORD = {
  done: 'researched',
  queued: 'in the queue',
  available: 'ready to research',
  locked: 'locked',
};

/** What a tech gives: [{ icon, name, open }]. open leads to more about it. */
function giftsOf(ui, t, px) {
  const buildings = t.unlocks.map((k) => {
    const d = BUILDINGS[B[k]];
    return { icon: gameIcon(ui, 'building', d.id, px), name: d.name, hint: d.desc };
  });
  const recipes = t.recipes
    .filter((k) => RECIPES[R[k]])
    .map((k) => {
      const r = RECIPES[R[k]];
      const key = productOf(r);
      if (r.mission || !key) {
        return {
          icon: svg('rocket', px),
          name: r.mission?.name || 'Rocket',
          open: () => ui.windows.show('missions'),
        };
      }
      return { icon: keyIcon(ui, key, px), name: nameOf(key), open: () => ui.windows.show('items', key) };
    });
  return buildings.concat(recipes);
}

function drawTree(ui, onPick) {
  const { col, row, cols, rows, tierAt } = layout;
  const width = cols * COL + LEFT;
  const height = rows * ROW + TOP;
  const at = (id) => [col[id] * COL + LEFT, row[id] * ROW + TOP + 8];
  const wire = (from, to) => {
    const [x0, y0] = at(from);
    const [x1, y1] = at(to);
    const a = x0 + NODE_W;
    const ya = y0 + NODE_H / 2;
    const yb = y1 + NODE_H / 2;
    const mid = (a + x1) / 2;
    return `<path data-from="${from}" data-to="${to}" d="M${a} ${ya}C${mid} ${ya} ${mid} ${yb} ${x1} ${yb}"/>`;
  };
  const wires = h('div.wires');
  const paths = TECHS.flatMap((t) => t.req.map((k) => wire(T[k], t.id)));
  wires.innerHTML = `<svg width="${width}" height="${height}" fill="none">${paths.join('')}</svg>`;
  const nodes = TECHS.map((t) => {
    const [x, y] = at(t.id);
    const icons = giftsOf(ui, t, 24)
      .slice(0, 5)
      .map((g) => g.icon);
    if (!icons.length) icons.push(svg('upgrade', 22));
    return h(
      'button.tech',
      { 'data-tech-id': t.id, style: { left: x + 'px', top: y + 'px' }, onclick: () => onPick(t.id) },
      h('span.tech-pics', icons, h('i.tech-mark')),
      h('span.tech-name', t.name),
      h('i.bar'),
    );
  });
  const tiers = TIERS.map((n, i) => h('span.tier', { style: { left: tierAt[i] * COL + LEFT + 'px' } }, n));
  const el = h(
    'div.tree',
    h('div.tree-in', { style: { width: width + 'px', height: height + 'px' } }, wires, tiers, nodes),
  );
  letDrag(el);
  const goTo = (id) =>
    el.scrollTo({
      left: col[id] * COL - el.clientWidth / 2 + NODE_W / 2,
      top: row[id] * ROW + TOP - el.clientHeight / 2 + NODE_H / 2,
    });
  return { el, nodes, paths: [...wires.querySelectorAll('path')], goTo };
}

/** Drag to pan with a mouse; touch scrolls by itself. The wheel moves sideways when there is no height to scroll. */
function letDrag(el) {
  let down = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') down = [e.clientX + el.scrollLeft, e.clientY + el.scrollTop];
  });
  el.addEventListener('pointermove', (e) => {
    if (!down || !e.buttons) return;
    el.scrollLeft = down[0] - e.clientX;
    el.scrollTop = down[1] - e.clientY;
  });
  el.addEventListener(
    'wheel',
    (e) => {
      const flat = el.scrollHeight <= el.clientHeight + 2;
      if (!e.shiftKey && !e.deltaX && flat) el.scrollLeft += e.deltaY;
    },
    { passive: true },
  );
}

export const researchWindow = {
  title: 'Research',
  build(ui, body, arg = {}) {
    const g = ui.game;
    const goal = GOALS[g.goal];
    const wanted = goal?.type === 'research' ? [...missingChain(g, T[goal.what])][0] : undefined;
    const firstOpen = TECHS.find((t) => g.techState(t.id) === 'available')?.id ?? 0;
    let chosen = arg.tech ?? g.research.queue[0] ?? wanted ?? firstOpen;
    const choose = (id) => {
      chosen = id;
      if (ui.windows.open) ui.windows.open.arg = { tech: id }; // so that Back returns to the same one
      sig = '';
      paint();
    };
    const tree = drawTree(ui, choose);
    const info = h('div.tech-info');
    const queue = h('div.queue');
    body.append(queue, h('div.tech-main', tree.el, info));

    let costs;
    let time;
    let sig = '';

    const press = () => {
      if (g.techState(chosen) === 'queued') g.unqueueTech(chosen);
      else {
        const { added, left } = queueWithNeeds(g, chosen);
        if (left) {
          const why = added
            ? `The queue holds ${QUEUE_MAX}. ${plural(left, 'tech')} did not fit.`
            : 'The queue is full.';
          ui.toasts.show(why, { icon: 'flask', key: 'queue' });
        }
      }
      ui.sound('click');
      sig = '';
      paint();
    };

    function detail() {
      const t = TECHS[chosen];
      const state = g.techState(chosen);
      const chain = [...missingChain(g, chosen)].filter((id) => id !== chosen);
      costs = h('div.costs');
      time = h('p.dim');
      const gift = (x) =>
        x.open
          ? h('button.gift', { onclick: x.open }, x.icon, h('span', x.name))
          : h('div.gift', { title: x.hint }, x.icon, h('span', x.name, h('small', x.hint)));
      const effects = Object.entries(t.effect).map(([k, n]) => h('p.good', bonusText(k, n)));
      const level =
        t.repeat && g.techLevel[chosen]
          ? h('p.dim', `Researched ${plural(g.techLevel[chosen], 'time')}`)
          : null;
      const needs = chain.length
        ? h(
            'p.dim',
            'Needs ',
            chain.map((id, i) => [
              i ? ', ' : '',
              h(
                'button.inline',
                {
                  onclick: () => {
                    choose(id);
                    tree.goTo(id);
                  },
                },
                TECHS[id].name,
              ),
            ]),
            ' first',
          )
        : null;
      let text = null;
      if (state === 'queued') text = 'Take off the queue';
      else if (chain.length) text = `Queue with ${chain.length} before it`;
      else if (state === 'available') text = g.research.queue.length ? 'Add to queue' : 'Start research';
      const full = state !== 'queued' && g.research.queue.length >= QUEUE_MAX;
      fill(
        info,
        h(
          'div.tech-about',
          h('h3', t.name),
          h('p', t.desc),
          effects,
          level,
          h('div.gifts', giftsOf(ui, t, 28).map(gift)),
          needs,
        ),
        h(
          'div.tech-pay',
          costs,
          time,
          text
            ? h(
                'button.btn' + (state === 'queued' ? '' : '.main'),
                { onclick: press, disabled: full },
                full ? 'The queue is full' : text,
              )
            : null,
        ),
      );
    }

    function paint() {
      const states = TECHS.map((t) => g.techState(t.id));
      const now = states.map((s) => s[0]).join('') + g.techLevel.join('') + chosen + '|' + g.research.queue;
      if (now === sig) return;
      sig = now;
      const chain = missingChain(g, chosen);
      TECHS.forEach((t, i) => {
        const cls = [
          'tech',
          states[i],
          i === chosen ? 'on' : '',
          chain.has(i) && i !== chosen ? 'chain' : '',
        ];
        if (tree.nodes[i].classList.contains('next')) cls.push('next');
        tree.nodes[i].className = cls.filter(Boolean).join(' ');
        tree.nodes[i].setAttribute('aria-label', `${t.name}, ${STATE_WORD[states[i]]}`);
      });
      for (const p of tree.paths) {
        const lit = g.techLevel[p.dataset.from] > 0;
        const wanted = +p.dataset.to === chosen || chain.has(+p.dataset.to);
        p.setAttribute('class', lit ? 'lit' : wanted ? 'wanted' : '');
      }
      const chip = (id) =>
        h(
          'button.btn.slim',
          {
            'aria-label': `Remove ${TECHS[id].name} from the queue`,
            onclick: () => {
              g.unqueueTech(id);
              sig = '';
              paint();
            },
          },
          TECHS[id].name,
          svg('close', 14),
        );
      const empty = 'Nothing is being researched. Pick something below.';
      fill(queue, h('span.dim', g.research.queue.length ? 'Queue' : empty), g.research.queue.map(chip));
      detail();
    }

    function refreshPay() {
      const state = g.techState(chosen);
      const cost = g.techCost(chosen);
      const active = g.research.queue[0] === chosen;
      const rows = Object.entries(cost).map(([k, n]) => {
        const id = +k || I[k];
        const paid = active ? g.research.paid[id] || 0 : 0;
        return { id, n, paid, short: state !== 'done' && n - paid > g.stock[id] };
      });
      const key = state + rows.map((r) => [r.id, r.paid, r.short]).join('|');
      if (costs.sig !== key) {
        costs.sig = key;
        const chip = (r) =>
          h(
            'button.cost.tap' + (r.short ? '.short' : ''),
            {
              title: `${ITEMS[r.id].name}: ${fmt(g.stock[r.id])} in the Core`,
              onclick: () => ui.windows.show('items', ITEMS[r.id].key),
            },
            gameIcon(ui, 'item', r.id, 24),
            active ? `${fmt(r.paid)} of ${fmt(r.n)}` : fmt(r.n),
          );
        fill(costs, rows.map(chip));
      }
      setText(time, timeText(state));
      const part = ui.researchProgress().toFixed(2);
      tree.nodes.forEach((n, i) => setVar(n.lastChild, '--p', g.research.queue[0] === i ? part : 0));
    }
    function timeText(state) {
      if (state === 'done') return 'Researched';
      const chain = [...missingChain(g, chosen)];
      const { seconds, slowest, income } = timeFor(g, chain.length ? chain : [chosen]);
      const all = chain.length > 1 ? ' for all of it' : '';
      if (!isFinite(seconds))
        return `Waits for ${ITEMS[slowest].name.toLowerCase()}s. None reach the Core now.`;
      if (!slowest) return `About ${duration(seconds)}${all}`;
      return `About ${duration(seconds)}${all}, at ${Math.round(income)} ${ITEMS[slowest].name.toLowerCase()}s a minute`;
    }

    requestAnimationFrame(() => tree.goTo(chosen));
    return () => {
      paint();
      refreshPay();
    };
  },
};
