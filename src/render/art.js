// Vector artwork: every item, fluid and building, drawn with Canvas 2D.
// Units: buildings are drawn in tiles with the origin at the building's centre; items in a unit box (-0.5..0.5).
// Light comes from the top left. Bodies are never rotated in the game (only flat parts are), so the light stays consistent.
import { ITEMS, FLUIDS, BUILDINGS } from '../data.js';

const TAU = Math.PI * 2;
export const INK = '#3a3042', INK2 = '#2a2130', WHITE = '#f3ece4', TEAL = '#37c9bd', CORAL = '#ff7a59';
export const BELT_TINT = ['#a596b0', '#f0b04a', '#45d3c6'];

// One accent colour per family.
export const ACCENT = {
  core: '#37c9bd', belt1: '#7d6e8a', belt2: '#f0b04a', belt3: '#45d3c6', bridge1: '#a596b0', bridge2: '#f0b04a', bridge3: '#45d3c6',
  splitter: '#cfc4d6', sorter: '#cfc4d6', overflow: '#cfc4d6', container: '#7f7aa3', unloader: '#7f7aa3', launcher: '#5b62c4', airfield: '#5aa9dc', tanker_field: '#2f9fb0',
  drill1: '#eda93b', drill2: '#eda93b', drill3: '#eda93b', smelter1: '#d95f43', smelter2: '#d95f43',
  assembler1: '#4d8fe0', assembler2: '#4d8fe0', assembler3: '#4d8fe0', chem1: '#55b86c', chem2: '#55b86c', refinery: '#9166cf', silo: '#b9b2ae',
  pipe: '#b7b0c4', pipe_bridge: '#b7b0c4', tank: '#b7b0c4', pump: '#2f9fb0', well: '#55465f',
  pylon: '#c98b57', substation: '#f2c53d', burner: '#f2c53d', solar: '#2f5fa8', turbine: '#f2c53d', reactor: '#e667b0', booster: '#b9d84a', battery_bank: '#3fae72',
  wind: '#8fc7dc', greenhouse: '#6fbf5a', habitat: '#f0a050', nuclear: '#9ad04a', smelter3: '#a86be0', refinery2: '#6f4fc0',
};
const KIND_ACCENT = { belt: '#a596b0', bridge: '#a596b0', drill: '#eda93b', machine: '#4d8fe0', container: '#7f7aa3', unloader: '#7f7aa3', launcher: '#5b62c4', pipe: '#b7b0c4', pipebridge: '#b7b0c4', pump: '#2f9fb0', pylon: '#c98b57', generator: '#f2c53d', booster: '#b9d84a' };
const CAT_ACCENT = { grow: '#6fbf5a', settle: '#f0a050', smelt: '#d95f43', chem: '#55b86c', refine: '#9166cf', launch: '#b9b2ae' };
/** Accent colour of any building, including ones this file has never heard of. */
export const accentOf = (b) => ACCENT[b.key] || CAT_ACCENT[b.cat] || KIND_ACCENT[b.kind] || '#cfc4d6';

const cache = new Map();
function rgb(h) {
  let v = cache.get(h);
  if (!v) { const n = parseInt(h.slice(1), 16); v = [n >> 16, (n >> 8) & 255, n & 255]; cache.set(h, v); }
  return v;
}
export const toRGB = rgb;
export function mix(a, b, t) {
  const p = rgb(a), q = rgb(b);
  return '#' + ((1 << 24) | (Math.round(p[0] + (q[0] - p[0]) * t) << 16) | (Math.round(p[1] + (q[1] - p[1]) * t) << 8) | Math.round(p[2] + (q[2] - p[2]) * t)).toString(16).slice(1);
}
const dark = (c, t = 0.3) => mix(c, '#33203f', t);
const lite = (c, t = 0.35) => mix(c, '#fffaf2', t);
const lum = (h) => { const c = rgb(h); return (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255; };

// ---------------------------------------------------------------- shape helpers
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function circ(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); }
function fillC(c, x, y, r, col) { circ(c, x, y, r); c.fillStyle = col; c.fill(); }
function fillR(c, x, y, w, h, r, col) { rr(c, x, y, w, h, r); c.fillStyle = col; c.fill(); }
function poly(c, pts) { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); }
function ngon(c, x, y, r, n, a0 = 0) { c.beginPath(); for (let i = 0; i < n; i++) { const a = a0 + (i / n) * TAU; c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } c.closePath(); }
function softPoly(c, r, col) { c.lineJoin = 'round'; c.lineWidth = r; c.strokeStyle = c.fillStyle = col; c.stroke(); c.fill(); }
function line(c, x0, y0, x1, y1, w, col) { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineWidth = w; c.lineCap = 'round'; c.strokeStyle = col; c.stroke(); }
function glint(c, path, a, w = 0.05, o = 0.022) { // thin light edge on the top-left inside of a path
  c.save(); path(); c.clip(); c.translate(o, o); path(); c.lineWidth = w; c.strokeStyle = `rgba(255,255,255,${a})`; c.stroke(); c.restore();
}
// Raised block: darker side below, lit top face.
function slab(c, x, y, w, h, r, col, d = 0.1, sideCol = dark(col, 0.34)) {
  fillR(c, x, y, w, h, r, sideCol);
  const p = () => rr(c, x, y, w, h - d, r);
  p(); const g = c.createLinearGradient(x, y, x + w * 0.35, y + h); g.addColorStop(0, lite(col, 0.16)); g.addColorStop(1, dark(col, 0.05)); c.fillStyle = g; c.fill();
  glint(c, p, 0.6);
}
function drum(c, x, y, r, col, d = 0.1, sideCol = dark(col, 0.34)) {
  rr(c, x - r, y - r, r * 2, r * 2 + d, r); c.fillStyle = sideCol; c.fill();
  const p = () => circ(c, x, y, r);
  p(); const g = c.createLinearGradient(x - r, y - r, x + r * 0.6, y + r); g.addColorStop(0, lite(col, 0.22)); g.addColorStop(1, dark(col, 0.06)); c.fillStyle = g; c.fill();
  glint(c, p, 0.5);
}
// Sunken area: shadow falls from its top-left rim.
function sunk(c, path, col, o = 0.05) {
  path(); c.fillStyle = dark(col, 0.45); c.fill();
  c.save(); path(); c.clip(); c.translate(o * 0.7, o); path(); c.fillStyle = col; c.fill(); c.restore();
}
const pit = (c, x, y, r, col = INK, o) => sunk(c, () => circ(c, x, y, r), col, o);
const well = (c, x, y, w, h, r, col = INK, o) => sunk(c, () => rr(c, x, y, w, h, r), col, o);
function pips(c, n, x, y, col) { for (let i = 0; i < n; i++) fillR(c, x + i * 0.17, y, 0.1, 0.17, 0.05, col); }
function bolts(c, k, col = '#b8a9a6', r = 0.05) { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) fillC(c, a * k, b * k - 0.04, r, col); }
function gearPath(c, x, y, r, n, depth) {
  c.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, s = TAU / n;
    for (const [f, q] of [[-0.3, r - depth], [-0.17, r], [0.17, r], [0.3, r - depth]]) c.lineTo(x + Math.cos(a + f * s) * q, y + Math.sin(a + f * s) * q);
  }
  c.closePath();
}
function gear(c, x, y, r, n, col, hub = 0.32) {
  gearPath(c, x, y, r, n, r * 0.2); softPoly(c, r * 0.09, col);
  c.lineWidth = r * 0.07; c.strokeStyle = dark(col, 0.18); circ(c, x, y, r * 0.58); c.stroke();
  fillC(c, x, y, r * hub, dark(col, 0.55)); fillC(c, x, y, r * hub * 0.5, lite(col, 0.4));
}
function base(c, s, col = WHITE, r = 0.26, inset = 0.07) { slab(c, -s / 2 + inset, -s / 2 + inset, s - inset * 2, s - inset * 2, r, col, 0.13); }

