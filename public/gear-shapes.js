// The four pieces of gear an avatar is made of, and the shape each has to fit
// (ideas/dreams.md §6). A head is drawn inside a circle, a body inside a
// T-shirt, legs inside two legs with feet — the pixel editor's gear mode will
// not paint outside the shape, so every head sits on every body and every
// body on every pair of legs. Stacked, they are one figure 32 wide. Hair is
// the box that figure stands in, with no shape at all, drawn behind
// everything (2026-10-13).
//
// Pure, so the studio, the games origin and the tests read the same shapes.

// Back to front: the order they are drawn in.
export const SLOTS = ['hair', 'head', 'body', 'legs'];

export const SIZES = {
  hair: { width: 48, height: 92 },
  head: { width: 32, height: 32 },
  body: { width: 32, height: 28 },
  legs: { width: 32, height: 24 },
};

// Whether a pixel is inside a slot's shape.
const SHAPES = {
  hair: () => true,
  head: (x, y) => (x + 0.5 - 16) ** 2 + (y + 0.5 - 16) ** 2 <= 16 * 16,
  body: (x, y) => (x >= 6 && x <= 25)
    || (y <= 3 && x >= 3 && x <= 28)
    || (y >= 2 && y <= 23 && ((x >= 1 && x <= 5) || (x >= 26 && x <= 30))),
  legs: (x, y) => (y <= 5 && x >= 7 && x <= 24)
    || (y >= 21 && ((x >= 5 && x <= 14) || (x >= 17 && x <= 26)))
    || (x >= 7 && x <= 14) || (x >= 17 && x <= 24),
};

export const isSlot = (slot) => SLOTS.includes(slot);

export const insideShape = (slot, x, y) => SHAPES[slot](x, y);

// Hair has no shape: nothing stops a tool drawing it, and with nothing worn
// there, there is no bare shape — there is nothing.
export const hasShape = (slot) => slot !== 'hair';

// The figure is hair's box: the head, body and legs stacked 8 in from its
// left and top, so a hairdo has 8 pixels of room beside them and over them.
export const FIGURE = SIZES.hair;
const AT = { hair: [0, 0], head: [8, 8], body: [8, 40], legs: [8, 68] };

// The figure's own box, at whatever width a page gives it.
export const FIGURE_STYLE = `position:relative;aspect-ratio:${FIGURE.width}/${FIGURE.height}`;

// A piece's place in a box drawn from the figure's top-left corner — the
// whole figure, or the square at its top where a head is shown alone — as
// CSS percentages, so the same figure is drawn at any width.
const pct = (n, of) => `${Number((n / of * 100).toFixed(4))}%`;
export function placeStyle(slot, box = FIGURE) {
  const [x, y] = AT[slot];
  const { width, height } = SIZES[slot];
  return `position:absolute;left:${pct(x, box.width)};top:${pct(y, box.height)};`
    + `width:${pct(width, box.width)};height:${pct(height, box.height)}`;
}

// A picture of a slot's size, one byte a pixel, 1 where `on` says.
function bytesFor(slot, on) {
  const { width, height } = SIZES[slot];
  const bytes = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) bytes[y * width + x] = on(x, y) ? 1 : 0;
  }
  return bytes;
}

// The shape, 1 inside: what the pixel editor's mask is.
export const maskFor = (slot) => bytesFor(slot, SHAPES[slot]);

// The head, body and legs in front of hair, each as the edge of its shape —
// what gear mode draws faintly over hair being drawn, so a face has a place
// before it has a picture (2026-10-13). Display only: nothing stops a tool
// there. Every other slot has its shade instead, and gets null.
export function outlineFor(slot) {
  if (hasShape(slot)) return null;
  const inside = (s, x, y) => x >= 0 && y >= 0 && x < SIZES[s].width && y < SIZES[s].height && SHAPES[s](x, y);
  const edge = (s, x, y) => inside(s, x, y)
    && !(inside(s, x - 1, y) && inside(s, x + 1, y) && inside(s, x, y - 1) && inside(s, x, y + 1));
  const inFront = SLOTS.filter((s) => s !== slot);
  return bytesFor(slot, (x, y) => inFront.some((s) => edge(s, x - AT[s][0], y - AT[s][1])));
}

// The bare shape, filled with one colour, as an SVG data address: what an
// avatar shows in a slot with nothing worn, and under the gear being drawn.
export function shapeSvg(slot, colour) {
  const { width, height } = SIZES[slot];
  const rects = [];
  for (let y = 0; y < height; y += 1) {
    let x = 0;
    while (x < width) {
      if (!SHAPES[slot](x, y)) { x += 1; continue; }
      const from = x;
      while (x < width && SHAPES[slot](x, y)) x += 1;
      rects.push(`<rect x="${from}" y="${y}" width="${x - from}" height="1"/>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" `
    + `width="${width}" height="${height}" shape-rendering="crispEdges" fill="${colour}">${rects.join('')}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
