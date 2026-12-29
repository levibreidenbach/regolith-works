// Wrecks of the first expeditions, drawn like the buildings in art.js: tiles as units, origin at the middle of the wreck, light from
// the top left. Each lies half under the sand. A second drawing shows it after it has been emptied, and the town sign has a third.
import { slab, drum, rr, circ, fillC, fillR, poly, softPoly, line, pit, INK, INK2, WHITE, TEAL } from './art.js';

const TAU = Math.PI * 2;
export const RELIC_SIZE = 5, RELIC_COLOR = '#ffd24a';      // width of a drawing in tiles; colour for maps
/** Where the lamp sits on each kind, from the middle. */
export const LAMP = { probe: [0.12, -0.62], pod: [0.62, -0.5], lander: [-0.5, -0.92], rover: [1.02, -0.62], antenna: [0.98, 0.42], sign: [0.98, -1.2] };

const SAND = '#d49a7e', LIT = '#e4b093', FOIL = '#dca63f', RUST = '#c4573d', BLUE = '#3866ad';

// ---- sand
/** A drift lying over whatever was drawn before: a crisp crest with a lit slope behind it, and a foot that runs out into the ground. */
function drift(c, x, y, rx, ry, rot = 0) {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(rx, ry);
  const top = (d) => { c.moveTo(-1, 0.34); c.bezierCurveTo(-0.72, 0.1 + d, -0.58, -0.52 + d, -0.12, -0.56 + d); c.bezierCurveTo(0.3, -0.6 + d, 0.52, 0.02 + d, 1, 0.24); };
  c.beginPath(); top(0); c.bezierCurveTo(0.86, 0.8, 0.4, 1, 0, 1); c.bezierCurveTo(-0.5, 1, -0.9, 0.76, -1, 0.34); c.closePath();
  const g = c.createLinearGradient(0, -0.5, 0, 1); g.addColorStop(0, '#dea486'); g.addColorStop(0.45, SAND); g.addColorStop(0.72, 'rgba(205,146,120,.8)'); g.addColorStop(1, 'rgba(200,140,114,0)'); c.fillStyle = g; c.fill();
  c.beginPath(); top(0); c.bezierCurveTo(0.5, 0.24, 0.3, -0.34, -0.1, -0.32); c.bezierCurveTo(-0.5, -0.28, -0.7, 0.2, -1, 0.34); c.closePath(); c.fillStyle = LIT; c.fill();
  c.restore();
}
function shadow(c, x, y, rx, ry, a = 0.34) { const g = c.createRadialGradient(0, 0, 0.3, 0, 0, 1); g.addColorStop(0, `rgba(74,28,44,${a})`); g.addColorStop(0.6, `rgba(74,28,44,${a * 0.8})`); g.addColorStop(1, 'rgba(74,28,44,0)'); c.save(); c.translate(x, y); c.scale(rx, ry); c.fillStyle = g; circ(c, 0, 0, 1); c.fill(); c.restore(); }
/** A dent in the ground, with a rim thrown up round it. */
function scar(c, x, y, rx, ry, rot, a = 0.5) {
  c.save(); c.translate(x, y); c.rotate(rot); c.beginPath(); c.ellipse(0.03, 0.05, rx + 0.12, ry + 0.12, 0, 0, TAU); c.fillStyle = 'rgba(238,190,160,.5)'; c.fill();
  c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.fillStyle = `rgba(126,66,56,${a})`; c.fill();
  c.beginPath(); c.ellipse(0.06, 0.09, rx * 0.86, ry * 0.8, 0, 0, TAU); c.fillStyle = 'rgba(178,108,88,.6)'; c.fill(); c.restore();
}
const stones = (c, list) => { for (const [x, y, r] of list) { fillC(c, x + r * 0.25, y + r * 0.3, r, 'rgba(74,28,44,.3)'); fillC(c, x, y, r, '#a5624e'); fillC(c, x - r * 0.25, y - r * 0.28, r * 0.55, '#c98b72'); } };
function panel(c, w, h, nx, ny) { // a solar wing, centred
  slab(c, -w / 2, -h / 2, w, h, 0.06, '#cfc6d2', 0.06);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = -w / 2 + 0.06 + i * (w - 0.08) / nx, y = -h / 2 + 0.05 + j * (h - 0.13) / ny; fillR(c, x, y, (w - 0.08) / nx - 0.04, (h - 0.13) / ny - 0.035, 0.03, (i + j) % 3 ? BLUE : '#5b8fd8'); }
}
/** Tears a piece off: the ground shows through. */
function cut(c, pts) { c.save(); c.globalCompositeOperation = 'destination-out'; poly(c, pts); c.fillStyle = '#000'; c.fill(); c.restore(); }
const at = (c, x, y, r, f) => { c.save(); c.translate(x, y); c.rotate(r); f(); c.restore(); };
function wheel(c, x, y, a = 0) { at(c, x, y, a, () => { fillR(c, -0.25, -0.15, 0.5, 0.34, 0.11, '#2f2637'); fillR(c, -0.25, -0.16, 0.5, 0.27, 0.1, '#5a4e66'); for (const k of [-0.14, 0, 0.14]) line(c, k, -0.11, k, 0.06, 0.04, '#8b7f97'); }); }