// ---------------------------------------------------------------- flat parts (may be rotated by the renderer)
export const PARTS = {
  // name: [w, h (tiles), draw]
  port: [0.6, 0.6, (c) => {
    fillR(c, -0.17, -0.25, 0.32, 0.5, 0.1, INK);
    c.beginPath(); c.moveTo(-0.055, -0.115); c.lineTo(0.06, 0); c.lineTo(-0.055, 0.115); c.lineWidth = 0.075; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#ffe3b8'; c.stroke();
  }],
  bit1: [1.02, 1.02, (c) => bit(c, 0.46, 3, '#c9c6d2')],
  bit2: [1.72, 1.72, (c) => { bit(c, 0.8, 4, '#c9c6d2'); }],
  laser: [1.72, 1.72, (c) => {
    circ(c, 0, 0, 0.62); c.lineWidth = 0.16; c.strokeStyle = '#8f86a6'; c.stroke();
    for (let i = 0; i < 3; i++) { c.save(); c.rotate(i * TAU / 3); fillR(c, 0.42, -0.17, 0.4, 0.34, 0.1, '#e9e2ea'); fillR(c, 0.34, -0.08, 0.16, 0.16, 0.05, '#ff6f8a'); c.restore(); }
  }],
  gearA: [1.3, 1.3, (c) => gear(c, 0, 0, 0.6, 10, '#d5dbe8')],
  gearB: [0.86, 0.86, (c) => gear(c, 0, 0, 0.39, 8, '#f0b04a')],
  gearC: [1.5, 1.5, (c) => { gear(c, 0, 0, 0.7, 14, '#eef0f8', 0.4); }],
  arm: [1.0, 0.36, (c) => { // pivots at its left end
    line(c, -0.36, 0, 0.26, 0, 0.17, '#2d5da3'); line(c, -0.36, 0, 0.26, 0, 0.1, '#8fbcf3');
    fillC(c, -0.36, 0, 0.13, '#2d5da3'); fillC(c, -0.36, 0, 0.06, WHITE);
    c.beginPath(); c.moveTo(0.42, -0.12); c.lineTo(0.28, -0.09); c.lineTo(0.28, 0.09); c.lineTo(0.42, 0.12); c.lineWidth = 0.07; c.lineJoin = c.lineCap = 'round'; c.strokeStyle = '#f3ece4'; c.stroke();
  }],
  rotor: [2.0, 2.0, (c) => {
    for (let i = 0; i < 9; i++) { c.save(); c.rotate(i * TAU / 9); c.beginPath(); c.moveTo(0.16, -0.07); c.quadraticCurveTo(0.6, -0.3, 0.92, -0.16); c.quadraticCurveTo(0.97, 0.02, 0.9, 0.12); c.quadraticCurveTo(0.55, -0.06, 0.16, 0.1); c.closePath(); c.fillStyle = i % 3 ? '#e9e3ea' : '#f2c53d'; c.fill(); c.restore(); }
    fillC(c, 0, 0, 0.26, '#8a7d94'); fillC(c, 0, 0, 0.15, '#f3ece4');
  }],
  fan: [0.62, 0.62, (c) => { for (let i = 0; i < 4; i++) { c.save(); c.rotate(i * TAU / 4); c.beginPath(); c.ellipse(0.15, 0.03, 0.13, 0.07, 0.3, 0, TAU); c.fillStyle = '#efe6e0'; c.fill(); c.restore(); } fillC(c, 0, 0, 0.06, '#f2c53d'); }],
  impeller: [1.0, 1.0, (c) => { for (let i = 0; i < 5; i++) { c.save(); c.rotate(i * TAU / 5); c.beginPath(); c.moveTo(0.05, -0.08); c.quadraticCurveTo(0.34, -0.2, 0.44, 0.06); c.quadraticCurveTo(0.24, 0.02, 0.05, 0.1); c.closePath(); c.fillStyle = '#d8f4f5'; c.fill(); c.restore(); } fillC(c, 0, 0, 0.12, '#f3ece4'); fillC(c, 0, 0, 0.05, '#2f9fb0'); }],
  beam: [2.7, 0.9, (c) => { // pumpjack walking beam
    line(c, -0.95, 0, 0.85, 0, 0.27, '#a96f1c'); line(c, -0.95, -0.02, 0.85, -0.02, 0.18, '#f0b04a');
    c.beginPath(); c.moveTo(0.82, -0.32); c.quadraticCurveTo(1.24, -0.2, 1.2, 0.3); c.lineTo(1.0, 0.3); c.quadraticCurveTo(0.98, 0.05, 0.78, 0.14); c.closePath(); softPoly(c, 0.05, '#e39a2e');
    fillR(c, -1.24, -0.24, 0.4, 0.48, 0.1, '#6d5b78'); fillR(c, -1.18, -0.19, 0.28, 0.12, 0.05, '#9486a0');
    fillC(c, 0, 0, 0.13, '#5d4c69'); fillC(c, 0, 0, 0.055, '#f3ece4');
  }],
  crank: [0.9, 0.9, (c) => { fillC(c, 0, 0, 0.33, '#6d5b78'); fillR(c, -0.08, -0.4, 0.16, 0.42, 0.08, '#f0b04a'); fillC(c, 0, 0, 0.09, WHITE); }],
  coreRing: [2.7, 2.7, (c) => {
    c.lineCap = 'round';
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.35; c.beginPath(); c.arc(0, 0, 1.22, a, a + 0.87); c.lineWidth = 0.15; c.strokeStyle = '#ffffff'; c.stroke(); }
  }],
  plasma: [3.7, 3.7, (c) => {
    c.lineCap = 'round';
    for (let i = 0; i < 5; i++) { const a = i * TAU / 5; c.beginPath(); c.arc(0, 0, 1.46 + (i % 2) * 0.12, a, a + 0.75); c.lineWidth = 0.17; c.strokeStyle = i % 2 ? '#ffd3ee' : '#ffffff'; c.stroke(); }
  }],
  capsule: [1.0, 1.0, (c) => {
    drum(c, 0, -0.02, 0.4, '#f3ece4', 0.06); circ(c, 0, -0.02, 0.29); c.lineWidth = 0.09; c.strokeStyle = '#5b62c4'; c.stroke(); fillC(c, 0, -0.02, 0.13, '#ffb84d');
  }],
  // Cargo aircraft, nose to the east: a stubby lifter with a glass cabin, twin tail and two big tilted rotors.
  plane: [4.6, 4.6, (c) => {
    slab(c, -0.42, -1.72, 0.84, 3.44, 0.36, '#e7dfe6', 0.1);                                    // wing
    slab(c, -1.86, -0.86, 0.5, 1.72, 0.2, '#5aa9dc', 0.08);                                     // tail
    slab(c, -1.9, -0.52, 3.55, 1.04, 0.5, WHITE, 0.14);                                         // body
    fillR(c, -1.5, -0.1, 2.3, 0.2, 0.1, '#5aa9dc');
    fillR(c, 0.92, -0.33, 0.5, 0.62, 0.24, '#33526e'); fillR(c, 0.98, -0.28, 0.34, 0.2, 0.1, 'rgba(190,226,255,.75)');
    slab(c, -1.05, -0.36, 1.1, 0.7, 0.12, '#f0b04a', 0.06); for (const x of [-0.72, -0.28]) line(c, x, -0.3, x, 0.28, 0.05, '#b87a24');
    for (const y of [-1.5, 1.5]) { drum(c, 0.08, y, 0.34, '#6a5975', 0.08); fillC(c, 0.08, y, 0.13, '#ffb84d'); }
  }],
  // Tanker: the same lifter with two long tanks on its back and a hose reel at the tail.
  tanker: [4.6, 4.6, (c) => {
    slab(c, -0.42, -1.72, 0.84, 3.44, 0.36, '#dfe6e8', 0.1);
    slab(c, -1.86, -0.86, 0.5, 1.72, 0.2, '#2f9fb0', 0.08);
    slab(c, -1.9, -0.62, 3.6, 1.24, 0.6, WHITE, 0.14);
    fillR(c, 1.02, -0.33, 0.46, 0.62, 0.24, '#33526e'); fillR(c, 1.08, -0.28, 0.3, 0.2, 0.1, 'rgba(190,226,255,.75)');
    for (const y of [-0.27, 0.27]) { slab(c, -1.42, y - 0.22, 2.2, 0.44, 0.22, '#8fa3ad', 0.06); fillR(c, -1.3, y - 0.12, 1.96, 0.2, 0.1, '#2b3a44'); for (const x of [-0.98, 0.3]) line(c, x, y - 0.2, x, y + 0.2, 0.07, '#dfe6e8'); }
    drum(c, -1.62, 0, 0.18, '#f0b04a', 0.05);
    for (const y of [-1.5, 1.5]) { drum(c, 0.08, y, 0.34, '#6a5975', 0.08); fillC(c, 0.08, y, 0.13, '#37c9bd'); }
  }],
  blades: [2.5, 2.5, (c) => {
    c.lineCap = 'round'; for (let i = 0; i < 3; i++) { c.save(); c.rotate(i * TAU / 3); c.beginPath(); c.moveTo(0.1, -0.1); c.quadraticCurveTo(0.5, -0.2, 1.16, -0.03); c.quadraticCurveTo(0.6, 0.1, 0.1, 0.09); c.closePath(); c.lineWidth = 0.07; c.lineJoin = 'round'; c.strokeStyle = '#8fa9b5'; c.stroke(); c.fillStyle = '#ffffff'; c.fill(); line(c, 0.86, -0.07, 1.06, -0.04, 0.09, '#e0563f'); c.restore(); }
    fillC(c, 0, 0, 0.17, '#5d7f8e'); fillC(c, 0, 0, 0.09, '#d5e6ec');
  }],
  prop: [2.4, 2.4, (c) => {
    fillC(c, 0, 0, 1.12, 'rgba(235,240,250,.16)');
    c.lineCap = 'round'; for (let i = 0; i < 3; i++) { const a = i * TAU / 3; line(c, 0, 0, Math.cos(a) * 1.04, Math.sin(a) * 1.04, 0.15, 'rgba(60,48,72,.72)'); }
    fillC(c, 0, 0, 0.15, INK2);
  }],
  swirl: [2.2, 1.7, (c) => { // one turn of a dust devil; soft and a little ragged
    c.lineCap = 'round'; for (let i = 0; i < 3; i++) for (const [w, a] of [[0.34, 0.3], [0.17, 0.55]]) { c.beginPath(); for (let k = 0; k <= 20; k++) { const t = k / 20, b = i * TAU / 3 + t * 2.5, r = 0.34 + 0.44 * t; c.lineTo(Math.cos(b) * r, Math.sin(b) * r * 0.82); } c.lineWidth = w * (0.8 + i * 0.15); c.strokeStyle = `rgba(255,255,255,${a})`; c.stroke(); }
  }],
  arrowF: [0.8, 0.8, (c) => glyph(c, 'f')], arrowS: [0.8, 0.8, (c) => glyph(c, 's')], arrowO: [0.8, 0.8, (c) => glyph(c, 'o')], arrowT: [0.8, 0.8, (c) => glyph(c, 't')],
  rocket: [1.8, 3.2, (c) => rocket(c)],
  jet: [0.9, 2.4, (c) => { // exhaust plume, pointing down from its top edge
    for (const [w, h, col] of [[0.36, 2.3, '255,112,40'], [0.25, 1.75, '255,176,70'], [0.14, 1.15, '255,240,200']]) {
      const g = c.createLinearGradient(0, -1.2, 0, -1.2 + h); g.addColorStop(0, `rgba(${col},1)`); g.addColorStop(0.45, `rgba(${col},.85)`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g;
      c.beginPath(); c.moveTo(-w * 0.72, -1.2); c.bezierCurveTo(-w * 1.25, -1.2 + h * 0.3, -w * 0.8, -1.2 + h * 0.75, 0, -1.2 + h); c.bezierCurveTo(w * 0.8, -1.2 + h * 0.75, w * 1.25, -1.2 + h * 0.3, w * 0.72, -1.2); c.closePath(); c.fill();
    }
  }],
  ship: [3.4, 5.2, (c) => ship(c)],
  shipBooster: [0.9, 2.6, (c) => sideBooster(c, 0, 0)],
  boostFin: [1.9, 1.9, (c) => { for (let i = 0; i < 6; i++) { c.save(); c.rotate(i * TAU / 6); c.beginPath(); c.moveTo(0.34, -0.1); c.quadraticCurveTo(0.66, -0.3, 0.86, -0.06); c.quadraticCurveTo(0.7, 0.02, 0.62, 0.2); c.quadraticCurveTo(0.5, 0.02, 0.34, 0.08); c.closePath(); c.fillStyle = i % 2 ? '#e4f2a8' : '#b9d84a'; c.fill(); c.restore(); } }],
  boostMark: [0.5, 0.5, (c) => { for (const y of [0.1, -0.09]) { chevron(c, 0, y, -TAU / 4, 0.13, INK2, 0.17); } for (const y of [0.1, -0.09]) chevron(c, 0, y, -TAU / 4, 0.13, '#d8f06a', 0.085); }],
  chev: [0.6, 0.6, (c) => chevron(c, 0, 0, 0, 0.17, '#ffffff', 0.11)],
  rocketPlan: [1.8, 3.2, (c) => { rocketPath(c); c.lineWidth = 0.05; c.setLineDash([0.12, 0.1]); c.strokeStyle = 'rgba(220,210,235,0.75)'; c.stroke(); c.setLineDash([]); }],
};
function bit(c, r, n, col) {
  fillC(c, 0, 0, r * 0.98, '#544761');
  for (let i = 0; i < n; i++) {
    c.save(); c.rotate(i * TAU / n);
    c.beginPath(); c.moveTo(r * 0.05, -r * 0.2); c.quadraticCurveTo(r * 0.6, -r * 0.5, r * 0.97, -r * 0.1); c.quadraticCurveTo(r * 0.95, r * 0.22, r * 0.78, r * 0.36); c.quadraticCurveTo(r * 0.5, r * 0.02, r * 0.05, r * 0.24); c.closePath();
    softPoly(c, r * 0.05, col);
    c.beginPath(); c.moveTo(r * 0.2, -r * 0.18); c.quadraticCurveTo(r * 0.6, -r * 0.38, r * 0.86, -r * 0.09); c.lineWidth = r * 0.07; c.lineCap = 'round'; c.strokeStyle = '#ffffff'; c.stroke();
    c.restore();
  }
  fillC(c, 0, 0, r * 0.25, '#eda93b'); fillC(c, 0, 0, r * 0.11, '#fff2d8');
}
function chevron(c, x, y, a, s, col, w = 0.075) { c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(-s * 0.5, -s); c.lineTo(s * 0.5, 0); c.lineTo(-s * 0.5, s); c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = col; c.stroke(); c.restore(); }
function glyph(c, k) {
  if (k === 'f') { chevron(c, 0.2, 0, 0, 0.09, INK); chevron(c, 0, -0.2, -TAU / 4, 0.09, INK); chevron(c, 0, 0.2, TAU / 4, 0.09, INK); fillC(c, 0, 0, 0.06, INK); }
  else if (k === 's') { chevron(c, 0.265, 0, 0, 0.06, INK, 0.06); }
  else if (k === 'o') { chevron(c, 0.2, 0, 0, 0.1, INK); fillR(c, -0.2, -0.16, 0.08, 0.32, 0.04, INK); fillR(c, -0.05, -0.16, 0.08, 0.32, 0.04, INK); }
  else { chevron(c, 0, 0, 0, 0.1, INK, 0.08); }
}
function rocketPath(c) {
  c.beginPath(); c.moveTo(0, -1.45); c.bezierCurveTo(0.42, -1.05, 0.46, -0.6, 0.46, -0.1); c.lineTo(0.46, 0.55); c.lineTo(0.8, 1.0); c.lineTo(0.8, 1.3); c.lineTo(0.4, 1.12); c.lineTo(-0.4, 1.12); c.lineTo(-0.8, 1.3); c.lineTo(-0.8, 1.0); c.lineTo(-0.46, 0.55); c.lineTo(-0.46, -0.1); c.bezierCurveTo(-0.46, -0.6, -0.42, -1.05, 0, -1.45); c.closePath();
}
function rocket(c) {
  poly(c, [[-0.4, 0.5], [-0.78, 1.0], [-0.78, 1.28], [-0.3, 1.08]]); softPoly(c, 0.05, '#d95f43');
  poly(c, [[0.4, 0.5], [0.78, 1.0], [0.78, 1.28], [0.3, 1.08]]); softPoly(c, 0.05, '#b84a35');
  fillR(c, -0.26, 1.02, 0.52, 0.26, 0.06, '#544761');
  const body = () => { c.beginPath(); c.moveTo(0, -1.45); c.bezierCurveTo(0.42, -1.05, 0.46, -0.6, 0.46, -0.1); c.lineTo(0.4, 1.1); c.lineTo(-0.4, 1.1); c.lineTo(-0.46, -0.1); c.bezierCurveTo(-0.46, -0.6, -0.42, -1.05, 0, -1.45); c.closePath(); };
  body(); const g = c.createLinearGradient(-0.46, 0, 0.46, 0); g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#efe8ee'); g.addColorStop(1, '#bfb2c4'); c.fillStyle = g; c.fill();
  c.save(); body(); c.clip(); c.fillStyle = '#d95f43'; c.fillRect(-1, -1.6, 2, 0.62); c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(-0.36, -1.6, 0.16, 0.62); c.fillStyle = '#d95f43'; c.fillRect(-1, 0.55, 2, 0.16); c.restore();
  fillC(c, 0, -0.38, 0.2, '#6d5b78'); fillC(c, 0, -0.38, 0.14, '#7fdcea'); fillC(c, -0.04, -0.42, 0.05, '#e6fbff');
}

