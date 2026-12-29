// Leaving a project for a page that is not a place — your wardrobe, the
// tree, somebody's page (public/main.js, openProject's `paint: false`).
// With nothing open the centre is a place's cards, and for a moment that is
// what was painted: a press on your face flashed the Games page and then
// your wardrobe. Every render from the press to the page is watched here,
// and none of them may be a place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, all, hasClass } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
const root = install();
globalThis.requestAnimationFrame = () => 0;
// Every page here asks for its own data; none of it matters to what is painted first.
globalThis.fetch = async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });

const { S, openProject, composerBox } = await import('../public/main.js');
const { openWardrobe } = await import('../public/wardrobe.js');
const { openDecorations } = await import('../public/decorations.js');
const { openPerson } = await import('../public/person.js');

// The centre pane of every render, by its classes.
const painted = [];
const append = root.append;
root.append = (...kids) => {
  append(...kids);
  const pane = all(kids).find((n) => hasClass(n, 'pane') && hasClass(n, 'chat'));
  if (pane) painted.push(pane.className);
};

function inGame() {
  S.loading = false;
  S.me = {
    id: 1, display_name: 'Dann', admin: false, avatar: {}, look: {}, decorating: true,
  };
  S.project = {
    slug: 'tank', name: 'Tank', kind: 'game', type: null, can_edit: true, archived: false, mine: true,
    originator: true, agents: [], messages: [], authors: [], playtimes: [], dressing: {}, plan: null,
  };
  S.projects = [S.project];
  S.slug = 'tank';
  S.mode = 'overview';
  S.chats = [];
  S.chat = null;
  S.files = [];
  S.history = [];
  S.people = [];
  S.agents = [];
  S.worn = new Map();
  S.wardrobe = null;
  S.person = null;
  S.decorations = null;
  S.narrowPane = 'chat';
  painted.length = 0;
}

for (const [name, open, page] of [
  ['your wardrobe', () => openWardrobe(), 'wardrobe'],
  ['the tree', () => openDecorations(), 'decorations'],
  ['somebody’s page', () => openPerson(2), 'person-page'],
]) {
  test(`${name} opens from a game with no place page painted on the way`, async () => {
    inGame();
    await open();
    assert.ok(painted.length, 'something was painted');
    assert.deepEqual(painted.filter((c) => /\bplace\b/.test(c)), [], 'never a place’s cards');
    for (const pane of painted) assert.match(pane, new RegExp(`\\b${page}\\b`));
    assert.equal(S.project, null, 'and the game was left');
  });
}

// A project that will not open — a dead link followed, the connection gone —
// used to leave the one behind it half closed: its editors emptied and its
// mode moved on the way out, before the studio had been asked, so Write said
// *Reading the story…* until the game was opened again. Nothing of the
// project on screen is touched until the next one has answered.
test('a project that will not open leaves the one on screen as it was', async () => {
  inGame();
  const achievements = {
    text: '', etag: 'e', model: { entries: [] }, dirty: false,
  };
  S.achievements = achievements;
  S.mode = 'achievements';
  S.unsent = new Map([['dead', 'words for another game']]);
  composerBox.value = 'half a thought';

  await openProject('dead');
  assert.equal(S.slug, 'tank', 'still in the game it was in');
  assert.equal(S.achievements, achievements, 'its editors are not emptied');
  assert.equal(S.mode, 'achievements', 'nor its page changed');
  assert.equal(composerBox.value, 'half a thought', 'nor the words in its box swapped');
  assert.match(S.banner.message, /does not exist/);
});
