// The row of tabs over a game, and the bar over a page inside one
// (public/chat.js, renderTabs and subBar; spec/ §6). Four tabs, each lit when
// anything inside it is on screen; a page inside a tab says what it is and
// has the way back to its tab. How the row sits — over the centre on a wide
// screen, along the foot of a phone — is the browser's to judge; what each
// control says it does, and that nothing in it is greyed, is this file's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, textOf, pressable, press, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.requestAnimationFrame = () => 0;
globalThis.fetch = async () => new Response('{}', { headers: { 'content-type': 'application/json' } });

const { S, openMode } = await import('../public/main.js');
const { renderTabs, subBar, renderChat } = await import('../public/chat.js');
const { modesFor, tabsFor } = await import('../public/game-types.js');
const { renderPlayerControls } = await import('../public/preview-player.js');

const GAME = { kind: 'game', type: 'visual-novel' };

function inGame({ mode = 'overview', project = GAME, mentions = 0, room = false, unread = false } = {}) {
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  S.project = {
    slug: 'tale', name: 'A Tale', can_edit: true, archived: false, open_edit: 1,
    published: false, mine: true, originator: true, agents: [], messages: [], mentions, unread,
    dressing: { hero: true, icon: true }, plan: null, playtimes: [], authors: [],
    ...project,
  };
  S.projects = [S.project];
  S.slug = 'tale';
  S.mode = mode;
  S.room = room;
  S.narrowPane = 'chat';
  S.chats = [{ id: 1, name: 'Building', bots: true, builder: true }];
  S.chat = S.chats[0];
  S.files = [];
  S.history = [];
  S.worn = new Map();
  S.open = null;
  S.find = null;
  S.menu = null;
  S.dialog = null;
  return S.project;
}

const tabs = (how) => withClass(renderTabs(inGame(how)), 'tab');
const lit = (row) => row.filter((t) => hasClass(t, 'on')).map((t) => textOf(withClass(t, 'tab-name')[0]));

test('four tabs, each a tile of its own colour over its name, saying what is behind it', () => {
  const row = tabs();
  assert.deepEqual(row.map((t) => textOf(withClass(t, 'tab-name')[0])), ['Overview', 'Chat', 'Edit', 'Test']);
  for (const [i, tab] of row.entries()) {
    assert.ok(pressable(tab));
    assert.equal(withClass(tab, 'tile').length, 1);
    assert.equal(tab.attrs.title, tabsFor(S.project)[i].what, 'the words under the pointer');
  }
  assert.deepEqual(row.map((t) => t.className.match(/tint-(\w+)/)[1]), ['overview', 'chat', 'edit', 'play']);
  assert.deepEqual(conventionBreaks(renderTabs(S.project)), []);
});

// A page inside a tab keeps its tab lit: Pictures is in Edit, Versions in
// the Overview — which is the whole of how somebody knows where they are.
test('the tab that holds the page on screen is the one lit, and only it', () => {
  for (const mode of modesFor(GAME)) {
    const row = tabs({ mode: mode.id });
    const want = tabsFor(GAME).find((t) => t.id === mode.tab).label;
    assert.deepEqual(lit(row), [want], `${mode.label} is in ${want}`);
    assert.deepEqual(row.filter((t) => t.attrs['aria-current'] === 'page').length, 1);
  }
});

test('a tab pressed opens it — from a page inside it too, which is the way back', async () => {
  const [, , edit] = tabs({ mode: 'pics' });
  const going = press(edit);
  assert.equal(typeof going?.then, 'function', '⚠️ returned: a page reads before it shows (spec/ §17)');
  await going;
  assert.equal(S.mode, 'edit');
  await press(withClass(renderTabs(S.project), 'tab')[3]);
  assert.equal(S.mode, 'play');
});

test('nothing in the row or the bars is greyed out', () => {
  for (const mode of ['overview', 'story', 'play', 'versions']) {
    inGame({ mode });
    for (const tree of [renderTabs(S.project), subBar(S.project)]) {
      for (const node of all(tree ?? [])) assert.equal(node.disabled, undefined, `${node.tag}.${node.className}`);
    }
  }
});

