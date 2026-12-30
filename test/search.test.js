// The search (public/search.js, spec/ §6): one box over everything, which
// finds what somebody wants to *do* as well as things by name. Three things
// are held here: that the matching lands on a kid's words and their typos,
// that an action nobody may take is not offered, and that a hit is pressed
// the way every opener is — returning its promise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, textOf, pressable, press, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.fetch = async () => new Response('{}', { headers: { 'content-type': 'application/json' } });

const { S } = await import('../public/main.js');
const {
  find, searchActions, renderSearch, litTab, openSearch, closeSearch, searchButton,
} = await import('../public/search.js');
const { renderTabs } = await import('../public/chat.js');

function studio({ project = {}, files = [] } = {}) {
  S.me = { id: 1, display_name: 'Dann', alias: 'Captain', admin: false };
  S.people = [{ id: 1, display_name: 'Dann', alias: 'Alias 1' }, { id: 2, display_name: 'Robin', alias: 'Sparrow' }];
  S.projects = [
    { slug: 'tale', name: 'A Tale', kind: 'game', mine: true, originator: true },
    { slug: 'rock-sweeper', name: 'Rock Sweeper', kind: 'game', open_edit: true },
    { slug: 'talk', name: 'Lunch', kind: 'chat' },
    { slug: 'trip', name: 'Summer trip', kind: 'gallery', archived: true },
  ];
  S.project = {
    slug: 'tale', name: 'A Tale', kind: 'game', type: null, can_edit: true, archived: false, open_edit: 1,
    published: false, mine: true, originator: true, agents: [], messages: [], play_url: 'http://games/tale/',
    ...project,
  };
  S.slug = 'tale';
  S.mode = 'overview';
  S.room = false;
  S.files = files.map((path) => ({ path }));
  S.chats = [
    { id: 1, name: 'Humans only', bots: false },
    { id: 3, name: 'Building', bots: true, builder: true },
  ];
  S.chat = S.chats[1];
  S.find = null;
  S.dialog = null;
  S.menu = null;
}

const titles = (asked) => find(asked, searchActions()).map((a) => a.title);

test('it finds what somebody wants to do, in their words', () => {
  studio({ files: ['studio/grid.js', 'config/level.js'] });
  assert.equal(titles('draw')[0], 'Draw a picture');
  assert.equal(titles('i want to draw a monster')[0], 'Draw a picture', 'the small words say nothing');
  assert.equal(titles('undo')[0], 'Go back to an old version');
  assert.equal(titles('lava')[0], 'Make a new kind of square');
  assert.equal(titles('log out')[0], 'Sign out');
  assert.equal(titles('who is winning')[0], 'See the scores');
  assert.deepEqual(titles(''), [], 'nothing typed, nothing found');
});

test('a typo still lands, and so does the start of a word', () => {
  studio();
  assert.equal(titles('pictuer')[0], 'Draw a picture');
  assert.equal(titles('wardrob')[0], 'Open your wardrobe');
  assert.equal(titles('versoin')[0], 'Go back to an old version');
  assert.deepEqual(titles('zzqx'), []);
});

// The pills were named for the senses until 2026-12-28, and somebody who
// learnt them types those.
test('the pills’ old names find the pages they were', () => {
  studio();
  const where = (asked) => find(asked, searchActions())[0]?.where;
  assert.equal(where('see'), 'Pictures');
  assert.equal(where('hear'), 'Sounds');
  assert.equal(where('touch'), 'Controls');
  assert.equal(where('recall'), 'Versions');
});

test('everything is found by its name: a game, a chat, a gallery, a person by either name', () => {
  studio();
  const hit = (asked) => find(asked, searchActions())[0];
  assert.equal(hit('rock sweeper').title, 'Rock Sweeper');
  assert.equal(hit('rock sweeper').where, 'Games');
  assert.equal(hit('lunch').where, 'Chats');
  assert.equal(hit('summer').what, 'Archived', 'and says which group it is in');
  assert.equal(hit('robin').title, 'Robin');
  assert.equal(hit('sparrow').title, 'Robin', 'by the alias');
  assert.equal(hit('captain').what, 'You', 'your own alias is the one you just set');
  assert.ok(!searchActions().some((a) => a.title === 'A Tale'), 'not the game you are in');
});

