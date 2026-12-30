// Small DOM helpers. Everything on screen is built with h() and updated through the set* functions,
// which skip the write when nothing changed, so refreshing a panel several times a second stays cheap.
import { I, F, ITEMS, FLUIDS } from '../data.js';
import { ICONS } from './icons.js';

const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'tabIndex', 'type', 'readOnly']);

/** h('div.row', { onclick, 'aria-label': 'x' }, child, ...) Children may be nodes, strings, arrays or null. */
export function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (tag === 'button') el.type = 'button';
  if (cls.length) el.className = cls.join(' ');
  if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) {
    kids.unshift(props);
    props = null;
  }
  for (const k in props) {
    const v = props[k];
    if (v === undefined || v === null || (v === false && !PROPS.has(k))) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (PROPS.has(k)) el[k] = v;
    else if (k === 'style' && typeof v === 'object') for (const s in v) el.style.setProperty(s, v[s]);
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k);
  }
}
export function setText(el, s) {
  s = String(s);
  if (el._text !== s) {
    el._text = s;
    el.textContent = s;
  }
}
export function setClass(el, name, on) {
  on = !!on;
  const key = '_c_' + name;
  if (el[key] !== on) {
    el[key] = on;
    el.classList.toggle(name, on);
  }
}
export function setVar(el, name, v) {
  const key = '_v_' + name;
  if (el[key] !== v) {
    el[key] = v;
    el.style.setProperty(name, v);
  }
}
export function setHidden(el, on) {
  if (el.hidden !== !!on) el.hidden = !!on;
}
export function setAttr(el, name, v) {
  const key = '_a_' + name;
  if (el[key] !== v) {
    el[key] = v;
    el.setAttribute(name, v);
  }
}
export function fill(el, ...kids) {
  el.replaceChildren();
  add(el, kids);
  return el;
}

/** Inline SVG icon from icons.js. */
export function svg(name, size = 22) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="gl" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return t.content.firstChild;
}

/** A copy of one of the renderer's cached icon canvases, since a node can only be in one place. */
export function gameIcon(ui, kind, id, px = 28) {
  const scale = Math.min(3, Math.ceil(devicePixelRatio || 1));
  const c = document.createElement('canvas');
  c.width = c.height = px * scale;
  c.className = 'ico';
  c.style.width = c.style.height = px + 'px';
  try {
    c.getContext('2d').drawImage(ui.renderer.icon(kind, id, px * scale), 0, 0, px * scale, px * scale);
  } catch {
    /* a missing icon must not break a panel */
  }
  return c;
}

// ---------------------------------------------------------------- numbers and words

export function fmt(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return trim(n / 1e6) + 'M';
  if (a >= 10000) return trim(n / 1e3) + 'k';
  return Math.floor(n).toLocaleString('en-US');
}
const trim = (n) => (Math.abs(n) >= 100 ? Math.floor(n) : Math.floor(n * 10) / 10).toString();
/** Rates: one decimal below 100. */
export function rate(n) {
  return n >= 9999.5
    ? fmt(n)
    : n >= 99.95 || Number.isInteger(+n.toFixed(1))
      ? Math.round(n).toLocaleString('en-US')
      : n.toFixed(1);
}
export function kw(n) {
  return n >= 1000
    ? (n >= 1e5 ? Math.round(n / 1000) : +(n / 1000).toFixed(1)) + ' MW'
    : Math.round(n) + ' kW';
}
/** Energy, from kJ. */
export const mj = (n) => `${n >= 1e5 ? Math.round(n / 1000) : +(n / 1000).toFixed(1)} MJ`;
export function duration(sec) {
  if (!isFinite(sec)) return null;
  if (sec < 60) return Math.max(1, Math.round(sec)) + ' s';
  if (sec < 5400) return Math.round(sec / 60) + ' min';
  return +(sec / 3600).toFixed(1) + ' h';
}
export const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const lower = (s) => s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
/** Item keys with no plural: "20 steel", but "20 gears". */
const MASS =
  /_ore$|^(coal|stone|quartz|steel|glass|wire|concrete|fuel|sulfur|plastic|fiber|rocket_fuel|orbital_data)$/;
/** "40 iron plates", "30 stone", "1 gear". */
export function countOf(n, key) {
  return `${n.toLocaleString('en-US')} ${n === 1 ? lower(ITEMS[I[key]].name) : manyOf(key)}`;
}
export const isMass = (key) => !I[key] || MASS.test(key);
/** "iron plates", "steel": the item in general. Fluids keep their name. */
export function manyOf(key) {
  const name = lower((I[key] ? ITEMS[I[key]] : FLUIDS[F[key]]).name);
  return isMass(key) ? name : name.replace(/y$/, 'ie') + 's';
}
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** "12 s ago", for the save note. */
export function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 3 ? 'just now' : `${duration(s)} ago`;
}

const STATS = {
  mining: 'drill speed',
  smelting: 'smelting speed',
  crafting: 'assembly speed',
  chem: 'chemistry speed',
  life: 'greenhouse and habitat speed',
  coreCap: 'Core storage',
  research: 'research speed',
  power: 'generator output',
};
/** "+2% drill speed". Core storage is counted in items, everything else in shares. */
export function bonusText(stat, amount) {
  const n = amount >= 1 && stat === 'coreCap' ? fmt(amount) : `${+(amount * 100).toFixed(1)}%`;
  return `+${n} ${STATS[stat] || stat}`;
}

/** Icon of an item or fluid, by key. */
export function keyIcon(ui, key, px) {
  return I[key] ? gameIcon(ui, 'item', I[key], px) : gameIcon(ui, 'fluid', F[key], px);
}

/** A labelled on/off switch. */
export function toggle(label, on, change) {
  const b = h(
    'button.toggle',
    { role: 'switch', 'aria-checked': String(!!on) },
    h('span', label),
    h('i.knob'),
  );
  b.addEventListener('click', () => {
    on = !on;
    b.setAttribute('aria-checked', String(on));
    change(on);
  });
  return b;
}

/** Copies text, with a fallback for frames where the clipboard API is refused. Resolves to true if it worked. */
export async function copyText(text, field) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* try the old way */
  }
  const t =
    field ||
    document.body.appendChild(h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } }));
  t.focus();
  t.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    /* leave it selected so the player can copy by hand */
  }
  if (!field) t.remove();
  return ok;
}