test('a gallery has three tabs; a chat project is one room and no row', () => {
  const gallery = tabs({ mode: 'gallery', project: { kind: 'gallery', type: null, gallery: { items: [] } } });
  assert.deepEqual(gallery.map((t) => textOf(withClass(t, 'tab-name')[0])), ['Gallery', 'Chat', 'Share']);
  assert.deepEqual(lit(gallery), ['Gallery']);
  inGame({ mode: 'chat', project: { kind: 'chat', type: null } });
  assert.equal(renderTabs(S.project), null);
  assert.equal(subBar(S.project), null);
});

// A mark on Chat means somebody is waiting in a room that is not on screen;
// in a room it is being read, so there is nothing waiting to say.
test('Chat wears the game’s mark while no room is up, and never another tab', () => {
  const marks = (row) => row.map((t) => withClass(t, 'called').length + withClass(t, 'unread').length);
  assert.deepEqual(marks(tabs({ mentions: 2 })), [0, 1, 0, 0]);
  assert.equal(withClass(tabs({ mentions: 2 })[1], 'called')[0].textContent, '@2');
  assert.deepEqual(marks(tabs({ unread: true })), [0, 1, 0, 0], 'a dot for something said');
  assert.deepEqual(marks(tabs({ mode: 'chat', room: false, mentions: 2 })), [0, 1, 0, 0], 'on the cards it still waits');
  assert.deepEqual(marks(tabs({ mode: 'chat', room: true, mentions: 2 })), [0, 0, 0, 0], 'none while a room is up');
  assert.deepEqual(marks(tabs()), [0, 0, 0, 0]);
});

/* A page inside a tab ------------------------------------------------------- */

test('a page inside a tab says what it is, with the way back to its tab; a tab itself has no such bar', async () => {
  for (const tab of tabsFor(GAME)) {
    inGame({ mode: tab.id });
    assert.equal(subBar(S.project), null, `${tab.label} is a tab`);
  }
  for (const [mode, title, back] of [
    ['pics', 'Pictures', 'Edit'], ['hear', 'Sounds', 'Edit'], ['code', 'Files', 'Edit'],
    ['story', 'Write', 'Edit'], ['achievements', 'Achievements', 'Edit'],
    ['versions', 'Versions', 'Edit'], ['scores', 'Scores', 'Overview'], ['wizard', 'Wizard', 'Overview'],
  ]) {
    inGame({ mode });
    const bar = subBar(S.project);
    assert.equal(textOf(withClass(bar, 'sub-title')[0]), title);
    const [button] = withClass(bar, 'back');
    assert.equal(button.attrs['aria-label'], `Back to ${back}`);
    assert.equal(button.attrs.title, `Back to ${back}`);
    assert.equal(withClass(bar, 'tile').length, 1, 'the page’s own picture, in its tab’s colour');
  }
  inGame({ mode: 'versions' });
  const going = press(withClass(subBar(S.project), 'back')[0]);
  assert.equal(typeof going?.then, 'function', '⚠️ it opens a place');
  await going;
  assert.equal(S.mode, 'edit', 'a game’s versions are a page of Edit');
});

/* The bar over it all --------------------------------------------------------- */

// A game's choices are its Overview's now, so its bar has no ··· — the name,
// what state it is in, and the search. A gallery and a chat project have no
// Overview and keep theirs.
test('the bar over a game is its name and the search; its choices are the Overview’s', () => {
  inGame({ mode: 'play', project: { ...GAME, open_edit: 0, archived: true } });
  const [bar] = withClass(renderChat(), 'game-bar');
  assert.equal(textOf(withClass(bar, 'title')[0]), 'A Tale');
  assert.equal(withClass(bar, 'lock').length, 1, 'closed to its editors: a state');
  assert.ok(!pressable(withClass(bar, 'lock')[0]));
  assert.equal(textOf(withClass(bar, 'tag')[0]), 'archived');
  assert.equal(withClass(bar, 'more').length, 0);
  assert.equal(withClass(bar, 'search-button').length, 1);
  assert.equal(withClass(bar, 'menu-button').length, 1, 'the way to the rest of the studio, on a phone');
  for (const node of all(bar)) assert.equal(node.disabled, undefined);

  inGame({ mode: 'chat', project: { kind: 'chat', type: null } });
  const [chatBar] = withClass(renderChat(), 'game-bar');
  assert.equal(withClass(chatBar, 'more').length, 1, 'a chat keeps its ···');
});

