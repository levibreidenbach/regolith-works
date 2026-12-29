// Sprite atlas: draws everything in art.js once at boot into one padded, mipmapped texture, and serves UI icons.
import { ITEMS, FLUIDS, BUILDINGS } from '../data.js';
import * as art from './art.js';
import { RELIC_DRAWINGS, RELIC_SIZE, drawRelic } from './relic-art.js';

const PAD = 14; // enough for mip level 4 at the density used

// Returns { canvas, sprites, S }. A sprite is { u0, v0, u1, v1, hw, hh }: texture rect and half size in tiles.
export function buildAtlas(S, maxSize) {
  const jobs = [];
  const add = (name, w, h, draw, k = 1) => jobs.push({ name, w, h, draw, k, pw: Math.ceil(w * S * k), ph: Math.ceil(h * S * k), x: 0, y: 0 });
  for (const it of ITEMS) if (it) add('item:' + it.id, 1, 1, (c) => {
    // soft contact shadow is part of the sprite, so an item is one quad
    const g = c.createRadialGradient(0.05, 0.09, 0.2, 0.05, 0.09, 0.46); g.addColorStop(0, 'rgba(18,8,26,.55)'); g.addColorStop(1, 'rgba(18,8,26,0)'); c.fillStyle = g; c.fillRect(-0.5, -0.5, 1, 1);
    c.scale(0.96, 0.96); art.drawItem(c, it);
  }, 0.8);
  for (const f of FLUIDS) if (f) add('fluid:' + f.id, 1, 1, (c) => art.drawFluid(c, f), 0.5);
  for (const b of BUILDINGS) if (art.hasBody(b)) { add('body:' + b.key, b.size, b.size, (c) => art.drawBody(c, b), b.size >= 5 ? 0.8 : 1); if (b.size > 1) add('full:' + b.key, b.size, b.size, (c) => art.drawBuilding(c, b, false), b.size > 3 ? 0.4 : 0.6); if (b.family !== 'junction') add('map:' + b.key, b.size, b.size, (c) => art.drawMap(c, b), 0.35); }
  for (const n in art.PARTS) { const [w, h, d] = art.PARTS[n]; add(n, w, h, d, n === 'plasma' || n === 'coreRing' || n === 'boostFin' ? 0.6 : n === 'rocketPlan' ? 0.75 : 1); }
  for (let m = 0; m < 16; m++) { add('pipe:' + m, 1, 1, (c) => art.drawPipe(c, m, 'body'), 0.75); add('flow:' + m, 1, 1, (c) => art.drawPipe(c, m, 'fluid'), 0.5); }
  for (let r = 0; r < 4; r++) { for (let t = 0; t < 3; t++) add(`hood:${t}:${r}`, 1, 1, (c) => art.drawHood(c, r, art.BELT_TINT[t])); add(`phood:${r}`, 1, 1, (c) => art.drawHood(c, r, '#b7b0c4', true)); }
  for (const [n, col] of [['power', '#e85a4a'], ['fuel', '#e85a4a'], ['recipe', '#e8973a'], ['full', '#8a7d94'], ['idle', '#8a7d94'], ['ore', '#e85a4a'], ['link', '#e8973a'], ['off', '#5b4a66']]) add('badge:' + n, 1, 1, (c) => art.drawBadge(c, n, col), 0.5);
  add('badge:low', 1, 1, (c) => art.drawBadge(c, 'power', '#e8973a'), 0.5);
  for (let k = 0; k < art.NUGGETS; k++) { add('nugget:' + k, 1, 1, (c) => art.drawNugget(c, k, false), 0.5); add('shard:' + k, 1, 1, (c) => art.drawNugget(c, k, true), 0.5); }
  for (let k = 0; k < 2; k++) add('crater:' + k, 1, 1, (c) => art.drawCrater(c, k), 1);

  for (const k of RELIC_DRAWINGS) add('relic:' + k, RELIC_SIZE, RELIC_SIZE, (c) => drawRelic(c, k), k.endsWith('taken') ? 0.45 : 0.65);

  // shelf packing, tallest first
  jobs.sort((a, b) => b.ph - a.ph || b.pw - a.pw);
  let area = 0; for (const j of jobs) area += (j.pw + PAD) * (j.ph + PAD);
  const W = Math.min(maxSize, area > 3.4e6 ? 4096 : 2048);
  let x = PAD, y = PAD, rowH = 0;
  for (const j of jobs) { if (x + j.pw + PAD > W) { x = PAD; y += rowH + PAD; rowH = 0; } j.x = x; j.y = y; x += j.pw + PAD; rowH = Math.max(rowH, j.ph); }
  const H = Math.ceil((y + rowH + PAD) / 64) * 64;
  if (H > maxSize && S > 32) return buildAtlas(S * 0.75, maxSize);

  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d'); const sprites = {};
  for (const j of jobs) {
    c.save(); c.beginPath(); c.rect(j.x - 2, j.y - 2, j.pw + 4, j.ph + 4); c.clip();
    c.translate(j.x + j.pw / 2, j.y + j.ph / 2); c.scale(S * j.k, S * j.k); j.draw(c); c.restore();
    sprites[j.name] = { u0: j.x / W, v0: j.y / H, u1: (j.x + j.pw) / W, v1: (j.y + j.ph) / H, hw: j.pw / S / j.k / 2, hh: j.ph / S / j.k / 2 };
  }
  return { canvas, sprites, S };
}

const icons = new Map();
// A canvas showing an item, fluid or building, px CSS pixels wide. Each call returns its own element (safe to put in the DOM
// more than once); the drawing itself is done once per size.
export function icon(kind, id, px, dpr = globalThis.devicePixelRatio || 1) {
  const n = Math.max(1, Math.round(px * dpr)), key = `${kind}:${id}:${n}`;
  let src = icons.get(key);
  if (!src) {
    src = document.createElement('canvas'); src.width = src.height = n;
    const c = src.getContext('2d'); c.translate(n / 2, n / 2);
    if (kind === 'building') { const b = BUILDINGS[id]; if (b) { const k = b.kind === 'belt' || b.kind === 'bridge' || b.kind === 'pipe' && b.size === 1 ? 1.06 : b.size === 1 ? 0.94 : b.size * 1.0; c.scale(n / k, n / k); art.drawBuilding(c, b); } }
    else if (kind === 'relic') { c.scale(n / 4.8, n / 4.8); drawRelic(c, id); }
    else { const d = (kind === 'fluid' ? FLUIDS : ITEMS)[id]; if (d) { c.scale(n * 1.04, n * 1.04); (kind === 'fluid' ? art.drawFluid : art.drawItem)(c, d); } }
    icons.set(key, src);
  }
  const out = document.createElement('canvas'); out.width = out.height = n; out.style.width = out.style.height = px + 'px';
  out.getContext('2d').drawImage(src, 0, 0); return out;
}
