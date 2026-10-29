// Two rules about the mode pills (public/main.js, openMode; spec/ §17).
// Leaving a mode closes its file — left open behind the chat, a quiz's file
// was read again on every change to it and said so from under a chat when
// the studio could not be reached. And the pill you are on, pressed again,
// is the way back to how the mode opens, nothing in it chosen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S, openMode } = await import('../public/main.js');

function inGame(type = null, extra = {}) {
  Object.assign(S, {
    slug: 'frog', project: { kind: 'game', type, agents: [], messages: [] },
    chats: [], chat: null, open: null, draw: null, sound: null, dialog: null,
    galleryOpen: null, galleryDesign: false, ...extra,
  });
}

test('leaving a mode closes its file, and unsaved text asks first', async () => {
  inGame(null, { mode: 'code', open: { path: 'js/game.js', dirty: false } });
  await openMode('chat');
  assert.equal(S.mode, 'chat');
  assert.equal(S.open, null);

  inGame(null, { mode: 'code', open: { path: 'js/game.js', dirty: true } });
  await openMode('chat');
  assert.equal(S.dialog?.kind, 'close-file', 'the question the ✕ asks');
  assert.equal(S.mode, 'code', 'and nowhere yet');
  assert.equal(S.open.path, 'js/game.js');
});

test('the pill you are on goes back to how its mode opens', async () => {
  inGame(null, { mode: 'code', open: { path: 'js/game.js', dirty: false } });
  await openMode('code');
  assert.equal(S.mode, 'code');
  assert.equal(S.open, null, 'no file');

  inGame('racing', { mode: 'track', track: { selected: 2 } });
  await openMode('track');
  assert.equal(S.track.selected, null, 'no point picked');

  Object.assign(S, {
    slug: 'pics', mode: 'gallery', galleryOpen: 5, galleryDesign: true, open: null,
    project: { kind: 'gallery', type: null, agents: [], messages: [], gallery: { items: [] } },
  });
  await openMode('gallery');
  assert.equal(S.galleryOpen, null, 'no thing open');
  assert.equal(S.galleryDesign, false);
});
