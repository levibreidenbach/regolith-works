// Interface preferences for this browser. Storage may be blocked, in which case they last for the visit.
const KEY = 'regolith.ui';
const defaults = {
  pins: [], // items always shown in the top bar
  goalOpen: true,
  ordersOpen: null, // null until the player folds or opens them: then open only where there is room
  guide: true, // pointers for the first goals
  status: false, // labels over buildings
  category: 'production',
  scale: 1,
  particles: true,
  shadows: true,
  motion: true,
  pinched: false, // has used two fingers, so the hint can go
};
export const SCALES = [0.85, 1, 1.15, 1.3];

export const settings = { ...defaults };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}'));
} catch {
  /* use the defaults */
}
if (!Array.isArray(settings.pins)) settings.pins = [];
if (!SCALES.includes(settings.scale)) settings.scale = 1;

export function remember(patch) {
  Object.assign(settings, patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* fine */
  }
}
