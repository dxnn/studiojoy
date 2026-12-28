// The games list's groups (spec/ §6): five of them, Archived last, each
// folding away behind its own heading, Archived folded to begin with. The
// four things worth holding are that an archived game leaves the other
// groups whatever else is true of it, that folding is remembered, that a
// filter can never hide a match behind a shut heading, and that within a
// group the game that changed last comes first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, pressable, press, textOf,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` and the stored rail width on the
// way in — and a real store, because what is remembered is half of this.
install();
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

const { S } = await import('../public/main.js');
const { renderSidebar, lastSaid } = await import('../public/sidebar.js');

const game = (slug, extra) => ({
  slug, name: slug, kind: 'game', mine: false, open_edit: false, archived: false,
  authors: [], preview: '', unread: false, mentions: 0, ...extra,
});

const GAMES = [
  game('tank', { mine: true, originator: true }),
  game('pong', { mine: true }),
  game('kart', { open_edit: true }),
  game('maze'),
  game('old-tank', { mine: true, originator: true, archived: true }),
  game('old-maze', { archived: true }),
];

function open({ find = '', projects = GAMES } = {}) {
  S.me = { id: 1, display_name: 'Dann', admin: false };
  S.projects = projects;
  S.icons = new Map();
  S.people = [];
  S.agents = [];
  S.sideTab = 'games';
  S.sideFind = find;
  S.sidebar = true;
  S.narrowPane = null;
  S.slug = null;
  S.project = null;
  return renderSidebar();
}

const headings = (tree) => all(tree)
  .filter((n) => hasClass(n, 'section-label'))
  .map((n) => withClass(n, 'glabel')[0]?.textContent ?? n.textContent);

const names = (tree) => withClass(tree, 'iname').map((n) => n.textContent);

test('five groups, Archived last', () => {
  store.clear();
  assert.deepEqual(headings(open()), [
    'Games you started', 'Games you helped', 'Games you can help', 'Other games', 'Archived games',
  ]);
});

// ⚠️ Started and helped were one group, *Yours*, until 2026-12-28. Helped is
// a hand in somebody else's game: one of its editors, or — `helped`, from
// the studio — somebody who has asked its builder for something, whether or
// not the game is still open to them. Never the game you made yourself.
test('a game you helped is one somebody else started', () => {
  store.clear();
  const tree = open({
    projects: [
      game('made', { mine: true, originator: true, helped: true }),
      game('edits', { mine: true }),
      game('asked', { open_edit: true, helped: true }),
      game('asked-once', { helped: true }),
      game('could', { open_edit: true }),
      game('theirs'),
    ],
  });
  assert.deepEqual(names(tree), ['made', 'edits', 'asked', 'asked-once', 'could', 'theirs']);
  assert.deepEqual(
    withClass(tree, 'group-head').map((head) => `${textOf(withClass(head, 'glabel')[0])} ${textOf(withClass(head, 'gcount')[0])}`),
    ['Games you started 1', 'Games you helped 3', 'Games you can help 1', 'Other games 1'],
  );
});

// A list of galleries says galleries, and folds apart from the games.
test('galleries are grouped the same way, under their own noun', () => {
  store.clear();
  store.set('gs.group-mine', 'closed');
  const projects = [
    game('trip', { kind: 'gallery', mine: true, originator: true }),
    game('pets', { kind: 'gallery', helped: true }),
    game('old', { kind: 'gallery', archived: true }),
  ];
  open({ projects });
  S.sideTab = 'galleries';
  const tree = renderSidebar();
  assert.deepEqual(headings(tree), ['Galleries you started', 'Galleries you helped', 'Archived galleries']);
  assert.deepEqual(names(tree), ['trip', 'pets'], 'the games’ folding is not theirs');
  S.sideTab = 'games';
});

// The four groups above Archived are about what you may do to a game. There
// is nothing you may do to an archived one, so being yours does not keep it
// up there — which is what the italic rows scattered through them were.
test('an archived game is only ever in Archived', () => {
  store.clear();
  assert.deepEqual(names(open()), ['tank', 'pong', 'kart', 'maze']);
  store.set('gs.group-archived', 'open');
  assert.deepEqual(names(open()), ['tank', 'pong', 'kart', 'maze', 'old-tank', 'old-maze']);
});

