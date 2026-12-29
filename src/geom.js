// Shared grid geometry. Rotation: 0 = east, 1 = south, 2 = west, 3 = north. y grows downward.
export const DX = [1, 0, -1, 0];
export const DY = [0, 1, 0, -1];

// Building at (x,y) (top-left tile), square size s. Returns the tile just OUTSIDE its
// output port, and dir (= rot), the direction items travel when leaving.
export function outPort(x, y, s, rot) {
  const k = (s - 1) >> 1;
  if (rot === 0) return { x: x + s, y: y + k, dir: 0 };
  if (rot === 1) return { x: x + s - 1 - k, y: y + s, dir: 1 };
  if (rot === 2) return { x: x - 1, y: y + s - 1 - k, dir: 2 };
  return { x: x + k, y: y - 1, dir: 3 };
}

// Top-left tile for a building of size s so that it is centred on the pointer (world coords, float).
export function anchorFor(wx, wy, s) {
  return { x: Math.floor(wx - (s - 1) / 2), y: Math.floor(wy - (s - 1) / 2) };
}
// Tiles touching side `rot` of a building (outside it), in order.
export function sideTiles(x, y, s, rot) {
  const out = [];
  for (let i = 0; i < s; i++) out.push(rot === 0 ? [x + s, y + i] : rot === 1 ? [x + i, y + s] : rot === 2 ? [x - 1, y + i] : [x + i, y - 1]);
  return out;
}