function sideBooster(c, x, y) {
  c.save(); c.translate(x, y); fillR(c, -0.18, 0.96, 0.36, 0.24, 0.06, '#544761');
  const p = () => { c.beginPath(); c.moveTo(0, -1.2); c.bezierCurveTo(0.26, -0.95, 0.3, -0.75, 0.3, -0.5); c.lineTo(0.3, 1.0); c.lineTo(-0.3, 1.0); c.lineTo(-0.3, -0.5); c.bezierCurveTo(-0.3, -0.75, -0.26, -0.95, 0, -1.2); c.closePath(); };
  p(); const g = c.createLinearGradient(-0.3, 0, 0.3, 0); g.addColorStop(0, '#fff6ee'); g.addColorStop(0.5, '#e7dde4'); g.addColorStop(1, '#aa9db3'); c.fillStyle = g; c.fill();
  c.save(); p(); c.clip(); c.fillStyle = '#37a9a0'; c.fillRect(-1, -1.3, 2, 0.6); c.fillRect(-1, 0.6, 2, 0.12); c.restore(); c.restore();
}
function ship(c) { // the colony ship: wider, with a glazed bow. Its two side boosters are separate parts, so that they can fall away
  poly(c, [[-0.7, 1.2], [-1.12, 1.9], [-1.12, 2.3], [-0.55, 2.0]]); softPoly(c, 0.06, '#d95f43'); poly(c, [[0.7, 1.2], [1.12, 1.9], [1.12, 2.3], [0.55, 2.0]]); softPoly(c, 0.06, '#b84a35');
  for (const x of [-0.42, 0, 0.42]) fillR(c, x - 0.17, 1.95, 0.34, 0.34, 0.07, '#544761');
  const p = () => { c.beginPath(); c.moveTo(0, -2.45); c.bezierCurveTo(0.62, -1.95, 0.82, -1.3, 0.82, -0.5); c.lineTo(0.7, 2.05); c.lineTo(-0.7, 2.05); c.lineTo(-0.82, -0.5); c.bezierCurveTo(-0.82, -1.3, -0.62, -1.95, 0, -2.45); c.closePath(); };
  p(); const g = c.createLinearGradient(-0.82, 0, 0.82, 0); g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#efe8ee'); g.addColorStop(1, '#b7aabd'); c.fillStyle = g; c.fill();
  c.save(); p(); c.clip(); c.fillStyle = '#d95f43'; c.fillRect(-2, -2.6, 4, 0.75); c.fillRect(-2, 1.15, 4, 0.2); c.fillStyle = 'rgba(255,255,255,.28)'; c.fillRect(-0.55, -2.6, 0.22, 0.75); c.fillStyle = '#37c9bd'; c.fillRect(-2, 0.86, 4, 0.12);
  c.fillStyle = 'rgba(90,60,110,.10)'; for (const y of [-0.2, 0.45]) c.fillRect(-2, y, 4, 0.045); c.restore();
  c.beginPath(); c.moveTo(0, -1.62); c.bezierCurveTo(0.42, -1.4, 0.46, -1.1, 0.44, -0.8); c.lineTo(-0.44, -0.8); c.bezierCurveTo(-0.46, -1.1, -0.42, -1.4, 0, -1.62); c.closePath(); softPoly(c, 0.1, '#5a4a68'); c.fillStyle = '#7fdcea'; c.fill();
  poly(c, [[-0.24, -0.84], [-0.3, -1.2], [-0.05, -1.48], [-0.02, -0.84]]); c.fillStyle = 'rgba(255,255,255,.45)'; c.fill();
  for (const y of [-0.45, 0.12, 0.62]) for (const x of [-0.36, 0, 0.36]) { fillC(c, x, y, 0.1, '#6d5b78'); fillC(c, x, y, 0.066, '#ffd98a'); }
}