test('Archived is shut to begin with and says how many are in it', () => {
  store.clear();
  const tree = open();
  const heads = withClass(tree, 'group-head');
  assert.equal(heads.length, 5, 'every heading is the control that folds it');
  for (const head of heads) assert.ok(pressable(head), 'a heading can be pressed');
  const archived = heads.at(-1);
  assert.equal(archived.attrs['aria-expanded'], 'false');
  assert.equal(withClass(archived, 'gcount')[0].textContent, '2');
  assert.equal(withClass(archived, 'caret')[0].textContent, '▸');
});

test('a group folded away is remembered, and so is one opened', () => {
  store.clear();
  store.set('gs.group-mine', 'closed');
  const tree = open();
  assert.deepEqual(names(tree), ['pong', 'kart', 'maze'], 'the ones you started are folded away');
  // The heading stays: it is how you get the group back, and it still counts.
  assert.deepEqual(headings(tree).slice(0, 1), ['Games you started']);
  assert.equal(withClass(withClass(tree, 'group-head')[0], 'gcount')[0].textContent, '1');
});

// A filter that hides a match is a filter that lies, and a control that
// cannot do anything should not be offered.
test('a filter opens every group and takes the folding away', () => {
  store.clear();
  store.set('gs.group-archived', 'closed');
  const tree = open({ find: 'tank' });
  assert.deepEqual(names(tree), ['tank', 'old-tank']);
  assert.deepEqual(headings(tree), ['Games you started', 'Archived games']);
  assert.equal(withClass(tree, 'group-head').length, 0, 'plain labels while filtering');
});

// The server sends the list newest made first; each group re-sorts it by
// when the game last changed, and only within itself — a busy game of
// somebody else's never climbs into Yours.
test('each group lists the most recently changed first', () => {
  store.clear();
  const at = (day) => `2026-09-0${day}T12:00:00.000Z`;
  const tree = open({
    projects: [
      game('tank', { mine: true, updated_at: at(1) }),
      game('bomb', { mine: true, updated_at: at(3) }),
      game('kart', { open_edit: true, updated_at: at(2) }),
      game('maze', { updated_at: at(2) }),
      game('pipe', { updated_at: at(4) }),
    ],
  });
  assert.deepEqual(names(tree), ['bomb', 'tank', 'kart', 'pipe', 'maze']);
});

// Published games come first in their group, faintly lit, and each half keeps
// its own most-recent-first order.
test('a group lists its published games first, each half newest first', () => {
  store.clear();
  const at = (day) => `2026-09-0${day}T12:00:00.000Z`;
  const tree = open({
    projects: [
      game('tank', { mine: true, updated_at: at(4) }),
      game('bomb', { mine: true, published: true, updated_at: at(1) }),
      game('kite', { mine: true, published: true, updated_at: at(3) }),
      game('sled', { mine: true, updated_at: at(2) }),
    ],
  });
  assert.deepEqual(names(tree), ['kite', 'bomb', 'tank', 'sled']);
  const lit = withClass(tree, 'item').filter((n) => hasClass(n, 'published'));
  assert.equal(lit.length, 2);
});

// Your face and your name at the foot are one button: both light up, and a
// press on either opens your wardrobe and turns the list to the Crew, where
// your own row is lit.
test('your avatar and your name are one button to your wardrobe, in the Crew', async () => {
  store.clear();
  const tree = open();
  const [who] = withClass(tree, 'who');
  const [button] = withClass(who, 'name');
  assert.equal(button.tag, 'button');
  assert.ok(pressable(button));
  assert.equal(withClass(button, 'avatar')[0].textContent, 'D', 'the initial, until a head is worn');
  assert.equal(withClass(button, 'name-text')[0].textContent, 'Dann');

  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { headers: { 'content-type': 'application/json' } });
  try {
    await press(button);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(S.sideTab, 'crew');
  assert.ok(S.wardrobe, 'the wardrobe is open');
  S.people = [{ id: 1, display_name: 'Dann', avatar: {} }, { id: 2, display_name: 'Robin', avatar: {} }];
  const rows = withClass(renderSidebar(), 'srow');
  assert.deepEqual(rows.filter((r) => hasClass(r, 'sel')).map((r) => withClass(r, 'hname')[0].children.at(-1).textContent), ['Dann']);
  S.wardrobe = null;
});