test('⚠️ the pane says which tab it is in, which is what its colour is read from', () => {
  for (const [mode, tab] of [
    ['overview', 'overview'], ['wizard', 'overview'], ['versions', 'edit'], ['pics', 'edit'], ['play', 'play'],
  ]) {
    inGame({ mode });
    assert.ok(hasClass(renderChat(), `tab-${tab}`), `${mode} → tab-${tab}`);
  }
});

/* Test's controls -------------------------------------------------------------- */

// Under the game: the one pressed most as the big round one, every speed in
// a row with the one running lit, and each of the rest a picture over its
// word (preview-player.js). They were a row of glyphs — ⏸ ⏭ 🤖 📌 — and a
// speed that went round on a press.
test('Test’s controls say what they are: Pause, the speeds, and a word under every tool', () => {
  inGame({ mode: 'play' });
  S.player = { paused: false, speed: 1, robot: false, broke: null };
  const row = () => renderPlayerControls().filter(Boolean);
  const words = () => row().filter((n) => hasClass(n, 'tool')).map(textOf);
  assert.deepEqual(words(), ['Robot', 'Pin', 'Picture']);
  for (const tool of row().filter((n) => hasClass(n, 'tool'))) {
    assert.ok(pressable(tool));
    assert.ok(tool.attrs.title, `${textOf(tool)} says what it does`);
  }
  const [pause] = row();
  assert.ok(hasClass(pause, 'pause'));
  assert.equal(pause.attrs['aria-label'], 'Pause the game');
  assert.equal(row().filter((n) => hasClass(n, 'frame-step')).length, 0, 'a frame at a time is for a paused game');

  const speeds = () => withClass(row().find((n) => hasClass(n, 'speeds')), 'speed');
  assert.ok(speeds().length >= 4);
  assert.deepEqual(speeds().filter((s) => hasClass(s, 'on')).map((s) => s.attrs['aria-pressed']), ['true'], 'one is running');
  const slowest = speeds()[0];
  press(slowest);
  assert.equal(textOf(speeds().find((s) => hasClass(s, 'on'))), textOf(slowest), 'pressed, it is the one');
  S.player.speed = 1;

  press(pause);
  assert.equal(S.player.paused, true);
  assert.equal(row()[0].attrs['aria-label'], 'Carry on');
  assert.equal(row().filter((n) => hasClass(n, 'frame-step')).length, 1);
  // Somebody looking at a game that is not theirs has no camera to press.
  S.project.can_edit = false;
  assert.deepEqual(words(), ['Robot', 'Pin']);
  S.player.paused = false;
});

// A thread never said when anything in it was said. Now each message does,
// quietly, beside who said it — roughly, with the moment under the pointer.
test('a message says when it was said, beside who said it', () => {
  inGame({ mode: 'chat', room: true });
  const hours = (n) => new Date(Date.now() - n * 60 * 60 * 1000).toISOString();
  S.project.messages = [
    { id: 1, kind: null, user_id: 1, agent_id: null, user_name: 'Dann', body: 'make it faster', created_at: hours(50), reactions: [] },
    { id: 2, kind: null, user_id: 2, agent_id: null, user_name: 'Robin', body: 'and louder', created_at: hours(2.5), reactions: [] },
    { id: 3, kind: null, user_id: 1, agent_id: null, user_name: 'Dann', body: 'yes', created_at: hours(0.1), reactions: [] },
  ];
  const when = withClass(renderChat(), 'msg').map((m) => withClass(m, 'when')[0]);
  assert.deepEqual(when.map(textOf), ['2 days ago', '2 hours ago', 'recently']);
  for (const node of when) {
    assert.equal(node.parent ? hasClass(node.parent, 'from') : true, true);
    assert.ok(node.attrs.title, 'the moment itself, under the pointer');
  }
  S.project.messages = [];
});

test('the tab you are on, pressed again, goes back to how it opens', async () => {
  inGame({ mode: 'code' });
  S.open = { path: 'js/game.js', dirty: false };
  await openMode('code');
  assert.equal(S.open, null);
  assert.equal(S.mode, 'code');
});
