// The map: a world-sized canvas, repainted a few rows a frame when something has been built. Shown small on desktop and large in a window.
import { ORES, TERRAIN, BUILDINGS } from '../data.js';
import { h, setHidden } from './dom.js';
import { nearestOre } from './guide.js';

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0xff << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16);
};
const GROUND = rgb('#b87a62'),
  ROCK = rgb('#8f5546'),
  WATER = rgb('#2f9fb0'),
  ORE = ORES.map((o) => (o ? rgb(o.color) : 0));
const DARK = new Set(['belt', 'bridge', 'splitter', 'sorter', 'overflow', 'pipe', 'pipebridge']);
const COLOR = BUILDINGS.map((b) =>
  rgb(b.kind === 'core' ? '#37c9bd' : DARK.has(b.kind) ? '#3a3042' : '#fbf4ec'),
);
const ROWS = 16;
const MARK_REACH = 14; // px within which a tap counts as meant for a mark

export class WorldMap {
  constructor(ui) {
    this.ui = ui;
    this.small = h('canvas.minimap', {
      width: 360,
      height: 360,
      role: 'img',
      'aria-label': 'Map. Tap to go there',
    });
    ui.root.append(this.small);
    this.steer(this.small, () => this.near());
    this.reset();
  }
  reset() {
    const { W, H } = this.ui.game;
    this.canvas = h('canvas', { width: W, height: H });
    this.ctx = this.canvas.getContext('2d');
    this.strip = this.ctx.createImageData(W, ROWS);
    this.px = new Uint32Array(this.strip.data.buffer);
    this.version = -1;
    this.stamp = 0;
    for (this.row = 0; this.row < H; this.row += ROWS) this.paint(this.row);
    this.row = 0;
  }
  paint(y0) {
    const { W, terrain, ore, grid, ents } = this.ui.game;
    for (let o = 0, i = y0 * W; o < this.px.length; o++, i++) {
      const e = grid[i] && ents[grid[i]];
      this.px[o] = e
        ? COLOR[e.type]
        : ore[i]
          ? ORE[ore[i]]
          : terrain[i] === TERRAIN.WATER
            ? WATER
            : terrain[i] === TERRAIN.ROCK
              ? ROCK
              : GROUND;
    }
    this.ctx.putImageData(this.strip, 0, y0);
  }
  update() {
    const g = this.ui.game;
    if (this.row === 0) {
      if (this.version === g.version) return;
      this.version = g.version;
    }
    this.paint(this.row);
    this.row += ROWS;
    if (this.row >= g.H) {
      this.row = 0;
      this.stamp++;
    }
  }
  near() {
    const g = this.ui.game,
      s = 200,
      cl = (v) => Math.max(0, Math.min(g.W - s, v));
    if (!this.held) this.view = { x: cl(this.ui.cam.x - s / 2), y: cl(this.ui.cam.y - s / 2), size: s };
    return this.view;
  }
  draw(canvas, v) {
    const ui = this.ui,
      c = canvas.getContext('2d'),
      s = canvas.width,
      k = s / v.size,
      w = (ui.width / ui.cam.zoom) * k,
      hh = (ui.height / ui.cam.zoom) * k;
    c.imageSmoothingEnabled = false;
    c.fillStyle = '#1f1825';
    c.fillRect(0, 0, s, s);
    c.drawImage(this.canvas, -v.x * k, -v.y * k, this.canvas.width * k, this.canvas.height * k);
    ui.relics.drawMarks(c, v, s, { edge: canvas === this.small });
    c.lineWidth = 3;
    c.strokeStyle = '#fff';
    c.strokeRect((ui.cam.x - v.x) * k - w / 2, (ui.cam.y - v.y) * k - hh / 2, w, hh);
  }
  steer(canvas, view, done) {
    const go = (e) => {
      const r = canvas.getBoundingClientRect(),
        v = view(),
        c = this.ui.cam;
      this.ui.camera.stop();
      c.x = v.x + ((e.clientX - r.left) / r.width) * v.size;
      c.y = v.y + ((e.clientY - r.top) / r.height) * v.size;
      this.ui.camera.keepInside();
    };
    canvas.addEventListener('pointerdown', (e) => {
      const r = canvas.getBoundingClientRect();
      const v = view();
      const perPx = v.size / r.width;
      const mark = this.ui.relics.markAt(
        v.x + (e.clientX - r.left) * perPx,
        v.y + (e.clientY - r.top) * perPx,
        MARK_REACH * perPx,
      );
      if (mark) {
        this.ui.relics.visit(mark.id);
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      this.held = true;
      go(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (canvas.hasPointerCapture(e.pointerId)) go(e);
    });
    canvas.addEventListener('lostpointercapture', () => {
      this.held = false;
      done?.();
    });
  }
  refresh() {
    setHidden(this.small, this.ui.compact);
    const c = this.ui.cam,
      sig = `${c.x}${c.y}${c.zoom}${this.stamp}`;
    if (this.ui.compact || sig === this.sig) return;
    this.sig = sig;
    this.draw(this.small, this.near());
  }
}

export const mapWindow = {
  title: 'Map',
  build(ui, body) {
    const all = () => ({ x: 0, y: 0, size: ui.game.W }),
      canvas = h('canvas.big-map', { width: 1024, height: 1024, role: 'img', 'aria-label': 'The whole map' });
    ui.map.steer(canvas, all, () => ui.windows.closeAll());
    body.append(
      canvas,
      h(
        'div.chips',
        ORES.filter(Boolean).map((o) =>
          h(
            'button.btn',
            {
              onclick: () => {
                ui.windows.closeAll();
                const p = nearestOre(ui.game, o.item || o.fluid);
                if (p) ui.camera.flyTo(p.x, p.y, Math.max(20, Math.min(32, ui.cam.zoom)));
              },
            },
            h('i.dot', { style: { background: o.color } }),
            (o.item || 'oil seep').replace('_', ' ').replace(/^./, (c) => c.toUpperCase()),
          ),
        ),
      ),
      h(
        'p.dim',
        'Tap the map to go there, or a material to find the patch nearest the Core. Yellow diamonds are wrecks you have not opened.',
      ),
    );
    return () => ui.map.draw(canvas, all());
  },
};