// The Crew is everybody lined up: a whole figure each — every piece in its
// place, the bare shape where nothing is worn — over their name.
test('the Crew shows everybody\'s whole avatar, not only a head', () => {
  store.clear();
  open();
  S.sideTab = 'crew';
  S.people = [
    { id: 1, display_name: 'Dann', avatar: {} },
    { id: 2, display_name: 'Robin', avatar: { head: 7, versions: { head: 2 } } },
  ];
  const [line] = withClass(renderSidebar(), 'crew-line');
  const cards = withClass(line, 'crew-card');
  assert.equal(cards.length, 2);
  for (const card of cards) {
    const [figure] = withClass(card, 'avatar-figure');
    assert.ok(hasClass(figure, 'crew'));
    assert.deepEqual(figure.children.map((n) => n.className), ['head', 'body', 'legs'], 'no hair worn, so none drawn');
    assert.ok(pressable(withClass(card, 'hname')[0]), 'the whole card opens their page');
  }
  assert.equal(withClass(cards[1], 'head')[0].attrs.src, '/api/gear/7/picture?v=2', 'the version its wearer sees');
});

// Both names: the alias they chose — who they are on every scoreboard — and
// under it the studio's (flipped 2026-12-27; the alias was the small one), so
// the Crew is where the two are matched up. Your own is the one you just set,
// not the list's copy of it; the row at the foot of the sidebar keeps the
// studio's name alone.
test('the Crew shows each person\'s real name under their chosen one, and finds them by either', () => {
  store.clear();
  open();
  S.sideTab = 'crew';
  S.me.alias = 'Captain';
  S.people = [
    { id: S.me.id, display_name: S.me.display_name, alias: 'Alias 1', avatar: {} },
    { id: 2, display_name: 'Robin', alias: 'Sparrow', avatar: {} },
  ];
  const names = () => withClass(renderSidebar(), 'crew-card').map((card) => withClass(card, 'hname')[0].children
    .filter((n) => n.tag === 'span').map(textOf));
  assert.deepEqual(names(), [['Captain', S.me.display_name], ['Sparrow', 'Robin']]);
  const small = withClass(renderSidebar(), 'crew-under').map(textOf);
  assert.deepEqual(small, [S.me.display_name, 'Robin'], 'the real name is the small one');
  const foot = withClass(renderSidebar(), 'who')[0];
  assert.equal(textOf(withClass(foot, 'name-text')[0]), S.me.display_name);
  assert.ok(!textOf(foot).includes('Captain'), 'the foot keeps the real name');

  S.sideFind = 'sparr';
  assert.deepEqual(names(), [['Sparrow', 'Robin']], 'found by the alias');
  S.sideFind = 'robi';
  assert.deepEqual(names(), [['Sparrow', 'Robin']], 'and by the name');
  S.sideFind = '';
  // Somebody with no alias yet is their name, once.
  S.people = [{ id: 2, display_name: 'Robin', alias: null, avatar: {} }];
  assert.deepEqual(names(), [['Robin']]);
});

// The line under a game of yours says who spoke last: You, as the thread says
// it; a person by name; every helper as Bot; the studio's own notices — a
// paused plan, a fork's first line — as Studio, even when one carries the
// builder's id.
test('the line under a game says who said the last thing', () => {
  S.me = { id: 1, display_name: 'Dann' };
  const from = (extra) => ({ kind: null, user_id: null, user_name: null, agent_id: null, ...extra });
  const line = (previewFrom) => lastSaid({ preview: 'hi', preview_from: previewFrom }, 'No messages yet');
  assert.equal(line(from({ user_id: 1, user_name: 'Dann' })), 'You: hi');
  assert.equal(line(from({ user_id: 2, user_name: 'Robin' })), 'Robin: hi');
  assert.equal(line(from({ agent_id: 7 })), 'Bot: hi');
  assert.equal(line(from({ kind: 'plan', agent_id: 7 })), 'Bot: hi');
  assert.equal(line(from({ kind: 'system', agent_id: 7 })), 'Studio: hi');
  assert.equal(line(from({ kind: 'system' })), 'Studio: hi');
  assert.equal(lastSaid({ preview: '', preview_from: null }, 'No messages yet'), 'No messages yet');
});
