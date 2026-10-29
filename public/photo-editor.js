// A gallery picture's editor (spec/ §6): turn it, flip it, crop it and make it
// lighter or punchier, at the size it is, and save that as the thing's new
// bytes — the first ones kept, for *Put the original back*
// (server/galleries.js, editItem). Not the pixel editor: that one is for
// drawing, holds a picture to MAX_SIDE and has no crop, and a gallery's
// pictures are photos.
//
// Built once and painted in place, as a dialog is: a crop box dragged
// through render() would be rebuilt under the finger dragging it.

import { h } from './dom.js';
import {
  S, render, send, say, problem,
} from './main.js';
import { reloadGallery } from './gallery.js';

// The long side the preview is drawn at: enough for a sharp view, small
// enough to redraw on every turn.
const PREVIEW = 1000;
// The smallest crop, as a share of a side; a tap is not a crop.
const MIN = 0.04;
const FULL = () => ({
  x: 0, y: 0, w: 1, h: 1,
});
const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

export async function startPhoto(item) {
  const img = new Image();
  img.src = item.src;
  try {
    await img.decode();
  } catch {
    say('The studio could not read this picture.', true);
    return;
  }
  // `img` is what is being edited — the picture, or a canvas once it has
  // been cropped — and `source` the picture, for Start again.
  S.photo = {
    item, img, source: img, turns: 0, flipX: false, flipY: false, crop: FULL(), light: 100, punch: 100, node: null,
  };
  render();
}

// A picture's own size, or a canvas's.
const sizeOf = (img) => [img.naturalWidth || img.width, img.naturalHeight || img.height];
const whole = (crop) => crop.w === 1 && crop.h === 1;

export function stopPhoto() {
  S.photo = null;
}

