// Two rules about the mode pills (public/main.js, openMode; spec/ §17).
// Leaving a mode closes its file — left open behind the chat, a quiz's file
// was read again on every change to it and said so from under a chat when
// the studio could not be reached. And the pill you are on, pressed again,
// is the way back to how the mode opens, nothing in it chosen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, textOf } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S, openMode } = await import('../public/main.js');
const { renderQuizEditor } = await import('../public/quiz-form.js');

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

test('Speak pressed reads the room, on the pill and in the sidebar', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(url); return new Response('{}'); };
  const row = { slug: 'pics', kind: 'gallery', unread: true, mentions: 0 };
  Object.assign(S, {
    slug: 'pics', mode: 'gallery', open: null, projects: [row],
    chats: [{ id: 7, unread: true, mentions: 0 }], chat: { id: 7 },
    project: {
      kind: 'gallery', type: null, agents: [], messages: [], unread: true, mentions: 0, gallery: { items: [] },
    },
  });
  await openMode('chat');
  assert.equal(S.chats[0].unread, false);
  assert.equal(row.unread, false, 'the sidebar\'s dot');
  assert.ok(seen.includes('/api/projects/pics/chats/7/seen'));
});

// "Racer": a quiz whose questions were deleted. The pill asked the studio for
// the file and said "Could not open config/questions.js" (2026-12-27).
test('Questions over no file asks for nothing and says so in the pane', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(url); return new Response('{"error":"not found"}', { status: 404 }); };
  inGame('quiz', { mode: 'chat', files: [{ path: 'js/game.js', text: true }], banner: null });
  await openMode('quiz');
  assert.equal(S.mode, 'quiz');
  assert.deepEqual(seen.filter((url) => String(url).includes('/files/')), [], 'no file was asked for');
  assert.equal(S.banner, null, 'and nothing went wrong');
  assert.match(textOf(renderQuizEditor()), /There is no config\/questions\.js in this game/);

  // With the file there, the pill still opens it.
  inGame('quiz', { mode: 'chat', files: [{ path: 'config/questions.js', text: true }], banner: null });
  await openMode('quiz');
  assert.ok(seen.some((url) => String(url).includes('/files/config/questions.js')));
});

// A game's Share was a page until 2026-12-28. Its link is on the Overview
// now, so that is what an address or a browser remembering it means — and a
// gallery's Share, which is still a page, is still itself.
test('an old address for a game’s Share opens its Overview', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => new Response('{"commits":[],"total":0}');
  inGame(null, { mode: 'chat', files: [] });
  await openMode('share');
  assert.equal(S.mode, 'overview');

  Object.assign(S, {
    slug: 'pics', mode: 'gallery', open: null,
    project: { kind: 'gallery', type: null, agents: [], messages: [], gallery: { items: [] } },
  });
  await openMode('share');
  assert.equal(S.mode, 'share');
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
