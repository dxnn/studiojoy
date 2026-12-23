// The colours a page wears, from the four its owner picked — a person's
// page, a gallery, and a gallery behind its link, which is why this is its
// own file with nothing browser-shaped in it: the server reads it too
// (server/catalog.js).

import { rgbaOf, hexOf } from './pixel-editor.js';

// A colour box's #rrggbb as linear light and back, and how bright that is
// (WCAG's relative luminance: 0 is black, 1 is white).
const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const boxed = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
const brightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Its owner's four, with the two that words depend on brought to where they
// can be read. The Background is under every word, and the studio's words
// are light and stay light, so it is a darker shade of itself — yellow is
// olive, never a white page. The Bright colour is what the headings are
// written in, so it is a paler one — black is grey. One already there is
// left alone, and so are the other two, which nothing is written on or in.
// 0.03 under 0.4 is 5.6 to 1, and the muted words on 0.03 are 4.5.
const DARK = 0.03;
const BRIGHT = 0.4;
export function pageLook(look = {}) {
  const worn = { ...look };
  const light = (role) => rgbaOf(look[role]).slice(0, 3).map(linear);
  if (look.deep) {
    const rgb = light('deep');
    const y = brightness(rgb);
    if (y > DARK) worn.deep = hexOf(rgb.map((c) => boxed(c * DARK / y)));
  }
  if (look.highlight) {
    const rgb = light('highlight');
    const y = brightness(rgb);
    const white = (BRIGHT - y) / (1 - y);
    if (y < BRIGHT) worn.highlight = hexOf(rgb.map((c) => boxed(c + white * (1 - c))));
  }
  return worn;
}
