// A gallery's things, looked at (public/gallery.js): a card opens its thing
// as big as the pane allows, with its name and all of what it says under it;
// ‹ and › step to the one before and after, round from the end to the start;
// Escape or ✕ goes back to the cards, where what it says is cut to two lines.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, withClass, press, textOf } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S } = await import('../public/main.js');
const { renderGalleryMode } = await import('../public/gallery.js');

const thing = (id, caption = '') => ({
  id, kind: 'image', name: `Thing ${id}`, caption, size: 10, by: 'Dann', src: `/x/${id}`,
});

function inGallery() {
  Object.assign(S, {
    slug: 'pics', mode: 'gallery', galleryOpen: null, galleryWords: false, galleryDesign: false,
    photo: null, dialog: null, menu: null,
    project: {
      kind: 'gallery', archived: false, mine: true, open_edit: false, agents: [], messages: [],
      gallery: {
        blurb: '', look: {}, hero_item: null, share_token: null,
        items: [thing(1, 'A long day at the beach, with the red flag up.'), thing(2), thing(3)],
      },
    },
  });
}

test('a card opens its thing, with its name and all of its words', () => {
  inGallery();
  const tree = renderGalleryMode();
  const cards = withClass(tree, 'gallery-card');
  assert.equal(withClass(cards[0], 'ccap')[0].textContent, 'A long day at the beach, with the red flag up.');
  press(cards[0]);
  assert.equal(S.galleryOpen, 1);
  const open = renderGalleryMode();
  assert.equal(withClass(open, 'gallery-title')[0].textContent, 'Thing 1');
  assert.match(textOf(open), /red flag up/);
});

test('‹ and › go round from one end to the other, and ✕ goes back', () => {
  inGallery();
  S.galleryOpen = 1;
  press(withClass(renderGalleryMode(), 'prev')[0]);
  assert.equal(S.galleryOpen, 3, 'before the first is the last');
  press(withClass(renderGalleryMode(), 'next')[0]);
  assert.equal(S.galleryOpen, 1, 'after the last is the first');
  const close = withClass(renderGalleryMode(), 'icon').find((b) => b.textContent === '✕');
  press(close);
  assert.equal(S.galleryOpen, null);
});