// ---- the wrecks. off: already emptied
const DRAW = {
  probe(c, off) {
    // it came in low from the left and ploughed a furrow
    c.lineCap = 'round'; for (const [w, k, a] of [[0.95, '238,190,160', 0.45], [0.66, '126,66,56', 0.42], [0.36, '105,50,46', 0.35]]) { const g = c.createLinearGradient(-2.4, 0, -1.2, 0); g.addColorStop(0, `rgba(${k},0)`); g.addColorStop(1, `rgba(${k},${a})`); c.beginPath(); c.moveTo(-2.05, -1.1); c.quadraticCurveTo(-1.1, -0.85, -0.1, 0.1); c.lineWidth = w; c.strokeStyle = g; c.stroke(); }
    scar(c, 0.12, 0.2, 1.25, 1.02, 0.4); shadow(c, 0.55, 0.62, 1.35, 1);
    at(c, 1.35, -0.72, -0.62, () => panel(c, 1.25, 0.72, 3, 2));
    at(c, -1.3, 0.95, 0.5, () => { shadow(c, 0.1, 0.12, 0.8, 0.5, 0.3); panel(c, 0.95, 0.66, 2, 2); cut(c, [[0.16, -0.5], [0.6, -0.5], [0.6, 0.5], [0.3, 0.2], [0.4, -0.06]]); });
    line(c, 0.62, -0.26, 0.95, -0.48, 0.12, '#6d5b78'); line(c, 0.62, -0.28, 0.95, -0.5, 0.06, '#b9aebf');
    at(c, 0.1, 0.02, 0.42, () => { slab(c, -0.78, -0.68, 1.56, 1.42, 0.3, FOIL, 0.2); c.lineWidth = 0.03; c.strokeStyle = 'rgba(255,240,190,.55)'; for (const [a, b, d, e] of [[-0.66, -0.5, -0.2, -0.12], [-0.2, -0.12, 0.1, -0.56], [-0.2, -0.12, -0.5, 0.42], [0.55, -0.4, 0.3, 0.1], [0.3, 0.1, 0.62, 0.38]]) { c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); }
      if (off) { pit(c, 0.04, -0.04, 0.42, INK2, 0.08); line(c, -0.12, 0.05, 0.12, 0.12, 0.05, '#c98b57'); } else { drum(c, 0.04, -0.06, 0.44, WHITE, 0.08); pit(c, 0.04, -0.05, 0.25, '#33526e', 0.04); fillC(c, -0.03, -0.12, 0.07, '#bfe3f2'); } });
    line(c, -0.1, -0.35, 0.12, -0.62, 0.07, '#8a7d94'); fillC(c, 0.12, -0.62, 0.09, '#4a3d57');
    drift(c, 0.55, 0.95, 1.3, 0.55, -0.22); drift(c, -0.62, 0.72, 0.62, 0.4, 0.35); drift(c, 1.72, -0.32, 0.62, 0.34, -0.5);
    stones(c, [[1.6, 0.62, 0.11], [-0.55, -0.98, 0.09], [0.9, 1.5, 0.08], [-1.9, 0.2, 0.07]]);
  },
  pod(c, off) {
    // the parachute, collapsed downwind
    shadow(c, -0.72, 0.5, 1.5, 1.05, 0.26);
    at(c, -0.85, 0.3, -0.42, () => {
      // twelve gores round a vent, one side rucked up where the wind left it
      const N = 12, R = (a) => 1.16 + 0.1 * Math.sin(a * 2 + 0.6) - 0.3 * Math.max(0, Math.cos(a - 0.1)) ** 3, vx = 0.16, vy = -0.06, pt = (a, k = 1) => [vx + (Math.cos(a) * R(a) - vx) * k, vy + (Math.sin(a) * R(a) * 0.92 - vy) * k];
      for (let i = 0; i < N; i++) {
        const a = i * TAU / N, b = (i + 1) * TAU / N, m = (a + b) / 2, [x0, y0] = pt(a), [x1, y1] = pt(b), [mx, my] = pt(m, 0.9);
        const gore = () => { c.beginPath(); c.moveTo(vx, vy); c.lineTo(x0, y0); c.quadraticCurveTo(mx, my, x1, y1); c.closePath(); };
        gore(); c.fillStyle = i % 2 ? '#e2703f' : '#f4ece2'; c.fill();
        c.beginPath(); c.moveTo(vx, vy); c.quadraticCurveTo((x1 + vx) / 2 + 0.06, (y1 + vy) / 2 + 0.05, x1, y1); c.lineTo(mx, my); c.closePath(); c.fillStyle = 'rgba(96,36,56,.17)'; c.fill(); // each one sags between its seams
      }
      fillC(c, vx, vy, 0.11, '#8d4a42'); });
    for (const [x, y] of [[-0.35, -0.42], [-0.25, 0.02], [-0.3, 0.52]]) line(c, x, y, 0.55, 0.02, 0.028, '#6d5b78');
    scar(c, 0.78, 0.2, 1.08, 0.98, 0); shadow(c, 1.08, 0.55, 1.12, 0.95);
    drum(c, 0.72, 0.02, 0.92, '#e9e1e0', 0.3, '#93838f');
    c.save(); circ(c, 0.72, 0.02, 0.92); c.clip(); c.fillStyle = '#e2703f'; c.fillRect(-0.4, 0.42, 2.4, 0.24); c.fillStyle = 'rgba(90,40,40,.22)'; poly(c, [[1.0, 1], [1.8, 0.9], [1.8, -0.3], [1.35, 0.1]]); c.fill(); c.restore();
    if (off) { pit(c, 0.68, -0.08, 0.46, INK2, 0.1); at(c, 1.62, 0.98, 0.5, () => { drum(c, 0, 0, 0.4, '#d8cfd0', 0.07); circ(c, 0, 0, 0.26); c.lineWidth = 0.05; c.strokeStyle = '#8a7d94'; c.stroke(); }); }
    else { drum(c, 0.68, -0.1, 0.5, WHITE, 0.07); circ(c, 0.68, -0.1, 0.34); c.lineWidth = 0.06; c.strokeStyle = '#8a7d94'; c.stroke(); fillR(c, 0.5, -0.16, 0.36, 0.12, 0.05, INK); }
    fillC(c, 0.62, -0.5, 0.08, '#4a3d57');
    drift(c, 0.95, 0.98, 1.15, 0.46, -0.12); drift(c, -1.55, 0.95, 0.85, 0.44, 0.3); drift(c, -0.2, 0.8, 0.5, 0.3, 0);
    stones(c, [[1.95, -0.3, 0.1], [0.1, -1.15, 0.08], [1.75, 1.35, 0.07]]);
  },
  lander(c, off) {
    c.save(); c.scale(1, 0.94); const g = c.createRadialGradient(0, 0.1, 0.4, 0, 0.1, 2.2); g.addColorStop(0, 'rgba(66,30,40,.62)'); g.addColorStop(0.5, 'rgba(84,38,44,.36)'); g.addColorStop(1, 'rgba(84,38,44,0)'); c.fillStyle = g; circ(c, 0, 0.1, 2.2); c.fill(); // scorched ground
    for (let i = 0; i < 9; i++) { const a = i * TAU / 9 + 0.2; line(c, Math.cos(a) * 1.3, 0.1 + Math.sin(a) * 1.3, Math.cos(a) * (1.75 + (i % 3) * 0.15), 0.1 + Math.sin(a) * (1.75 + (i % 3) * 0.15), 0.1, 'rgba(66,30,40,.16)'); } c.restore();
    shadow(c, 0.5, 0.58, 1.6, 1.4);
    for (const [x, y] of [[-1.55, -1.45], [1.6, -1.3], [-1.6, 1.4], [1.5, 1.5]]) { line(c, x * 0.42, y * 0.42, x, y, 0.17, '#5d5068'); line(c, x * 0.42, y * 0.42, x, y, 0.09, '#c9bfcd'); line(c, x * 0.3, y * 0.62, x * 0.8, y * 0.8, 0.07, '#a99cad'); line(c, x * 0.62, y * 0.3, x * 0.8, y * 0.8, 0.07, '#a99cad'); drum(c, x, y, 0.27, '#b9aebf', 0.07); }
    const oct = (r, k) => { c.beginPath(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; c.lineTo(Math.cos(a) * r, Math.sin(a) * r + k); } c.closePath(); };
    oct(1.22, 0.22); softPoly(c, 0.12, '#8a5f28'); oct(1.2, 0); softPoly(c, 0.12, FOIL);
    c.save(); oct(1.24, 0); c.clip(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * 2, Math.sin(a) * 2); c.lineTo(Math.cos(a + TAU / 8) * 2, Math.sin(a + TAU / 8) * 2); c.closePath(); c.fillStyle = `rgba(${i > 3 && i < 7 ? '255,244,205' : '96,42,40'},${[0.05, 0.16, 0.1, 0.03, 0.2, 0.36, 0.2, 0.06][i]})`; c.fill(); }
    c.lineWidth = 0.025; c.strokeStyle = 'rgba(255,240,190,.5)'; for (const [a, b, d, e] of [[-1, -0.3, -0.7, 0.2], [-0.7, 0.2, -1, 0.5], [0.75, 0.5, 1, 0.1], [0.4, 0.95, 0.75, 0.5], [-0.4, -1, -0.6, -0.75]]) { c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); } c.restore();
    drum(c, 0, -0.06, 0.78, WHITE, 0.13);
    if (off) { pit(c, 0, -0.06, 0.6, INK2, 0.12); line(c, -0.3, 0.12, 0.2, 0.3, 0.05, '#c98b57'); line(c, 0.1, -0.3, 0.34, 0.02, 0.05, '#6fb9c4'); }
    else { drum(c, 0, -0.1, 0.52, '#ddd3d8', 0.06); pit(c, 0, -0.1, 0.32, '#4a3d57', 0.05); for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.78; fillC(c, Math.cos(a) * 0.65, -0.06 + Math.sin(a) * 0.65, 0.06, '#8a7d94'); } }
    at(c, 0.02, 1.38, 0.06, () => { for (const x of [-0.17, 0.17]) { line(c, x, -0.42, x, 0.55, 0.09, '#6d5b78'); line(c, x - 0.01, -0.43, x - 0.01, 0.53, 0.05, '#e4dce6'); } for (let i = 0; i < 4; i++) line(c, -0.17, -0.28 + i * 0.24, 0.17, -0.28 + i * 0.24, 0.05, '#e4dce6'); });
    fillC(c, LAMP.lander[0], LAMP.lander[1], 0.09, '#4a3d57');
    drift(c, 1.35, 1.35, 1.05, 0.6, -0.4); drift(c, -1.45, 1.4, 0.62, 0.32, 0.3); drift(c, 0.55, 1.85, 0.7, 0.26, -0.05); drift(c, 1.6, -1.12, 0.5, 0.26, 0.2);
    stones(c, [[-2, -0.2, 0.1], [2.05, 0.25, 0.09], [-0.7, 2, 0.08]]);
  },
  rover(c, off) {
    // tracks up to where it stopped
    for (const y of [-0.62, 0.72]) for (let i = 0; i < 7; i++) fillR(c, -2.42 + i * 0.24, y - 0.13 + i * 0.012, 0.12, 0.26, 0.05, `rgba(126,66,56,${0.1 + i * 0.045})`);
    shadow(c, 0.42, 0.5, 1.75, 1.12);
    for (const x of [-0.98, 0.02, 1.02]) { wheel(c, x, -0.78, 0.04); if (x > -0.9) wheel(c, x, 0.86, 0.04); }
    at(c, 0.04, 0.02, 0.035, () => {
      slab(c, -1.3, -0.62, 2.5, 1.3, 0.24, '#e8dfde', 0.17, '#97868f'); fillR(c, -1.2, 0.3, 2.3, 0.13, 0.05, RUST);
      at(c, -0.62, -0.13, 0, () => panel(c, 0.95, 0.78, 3, 2));
      slab(c, 0.05, -0.45, 0.46, 0.36, 0.1, '#6d5b78', 0.08); slab(c, 0.05, 0.0, 0.46, 0.36, 0.1, '#6d5b78', 0.08); // two seats
      if (off) { well2(c, 0.66, -0.4, 0.42, 0.72); line(c, 0.74, 0.2, 0.98, -0.2, 0.05, '#c98b57'); } else { slab(c, 0.64, -0.42, 0.44, 0.76, 0.1, WHITE, 0.07); fillR(c, 0.72, -0.33, 0.28, 0.24, 0.05, '#33526e'); fillR(c, 0.75, -0.31, 0.12, 0.1, 0.04, '#bfe3f2'); }
    });
    line(c, 1.02, -0.3, 1.02, -0.62, 0.09, '#6d5b78'); slab(c, 0.8, -0.98, 0.46, 0.26, 0.08, WHITE, 0.06); fillC(c, 0.93, -0.88, 0.065, INK2); fillC(c, 1.13, -0.88, 0.065, INK2); fillC(c, 1.02, -0.62, 0.075, '#4a3d57'); // the mast camera has a face
    at(c, -1.3, 1.22, 0.3, () => { shadow(c, 0.08, 0.1, 0.4, 0.34, 0.3); drum(c, 0, 0, 0.29, '#5a4e66', 0.08); drum(c, 0, -0.01, 0.13, '#b9aebf', 0.03); }); // the wheel that came off
    drift(c, 0.75, 1.05, 1.15, 0.42, -0.06); drift(c, -0.72, 0.86, 0.68, 0.36, 0.12); drift(c, 1.5, -0.55, 0.42, 0.42, 0.5); drift(c, -1.28, 1.5, 0.42, 0.18, 0.1);
    stones(c, [[1.95, 0.35, 0.1], [-0.2, -1.32, 0.07], [0.4, 1.62, 0.08]]);
  },
  antenna(c, off) {
    scar(c, 0.15, 0.7, 1.15, 0.8, 0, 0.3); shadow(c, 0.65, 0.82, 1.5, 0.95, 0.3);
    for (const [x, y] of [[-1.7, 1.15], [1.75, 1.35], [1.45, -1.05]]) { line(c, 0.2, 0.3, x, y, 0.035, 'rgba(58,42,64,.75)'); fillC(c, x + 0.02, y + 0.03, 0.09, '#5d5068'); fillC(c, x, y, 0.07, '#b9aebf'); } // guy wires
    for (const [x, y] of [[-0.35, 1.2], [0.85, 1.12]]) { line(c, 0.22, 0.35, x, y, 0.17, '#5d5068'); line(c, 0.22, 0.34, x, y - 0.02, 0.09, '#c9bfcd'); }
    c.beginPath(); c.moveTo(0.95, 0.66); c.bezierCurveTo(0.6, 1.25, 0.35, 0.5, 0.2, 0.42); c.lineWidth = 0.06; c.strokeStyle = '#3a3042'; c.stroke();
    slab(c, 0.72, 0.36, 0.58, 0.5, 0.1, off ? '#8f8398' : '#e8dfde', 0.12); if (off) { well2(c, 0.8, 0.43, 0.4, 0.26); } else { fillR(c, 0.8, 0.56, 0.3, 0.07, 0.03, TEAL); fillC(c, 1.18, 0.6, 0.04, RUST); } fillC(c, LAMP.antenna[0], LAMP.antenna[1], 0.075, '#4a3d57');
    at(c, -0.22, -0.32, -0.5, () => {
      const el = (rx, ry, x = 0, y = 0) => { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); };
      el(1.42, 1.2, 0.1, 0.16); c.fillStyle = '#83748a'; c.fill(); el(1.42, 1.2); c.fillStyle = '#efe7e3'; c.fill();
      c.save(); el(1.3, 1.09); c.clip(); const g = c.createRadialGradient(0.35, 0.35, 0.1, 0.1, 0.1, 1.5); g.addColorStop(0, '#e9dfdf'); g.addColorStop(1, '#a898a8'); c.fillStyle = g; c.fillRect(-2, -2, 4, 4);
      c.lineWidth = 0.035; c.strokeStyle = 'rgba(80,60,96,.3)'; for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.2; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * 1.5, Math.sin(a) * 1.3); c.stroke(); } el(0.72, 0.6); c.stroke();
      drift(c, 0.12, 0.98, 1.1, 0.5, 0.05); c.restore(); // sand has gathered in the dish
      cut(c, [[0.6, -1.5], [1.2, -1.05], [0.86, -0.72], [0.7, -0.5], [0.56, -0.82]]); line(c, 0.56, -0.82, 0.7, -0.5, 0.03, '#6d5b78'); // a piece is missing
      for (const [x, y] of [[-0.95, 0.15], [0.7, 0.62], [0.1, -0.86]]) line(c, x, y, 0.16, -0.24, 0.05, '#6d5b78');
      drum(c, 0.16, -0.24, 0.17, off ? '#8f8398' : RUST, 0.06); });
    drift(c, 0.55, 1.35, 1.05, 0.34, -0.06); drift(c, 1.7, 1.42, 0.4, 0.18, 0);
    stones(c, [[-1.6, -1.3, 0.08], [1.9, 0.2, 0.1], [-1.1, 1.62, 0.09]]);
  },
  sign(c, off, done) {
    shadow(c, 0.75, 1.02, 1.55, 0.42, 0.4); stones(c, [[-0.42, 1.42, 0.17], [0.4, 1.46, 0.15], [-0.05, 1.56, 0.19], [0.62, 1.22, 0.12], [-0.58, 1.2, 0.12]]);
    at(c, 0, 0, -0.045, () => {
      fillR(c, -0.11, -1.2, 0.22, 2.62, 0.06, '#5d5068'); fillR(c, -0.1, -1.2, 0.11, 2.6, 0.05, '#b9aebf');
      slab(c, -1.55, -1.32, 3.1, 1.52, 0.16, '#efe6dc', 0.13, '#8a7480'); // the lid of a supply pod
      c.save(); rr(c, -1.55, -1.32, 3.1, 1.39, 0.16); c.clip(); c.fillStyle = '#e2703f'; c.fillRect(-2, -1.32, 4, 0.16); c.restore();
      rr(c, -1.42, -1.07, 2.84, 1.02, 0.08); c.lineWidth = 0.045; c.strokeStyle = '#4a3d57'; c.stroke();
      const word = (t, x, y, h, col, w = 700) => { c.save(); c.translate(x, y); c.scale(h / 100, h / 100); c.font = `${w} 100px Outfit, "Arial Rounded MT Bold", Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(t, 0, 0); c.restore(); };
      word('POPULATION', 0, -0.84, 0.36, INK);
      if (done) { word('1000', 0, -0.35, 0.62, '#1f9d92'); } else word('0', 0, -0.35, 0.62, RUST);
      for (const [x, y] of [[-1.42, -1.2], [1.42, -1.2]]) fillC(c, x, y, 0.045, '#8a7d94');
      if (!off) { slab(c, 0.12, 0.42, 0.46, 0.5, 0.08, TEAL, 0.08); fillR(c, 0.17, 0.52, 0.36, 0.14, 0.03, WHITE); line(c, 0.3, 0.36, 0.42, 0.24, 0.05, '#c98b57'); } else fillR(c, 0.1, 0.55, 0.12, 0.2, 0.03, '#4a3d57'); // the tin
    });
    fillC(c, LAMP.sign[0], LAMP.sign[1] + 0.02, 0.07, '#4a3d57');
    drift(c, 0.22, 1.58, 1.2, 0.3, -0.03); drift(c, -0.95, 1.4, 0.6, 0.2, 0.1);
  },
};
function well2(c, x, y, w, h) { fillR(c, x, y, w, h, 0.07, '#4a3a52'); fillR(c, x + 0.04, y + 0.06, w - 0.04, h - 0.06, 0.05, INK2); }

/** kind: 'probe', 'probe:taken', 'sign:done' ... */
export function drawRelic(c, kind) {
  const [k, state] = kind.split(':'), off = !!state;
  if (!DRAW[k]) return;
  c.save(); DRAW[k](c, off, state === 'done');
  if (off && state !== 'done') { c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(176,116,96,.42)'; c.fillRect(-3, -3, 6, 6); c.globalCompositeOperation = 'source-over'; } // dust settles on it for good
  c.restore();
}
export const RELIC_DRAWINGS = [...Object.keys(DRAW).flatMap((k) => [k, k + ':taken']), 'sign:done'];