// ---------------------------------------------------------------- bodies
const BODY = {
  core(c) {
    const s = 2.42;
    const oct = (r, k) => { c.beginPath(); c.moveTo(-r + k, -r); c.lineTo(r - k, -r); c.quadraticCurveTo(r, -r, r, -r + k); c.lineTo(r, r - k); c.quadraticCurveTo(r, r, r - k, r); c.lineTo(-r + k, r); c.quadraticCurveTo(-r, r, -r, r - k); c.lineTo(-r, -r + k); c.quadraticCurveTo(-r, -r, -r + k, -r); c.closePath(); };
    oct(s, 0.95); c.fillStyle = '#b5a5a6'; c.fill();
    c.save(); c.translate(0, -0.1); oct(s - 0.05, 0.95); const g = c.createLinearGradient(-2, -2, 1.5, 2.4); g.addColorStop(0, '#fbf6f0'); g.addColorStop(1, '#e9dfd8'); c.fillStyle = g; c.fill(); glint(c, () => oct(s - 0.05, 0.95), 0.8); c.restore();
    // four intakes: anything may enter from any side
    for (let i = 0; i < 4; i++) {
      c.save(); c.rotate(i * TAU / 4); c.translate(1.97, 0);
      fillR(c, -0.16, -1.12, 0.52, 2.24, 0.16, INK);
      for (let k = -2; k <= 2; k++) chevron(c, 0.09, k * 0.42, Math.PI, 0.09, k % 2 ? '#7d6e8a' : TEAL, 0.07);
      c.restore();
    }
    for (const [x, y] of [[-1.62, -1.68], [1.62, -1.68], [-1.62, 1.56], [1.62, 1.56]]) { drum(c, x, y, 0.27, '#d9cfd0', 0.07); fillC(c, x, y, 0.13, '#37c9bd'); fillC(c, x - 0.04, y - 0.04, 0.045, '#d9fffb'); }
    drum(c, 0, -0.08, 1.52, '#e2d8d6', 0.14); pit(c, 0, -0.06, 1.38, '#2b7f83', 0.08);
    drum(c, 0, -0.08, 1.02, '#37c9bd', 0.12); fillC(c, 0, -0.08, 0.72, '#5ad9ce'); 
    ngon(c, 0, -0.08, 0.42, 6, TAU / 12); softPoly(c, 0.12, '#f3fffd'); ngon(c, 0, -0.08, 0.24, 6, TAU / 12); softPoly(c, 0.06, '#37c9bd');
    c.save(); circ(c, 0, -0.08, 1.02); c.clip(); c.beginPath(); c.ellipse(-0.42, -0.62, 0.46, 0.2, -0.7, 0, TAU); c.fillStyle = 'rgba(255,255,255,.35)'; c.fill(); c.restore();
  },
  drill1(c) {
    base(c, 2); slab(c, -0.78, -0.8, 1.56, 1.5, 0.5, '#eda93b', 0.08); pit(c, 0, -0.06, 0.54); bolts(c, 0.79, '#c2b3ae'); pips(c, 1, -0.05, 0.74, '#a8792d');
  },
  drill2(c) {
    base(c, 3, WHITE, 0.3);
    slab(c, -1.3, -0.95, 2.6, 1.78, 0.28, '#eda93b', 0.1); drum(c, 0, -0.06, 1.05, WHITE, 0.09); pit(c, 0, -0.06, 0.88);
    for (const x of [-1.0, 1.0]) { fillR(c, x - 0.24, -1.29, 0.48, 0.24, 0.08, '#8a7d94'); fillR(c, x - 0.17, -1.24, 0.34, 0.06, 0.03, '#c4bacb'); }
    pips(c, 2, -0.14, 1.12, '#a8792d'); bolts(c, 1.25);
  },
  drill3(c) {
    base(c, 3, '#5a4d68', 0.3);
    for (let i = 0; i < 4; i++) { c.save(); c.rotate(i * TAU / 4 + TAU / 8); slab(c, 0.86, -0.3, 0.8, 0.6, 0.14, '#eda93b', 0.06); c.restore(); }
    drum(c, 0, -0.06, 1.08, WHITE, 0.1); pit(c, 0, -0.06, 0.9, INK2); fillC(c, 0, -0.06, 0.34, '#8c2f4d');
    pips(c, 3, -0.22, 1.13, '#eda93b');
  },
  smelter1(c) {
    base(c, 2); drum(c, 0, -0.14, 0.74, '#d95f43', 0.16);
    c.save(); circ(c, 0, -0.14, 0.74); c.clip(); c.lineWidth = 0.035; c.strokeStyle = 'rgba(96,30,40,.28)'; for (const r of [0.38, 0.56]) { circ(c, 0, -0.3, r); c.stroke(); } c.restore();
    pit(c, 0, -0.42, 0.2, '#4a2c37', 0.03);
    c.beginPath(); c.roundRect(-0.42, 0.06, 0.84, 0.7, [0.4, 0.4, 0.1, 0.1]); c.fillStyle = '#a7402f'; c.fill();
    c.beginPath(); c.roundRect(-0.31, 0.17, 0.62, 0.56, [0.3, 0.3, 0.06, 0.06]); c.fillStyle = '#43242f'; c.fill();
    pips(c, 1, -0.8, 0.7, '#d95f43');
  },
  smelter2(c) {
    base(c, 2); slab(c, -0.82, -0.84, 1.64, 1.52, 0.3, '#d95f43', 0.1);
    drum(c, 0, -0.09, 0.6, WHITE, 0.08); pit(c, 0, -0.09, 0.48, '#43242f');
    for (const [x, y] of [[-0.6, -0.62], [0.6, -0.62], [-0.6, 0.42], [0.6, 0.42]]) { drum(c, x, y, 0.15, '#6d5b78', 0.05); fillC(c, x, y, 0.06, '#ffc27a'); }
    pips(c, 2, -0.14, 0.71, '#a7402f');
  },
  assembler1(c) { asm(c, 1); }, assembler2(c) { asm(c, 2); }, assembler3(c) { asm(c, 3); },
  chem1(c) {
    base(c, 3, WHITE, 0.34);
    line(c, -0.98, -0.95, -0.98, 0.9, 0.2, '#93879d'); line(c, -0.98, -0.95, -0.98, 0.9, 0.12, '#c9c1d0'); line(c, -0.98, -0.96, 0.1, -0.96, 0.2, '#93879d'); line(c, -0.98, -0.96, 0.1, -0.96, 0.12, '#c9c1d0');
    drum(c, -0.98, 0.84, 0.32, '#55b86c', 0.1); fillC(c, -0.98, 0.84, 0.13, '#dff5de');
    drum(c, 0.2, 0.0, 1.0, '#e6dfe2', 0.14); pit(c, 0.2, 0.0, 0.83, '#2f7d55', 0.06);
    c.save(); circ(c, 0.2, 0, 0.83); c.clip(); c.beginPath(); c.moveTo(-1, 0.1); c.bezierCurveTo(-0.4, -0.22, 0.5, 0.35, 1.3, -0.02); c.lineTo(1.3, 1.2); c.lineTo(-1, 1.2); c.closePath(); c.fillStyle = '#55b86c'; c.fill(); c.restore();
    pips(c, 1, 1.16, 1.12, '#3c9455');
  },
  chem2(c) {
    base(c, 3, '#5a4d68', 0.34);
    for (let i = 0; i < 6; i++) { c.save(); c.rotate(i * TAU / 6 + TAU / 12); slab(c, 0.8, -0.2, 0.62, 0.4, 0.12, '#55b86c', 0.05); c.restore(); }
    drum(c, 0, -0.04, 1.12, WHITE, 0.14); pit(c, 0, -0.04, 0.95, '#1f6a55', 0.06);
    c.save(); circ(c, 0, -0.04, 0.95); c.clip(); c.beginPath(); c.moveTo(-1, 0.02); c.bezierCurveTo(-0.5, -0.32, 0.4, 0.28, 1.1, -0.12); c.lineTo(1.1, 1.2); c.lineTo(-1, 1.2); c.closePath(); c.fillStyle = '#4fc98a'; c.fill(); c.restore();
    pips(c, 2, 0.95, 1.13, '#7fe0a0');
  },
  refinery(c) {
    base(c, 4, '#e6ddd8', 0.34);
    const pipe = (a, b, d, e) => { line(c, a, b, d, e, 0.24, '#8d8198'); line(c, a, b, d, e, 0.14, '#cbc3d2'); };
    pipe(-0.8, -0.7, 0.9, -0.95); pipe(-0.8, -0.7, -0.75, 1.05); pipe(-0.75, 1.05, 0.7, 1.0); pipe(1.0, -0.9, 1.05, 0.6);
    const col = (x, y, r, a) => { drum(c, x, y, r, a, 0.24); c.lineWidth = 0.09; c.strokeStyle = WHITE; circ(c, x, y, r * 0.74); c.stroke(); drum(c, x, y, r * 0.46, lite(a, 0.35), 0.04); };
    col(-0.82, -0.72, 0.82, '#9166cf'); col(1.02, -0.98, 0.56, '#9166cf'); col(-0.92, 1.05, 0.5, '#7a55b5');
    well(c, 0.1, 0.42, 1.5, 1.02, 0.18, '#544761'); 
    for (let i = 0; i < 4; i++) fillR(c, 0.22 + i * 0.33, 0.56, 0.2, 0.74, 0.08, i % 2 ? '#b79be6' : '#d6cade');
  },
  silo(c) {
    base(c, 5, '#d5cdc7', 0.42);
    c.save(); circ(c, 0, -0.05, 2.08); c.clip(); c.fillStyle = '#f2c53d'; c.fillRect(-3, -3, 6, 6); c.fillStyle = INK; for (let i = 0; i < 24; i += 2) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 3, i * TAU / 24, (i + 1) * TAU / 24); c.fill(); } c.restore();
    drum(c, 0, -0.05, 1.93, '#eee6df', 0.08); pit(c, 0, -0.03, 1.74, '#3d3346', 0.14);
    c.lineWidth = 0.05; c.strokeStyle = 'rgba(255,255,255,.07)'; for (const r of [1.4, 1.05, 0.7]) { circ(c, 0, 0, r); c.stroke(); }
    for (const x of [-1, 1]) { c.save(); c.scale(x, 1); fillR(c, 0.62, -0.62, 1.6, 0.3, 0.1, '#8a7d94'); fillR(c, 0.62, -0.62, 1.6, 0.18, 0.08, '#b9aebf'); fillR(c, 0.62, 0.5, 1.6, 0.3, 0.1, '#8a7d94'); fillR(c, 0.62, 0.5, 1.6, 0.18, 0.08, '#b9aebf'); c.restore(); }
    for (const [x, y] of [[-2.02, -2.06], [2.02, -2.06], [-2.02, 1.92], [2.02, 1.92]]) { drum(c, x, y, 0.2, '#d95f43', 0.06); fillC(c, x, y, 0.08, '#ffe3d2'); }
  },
  container(c) {
    base(c, 2, '#7f7aa3', 0.2); well(c, -0.76, -0.78, 1.52, 1.4, 0.12, '#6b6690', 0.03);
    for (let i = 0; i < 4; i++) { const x = -0.7 + i * 0.37; fillR(c, x, -0.73, 0.27, 1.32, 0.07, '#8f8ab4'); fillR(c, x + 0.03, -0.7, 0.07, 1.24, 0.03, '#b1accf'); }
    slab(c, -0.34, -0.3, 0.68, 0.48, 0.12, WHITE, 0.06); fillR(c, -0.16, -0.14, 0.32, 0.1, 0.05, INK);
  },
  unloader(c) { slab(c, -0.42, -0.42, 0.84, 0.84, 0.2, '#7f7aa3', 0.09); well(c, -0.25, -0.28, 0.5, 0.5, 0.12, INK, 0.03); },
  airfield(c) { pad(c, '#5aa9dc', '#f0b04a'); }, tanker_field(c) { pad(c, '#37b3c4', '#e6f6f7'); for (const y of [-0.9, 0.76]) { slab(c, -1.98, y - 0.2, 0.34, 0.4, 0.1, '#b7b0c4', 0.05); slab(c, 1.64, y - 0.2, 0.34, 0.4, 0.1, '#b7b0c4', 0.05); } },
  launcher(c) {
    base(c, 3, WHITE, 0.6); 
    for (let i = 0; i < 4; i++) { c.save(); c.rotate(i * TAU / 4 + TAU / 8); slab(c, 0.95, -0.24, 0.62, 0.48, 0.14, '#5b62c4', 0.05); c.restore(); }
    drum(c, 0, -0.06, 1.06, '#5b62c4', 0.16); drum(c, 0, -0.1, 0.82, '#8f95e6', 0.05); pit(c, 0, -0.08, 0.66, INK2, 0.12);
    c.lineWidth = 0.05; c.strokeStyle = '#ffb84d'; circ(c, 0, -0.08, 0.72); c.setLineDash([0.16, 0.12]); c.stroke(); c.setLineDash([]);
  },
  tank(c) {
    for (const [x, y] of [[-1.12, -1.12], [1.12, -1.12], [-1.12, 1.06], [1.12, 1.06]]) slab(c, x - 0.3, y - 0.3, 0.6, 0.62, 0.14, '#9d93aa', 0.08);
    drum(c, 0, -0.08, 1.36, '#e7dfe2', 0.18); c.lineWidth = 0.035; c.strokeStyle = 'rgba(74,55,90,.18)'; for (let i = 0; i < 8; i++) { const a = i * TAU / 8; c.beginPath(); c.moveTo(Math.cos(a) * 0.9, -0.08 + Math.sin(a) * 0.9); c.lineTo(Math.cos(a) * 1.3, -0.08 + Math.sin(a) * 1.3); c.stroke(); }
    pit(c, 0, -0.08, 0.84, '#4a3f55', 0.08);
  },
  pump(c) {
    base(c, 2, WHITE, 0.4); drum(c, 0, -0.08, 0.72, '#2f9fb0', 0.1); pit(c, 0, -0.07, 0.54, '#1d5f70', 0.05); bolts(c, 0.74, '#a99cab');
  },
  well(c) {
    base(c, 3, '#6a5975', 0.26); well(c, -1.28, 0.62, 2.56, 0.6, 0.14, '#443750', 0.03);
    drum(c, 1.02, 0.86, 0.2, '#b7b0c4', 0.05); fillC(c, 1.02, 0.86, 0.1, INK2);
    slab(c, -1.26, 0.36, 0.74, 0.7, 0.14, WHITE, 0.09);
    // A-frame
    c.lineCap = 'round'; for (const [w, k] of [[0.24, '#3c3047'], [0.14, '#cfc4d6']]) { line(c, 0, -0.35, -0.42, 0.95, w, k); line(c, 0, -0.35, 0.42, 0.95, w, k); line(c, -0.25, 0.42, 0.25, 0.42, w * 0.8, k); }
  },
  pylon(c) {
    slab(c, -0.24, -0.2, 0.48, 0.52, 0.13, '#8f8398', 0.09);
    for (const [w, k] of [[0.17, '#5b4d66'], [0.09, '#d6ccd9']]) { line(c, -0.32, -0.02, 0.32, -0.02, w, k); }
    for (const x of [-0.34, 0.34]) { fillC(c, x, 0.0, 0.1, '#8d5328'); fillC(c, x, -0.02, 0.085, '#f0935a'); }
    drum(c, 0, -0.03, 0.14, '#f3ece4', 0.04); fillC(c, 0, -0.03, 0.055, '#f2c53d');
  },
  battery_bank(c) { // four cells under a clamp, and a gauge down the middle that the renderer fills
    base(c, 2, '#5a4d68', 0.24);
    for (const x of [-0.55, 0.55]) for (const y of [-0.5, 0.36]) { slab(c, x - 0.29, y - 0.37, 0.58, 0.78, 0.16, '#3fae72', 0.1); fillR(c, x - 0.21, y - 0.29, 0.1, 0.5, 0.05, 'rgba(255,255,255,.38)'); drum(c, x, y - 0.06, 0.13, '#f0935a', 0.04); fillC(c, x, y - 0.07, 0.055, WHITE); }
    for (const y of [-0.5, 0.36]) { line(c, -0.42, y - 0.06, -0.2, y - 0.06, 0.07, '#f0935a'); line(c, 0.42, y - 0.06, 0.2, y - 0.06, 0.07, '#f0935a'); }
    slab(c, -0.25, -0.88, 0.5, 1.7, 0.16, WHITE, 0.1); well(c, -0.155, -0.78, 0.31, 1.4, 0.1, INK2, 0.03);
  },
  substation(c) {
    base(c, 2, '#f2c53d', 0.24); well(c, -0.78, -0.78, 1.56, 1.42, 0.16, '#5b4d66', 0.05);
    for (const [x, y] of [[-0.42, -0.45], [0.42, -0.45], [-0.42, 0.3], [0.42, 0.3]]) { drum(c, x, y, 0.27, '#f0935a', 0.09); c.lineWidth = 0.04; c.strokeStyle = '#b5622f'; circ(c, x, y, 0.18); c.stroke(); fillC(c, x, y, 0.09, WHITE); }
    drum(c, 0, -0.07, 0.17, WHITE, 0.05); fillC(c, 0, -0.07, 0.08, '#f2c53d');
  },
  burner(c) {
    base(c, 2); slab(c, -0.8, -0.82, 1.6, 0.86, 0.2, '#f2c53d', 0.1);
    pit(c, 0.38, -0.44, 0.31, INK, 0.04); drum(c, -0.4, -0.44, 0.25, '#6d5b78', 0.08); pit(c, -0.4, -0.44, 0.15, INK2, 0.03);
    fillR(c, -0.66, 0.14, 1.32, 0.52, 0.14, '#8a7d94'); well(c, -0.58, 0.21, 1.16, 0.37, 0.09, '#43242f', 0.03);
  },
  wind(c) {
    base(c, 2, WHITE, 0.6); well(c, -0.74, -0.76, 1.48, 1.4, 0.5, '#6f9fb4', 0.04);
    for (let i = 0; i < 4; i++) { c.save(); c.translate(0, -0.06); c.rotate(i * TAU / 4 + TAU / 8); slab(c, 0.62, -0.13, 0.3, 0.26, 0.08, '#d5e6ec', 0.05); c.restore(); }
    drum(c, 0, -0.06, 0.34, WHITE, 0.08);
  },
  greenhouse(c) {
    base(c, 4, '#e3e8df', 0.3); well(c, -1.72, -1.74, 3.44, 3.3, 0.2, '#5b4636', 0.05);
    for (let j = 0; j < 5; j++) { const y = -1.42 + j * 0.66; fillR(c, -1.6, y - 0.2, 3.2, 0.4, 0.12, '#6e5542'); for (let i = 0; i < 8; i++) { const x = -1.4 + i * 0.4, g = (i + j) % 3; fillC(c, x + 0.03, y + 0.04, 0.17, 'rgba(40,30,30,.25)'); fillC(c, x, y, 0.16, ['#5da544', '#79c45a', '#4f9a4e'][g]); fillC(c, x - 0.04, y - 0.05, 0.07, '#b5e38c'); } }
    c.fillStyle = 'rgba(200,240,255,.17)'; c.fillRect(-1.72, -1.74, 3.44, 3.3);
    for (const x of [-0.86, 0, 0.86]) line(c, x, -1.72, x, 1.54, 0.09, '#f3f6f1'); line(c, -1.72, -0.1, 1.72, -0.1, 0.12, '#f3f6f1');
    c.fillStyle = 'rgba(255,255,255,.2)'; for (const x of [-1.5, 0.2]) { poly(c, [[x + 0.5, -1.7], [x + 0.85, -1.7], [x + 0.25, 1.52], [x - 0.1, 1.52]]); c.fill(); }
  },
  habitat(c) {
    base(c, 5, '#d9cfc8', 0.6);
    const tube = (a, b, d, e) => { line(c, a, b, d, e, 0.62, '#8d8198'); line(c, a, b, d, e, 0.46, '#efe8e4'); };
    tube(0, 0, -1.45, -1.4); tube(0, 0, 1.45, -1.4); tube(0, 0, -1.45, 1.4); tube(0, 0, 1.45, 1.4);
    const dome = (x, y, q, col) => { drum(c, x, y, q, WHITE, 0.14); drum(c, x, y - 0.03, q * 0.8, col, 0.05); c.save(); circ(c, x, y - 0.03, q * 0.8); c.clip(); c.beginPath(); c.ellipse(x - q * 0.25, y - q * 0.45, q * 0.42, q * 0.22, -0.5, 0, TAU); c.fillStyle = 'rgba(255,255,255,.4)'; c.fill(); c.restore(); };
    dome(-1.4, -1.36, 0.8, '#f0a050'); dome(1.4, -1.36, 0.8, '#7cc4dc'); dome(-1.4, 1.36, 0.8, '#7cc4dc'); dome(1.4, 1.36, 0.8, '#f0a050');
    drum(c, 0, -0.05, 1.08, WHITE, 0.18); drum(c, 0, -0.08, 0.86, '#6fbf5a', 0.05); for (const [x, y] of [[-0.35, -0.3], [0.3, -0.42], [0.42, 0.2], [-0.2, 0.36], [0.02, -0.02]]) { fillC(c, x, y, 0.2, '#4f9a4e'); fillC(c, x - 0.05, y - 0.06, 0.1, '#9ad878'); }
  },
  nuclear(c) {
    base(c, 4, '#cfd2cf', 0.4);
    c.save(); circ(c, 0, -0.05, 1.68); c.clip(); c.fillStyle = '#f2c53d'; c.fillRect(-2, -2, 4, 4); c.fillStyle = INK; for (let i = 0; i < 20; i += 2) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 2.6, i * TAU / 20, (i + 1) * TAU / 20); c.fill(); } c.restore();
    drum(c, 0, -0.05, 1.52, WHITE, 0.16); pit(c, 0, -0.05, 1.28, '#2c4a35', 0.1); fillC(c, 0, -0.05, 1.02, '#3f7d3f');
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6; drum(c, Math.cos(a) * 0.66, Math.sin(a) * 0.66 - 0.05, 0.2, '#dfe6d8', 0.05); fillC(c, Math.cos(a) * 0.66, Math.sin(a) * 0.66 - 0.05, 0.09, '#a4e84f'); }
    drum(c, 0, -0.05, 0.26, '#dfe6d8', 0.05);
    for (const [x, y] of [[-1.55, -1.55], [1.55, -1.55], [-1.55, 1.45], [1.55, 1.45]]) { drum(c, x, y, 0.27, '#b9bdb9', 0.08); pit(c, x, y, 0.16, INK2, 0.03); }
  },
  smelter3(c) {
    base(c, 2, '#4d4260'); slab(c, -0.82, -0.84, 1.64, 1.52, 0.4, '#a86be0', 0.1);
    drum(c, 0, -0.09, 0.62, WHITE, 0.08); pit(c, 0, -0.09, 0.5, '#2f1c48');
    for (let i = 0; i < 4; i++) { c.save(); c.translate(0, -0.09); c.rotate(i * TAU / 4 + TAU / 8); slab(c, 0.5, -0.11, 0.34, 0.22, 0.06, '#f3e9ff', 0.04); c.restore(); }
    pips(c, 3, -0.27, 0.71, '#6b35a8');
  },
  refinery2(c) {
    base(c, 4, '#5a4d68', 0.34);
    const pipe = (a, b, d, e) => { line(c, a, b, d, e, 0.26, '#3f3549'); line(c, a, b, d, e, 0.15, '#cbc3d2'); };
    pipe(-0.95, -0.9, 0.95, -0.9); pipe(-0.95, -0.9, -0.95, 0.85); pipe(0.95, -0.9, 0.95, 0.85); pipe(-0.95, 0.85, 0.95, 0.85); pipe(-0.95, -0.9, 0.95, 0.85);
    for (const [x, y, q] of [[-0.95, -0.92, 0.72], [0.95, -0.92, 0.72], [-0.95, 0.85, 0.72]]) { drum(c, x, y, q, '#8a63dd', 0.26); c.lineWidth = 0.09; c.strokeStyle = WHITE; circ(c, x, y, q * 0.72); c.stroke(); drum(c, x, y, q * 0.42, '#d9c8ff', 0.05); }
    well(c, 0.3, 0.36, 1.36, 1.12, 0.18, '#241a33'); for (let i = 0; i < 4; i++) fillR(c, 0.42 + i * 0.3, 0.52, 0.18, 0.8, 0.08, i % 2 ? '#b79be6' : '#f0b04a');
  },
  solar(c) {
    slab(c, -1.42, -1.42, 2.84, 2.84, 0.2, '#d8cfd6', 0.12);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const x = -1.31 + i * 0.885, y = -1.31 + j * 0.86, p = () => rr(c, x, y, 0.85, 0.82, 0.08);
      p(); const g = c.createLinearGradient(x, y, x + 0.85, y + 0.82); g.addColorStop(0, '#4a86d6'); g.addColorStop(1, '#27498c'); c.fillStyle = g; c.fill();
      c.save(); p(); c.clip(); c.strokeStyle = 'rgba(190,220,255,.3)'; c.lineWidth = 0.022; for (const k of [0.28, 0.57]) { c.beginPath(); c.moveTo(x + k, y); c.lineTo(x + k, y + 1); c.moveTo(x, y + k); c.lineTo(x + 1, y + k); c.stroke(); }
      c.fillStyle = 'rgba(255,255,255,.13)'; poly(c, [[x + 0.1, y], [x + 0.42, y], [x + 0.02, y + 0.82], [x - 0.3, y + 0.82]]); c.fill(); c.restore();
    }
  },
  turbine(c) {
    base(c, 3, WHITE, 0.3); for (const y of [-1.02, 0.92]) for (const x of [-1.12, 0.78]) { fillR(c, x, y - 0.17, 0.34, 0.09, 0.04, '#8a7d94'); fillR(c, x, y - 0.02, 0.34, 0.09, 0.04, '#8a7d94'); }
    drum(c, 0, -0.06, 1.24, '#f2c53d', 0.14); drum(c, 0, -0.06, 1.08, WHITE, 0.03); pit(c, 0, -0.06, 0.98, '#4a3f55', 0.08);
  },
  reactor(c) {
    const s = 2.42; const oct = () => { ngon(c, 0, 0, s, 8, TAU / 16); };
    c.save(); c.translate(0, 0.08); oct(); softPoly(c, 0.3, '#a99aa3'); c.restore(); c.save(); c.translate(0, -0.05); oct(); softPoly(c, 0.3, '#f0e8e2'); c.restore();
    pit(c, 0, -0.04, 1.96, '#6b2f5f', 0.12); fillC(c, 0, -0.04, 1.28, '#8d3c78');
    for (let i = 0; i < 8; i++) { c.save(); c.translate(0, -0.04); c.rotate(i * TAU / 8); slab(c, 1.1, -0.2, 1.14, 0.4, 0.12, i % 2 ? '#d9cfd8' : WHITE, 0.06); c.restore(); }
    drum(c, 0, -0.06, 1.1, WHITE, 0.16); drum(c, 0, -0.08, 0.76, '#e667b0', 0.07); fillC(c, 0, -0.08, 0.46, '#fbd3ea'); drum(c, 0, -0.08, 0.26, WHITE, 0.05);
  },
  booster(c) {
    base(c, 3, '#5a4d68', 0.42);
    for (let i = 0; i < 4; i++) { c.save(); c.rotate(i * TAU / 4 + TAU / 8); slab(c, 0.98, -0.3, 0.72, 0.6, 0.18, '#b9d84a', 0.06); c.restore(); }
    drum(c, 0, -0.06, 1.12, WHITE, 0.12); pit(c, 0, -0.06, 0.95, INK2, 0.07);
    c.lineWidth = 0.045; c.strokeStyle = 'rgba(185,216,74,.35)'; circ(c, 0, -0.06, 0.88); c.stroke();
    fillC(c, 0, -0.06, 0.34, '#6f8430');
  },
  splitter(c) { junction(c); }, sorter(c) { junction(c); well(c, -0.24, -0.27, 0.48, 0.48, 0.1, INK, 0.02); }, overflow(c) { junction(c); },
};
function junction(c) { slab(c, -0.42, -0.43, 0.84, 0.84, 0.18, '#d5cadb', 0.09); }
function asm(c, tier) {
  const A = '#4d8fe0';
  if (tier < 3) { base(c, 3, WHITE, 0.32); slab(c, -1.28, -1.3, 2.56, 2.42, 0.26, tier === 1 ? A : '#3f7bcb', 0.08); }
  else { base(c, 3, '#4b5f9e', 0.42); for (let i = 0; i < 4; i++) { c.save(); c.rotate(i * TAU / 4 + TAU / 8); slab(c, 1.18, -0.36, 0.5, 0.72, 0.14, '#f0b04a', 0.05); c.restore(); } slab(c, -1.2, -1.24, 2.4, 2.32, 0.5, A, 0.08); }
  if (tier === 1) well(c, -0.98, -1.02, 1.96, 1.82, 0.36, '#41506f', 0.07);
  else if (tier === 2) { well(c, -1.06, -1.08, 2.12, 1.94, 0.2, '#3a4a6b', 0.07); for (const x of [-1.2, 1.2]) fillC(c, x, -1.2, 0.06, '#ffe3b8'); }
  else { pit(c, 0, -0.08, 1.02, '#33405f', 0.08); c.lineWidth = 0.05; c.strokeStyle = '#9cc4f5'; circ(c, 0, -0.08, 1.08); c.stroke(); }
  pips(c, tier, -0.05 - (tier - 1) * 0.085, 1.16, tier === 3 ? '#ffd58a' : '#2f66b4');
}

