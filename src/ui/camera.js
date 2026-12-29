// Camera motion: smoothed zoom about a fixed screen point, key panning, momentum after a flick, and gliding to a place.
import { still as prefersStill } from './dom.js';
import { settings } from './settings.js';
export const MIN_ZOOM = 3,
  MAX_ZOOM = 96;
const still = () => prefersStill() || !settings.motion;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Camera {
  constructor(ui) {
    this.ui = ui;
    this.cam = ui.cam;
    this.targetZoom = this.cam.zoom;
    this.lastZoom = this.cam.zoom;
    this.ax = 0;
    this.ay = 0; // screen point that stays put while zooming
    this.vx = 0;
    this.vy = 0; // momentum, tiles per second
    this.kx = 0;
    this.ky = 0; // smoothed key panning, -1..1
    this.glide = null;
  }
  get w() {
    return this.ui.width;
  }
  get h() {
    return this.ui.height;
  }
  toWorld(sx, sy) {
    const c = this.cam;
    return { x: c.x + (sx - this.w / 2) / c.zoom, y: c.y + (sy - this.h / 2) / c.zoom };
  }
  toScreen(wx, wy) {
    const c = this.cam;
    return { x: (wx - c.x) * c.zoom + this.w / 2, y: (wy - c.y) * c.zoom + this.h / 2 };
  }
  stop() {
    this.vx = this.vy = 0;
    this.glide = null;
  }
  panPx(dx, dy) {
    this.cam.x -= dx / this.cam.zoom;
    this.cam.y -= dy / this.cam.zoom;
    this.keepInside();
  }
  zoomBy(f, sx = this.w / 2, sy = this.h / 2) {
    this.glide = null;
    this.targetZoom = clamp(this.targetZoom * f, MIN_ZOOM, MAX_ZOOM);
    this.ax = sx;
    this.ay = sy;
  }
  /** Immediate zoom, for pinching: the world point under (sx, sy) stays there. */
  setZoom(z, sx, sy) {
    const p = this.toWorld(sx, sy);
    this.cam.zoom = this.targetZoom = this.lastZoom = clamp(z, MIN_ZOOM, MAX_ZOOM);
    this.cam.x = p.x - (sx - this.w / 2) / this.cam.zoom;
    this.cam.y = p.y - (sy - this.h / 2) / this.cam.zoom;
    this.keepInside();
  }
  /** Glides just far enough to bring (x, y) at least `margin` px inside the part of the screen the panels leave free. */
  bringIn(x, y, margin = 90) {
    const p = this.toScreen(x, y);
    const f = this.ui.freeArea();
    const shift = (v, lo, size) => {
      const m = Math.min(margin, size / 3);
      return v < lo + m ? v - lo - m : v > lo + size - m ? v - lo - size + m : 0;
    };
    const dx = shift(p.x, f.x, f.w);
    const dy = shift(p.y, f.y, f.h);
    if (!dx && !dy) return;
    const z = this.cam.zoom;
    this.stop();
    const to = { x: this.cam.x + dx / z, y: this.cam.y + dy / z, z };
    if (still()) Object.assign(this.cam, { x: to.x, y: to.y });
    else this.glide = { from: { x: this.cam.x, y: this.cam.y, z }, to, t: 0, seconds: 0.3 };
  }
  /** Glides so that (x, y) lands in the middle of the part of the screen the panels leave free. */
  flyTo(x, y, zoom, seconds = 0.45) {
    this.stop();
    const z = clamp(zoom || this.cam.zoom, MIN_ZOOM, MAX_ZOOM),
      free = this.ui.freeArea();
    const to = {
      x: x - (free.x + free.w / 2 - this.w / 2) / z,
      y: y - (free.y + free.h / 2 - this.h / 2) / z,
      z,
    };
    if (still()) {
      Object.assign(this.cam, { x: to.x, y: to.y, zoom: z });
      this.targetZoom = this.lastZoom = z;
      return;
    }
    this.glide = { from: { x: this.cam.x, y: this.cam.y, z: this.cam.zoom }, to, t: 0, seconds };
  }
  keepInside() {
    const g = this.ui.game;
    this.cam.x = clamp(this.cam.x, 0, g.W);
    this.cam.y = clamp(this.cam.y, 0, g.H);
  }
  update(dt, keyX, keyY) {
    const c = this.cam;
    if (c.zoom !== this.lastZoom) this.targetZoom = c.zoom; // someone else moved the camera, e.g. a loaded game
    const ease = 1 - Math.exp(-dt * 14);
    this.kx += (keyX - this.kx) * ease;
    this.ky += (keyY - this.ky) * ease;
    if (Math.abs(this.kx) + Math.abs(this.ky) > 0.01) {
      this.glide = null;
      const v = (900 / c.zoom) * dt;
      c.x += this.kx * v;
      c.y += this.ky * v;
      this.keepInside();
    }
    if (this.vx || this.vy) {
      c.x += this.vx * dt;
      c.y += this.vy * dt;
      const k = Math.exp(-dt * 5);
      this.vx *= k;
      this.vy *= k;
      if (Math.hypot(this.vx, this.vy) * c.zoom < 8) this.vx = this.vy = 0;
      this.keepInside();
    }
    if (this.glide) {
      const g = this.glide;
      g.t = Math.min(1, g.t + dt / g.seconds);
      const e = 1 - (1 - g.t) ** 3;
      c.x = g.from.x + (g.to.x - g.from.x) * e;
      c.y = g.from.y + (g.to.y - g.from.y) * e;
      c.zoom = this.targetZoom = g.from.z * (g.to.z / g.from.z) ** e;
      this.keepInside();
      if (g.t >= 1) this.glide = null;
    } else if (Math.abs(this.targetZoom - c.zoom) > 0.002 * c.zoom) {
      const t = this.targetZoom;
      this.setZoom(c.zoom + (t - c.zoom) * (still() ? 1 : 1 - Math.exp(-dt * 16)), this.ax, this.ay);
      this.targetZoom = t;
    }
    this.lastZoom = c.zoom;
  }
}
