// The space programme: what each launch takes, what it gives, and which are done.
import { RECIPES, R, TECHS, T, I } from '../../data.js';
import { h, svg, fill, setText, bonusText, plural, fmt } from '../dom.js';
import { MISSIONS, missionDone, silosOf, needsOf, progressText } from '../missions.js';

export const missionsWindow = {
  title: 'Missions',
  build(ui, body) {
    const g = ui.game;
    const intro = h('p');
    const list = h('div.missions');
    body.append(intro, list);

    const load = (r) => {
      const silos = silosOf(g);
      // The silo being looked at, else one doing plain launches, else any.
      const silo =
        silos.find((e) => e === ui.inspector.current) ||
        silos.find((e) => !RECIPES[e.recipe]?.mission) ||
        silos[0];
      if (!silo) return;
      ui.tools.apply([{ op: 'config', x: silo.x, y: silo.y, cfg: { recipe: r.key } }], 'click');
      ui.showEntity(silo);
    };
    const action = (r, state) => {
      if (state === 'done') return h('span.good.mission-state', svg('check', 18), 'Done');
      if (state === 'locked') return h('span.dim.mission-state', 'Not researched');
      if (state === 'loaded') return h('span.mission-state', svg('rocket', 18), 'In the silo');
      if (!silosOf(g).length) return null;
      return h('button.btn', { onclick: () => load(r) }, 'Load in the silo');
    };
    const stateOf = (r) => {
      if (missionDone(g, r)) return 'done';
      if (!g.recipesUnlocked.has(r.id)) return 'locked';
      return silosOf(g).some((e) => e.recipe === r.id) ? 'loaded' : 'open';
    };
    const card = (r) => {
      const state = stateOf(r);
      const m = r.mission;
      const gains = m
        ? Object.entries(m.bonus || {}).map(([k, n]) => bonusText(k, n))
        : [`${fmt(r.out.orbital_data)} orbital data`];
      return h(
        `section.mission.${state}` + (m?.final ? '.final' : ''),
        h('div.mission-head', h('h3', m ? m.name : 'Supply launch'), action(r, state)),
        h('p', m ? m.desc : 'A plain rocket. It can fly as often as you like.'),
        state === 'done' ? null : needsOf(ui, r, state !== 'locked'),
        gains.length ? h('p.good', gains.join(', ')) : null,
      );
    };

    let sig = '';
    let tick = 0;
    return () => {
      if (tick++ % 5) return; // once a second is plenty here
      const plain = RECIPES[R.launch];
      const all = [plain, ...MISSIONS];
      const now =
        all
          .map((r) => stateOf(r) + Object.keys(r.in).map((k) => Math.min(r.in[k], Math.floor(g.stock[I[k]]))))
          .join() + silosOf(g).length;
      if (now === sig) return;
      sig = now;
      const tech = TECHS[T.rocketry];
      if (!g.techLevel[tech.id])
        setText(intro, 'Rockets leave from a launch silo. Research rocketry to build one.');
      else if (!silosOf(g).length)
        setText(intro, 'Build a launch silo, feed it what a rocket needs, and it lifts off by itself.');
      else
        setText(
          intro,
          `${progressText(g)}. ${plural(g.launches, 'rocket')} launched. Belts bring the silo what the chosen launch needs.`,
        );
      fill(list, all.map(card));
    };
  },
};
