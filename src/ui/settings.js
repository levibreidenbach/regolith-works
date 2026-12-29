// Interface preferences for this browser. Storage may be blocked, in which case they last for the visit.
const KEY = 'regolith.ui';
const defaults = { pins: [], goalOpen: true, status: false, mini: true, seenWin: false, category: 'production' };
export const settings = { ...defaults };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* use the defaults */ }
if (!Array.isArray(settings.pins)) settings.pins = [];
export function remember(patch) {
  Object.assign(settings, patch);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* fine */ }
}