// Tunnel mouths need four drawings because the hood is shaded. `rot` is the travel direction, the hood covers the front half.
export function drawHood(c, rot, col, pipe) {
  const L = pipe ? 0.5 : 0.56, x0 = 0.5 - L, W = pipe ? 0.72 : 0.94;
  const R = [[x0, -W / 2, L - 0.03, W], [-W / 2, x0, W, L - 0.03], [-0.47, -W / 2, L - 0.03, W], [-W / 2, -0.47, W, L - 0.03]][rot];
  const m = [[x0 - 0.02, -0.34, 0.13, 0.66], [-0.34, x0 - 0.02, 0.68, 0.12], [-x0 - 0.11, -0.34, 0.13, 0.66], [-0.34, -x0 - 0.13, 0.68, 0.13]][rot];
  // shadow inside the mouth
  if (!pipe) { c.save(); const [dx, dy] = [[-1, 0], [0, -1], [1, 0], [0, 1]][rot]; const g = c.createLinearGradient(m[0] + m[2] / 2, m[1] + m[3] / 2, m[0] + m[2] / 2 + dx * 0.2, m[1] + m[3] / 2 + dy * 0.2); g.addColorStop(0, 'rgba(24,14,32,.75)'); g.addColorStop(1, 'rgba(24,14,32,0)'); c.fillStyle = g; c.fillRect(rot & 1 ? -0.4 : m[0] - 0.2, rot & 1 ? m[1] - 0.2 : -0.4, rot & 1 ? 0.8 : m[2] + 0.4, rot & 1 ? m[3] + 0.4 : 0.8); c.restore(); }
  slab(c, R[0], R[1], R[2], R[3], 0.15, col, 0.09);
}

// Pipe tile for a 16-way mask (bit r set = arm towards direction r). part: 'body' or 'fluid' (white, tinted later).
export function drawPipe(c, mask, part) {
  const arms = () => {
    c.beginPath(); let n = 0;
    const D = [[0.52, 0], [0, 0.52], [-0.52, 0], [0, -0.52]], on = [0, 1, 2, 3].filter((r) => mask & (1 << r));
    if (on.length === 2 && on[1] - on[0] !== 2) { c.moveTo(...D[on[0]]); const k = 0.1; c.lineTo(D[on[0]][0] * k * 5, D[on[0]][1] * k * 5); c.quadraticCurveTo(0, 0, D[on[1]][0] * k * 5, D[on[1]][1] * k * 5); c.lineTo(...D[on[1]]); return on.length; }
    for (const r of on) { c.moveTo(0, 0); c.lineTo(...D[r]); n++; }
    if (!n) { c.moveTo(-0.001, 0); c.lineTo(0.001, 0); }
    return n;
  };
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.save(); c.beginPath(); c.rect(-0.5, -0.5, 1, 1); c.clip();
  if (part === 'fluid') { arms(); c.lineWidth = 0.15; c.strokeStyle = '#fff'; c.stroke(); c.restore(); return; }
  const st = (w, col, ox = 0, oy = 0) => { c.save(); c.translate(ox, oy); arms(); c.lineWidth = w; c.strokeStyle = col; c.stroke(); c.restore(); };
  st(0.52, '#6b5e78'); st(0.42, '#b9b0c4', -0.005, -0.012); st(0.3, '#d9d2de', -0.03, -0.035); st(0.33, '#b9b0c4', 0.02, 0.025);
  const bits = [0, 1, 2, 3].filter((r) => mask & (1 << r)).length, straight = mask === 5 || mask === 10;
  if (!straight && bits !== 2) { fillC(c, 0, 0.02, 0.33, '#6b5e78'); fillC(c, 0, -0.01, 0.29, '#cdc5d5'); }
  st(0.21, '#4a3d57');
  // couplings at the tile edges
  for (const r of [0, 1, 2, 3]) if (mask & (1 << r)) { const h = r & 1; const e = r === 0 ? 0.44 : r === 2 ? -0.5 : 0, f = r === 1 ? 0.44 : r === 3 ? -0.5 : 0; fillR(c, h ? -0.29 : e, h ? f : -0.29, h ? 0.58 : 0.06, h ? 0.06 : 0.58, 0.02, '#8d8199'); }
  c.restore();
}

