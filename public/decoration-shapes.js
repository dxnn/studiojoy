// A decoration (server/decorations.js): a 32 by 32 picture drawn inside one
// of three shapes — a bauble, a star, a bell — the way gear is drawn inside a
// slot's (gear-shapes.js). The pixel editor will not paint outside the shape,
// so every decoration hangs the same way.
//
// Pure, so the studio and the tests read the same shapes.

export const SHAPES = ['bauble', 'star', 'bell'];
export const SIZE = 32;

export const isShape = (shape) => SHAPES.includes(shape);

// A five-pointed star about (16, 17): ten corners, out and in by turns.
const STAR = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 6.5 : 15.5;
  const a = -Math.PI / 2 + i * Math.PI / 5;
  return [16 + r * Math.cos(a), 17 + r * Math.sin(a)];
});

// Whether a point is inside a polygon: how many edges a line to its right crosses.
function within(corners, px, py) {
  let inside = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i, i += 1) {
    const [xi, yi] = corners[i];
    const [xj, yj] = corners[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const round = (x, y, cx, cy, r) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r;

// Whether a pixel is inside a shape.
const INSIDE = {
  // A ball under the cap it hangs by.
  bauble: (x, y) => round(x, y, 16, 18, 13) || (x >= 13 && x <= 18 && y >= 1 && y <= 5),
  star: (x, y) => within(STAR, x + 0.5, y + 0.5),
  // A loop, a dome, sides that flare to a rim, and the clapper under it.
  bell: (x, y) => (x >= 14 && x <= 17 && y >= 1 && y <= 3)
    || (y <= 12 && round(x, y, 16, 12, 9))
    || (y >= 12 && y <= 24 && Math.abs(x + 0.5 - 16) <= 9 + (y - 12) * 5 / 12)
    || (y >= 25 && y <= 26 && x >= 1 && x <= 30)
    || round(x, y, 16, 28.5, 3),
};

export const insideDecoration = (shape, x, y) => INSIDE[shape](x, y);

// The shape, one byte a pixel, 1 inside: what the pixel editor's mask is.
export function maskFor(shape) {
  const bytes = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) bytes[y * SIZE + x] = INSIDE[shape](x, y) ? 1 : 0;
  }
  return bytes;
}