// What may not be pressed is left out, as it is everywhere else.
test('an action somebody may not take is not offered', () => {
  const has = (title) => searchActions().some((a) => a.title === title);
  studio();
  for (const title of ['Draw a picture', 'Rename the game', 'Put the game away', 'Let somebody help make it', 'Add multiplayer']) {
    assert.ok(has(title), title);
  }
  assert.ok(!has('Paint a level'), 'no grid library, no level');
  assert.ok(!has('Set a playtime'), 'not played together');
  assert.ok(!has('Decorate the tree'), 'out of season');

  studio({ project: { can_edit: false, mine: false, originator: false } });
  for (const title of ['Draw a picture', 'Rename the game', 'Put the game away', 'Let somebody help make it', 'Add multiplayer']) {
    assert.ok(!has(title), `somebody else’s game: no ${title}`);
  }
  assert.ok(has('Make a copy of the game'), 'a fork is anybody’s');
  assert.ok(has('Go back to an old version'), 'and looking is');

  studio({ files: ['studio/grid.js', 'studio/multiplayer.js'] });
  assert.ok(has('Paint a level'));
  assert.ok(has('Set a playtime'));
  assert.ok(!has('Add multiplayer'), 'it is in already');

  S.project = null;
  S.slug = null;
  assert.ok(!has('Draw a picture'), 'no game open: only the studio’s own');
  assert.ok(has('Start a new game'));
});

test('the box opens on the things people do, and what is typed is answered with the Builder last', () => {
  studio();
  assert.ok(pressable(searchButton()));
  openSearch();
  let tree = renderSearch();
  assert.deepEqual(conventionBreaks(tree), []);
  assert.deepEqual(withClass(tree, 'section-label').map(textOf), ['Things people do']);
  const shown = () => withClass(tree, 'search-hit').map((n) => textOf(withClass(n, 'lately-name')[0]));
  assert.deepEqual(shown(), [
    'Draw a picture', 'Ask the Builder', 'Try the tweaks', 'Copy the link', 'Go back to an old version', 'Start a new game',
  ], 'the most done, of what is on offer: no level in this game, so none to paint');
  assert.ok(shown().length <= 6);
  for (const hit of withClass(tree, 'search-hit')) assert.ok(pressable(hit));
  const box = all(tree).find((n) => n.tag === 'input');
  assert.ok(box.attrs.id, '⚠️ a field with no id loses its place on every render');

  box.handlers.get('input')({ currentTarget: { value: 'draw' } });
  tree = renderSearch();
  assert.equal(withClass(tree, 'section-label').length, 0);
  assert.equal(shown()[0], 'Draw a picture');
  assert.equal(shown().at(-1), 'Ask the Builder: “draw”');
  assert.equal(textOf(withClass(withClass(tree, 'search-hit')[0], 'search-path')[0]), 'Edit › Pictures', 'where it is');
  assert.ok(hasClass(withClass(tree, 'search-hit')[0], 'tint-edit'));

  S.find = { text: 'zzqx', at: 0 };
  tree = renderSearch();
  assert.match(textOf(tree), /Nothing goes by that name\. The Builder might know\./);
  assert.deepEqual(shown(), ['Ask the Builder: “zzqx”']);

  // Nobody to ask in a game that is not yours to change.
  studio({ project: { can_edit: false, mine: false, originator: false } });
  S.find = { text: 'zzqx', at: 0 };
  tree = renderSearch();
  assert.deepEqual(shown(), []);
  closeSearch();
  assert.equal(S.find, null);
});

test('the arrows move the lit hit, which rings its tab; Enter and a press both go there', async () => {
  studio();
  S.find = { text: 'draw', at: 0 };
  const key = (name) => all(renderSearch()).find((n) => n.tag === 'input')
    .handlers.get('keydown')({ key: name, preventDefault() {} });
  const on = () => withClass(renderSearch(), 'search-hit').findIndex((n) => hasClass(n, 'on'));
  assert.equal(on(), 0);
  assert.equal(litTab(), 'edit');
  assert.deepEqual(withClass(renderTabs(S.project), 'tab').filter((t) => hasClass(t, 'ring')).map(textOf), ['Edit']);
  key('ArrowUp');
  assert.equal(on(), 0, 'held at the top');
  for (let i = 0; i < 9; i += 1) key('ArrowDown');
  assert.equal(on(), withClass(renderSearch(), 'search-hit').length - 1, 'and at the foot: the Builder');
  assert.equal(litTab(), 'chat');

  S.find = { text: 'old version', at: 0 };
  const going = key('Enter');
  assert.equal(typeof going?.then, 'function', '⚠️ returned: a hit opens a place (spec/ §17)');
  await going;
  assert.equal(S.mode, 'versions');
  assert.equal(S.find, null, 'the box shuts on the way');
  assert.equal(litTab(), null);
  assert.equal(withClass(renderTabs(S.project), 'tab').filter((t) => hasClass(t, 'ring')).length, 0);

  S.find = { text: 'scores', at: 0 };
  await press(withClass(renderSearch(), 'search-hit')[0]);
  assert.equal(S.mode, 'scores');
});

test('a dialog’s way in opens the dialog, on the page it belongs to', async () => {
  studio();
  S.find = { text: 'rename', at: 0 };
  await press(withClass(renderSearch(), 'search-hit')[0]);
  assert.equal(S.dialog?.kind, 'rename');
  S.dialog = null;
  S.find = { text: 'new game', at: 0 };
  await press(withClass(renderSearch(), 'search-hit')[0]);
  assert.deepEqual(S.dialog, { kind: 'new-project', what: 'game' });
  S.dialog = null;
});