// Bodies exist for every building that is not drawn some other way (belts, tunnels and pipes are). An unknown key gets a plain
// machine in its family's colour, so new content is playable before it has art.
const NO_BODY = new Set(['belt', 'bridge', 'pipebridge']);
export const hasBody = (b) => !!BODY[b.key] || !(NO_BODY.has(b.kind) || b.key === 'pipe');
export function drawBody(c, b) {
  if (BODY[b.key]) return BODY[b.key](c);
  const s = b.size, a = accentOf(b);
  if (s === 1) { slab(c, -0.42, -0.42, 0.84, 0.84, 0.2, a, 0.09); well(c, -0.22, -0.26, 0.44, 0.44, 0.12, INK, 0.03); return; }
  base(c, s, WHITE, 0.3); slab(c, -s / 2 + 0.24, -s / 2 + 0.22, s - 0.48, s - 0.54, 0.26, a, 0.09); drum(c, 0, -0.08, s * 0.27, WHITE, 0.09); pit(c, 0, -0.08, s * 0.2, dark(a, 0.55), 0.05); fillC(c, 0, -0.08, s * 0.09, lite(a, 0.45));
}

// The same buildings seen from high up: one strong colour and one plain sign each, readable at a dozen pixels.
const MAP = {
  drill(c, s, a) { pit(c, 0, 0, s * 0.3, dark(a, 0.62), 0.05); fillC(c, 0, 0, s * 0.13, '#fff2d8'); },
  smelt(c, s) { fillC(c, 0, 0, s * 0.31, '#7c2a2c'); fillC(c, 0, 0, s * 0.23, '#ff9a4a'); fillC(c, 0, 0, s * 0.12, '#ffe39a'); },
  assemble(c, s, a) { gearPath(c, 0, 0, s * 0.34, 8, s * 0.075); softPoly(c, 0.06, '#eef3fb'); fillC(c, 0, 0, s * 0.13, dark(a, 0.5)); },
  chem(c, s) { pit(c, 0, 0, s * 0.33, '#22624a', 0.06); c.save(); circ(c, 0, 0, s * 0.33); c.clip(); c.fillStyle = '#8fe6a0'; c.fillRect(-s, s * 0.02, s * 2, s); c.restore(); },
  refine(c, s) { fillC(c, -s * 0.18, -s * 0.16, s * 0.2, '#f0e6fb'); fillC(c, s * 0.22, -s * 0.22, s * 0.12, '#f0e6fb'); fillC(c, -s * 0.2, s * 0.25, s * 0.11, '#f0e6fb'); fillR(c, s * 0.04, s * 0.08, s * 0.32, s * 0.24, 0.1, '#4b3a66'); },
  launch(c, s) { fillC(c, 0, 0, s * 0.42, '#f2c53d'); fillC(c, 0, 0, s * 0.35, '#3d3346'); poly(c, [[0, -1.3], [0.42, -0.4], [0.42, 0.7], [0.8, 1.2], [-0.8, 1.2], [-0.42, 0.7], [-0.42, -0.4]]); softPoly(c, 0.1, '#ffffff'); poly(c, [[0, -1.3], [0.36, -0.55], [-0.36, -0.55]]); softPoly(c, 0.1, '#d95f43'); },
  container(c, s) { for (const y of [-0.27, 0, 0.27]) fillR(c, -s * 0.32, y * s - s * 0.07, s * 0.64, s * 0.14, 0.05, '#c9c4e2'); },
  unloader(c) { chevron(c, 0, 0, 0, 0.17, '#ffe3b8', 0.15); },
  airfield(c, s) { fillC(c, 0, 0, s * 0.36, WHITE); fillC(c, 0, 0, s * 0.29, '#4a3f55'); fillR(c, -s * 0.2, -s * 0.045, s * 0.4, s * 0.09, 0.1, WHITE); fillR(c, -s * 0.045, -s * 0.24, s * 0.09, s * 0.48, 0.1, WHITE); },
  tanker_field(c, s) { fillC(c, 0, 0, s * 0.36, WHITE); fillC(c, 0, 0, s * 0.29, '#4a3f55'); c.beginPath(); c.moveTo(0, -s * 0.22); c.bezierCurveTo(s * 0.06, -s * 0.1, s * 0.15, 0, s * 0.15, s * 0.07); c.arc(0, s * 0.07, s * 0.15, 0, Math.PI); c.bezierCurveTo(-s * 0.15, 0, -s * 0.06, -s * 0.1, 0, -s * 0.22); c.fillStyle = '#5fd0de'; c.fill(); },
  launcher(c, s) { fillC(c, 0, 0, s * 0.34, '#e4e6fb'); fillC(c, 0, 0, s * 0.24, INK2); fillC(c, 0, 0, s * 0.11, '#ffb84d'); },
  pump(c, s, a) { fillC(c, 0, 0, s * 0.32, '#e9f6f6'); fillC(c, 0, 0, s * 0.2, dark(a, 0.2)); },
  well(c, s) { line(c, -s * 0.28, s * 0.12, s * 0.28, -s * 0.16, s * 0.15, '#f0b04a'); fillC(c, 0, -0.02 * s, s * 0.09, WHITE); },
  tank(c, s) { fillC(c, 0, 0, s * 0.42, '#efe8ec'); fillC(c, 0, 0, s * 0.27, '#6c5f7c'); },
  burner(c, s) { fillR(c, -s * 0.3, -s * 0.28, s * 0.6, s * 0.2, 0.08, '#6d4f2c'); fillR(c, -s * 0.3, s * 0.08, s * 0.6, s * 0.2, 0.08, '#ff8a3d'); },
  wind(c, s) { for (let i = 0; i < 3; i++) { c.save(); c.rotate(i * TAU / 3 - 0.5); fillR(c, 0, -s * 0.055, s * 0.42, s * 0.11, 0.05, '#ffffff'); c.restore(); } fillC(c, 0, 0, s * 0.1, '#3f6373'); },
  grow(c, s) { for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) fillC(c, x * s * 0.24, y * s * 0.24, s * 0.1, (x + y) % 2 ? '#d6f5a8' : '#2f7a35'); },
  settle(c, s) { poly(c, [[0, -s * 0.34], [s * 0.34, -s * 0.02], [s * 0.24, -s * 0.02], [s * 0.24, s * 0.3], [-s * 0.24, s * 0.3], [-s * 0.24, -s * 0.02], [-s * 0.34, -s * 0.02]]); softPoly(c, 0.08, '#fff6ea'); fillR(c, -s * 0.07, s * 0.08, s * 0.14, s * 0.22, 0.04, '#a85a1e'); },
  nuclear(c, s) { fillC(c, 0, 0, s * 0.4, '#f2c53d'); c.fillStyle = '#33283d'; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, s * 0.33, i * TAU / 3 - 0.52, i * TAU / 3 + 0.52); c.closePath(); c.fill(); } fillC(c, 0, 0, s * 0.11, '#f2c53d'); fillC(c, 0, 0, s * 0.065, '#33283d'); },
  solar(c, s) { c.fillStyle = '#bcd9ff'; for (const k of [-1, 1]) { c.fillRect(-s * 0.4, k * s * 0.14 - 0.05, s * 0.8, 0.1); c.fillRect(k * s * 0.14 - 0.05, -s * 0.4, 0.1, s * 0.8); } },
  turbine(c, s) { fillC(c, 0, 0, s * 0.36, WHITE); fillC(c, 0, 0, s * 0.27, '#5b4d66'); for (let i = 0; i < 3; i++) { c.save(); c.rotate(i * TAU / 6 + 0.3); fillR(c, -s * 0.24, -s * 0.05, s * 0.48, s * 0.1, 0.05, '#ffe9a6'); c.restore(); } },
  reactor(c, s) { fillC(c, 0, 0, s * 0.36, '#6b2f5f'); fillC(c, 0, 0, s * 0.25, '#ffffff'); fillC(c, 0, 0, s * 0.15, '#ff8fd0'); },
  substation(c, s) { for (const x of [-1, 1]) for (const y of [-1, 1]) fillC(c, x * s * 0.18, y * s * 0.18, s * 0.12, '#8d4d28'); },
  battery_bank(c, s) { fillR(c, -s * 0.17, -s * 0.27, s * 0.34, s * 0.56, 0.12, '#f0fbf2'); fillR(c, -s * 0.08, -s * 0.35, s * 0.16, s * 0.1, 0.04, '#f0fbf2'); poly(c, [[0.1, -0.36], [-0.2, 0.08], [-0.02, 0.08], [-0.08, 0.42], [0.2, -0.04], [0.03, -0.04]]); c.fillStyle = '#1f7d4e'; c.fill(); },
  booster(c, s) { fillC(c, 0, 0, s * 0.34, '#3a3042'); for (const y of [0.16, -0.1]) chevron(c, 0, y * s * 0.9, -TAU / 4, s * 0.12, '#e4f59a', s * 0.075); },
  core(c) { fillC(c, 0, 0, 1.6, '#f6fffd'); fillC(c, 0, 0, 1.25, '#2aa79d'); ngon(c, 0, 0, 0.66, 6, TAU / 12); softPoly(c, 0.2, '#ffffff'); },
};
export function drawMap(c, b) {
  const s = b.size, a = accentOf(b);
  if (b.kind === 'pylon' && s === 1) { fillC(c, 0, 0, 0.36, '#6b4326'); fillC(c, 0, 0, 0.27, '#ffc27a'); return; }
  const r = b.key === 'core' || b.key === 'reactor' ? s * 0.26 : b.key === 'tank' || b.kind === 'pump' || b.kind === 'launcher' ? s * 0.24 : Math.min(0.42, s * 0.16), i = 0.07;
  fillR(c, -s / 2 + i, -s / 2 + i, s - i * 2, s - i * 2, r, dark(a, 0.5)); fillR(c, -s / 2 + i + 0.05, -s / 2 + i + 0.03, s - i * 2 - 0.1, s - i * 2 - 0.24, r, lite(a, 0.3)); fillR(c, -s / 2 + i + 0.13, -s / 2 + i + 0.14, s - i * 2 - 0.24, s - i * 2 - 0.38, r * 0.85, a);
  c.save(); c.translate(0, -0.05); (MAP[b.key] || MAP[b.cat] || MAP[b.kind] || ((q, z) => fillC(q, 0, 0, z * 0.24, WHITE)))(c, s, a); c.restore();
}

// Flat belt tile for icons (the game itself draws belts in a shader).
function beltTile(c, tier) {
  fillR(c, -0.5, -0.46, 1, 0.92, 0.1, INK); c.fillStyle = BELT_TINT[tier]; for (const y of [-0.46, 0.38]) { rr(c, -0.5, y, 1, 0.08, 0.04); c.fill(); }
  const col = tier ? BELT_TINT[tier] : '#a596b0'; for (const x of [-0.24, 0.2]) chevron(c, x, 0, 0, 0.2, col, 0.09);
}

export function hasPort(b) {
  return b.kind === 'drill' || (b.kind === 'machine' && b.key !== 'silo') || b.kind === 'container' || b.kind === 'unloader' || b.kind === 'launcher' || b.kind === 'pump';
}