// The picture as it is turned and flipped, at a scale of its own size.
// Flipped on the screen's axes, after the turn, so Flip always mirrors what
// you are looking at.
function drawn(p, scale) {
  const [iw, ih] = sizeOf(p.img);
  const [w, hgt] = (p.turns % 2 ? [ih, iw] : [iw, ih]).map((n) => Math.max(1, Math.round(n * scale)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  const ctx = c.getContext('2d');
  ctx.translate(w / 2, hgt / 2);
  ctx.scale(p.flipX ? -1 : 1, p.flipY ? -1 : 1);
  ctx.rotate((p.turns * Math.PI) / 2);
  ctx.drawImage(p.img, (-iw * scale) / 2, (-ih * scale) / 2, iw * scale, ih * scale);
  return c;
}

// Lighter and punchier, by hand rather than `ctx.filter`, which an older iPad
// does not have. The same sums as the CSS the preview wears: brightness,
// then contrast about the middle.
function tone(ctx, w, hgt, light, punch) {
  const data = ctx.getImageData(0, 0, w, hgt);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    for (let k = 0; k < 3; k += 1) px[i + k] = clamp((px[i + k] * light - 128) * punch + 128, 0, 255);
  }
  ctx.putImageData(data, 0, 0);
}

// The part of a canvas inside the box, at full size.
function cut(full, crop) {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(crop.w * full.width));
  out.height = Math.max(1, Math.round(crop.h * full.height));
  out.getContext('2d').drawImage(full, Math.round(crop.x * full.width), Math.round(crop.y * full.height),
    out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

// What is on the screen, and nothing else: a box not yet cropped is left out.
async function save() {
  const p = S.photo;
  const out = drawn(p, 1);
  const ctx = out.getContext('2d');
  if (p.light !== 100 || p.punch !== 100) tone(ctx, out.width, out.height, p.light / 100, p.punch / 100);
  // A photo stays a JPEG; anything else comes out a PNG, which every browser
  // can write.
  const type = p.item.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise((done) => { out.toBlob(done, type, 0.92); });
  const res = await send(`/api/projects/${S.slug}/items/${p.item.id}/media`, {
    method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: blob,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    say(problem(res, body?.error ?? 'Could not save that picture.'), true);
    return;
  }
  S.photo = null;
  say('Saved. Put the original back is in its ··· whenever you want it.');
  await reloadGallery();
}

export function renderPhoto() {
  const p = S.photo;
  if (p.node) return p.node;

  const canvas = h('canvas', { class: 'photo-canvas' });
  const box = h('div', { class: 'photo-crop' },
    ...['nw', 'ne', 'sw', 'se'].map((c) => h('span', { class: `photo-handle ${c}`, 'data-corner': c })));
  const frame = h('div', { class: 'photo-frame', onpointerdown: (e) => drag(e) }, canvas, box);
  // Cuts the picture down to the box there and then, so what Save writes is
  // what is on the screen. Only while there is a box to cut to.
  const cropButton = h('button', {
    text: 'Crop', title: 'Keep only what is in the box',
    onclick: () => {
      p.img = cut(drawn(p, 1), p.crop);
      Object.assign(p, {
        turns: 0, flipX: false, flipY: false, crop: FULL(),
      });
      redraw();
    },
  });

  // The canvas only when the picture turns, flips or is cropped; the rest is
  // cheap.
  const redraw = () => {
    const [iw, ih] = sizeOf(p.img);
    const src = drawn(p, Math.min(1, PREVIEW / Math.max(iw, ih)));
    canvas.width = src.width;
    canvas.height = src.height;
    canvas.getContext('2d').drawImage(src, 0, 0);
    paint();
  };
  const paint = () => {
    canvas.style.filter = `brightness(${p.light}%) contrast(${p.punch}%)`;
    Object.assign(box.style, {
      left: `${p.crop.x * 100}%`,
      top: `${p.crop.y * 100}%`,
      width: `${p.crop.w * 100}%`,
      height: `${p.crop.h * 100}%`,
    });
    cropButton.hidden = whole(p.crop);
  };

  // A corner drags that corner, inside the box moves it, and anywhere else
  // starts a new one from there — anywhere at all while the box is the whole
  // picture, which there is nowhere to move.
  function drag(e) {
    const r = frame.getBoundingClientRect();
    const at = (ev) => [clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height)];
    const [x0, y0] = at(e);
    const start = { ...p.crop };
    const inside = !whole(start) && x0 > start.x && x0 < start.x + start.w && y0 > start.y && y0 < start.y + start.h;
    const how = e.target.dataset?.corner ?? (inside ? 'move' : 'new');
    // The corner that holds still while the other is dragged.
    const fx = how === 'new' ? x0 : how.includes('w') ? start.x + start.w : start.x;
    const fy = how === 'new' ? y0 : how.includes('n') ? start.y + start.h : start.y;
    frame.setPointerCapture(e.pointerId);
    e.preventDefault();
    const move = (ev) => {
      const [x, y] = at(ev);
      p.crop = how === 'move'
        ? {
          ...start, x: clamp(start.x + x - x0, 0, 1 - start.w), y: clamp(start.y + y - y0, 0, 1 - start.h),
        }
        : {
          x: Math.min(fx, x), y: Math.min(fy, y), w: Math.abs(x - fx), h: Math.abs(y - fy),
        };
      paint();
    };
    const up = () => {
      frame.removeEventListener('pointermove', move);
      frame.removeEventListener('pointerup', up);
      frame.removeEventListener('pointercancel', up);
      if (p.crop.w < MIN || p.crop.h < MIN) p.crop = start;
      paint();
    };
    frame.addEventListener('pointermove', move);
    frame.addEventListener('pointerup', up);
    frame.addEventListener('pointercancel', up);
  }

  // A turn starts the crop again: a box drawn on the old shape means nothing
  // on the new one. A flip mirrors it, which does.
  const turn = (by) => () => { p.turns = (p.turns + by + 4) % 4; p.crop = FULL(); redraw(); };
  const flip = (axis) => () => {
    if (axis === 'x') {
      p.flipX = !p.flipX;
      p.crop.x = 1 - p.crop.x - p.crop.w;
    } else {
      p.flipY = !p.flipY;
      p.crop.y = 1 - p.crop.y - p.crop.h;
    }
    redraw();
  };
  const slider = (key, label) => {
    const input = h('input', {
      type: 'range', min: '40', max: '160', step: '1', 'aria-label': label,
      oninput: (e) => { p[key] = Number(e.currentTarget.value); paint(); },
    });
    input.value = String(p[key]);
    return h('label', { class: 'photo-slider' }, h('span', { text: label }), input);
  };
  const sliders = [slider('light', 'Light'), slider('punch', 'Punch')];

  p.node = h('div', { class: 'photo-editor' },
    h('div', { class: 'pad row wrap photo-tools' },
      h('button', { class: 'quiet tiny', text: '↺ Turn left', onclick: turn(-1) }),
      h('button', { class: 'quiet tiny', text: '↻ Turn right', onclick: turn(1) }),
      h('button', { class: 'quiet tiny', text: '⇆ Flip', onclick: flip('x') }),
      h('button', { class: 'quiet tiny', text: '⇅ Flip over', onclick: flip('y') }),
      h('button', {
        class: 'quiet tiny', text: 'Start again',
        onclick: () => {
          Object.assign(p, {
            img: p.source, turns: 0, flipX: false, flipY: false, crop: FULL(), light: 100, punch: 100,
          });
          for (const s of sliders) s.querySelector('input').value = '100';
          redraw();
        },
      })),
    h('div', { class: 'pad row wrap photo-tools' }, ...sliders),
    h('p', { class: 'pad hint muted', text: 'Drag a box over the part to keep, then press Crop. Drag its corners to change it.' }),
    h('div', { class: 'photo-stage' }, frame),
    h('div', { class: 'pad row' },
      cropButton,
      h('button', { class: 'filled', text: 'Save', onclick: () => save() }),
      h('button', { class: 'quiet', text: 'Never mind', onclick: () => { stopPhoto(); render(); } })));
  redraw();
  return p.node;
}