// Whole building with its parts at rest, for icons and stills.
// A landing pad for aircraft.
function pad(c, tint, mark) {
  base(c, 4, '#5d5168', 0.5); well(c, -1.72, -1.74, 3.44, 3.34, 0.5, '#4a3f55', 0.05);
  c.lineWidth = 0.13; c.strokeStyle = '#f3ece4'; circ(c, 0, -0.07, 1.36); c.stroke();
  c.lineWidth = 0.09; c.setLineDash([0.34, 0.26]); c.strokeStyle = tint; circ(c, 0, -0.07, 1.08); c.stroke(); c.setLineDash([]);
  for (const a of [0, 1, 2, 3]) { c.save(); c.translate(0, -0.07); c.rotate(a * TAU / 4 + TAU / 8); chevron(c, 0.62, 0, Math.PI, 0.2, mark, 0.12); c.restore(); }
  for (const x of [-1.52, 1.52]) for (const y of [-1.56, 1.42]) drum(c, x, y, 0.17, tint, 0.05);
}
export function drawBuilding(c, b, port = true) {
  const part = (n, x = 0, y = 0, a = 0) => { c.save(); c.translate(x, y); c.rotate(a); PARTS[n][2](c); c.restore(); };
  const tier = Math.min(2, Math.max(0, +b.key.slice(-1) - 1 || 0));
  if (b.kind === 'belt') return beltTile(c, tier);
  if (b.kind === 'bridge') { beltTile(c, tier); drawHood(c, 0, BELT_TINT[tier]); return part('arrowT', 0.22, -0.04); }
  if (b.key === 'pipe') { drawPipe(c, 5, 'body'); c.save(); c.globalCompositeOperation = 'source-atop'; line(c, -0.6, 0, 0.6, 0, 0.13, '#2f9fb0'); c.restore(); return; }
  if (b.key === 'pipe_bridge') { drawPipe(c, 4, 'body'); drawHood(c, 0, '#b7b0c4', true); return; }
  drawBody(c, b);
  switch (b.key) {
    case 'drill1': part('bit1', 0, -0.06, 0.3); break; case 'drill2': part('bit2', 0, -0.06, 0.3); break; case 'drill3': part('laser', 0, -0.06, 0.5); fillC(c, 0, -0.06, 0.16, '#ff9db0'); break;
    case 'smelter1': fire(c, 0, 0.5, 0.25, 0.22); break;
    case 'smelter2': fillC(c, 0, -0.07, 0.42, '#ff8a3d'); fillC(c, -0.03, -0.1, 0.24, '#ffd87a'); break;
    case 'assembler1': part('gearA', 0, -0.1, 0.1); part('arm', -0.6, 0.5, -0.5); break;
    case 'assembler2': part('gearA', -0.32, -0.2, 0.1); part('gearB', 0.55, 0.3, 0.2); break;
    case 'assembler3': part('gearC', 0, -0.08, 0.1); break;
    case 'chem1': fillC(c, 0.0, 0.32, 0.1, '#c9f2c6'); fillC(c, 0.45, 0.2, 0.07, '#c9f2c6'); fillC(c, 0.3, 0.5, 0.06, '#c9f2c6'); break;
    case 'chem2': fillC(c, -0.3, 0.32, 0.12, '#c9f8dc'); fillC(c, 0.32, 0.18, 0.09, '#c9f8dc'); fillC(c, 0.1, 0.52, 0.07, '#c9f8dc'); break;
    case 'silo': part('rocket', 0, -0.1); break;
    case 'launcher': part('capsule', 0, -0.08); break;
    case 'airfield': part('plane', 0, -0.1, -TAU / 8); break;
    case 'tanker_field': part('tanker', 0, -0.1, -TAU / 8); break;
    case 'pump': part('impeller', 0, -0.07); break;
    case 'well': part('crank', -0.72, 0.62, 0.7); part('beam', 0, -0.38, -0.12); break;
    case 'burner': part('fan', 0.38, -0.44, 0.3); fire(c, -0.3, 0.42, 0.13, 0.15); fire(c, 0.02, 0.4, 0.15, 0.17); fire(c, 0.32, 0.42, 0.13, 0.15); break;
    case 'wind': part('blades', 0, -0.06, 0.4); break;
    case 'smelter3': fillC(c, 0, -0.09, 0.4, '#c77dff'); fillC(c, 0, -0.09, 0.22, '#ffe9ff'); break;
    case 'nuclear': fillC(c, 0, -0.05, 0.13, '#d8ff8a'); break;
    case 'turbine': part('rotor', 0, -0.06, 0.2); break;
    case 'reactor': part('plasma', 0, -0.04); drum(c, 0, -0.06, 1.1, WHITE, 0.02); drum(c, 0, -0.08, 0.76, '#e667b0', 0.07); fillC(c, 0, -0.08, 0.46, '#fbd3ea'); break;
    case 'tank': fillC(c, 0, -0.04, 0.66, '#2f9fb0'); break;
    case 'battery_bank': for (let i = 0; i < 4; i++) fillR(c, -0.105, 0.36 - i * 0.265, 0.21, 0.2, 0.05, '#7fe39a'); break;
    case 'booster': part('boostFin', 0, -0.06, 0.2); fillC(c, 0, -0.06, 0.24, '#eefba8'); break;
    case 'splitter': part('arrowF', 0, -0.05); break; case 'overflow': part('arrowO', 0, -0.05); break;
    case 'sorter': c.save(); c.translate(0, -0.03); c.scale(0.38, 0.38); drawItem(c, ITEMS[14]); c.restore(); break;
    case 'unloader': chevron(c, 0, -0.03, 0, 0.1, '#ffe3b8'); break;
  }
  if (port && hasPort(b) && b.size > 1) { const k = (b.size - 1) >> 1; part('port', b.size / 2 - 0.17, k + 0.5 - b.size / 2); }
}
function fire(c, x, y, w, h) { c.beginPath(); c.ellipse(x, y, w, h, 0, 0, TAU); c.fillStyle = '#ff8a3d'; c.fill(); c.beginPath(); c.ellipse(x, y + h * 0.25, w * 0.6, h * 0.6, 0, 0, TAU); c.fillStyle = '#ffd87a'; c.fill(); }

// ---------------------------------------------------------------- items
// A dark rim on light items and a light rim on dark ones keeps both readable on the dark belt.
export function drawItem(c, d) {
  const L = lum(d.color), col = L < 0.25 ? lite(d.color, 0.1) : d.color, // the darkest items would vanish on a belt
     rim = d.key === 'steel' ? '#c6d0de' : L < 0.36 ? lite(col, 0.45) : dark(col, 0.52), hi = lite(col, L < 0.36 ? 0.42 : 0.5), lo = dark(col, 0.22), w = 0.075;
  const outlined = (path, fill = col) => { c.lineJoin = 'round'; path(); c.lineWidth = w * 2; c.strokeStyle = rim; c.stroke(); path(); c.fillStyle = fill; c.fill(); };
  c.save(); c.lineCap = c.lineJoin = 'round';
  switch (d.shape) {
    case 'ore': {
      const p = () => { c.beginPath(); c.moveTo(-0.36, 0.04); c.quadraticCurveTo(-0.38, -0.22, -0.14, -0.33); c.quadraticCurveTo(0.12, -0.42, 0.28, -0.2); c.quadraticCurveTo(0.44, 0.04, 0.3, 0.24); c.quadraticCurveTo(0.12, 0.42, -0.14, 0.34); c.quadraticCurveTo(-0.34, 0.28, -0.36, 0.04); c.closePath(); };
      outlined(p); c.save(); p(); c.clip(); c.fillStyle = lo; poly(c, [[-0.5, 0.26], [-0.05, 0.12], [0.16, -0.12], [0.5, -0.26], [0.5, 0.5], [-0.5, 0.5]]); c.fill(); c.fillStyle = hi; poly(c, [[-0.24, -0.06], [-0.1, -0.24], [0.1, -0.22], [0.0, -0.04], [-0.14, 0.04]]); softPoly(c, 0.05, hi); c.restore(); break;
    }
    case 'crystal': {
      const s1 = () => poly(c, [[-0.06, -0.4], [0.14, -0.2], [0.12, 0.34], [-0.18, 0.34], [-0.22, -0.18]]), s2 = () => poly(c, [[0.22, -0.12], [0.36, 0.04], [0.3, 0.34], [0.06, 0.34], [0.08, 0.02]]), s3 = () => poly(c, [[-0.28, 0.0], [-0.14, 0.14], [-0.14, 0.34], [-0.34, 0.34], [-0.4, 0.14]]);
      for (const s of [s2, s3, s1]) outlined(s); c.fillStyle = lo; s2(); c.fill(); s3(); c.fill();
      c.fillStyle = hi; poly(c, [[-0.06, -0.38], [-0.03, 0.34], [-0.17, 0.33], [-0.2, -0.17]]); c.fill(); break;
    }
    case 'plate': {
      const p = () => rr(c, -0.35, -0.27, 0.7, 0.56, 0.1); outlined(p, lo); fillR(c, -0.35, -0.27, 0.7, 0.46, 0.1, col);
      c.save(); rr(c, -0.35, -0.27, 0.7, 0.46, 0.1); c.clip(); c.fillStyle = hi; poly(c, [[-0.2, -0.3], [0.06, -0.3], [-0.16, 0.25], [-0.42, 0.25]]); c.fill(); c.restore(); break;
    }
    case 'brick': {
      outlined(() => rr(c, -0.36, -0.28, 0.72, 0.58, 0.07), lo); const b = (x, y, W) => fillR(c, x, y, W, 0.245, 0.05, mix(col, '#ffb199', 0.18));
      b(-0.36, -0.28, 0.42); b(0.1, -0.28, 0.26); b(-0.36, 0.0, 0.24); b(-0.08, 0.0, 0.44); break;
    }
    case 'beam': {
      const p = () => { c.beginPath(); c.moveTo(-0.38, 0.12); c.lineTo(0.12, -0.32); c.lineTo(0.38, -0.12); c.lineTo(-0.12, 0.32); c.closePath(); };
      outlined(p, lo); c.fillStyle = col; poly(c, [[-0.38, 0.12], [0.12, -0.32], [0.24, -0.22], [-0.26, 0.21]]); c.fill(); line(c, -0.3, 0.12, 0.12, -0.25, 0.05, hi); line(c, -0.13, 0.24, 0.3, -0.13, 0.05, L > 0.9 ? '#c9bccb' : dark(col, 0.4)); break;
    }
    case 'gear': {
      outlined(() => gearPath(c, 0, 0, 0.38, 8, 0.1)); circ(c, 0, 0, 0.22); c.lineWidth = 0.06; c.strokeStyle = hi; c.stroke(); fillC(c, 0, 0, 0.12, dark(col, 0.65)); break;
    }
    case 'coil': {
      outlined(() => rr(c, -0.36, -0.28, 0.72, 0.56, 0.16), dark(col, 0.3)); for (let i = 0; i < 4; i++) line(c, -0.24 + i * 0.16, -0.2, -0.24 + i * 0.16, 0.2, 0.11, i % 2 ? col : hi); break;
    }
    case 'chip': {
      c.strokeStyle = rim; for (const k of [-0.18, 0, 0.18]) { line(c, k, -0.38, k, 0.38, 0.08, rim); line(c, -0.38, k, 0.38, k, 0.08, rim); }
      outlined(() => rr(c, -0.28, -0.28, 0.56, 0.56, 0.08)); fillR(c, -0.28, -0.28, 0.56, 0.1, 0.05, hi); fillR(c, -0.14, -0.12, 0.28, 0.28, 0.06, dark(col, 0.45)); fillC(c, -0.05, -0.03, 0.045, hi); break;
    }
    case 'block': {
      outlined(() => rr(c, -0.32, -0.34, 0.64, 0.68, 0.1), lo); fillR(c, -0.32, -0.34, 0.64, 0.42, 0.1, hi === col ? col : mix(col, hi, 0.45)); fillC(c, -0.14, -0.18, 0.045, lo); fillC(c, 0.12, -0.08, 0.045, lo); fillC(c, 0.14, -0.23, 0.035, lo); break;
    }
    case 'motor': {
      outlined(() => rr(c, 0.2, -0.09, 0.2, 0.18, 0.04), '#d8d2de'); outlined(() => rr(c, -0.38, -0.27, 0.62, 0.54, 0.13)); for (let i = 0; i < 3; i++) line(c, -0.24 + i * 0.15, -0.15, -0.24 + i * 0.15, 0.15, 0.06, lo); line(c, -0.24, -0.2, 0.1, -0.2, 0.05, hi); break;
    }
    case 'canister': {
      outlined(() => rr(c, -0.1, -0.4, 0.2, 0.14, 0.04), '#e9e2ea'); outlined(() => rr(c, -0.24, -0.31, 0.48, 0.68, 0.13)); fillR(c, -0.24, -0.02, 0.48, 0.2, 0.0, '#f6efe9'); fillR(c, -0.17, -0.25, 0.09, 0.56, 0.045, 'rgba(255,255,255,.45)');
      c.fillStyle = dark(col, 0.45); if (d.key === 'battery') poly(c, [[0.05, -0.02], [-0.08, 0.1], [0.0, 0.1], [-0.05, 0.18], [0.09, 0.06], [0.01, 0.06]]); else { c.beginPath(); c.moveTo(0, -0.01); c.quadraticCurveTo(0.13, 0.12, 0, 0.17); c.quadraticCurveTo(-0.13, 0.12, 0, -0.01); } c.fill(); break;
    }
    case 'weave': {
      outlined(() => rr(c, -0.34, -0.34, 0.68, 0.68, 0.12)); c.save(); rr(c, -0.34, -0.34, 0.68, 0.68, 0.12); c.clip();
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) fillR(c, -0.33 + i * 0.17, -0.33 + j * 0.17, 0.15, 0.15, 0.04, (i + j) % 2 ? '#8d86a0' : '#5f5870'); c.restore(); break;
    }
    case 'panel': {
      const p = () => { c.beginPath(); c.moveTo(-0.38, -0.2); c.quadraticCurveTo(0, -0.44, 0.38, -0.2); c.lineTo(0.3, 0.32); c.quadraticCurveTo(0, 0.14, -0.3, 0.32); c.closePath(); };
      outlined(p); c.save(); p(); c.clip(); c.fillStyle = lo; c.fillRect(0.04, -0.5, 0.5, 1); c.restore(); line(c, -0.27, -0.16, -0.21, 0.18, 0.06, '#ffffff'); for (const [x, y] of [[-0.05, -0.2], [0.22, -0.14], [0.18, 0.12]]) fillC(c, x, y, 0.035, '#6d5f90'); break;
    }
    case 'rocket': {
      c.save(); c.rotate(0.5); outlined(() => poly(c, [[-0.16, 0.08], [-0.33, 0.3], [-0.12, 0.27]]), '#e0563f'); outlined(() => poly(c, [[0.16, 0.08], [0.33, 0.3], [0.12, 0.27]]), '#e0563f');
      const p = () => { c.beginPath(); c.moveTo(0, -0.42); c.quadraticCurveTo(0.2, -0.2, 0.18, 0.08); c.lineTo(0.13, 0.32); c.lineTo(-0.13, 0.32); c.lineTo(-0.18, 0.08); c.quadraticCurveTo(-0.2, -0.2, 0, -0.42); c.closePath(); };
      outlined(p); c.save(); p(); c.clip(); c.fillStyle = '#e0563f'; c.fillRect(-0.5, -0.5, 1, 0.26); c.fillStyle = 'rgba(90,60,110,.2)'; c.fillRect(0.04, -0.5, 0.4, 1); c.restore(); fillC(c, 0, -0.06, 0.075, '#4b3b5c'); fillC(c, 0, -0.06, 0.05, '#7fdcea'); c.restore(); break;
    }
    case 'vial': {
      const p = () => { c.beginPath(); c.moveTo(-0.1, -0.3); c.lineTo(-0.1, -0.1); c.lineTo(-0.3, 0.24); c.quadraticCurveTo(-0.34, 0.38, -0.2, 0.38); c.lineTo(0.2, 0.38); c.quadraticCurveTo(0.34, 0.38, 0.3, 0.24); c.lineTo(0.1, -0.1); c.lineTo(0.1, -0.3); c.closePath(); };
      outlined(p, '#f5eff2'); c.save(); p(); c.clip(); c.fillStyle = col; c.fillRect(-0.5, 0.0, 1, 0.6); c.fillStyle = 'rgba(255,255,255,.45)'; poly(c, [[-0.08, 0.0], [0.0, 0.0], [-0.14, 0.3], [-0.24, 0.3]]); c.fill(); c.restore(); fillC(c, 0.1, 0.2, 0.05, lite(col, 0.6)); outlined(() => rr(c, -0.14, -0.4, 0.28, 0.1, 0.04), lo); break;
    }
  }
  if (d.shape === 'leaf') {
    const leaf = (x, y, a, k) => { c.save(); c.translate(x, y); c.rotate(a); outlined(() => { c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-0.26 * k, -0.12 * k, -0.2 * k, -0.42 * k, 0, -0.56 * k); c.bezierCurveTo(0.2 * k, -0.42 * k, 0.26 * k, -0.12 * k, 0, 0); c.closePath(); }); line(c, 0, -0.08 * k, 0, -0.42 * k, 0.045, hi); c.restore(); };
    leaf(0, 0.32, -0.75, 0.95); leaf(0, 0.32, 0.75, 0.95); leaf(0, 0.36, 0, 1.3);
  }
  if (d.shape === 'pack') {
    outlined(() => rr(c, -0.34, -0.26, 0.68, 0.58, 0.1), lo); fillR(c, -0.34, -0.26, 0.68, 0.4, 0.1, col); fillR(c, -0.12, -0.26, 0.24, 0.58, 0.02, '#fff6ea');
    if (d.key === 'medicine') { fillR(c, -0.045, -0.1, 0.09, 0.28, 0.02, '#d8344f'); fillR(c, -0.14, -0.005, 0.28, 0.09, 0.02, '#d8344f'); } else { fillC(c, 0, 0.03, 0.08, '#6fae45'); }
  }
  if (!SHAPES.has(d.shape)) { outlined(() => rr(c, -0.33, -0.33, 0.66, 0.66, 0.2), lo); fillR(c, -0.33, -0.33, 0.66, 0.54, 0.2, col); fillR(c, -0.2, -0.22, 0.4, 0.3, 0.12, hi); fillC(c, 0, -0.07, 0.08, dark(col, 0.45)); }
  c.restore();
}
const SHAPES = new Set(['ore', 'crystal', 'plate', 'brick', 'beam', 'gear', 'coil', 'chip', 'block', 'motor', 'canister', 'weave', 'panel', 'rocket', 'vial', 'leaf', 'pack']);
export function drawFluid(c, d) {
  const p = () => { c.beginPath(); c.moveTo(0, -0.42); c.bezierCurveTo(0.1, -0.22, 0.31, -0.02, 0.31, 0.12); c.bezierCurveTo(0.31, 0.3, 0.17, 0.41, 0, 0.41); c.bezierCurveTo(-0.17, 0.41, -0.31, 0.3, -0.31, 0.12); c.bezierCurveTo(-0.31, -0.02, -0.1, -0.22, 0, -0.42); c.closePath(); };
  const L = lum(d.color); c.lineJoin = 'round'; p(); c.lineWidth = 0.14; c.strokeStyle = L < 0.3 ? '#8d7f9c' : dark(d.color, 0.5); c.stroke(); c.fillStyle = d.color; c.fill();
  c.beginPath(); c.arc(0, 0.12, 0.2, 1.9, 2.9); c.lineWidth = 0.075; c.lineCap = 'round'; c.strokeStyle = 'rgba(255,255,255,.65)'; c.stroke();
}

// ---------------------------------------------------------------- badges and ground decals
export const BADGES = {
  power(c) { poly(c, [[0.07, -0.3], [-0.19, 0.05], [-0.02, 0.05], [-0.07, 0.3], [0.19, -0.06], [0.02, -0.06]]); softPoly(c, 0.04, '#fff'); },
  fuel(c) { c.beginPath(); c.moveTo(0.02, -0.3); c.bezierCurveTo(0.1, -0.12, 0.23, -0.04, 0.2, 0.12); c.bezierCurveTo(0.17, 0.32, -0.17, 0.32, -0.2, 0.12); c.bezierCurveTo(-0.22, 0.0, -0.13, -0.06, -0.1, -0.14); c.bezierCurveTo(-0.04, -0.08, 0.03, -0.14, 0.02, -0.3); c.closePath(); c.fillStyle = '#fff'; c.fill(); },
  off(c) { for (const x of [-0.17, 0.05]) fillR(c, x, -0.18, 0.12, 0.36, 0.03, '#fff'); },
  recipe(c) { for (const x of [-0.17, 0, 0.17]) fillC(c, x, 0, 0.065, '#fff'); },
  full(c) { c.lineWidth = 0.08; c.strokeStyle = '#fff'; c.lineJoin = c.lineCap = 'round'; c.beginPath(); c.moveTo(-0.2, -0.06); c.lineTo(-0.2, 0.2); c.lineTo(0.2, 0.2); c.lineTo(0.2, -0.06); c.stroke(); fillR(c, -0.11, -0.2, 0.22, 0.28, 0.04, '#fff'); },
  idle(c) { c.lineCap = 'round'; line(c, 0, -0.17, 0, 0.02, 0.08, '#fff'); line(c, 0, 0.02, 0.13, 0.1, 0.08, '#fff'); },
  ore(c) { line(c, -0.15, -0.15, 0.15, 0.15, 0.09, '#fff'); line(c, 0.15, -0.15, -0.15, 0.15, 0.09, '#fff'); },
  link(c) { c.lineWidth = 0.075; c.strokeStyle = '#fff'; c.lineCap = 'round'; c.beginPath(); c.arc(-0.1, 0.0, 0.12, 0.9, 5.4); c.stroke(); c.beginPath(); c.arc(0.12, 0.0, 0.12, -2.2, 2.2); c.stroke(); },
};
export function drawBadge(c, name, col) { fillC(c, 0, 0.03, 0.45, 'rgba(42,24,52,.35)'); fillC(c, 0, 0, 0.44, '#fff6ee'); fillC(c, 0, 0, 0.385, col); BADGES[name](c); }

export const NUGGETS = 4;
export function drawNugget(c, k, crystal) { // greyscale, tinted by ore colour
  if (crystal) {
    const P = [[[-0.02, -0.4], [0.2, -0.14], [0.13, 0.36], [-0.17, 0.36], [-0.24, -0.1]], [[-0.3, -0.16], [0.04, -0.34], [0.32, -0.02], [0.14, 0.32], [-0.22, 0.28]], [[-0.36, 0.04], [-0.12, -0.24], [0.3, -0.18], [0.38, 0.1], [0.04, 0.26]], [[-0.1, -0.3], [0.16, -0.32], [0.28, 0.1], [0.02, 0.36], [-0.26, 0.12]]][k];
    c.save(); c.translate(0.05, 0.07); poly(c, P); softPoly(c, 0.08, 'rgba(58,28,44,.32)'); c.restore();
    poly(c, P); softPoly(c, 0.06, '#c3b9c9'); poly(c, [P[0], P[1], [0, 0.02]]); c.fillStyle = '#ffffff'; c.fill(); poly(c, [P[0], [0, 0.02], P[4]]); c.fillStyle = '#ece4ef'; c.fill(); poly(c, [P[1], P[2], [0, 0.02]]); c.fillStyle = '#aa9eb2'; c.fill(); return;
  }
  const S = [[0.36, 0.3, 0.2], [0.33, 0.33, 0.9], [0.4, 0.27, -0.4], [0.3, 0.34, 0.4]][k];
  const p = (dx = 0, dy = 0, m = 1) => { c.beginPath(); for (let i = 0; i <= 48; i++) { const a = (i / 48) * TAU, q = 1 + 0.09 * Math.sin(a * 3 + k * 2) + 0.06 * Math.sin(a * 2 + k); const x = Math.cos(a) * S[0] * q * m, y = Math.sin(a) * S[1] * q * m; c.lineTo(dx + x * Math.cos(S[2]) - y * Math.sin(S[2]), dy + x * Math.sin(S[2]) + y * Math.cos(S[2])); } c.closePath(); };
  p(0.05, 0.08); c.fillStyle = 'rgba(58,28,44,.32)'; c.fill(); p(); c.fillStyle = '#b9afb9'; c.fill();
  c.save(); p(); c.clip(); p(-0.05, -0.07); c.fillStyle = '#ebe5ea'; c.fill(); p(-0.12, -0.14, 0.52); c.fillStyle = '#ffffff'; c.fill(); c.restore();
}
export function drawCrater(c, k) {
  const r = 0.42; c.save(); c.scale(1, k ? 0.92 : 1);
  circ(c, 0.02, 0.03, r + 0.05); c.fillStyle = 'rgba(255,222,190,.30)'; c.fill(); circ(c, 0, 0, r); c.fillStyle = 'rgba(112,52,48,.34)'; c.fill();
  c.save(); circ(c, 0, 0, r); c.clip(); circ(c, 0.09, 0.11, r); c.fillStyle = 'rgba(214,142,112,.85)'; c.fill(); circ(c, 0.16, 0.19, r * 0.8); c.fillStyle = 'rgba(224,156,126,.6)'; c.fill(); c.restore();
  if (k) { fillC(c, 0.42, -0.34, 0.06, 'rgba(112,52,48,.3)'); fillC(c, -0.45, 0.26, 0.045, 'rgba(112,52,48,.3)'); }
  c.restore();
}
export { ITEMS, FLUIDS, BUILDINGS, slab, drum, rr, circ, fillC, fillR, poly, softPoly, line, pit };
