// The sidebar and the four places (public/sidebar.js, public/places.js,
// spec/ §6): the sidebar lists nothing in full — New game, the places, the
// few things you were last in, you — and each place is a page of everything
// of its kind. A games page has five groups: three that are yours to do
// something with, and two — everybody else's, and the archived — shut behind
// a button at the foot. What is worth holding: an archived game is only ever
// in Archived, opening a shut group is remembered, and within a group the
// published come first and then whatever changed last.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, pressable, press, textOf, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in — and a real
// store, because what is remembered is half of this.
install();
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

const { S } = await import('../public/main.js');
const {
  renderSidebar, lastSaid, lately, stampOpened, changeIn,
} = await import('../public/sidebar.js');
const { renderPlace, changedWhen, agoWhen } = await import('../public/places.js');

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

function studio({ place = 'games', projects = GAMES } = {}) {
  S.me = {
    id: 1, display_name: 'Dann', admin: false, joy: 12, stash: 7,
  };
  S.projects = projects;
  S.worn = new Map();
  S.people = [];
  S.agents = [];
  S.place = place;
  S.narrowPane = 'chat';
  S.slug = null;
  S.project = null;
  S.wardrobe = null;
  S.person = null;
  S.decorations = null;
  S.find = null;
}
const open = (how) => { studio(how); return renderPlace(); };

// A heading is its words and then how many it holds — and, on a group that
// was opened from the foot, Hide (`hides`, below).
const counts = (tree) => withClass(tree, 'place-heading').map((n) => textOf(n).replace(/Hide$/, ''));
const headings = (tree) => counts(tree).map((text) => text.replace(/\d+$/, ''));
const names = (tree) => withClass(tree, 'thing-card').map((n) => textOf(withClass(n, 'lately-name')[0]));
const shut = (tree) => withClass(tree, 'place-foot').flatMap((foot) => all(foot).filter((n) => n.tag === 'button'));
const hides = (tree) => withClass(tree, 'place-heading').flatMap((n) => all(n).filter((k) => k.tag === 'button'));

test('three groups on the page, and two behind a button each at its foot', () => {
  store.clear();
  const tree = open();
  assert.deepEqual(headings(tree), ['You started', 'You helped', 'You can help']);
  assert.deepEqual(shut(tree).map(textOf), ['Other games1', 'Archived2'], 'each says how many it holds');
  for (const button of shut(tree)) assert.equal(button.attrs['aria-expanded'], 'false');
  assert.deepEqual(conventionBreaks(tree), []);
  // The page says what it is, makes the one thing it is for, and finds.
  const [bar] = withClass(tree, 'bar');
  assert.equal(textOf(withClass(bar, 'title')[0]), 'Games');
  assert.ok(withClass(bar, 'search-button').length, 'the search is at the end of every bar');
});

// ⚠️ Started and helped were one group, *Yours*, until 2026-12-28. Helped is
// a hand in somebody else's game: one of its editors, or — `helped`, from
// the studio — somebody who has asked its builder for something, whether or
// not the game is still open to them. Never the game you made yourself.
test('a game you helped is one somebody else started', () => {
  store.clear();
  store.set('gs.group-others', 'open');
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
  assert.deepEqual(counts(tree), ['You started1', 'You helped3', 'You can help1', 'Other games1']);
});

// A page of galleries says galleries, and remembers apart from the games.
test('galleries are grouped the same way, under their own noun', () => {
  store.clear();
  store.set('gs.group-archived', 'open');
  const projects = [
    game('trip', { kind: 'gallery', mine: true, originator: true }),
    game('pets', { kind: 'gallery', helped: true }),
    game('theirs', { kind: 'gallery' }),
    game('old', { kind: 'gallery', archived: true }),
  ];
  const tree = open({ place: 'galleries', projects });
  assert.deepEqual(headings(tree), ['You started', 'You helped']);
  assert.deepEqual(shut(tree).map(textOf), ['Other galleries1', 'Archived1']);
  assert.deepEqual(names(tree), ['trip', 'pets'], 'the games’ archive being open is not theirs');
  assert.equal(textOf(withClass(tree, 'title')[0]), 'Galleries');
  press(all(tree).find((n) => n.tag === 'button' && textOf(n) === 'New gallery'));
  assert.deepEqual(S.dialog, { kind: 'new-project', what: 'gallery' });
  S.dialog = null;
});

// The groups above Archived are about what you may do to a game. There is
// nothing you may do to an archived one, so being yours does not keep it up
// there — which is what the italic rows scattered through them were.
test('an archived game is only ever in Archived', () => {
  store.clear();
  assert.deepEqual(names(open()), ['tank', 'pong', 'kart']);
  store.set('gs.group-archived', 'open');
  const tree = open();
  assert.deepEqual(names(tree), ['tank', 'pong', 'kart', 'old-tank', 'old-maze']);
  assert.deepEqual(headings(tree).at(-1), 'Archived');
});

// ⚠️ An open group's button used to stay at the foot, saying what it said
// shut: "the Other galleries button appears at the bottom of the list even
// when it's open". A group is its button or its cards, never both, and one
// that was opened is shut from its own heading.
test('a shut group is its button at the foot; opened, it is on the page and Hide is in its heading', () => {
  store.clear();
  assert.equal(hides(open()).length, 0, 'the three that are always there have nothing to hide');
  const [others] = shut(open());
  assert.ok(pressable(others));
  press(others);
  assert.equal(store.get('gs.group-others'), 'open');
  const tree = renderPlace();
  assert.deepEqual(names(tree), ['tank', 'pong', 'kart', 'maze']);
  assert.deepEqual(shut(tree).map(textOf), ['Archived2'], 'its button has gone from the foot');
  assert.deepEqual(counts(tree).at(-1), 'Other games1');
  const [hide] = hides(tree);
  assert.equal(textOf(hide), 'Hide');
  assert.equal(hide.attrs['aria-expanded'], 'true');
  assert.ok(hasClass(hide, 'link'), 'it looks at something: a link');
  assert.deepEqual(conventionBreaks(tree), []);
  press(hide);
  assert.equal(store.get('gs.group-others'), 'closed');
  assert.deepEqual(names(renderPlace()), ['tank', 'pong', 'kart']);
  assert.deepEqual(shut(renderPlace()).map(textOf), ['Other games1', 'Archived2']);

  // Both open: no foot at all, rather than an empty row.
  store.set('gs.group-others', 'open');
  store.set('gs.group-archived', 'open');
  assert.equal(withClass(renderPlace(), 'place-foot').length, 0);
});

// The server sends the list newest made first; each group re-sorts it by
// when the game last changed, and only within itself — a busy game of
// somebody else's never climbs into yours.
test('each group lists the most recently changed first', () => {
  store.clear();
  store.set('gs.group-others', 'open');
  const at = (day) => `2026-09-0${day}T12:00:00.000Z`;
  const tree = open({
    projects: [
      game('tank', { mine: true, originator: true, updated_at: at(1) }),
      game('bomb', { mine: true, originator: true, updated_at: at(3) }),
      game('kart', { open_edit: true, updated_at: at(2) }),
      game('maze', { updated_at: at(2) }),
      game('pipe', { updated_at: at(4) }),
    ],
  });
  assert.deepEqual(names(tree), ['bomb', 'tank', 'kart', 'pipe', 'maze']);
});

// Published games come first in their group, each wearing the globe, and
// each half keeps its own most-recent-first order.
test('a group lists its published games first, each half newest first', () => {
  store.clear();
  const at = (day) => `2026-09-0${day}T12:00:00.000Z`;
  const mine = { mine: true, originator: true };
  const tree = open({
    projects: [
      game('tank', { ...mine, updated_at: at(4) }),
      game('bomb', { ...mine, published: true, updated_at: at(1) }),
      game('kite', { ...mine, published: true, updated_at: at(3) }),
      game('sled', { ...mine, updated_at: at(2) }),
    ],
  });
  assert.deepEqual(names(tree), ['kite', 'bomb', 'tank', 'sled']);
  const badges = withClass(tree, 'thing-badge');
  assert.equal(badges.length, 2);
  assert.equal(badges[0].attrs.title, 'Published');
  assert.ok(!pressable(badges[0]), 'a state, not a control');
});

test('a card is its hero or its own colour and initials, its name and one line; pressed anywhere, it opens', () => {
  store.clear();
  studio({
    projects: [
      game('tank', { name: 'Tank Battle', mine: true, originator: true, updated_at: new Date().toISOString() }),
      game('kart', { open_edit: true, authors: [{ id: 2, display_name: 'Robin' }] }),
      game('pong', { mine: true, authors: [{ id: 1, display_name: 'Dann' }, { id: 2, display_name: 'Robin' }] }),
    ],
  });
  S.worn.set('kart', { hero: 'blob:hero' });
  const [tank, pong, kart] = withClass(renderPlace(), 'thing-card');
  assert.equal(tank.tag, 'button');
  assert.ok(pressable(tank));
  assert.equal(textOf(withClass(tank, 'thing-initials')[0]), 'TB');
  assert.match(withClass(tank, 'thing-hero')[0].attrs.style, /^--hue:\d+$/);
  assert.equal(textOf(withClass(tank, 'lately-sub')[0]), 'Changed today', 'yours: when it last changed');
  assert.equal(textOf(withClass(pong, 'lately-sub')[0]), 'With Robin', 'one you help: with whom');
  assert.equal(textOf(withClass(kart, 'lately-sub')[0]), 'By Robin', 'somebody else\'s: whose');
  assert.equal(withClass(kart, 'thing-hero')[0].attrs.style, '--hero-image:url(blob:hero)');
  assert.equal(withClass(kart, 'thing-initials').length, 0);
});

test('when a thing changed is said as a person would', () => {
  const now = Date.parse('2026-12-28T15:00:00');
  const ago = (days) => new Date(now - days * 24 * 3600 * 1000).toISOString();
  assert.equal(changedWhen(ago(0), now), 'Changed today');
  assert.equal(changedWhen(ago(1), now), 'Changed yesterday');
  assert.equal(changedWhen(ago(3), now), 'Changed 3 days ago');
  assert.match(changedWhen(ago(30), now), /^Changed .*28|^Changed .*Nov/);
  assert.equal(changedWhen(undefined, now), '');
});

// A message says when it was said, roughly (chat.js): nothing counted under
// an hour, because nothing redraws a thread as the minutes pass.
test('how long ago something was said: recently, hours, days, then the date', () => {
  const now = Date.parse('2026-12-28T15:00:00');
  const ago = (minutes) => new Date(now - minutes * 60 * 1000).toISOString();
  assert.equal(agoWhen(ago(0), now), 'recently');
  assert.equal(agoWhen(ago(59), now), 'recently');
  assert.equal(agoWhen(ago(60), now), '1 hour ago');
  assert.equal(agoWhen(ago(2 * 60 + 40), now), '2 hours ago');
  assert.equal(agoWhen(ago(23 * 60 + 59), now), '23 hours ago');
  assert.equal(agoWhen(ago(24 * 60), now), '1 day ago');
  assert.equal(agoWhen(ago(5 * 24 * 60), now), '5 days ago');
  assert.match(agoWhen(ago(40 * 24 * 60), now), /Nov/);
  assert.doesNotMatch(agoWhen(ago(40 * 24 * 60), now), /2026/, 'this year: no year');
  assert.match(agoWhen(ago(400 * 24 * 60), now), /2025/);
  assert.equal(agoWhen(undefined, now), '');
});

/* The sidebar ---------------------------------------------------------------- */

test('the sidebar is New game, the four places, Lately and you — and lists nothing in full', () => {
  store.clear();
  studio();
  const tree = renderSidebar();
  assert.deepEqual(conventionBreaks(tree), []);
  assert.equal(textOf(withClass(tree, 'new-game')[0]), 'New game');
  press(withClass(tree, 'new-game')[0]);
  assert.deepEqual(S.dialog, { kind: 'new-project', what: 'game' });
  S.dialog = null;

  const places = withClass(tree, 'place');
  assert.deepEqual(places.map(textOf), ['Games', 'Chats', 'Galleries', 'Crew']);
  assert.deepEqual(places.map((p) => hasClass(p, 'on')), [true, false, false, false], 'the one on screen');
  assert.equal(places[0].attrs['aria-current'], 'page');
  // No tabs, no filter box, no groups: the pages have those.
  assert.equal(all(tree).filter((n) => n.tag === 'input').length, 0);
  assert.deepEqual(withClass(tree, 'section-label').map(textOf), ['Lately']);
  assert.equal(all(tree).some((n) => /Sign out/.test(n.textContent ?? '')), false, 'Sign out is on your wardrobe');
});

// The whole pane can be put away on a wide screen, from the wordmark's row;
// the button at the head of every bar brings it back.
test('the sidebar is put away from its wordmark’s row, and remembered', () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  studio({ projects: [game('tank', { mine: true })] });
  S.sidebar = true;
  const side = renderSidebar();
  const [away] = withClass(side, 'side-away');
  assert.ok(hasClass(away, 'only-wide'), 'a phone has one pane at a time, and its own ✕');
  assert.ok(hasClass(all(side).find((n) => n.children.includes(away)), 'brand-bar'));
  press(away);
  assert.equal(S.sidebar, false);
  assert.equal(kept.get('gs.sidebar'), 'closed');
  // Away, the menu button is there at every width; pressed, the pane is back.
  const [menu] = withClass(renderPlace(), 'menu-button');
  assert.equal(hasClass(menu, 'only-narrow'), false);
  press(menu);
  assert.equal(S.sidebar, true);
  assert.equal(kept.get('gs.sidebar'), 'open');
  assert.ok(hasClass(withClass(renderPlace(), 'menu-button')[0], 'only-narrow'), 'beside the centre, only a phone needs it');
});

test('a place lights for the thing on screen, and a dot says something in one is new', () => {
  store.clear();
  studio({
    projects: [
      game('tank', { mine: true, originator: true }),
      game('talk', { kind: 'chat', unread: true }),
      game('pix', { kind: 'gallery' }),
    ],
  });
  const lit = () => withClass(renderSidebar(), 'place').filter((p) => hasClass(p, 'on')).map(textOf);
  const dotted = () => withClass(renderSidebar(), 'place').filter((p) => withClass(p, 'place-dot').length).map(textOf);
  assert.deepEqual(dotted(), ['Chats']);
  S.project = S.projects[2];
  S.slug = 'pix';
  assert.deepEqual(lit(), ['Galleries'], 'a gallery’s is Galleries');
  S.project = null;
  S.slug = null;
  S.wardrobe = { tab: 'you' };
  assert.deepEqual(lit(), ['Crew'], 'your own page is the Crew’s');
  S.wardrobe = null;
});

// Lately is what you have a hand in — started, may change, helped — or that
// holds something unread, whatever moved last first; never an archived one,
// and never somebody else's quiet game.
test('Lately is the few things you were last in, the one that moved last first', () => {
  store.clear();
  const at = (day) => `2026-09-${String(day).padStart(2, '0')}T12:00:00.000Z`;
  studio({
    projects: [
      game('made', { mine: true, originator: true, updated_at: at(1), last_message_at: at(1) }),
      game('said', { mine: true, updated_at: at(1), last_message_at: at(9) }),
      game('helped', { helped: true, updated_at: at(5) }),
      game('theirs', { updated_at: at(20) }),
      game('theirs-new', { updated_at: at(2), unread: true }),
      game('away', { mine: true, originator: true, archived: true, updated_at: at(30) }),
      game('talk', { kind: 'chat', mine: true, updated_at: at(3), last_message_at: at(7) }),
      game('news', { kind: 'chat', announce: true, updated_at: at(28) }),
    ],
  });
  assert.deepEqual(lately().map((p) => p.slug), ['said', 'talk', 'helped', 'theirs-new', 'made']);
  const rows = withClass(renderSidebar(), 'lately-row');
  assert.deepEqual(rows.map((r) => textOf(withClass(r, 'lately-name')[0])), ['said', 'talk', 'helped', 'theirs-new', 'made']);
  for (const row of rows) assert.ok(pressable(row), 'a row that lights up opens');

  // Ten at most.
  const many = Array.from({ length: 14 }, (_, i) => game(`g${i}`, { mine: true, updated_at: at(10 + i) }));
  studio({ projects: [...many, game('theirs', { updated_at: at(1) })] });
  assert.equal(lately().length, 10);
  assert.equal(lately()[0].slug, 'g13');
});

// ⚠️ What a kid's father said of the first one: "when I go and look at
// something it drops off the list." The thing on screen took the last row's
// place, and one that was there for being unread left when it was read.
test('looking at a thing takes nothing off Lately, and keeps the thing on it', () => {
  store.clear();
  const at = (day) => `2026-09-${String(day).padStart(2, '0')}T12:00:00.000Z`;
  const many = Array.from({ length: 9 }, (_, i) => game(`g${i}`, { mine: true, updated_at: at(10 + i) }));
  const theirs = game('theirs', { updated_at: at(1), last_message_at: at(12), unread: true });
  studio({ projects: [...many, theirs] });
  const before = lately().map((p) => p.slug);
  assert.ok(before.includes('theirs'), 'here for holding something new');

  // Opened, which reads it: at the head, and everything else as it was.
  stampOpened('theirs', Date.parse(at(28)));
  theirs.unread = false;
  S.slug = 'theirs';
  assert.deepEqual(lately().map((p) => p.slug), ['theirs', ...before.filter((s) => s !== 'theirs')]);
  const on = withClass(renderSidebar(), 'lately-row').filter((r) => hasClass(r, 'on'));
  assert.deepEqual(on.map((r) => textOf(withClass(r, 'lately-name')[0])), ['theirs']);

  // Left again: still there, where it was.
  S.slug = null;
  assert.equal(lately()[0].slug, 'theirs');

  // And the oldest of the list, looked at: nothing leaves.
  stampOpened('g0', Date.parse(at(29)));
  assert.deepEqual(new Set(lately().map((p) => p.slug)), new Set(before));
  assert.equal(lately()[0].slug, 'g0');
});

// A press on a thing in Lately lands on what changed in it (Dann,
// 2027-01-01): straight into the room something unread is in, and for a game
// whose files have changed since this browser was last in it, its versions.
test('a changed thing in Lately opens on the change: the room with the unread, a game’s versions', () => {
  store.clear();
  const at = (day) => `2026-09-${String(day).padStart(2, '0')}T12:00:00.000Z`;
  const stamp = (slug, day) => stampOpened(slug, Date.parse(at(day)));
  studio({ projects: [] });
  S.slug = null;

  // Something said and not read: the room it is in, whichever kind of thing.
  assert.deepEqual(changeIn(game('tank', { unread: true, unread_in: 7 })), { chat: 7 });
  assert.deepEqual(changeIn(game('tank', { mentions: 2, unread_in: 4 })), { chat: 4 });
  assert.deepEqual(changeIn(game('talk', { kind: 'chat', unread: true, unread_in: 3 })), { chat: 3 });
  // A studio that did not say which: the chat's cards, where the mark is.
  assert.deepEqual(changeIn(game('tank', { unread: true })), { mode: 'chat' });
  // Read: nothing to go to, however lately something was said.
  assert.equal(changeIn(game('tank', { unread_in: null, last_message_at: at(20) })), null);

  // A game's files, changed since you were last in it: its versions.
  stamp('tank', 10);
  assert.deepEqual(changeIn(game('tank', { updated_at: at(11) })), { mode: 'versions' });
  assert.equal(changeIn(game('tank', { updated_at: at(9) })), null, 'nothing since');
  // ⚠️ Leaving a game lands its last save a beat after the stamp: that is
  // your own, and no change.
  assert.equal(changeIn(game('tank', { updated_at: new Date(Date.parse(at(10)) + 5000).toISOString() })), null);
  // Unread wins: what somebody said is what you are being called to.
  assert.deepEqual(changeIn(game('tank', { updated_at: at(11), unread: true, unread_in: 7 })), { chat: 7 });
  // Never a browser that has not been in it, where nothing says what is
  // new; never the game on screen, whose changes are yours; never a game
  // still being designed, a chat or a gallery, which have no versions.
  assert.equal(changeIn(game('boat', { updated_at: at(11) })), null);
  S.slug = 'tank';
  assert.equal(changeIn(game('tank', { updated_at: at(11) })), null);
  S.slug = null;
  assert.equal(changeIn(game('tank', { updated_at: at(11), type: 'design' })), null);
  assert.equal(changeIn(game('tank', { updated_at: at(11), kind: 'gallery' })), null);
  assert.equal(changeIn(game('tank', { updated_at: at(11), kind: 'chat' })), null);
});

test('the announcements head Lately while something in them is new', () => {
  store.clear();
  const news = game('news', {
    kind: 'chat', announce: true, name: 'Announcements', preview: 'Tag night on Friday', preview_from: { kind: null, user_id: 2, user_name: 'Robin', agent_id: null },
    updated_at: '2026-01-01T12:00:00.000Z',
  });
  studio({ projects: [news, game('tank', { mine: true, updated_at: '2026-09-01T12:00:00.000Z' })] });
  const rows = () => withClass(renderSidebar(), 'lately-row').map((r) => textOf(r));
  assert.ok(!rows().some((r) => r.startsWith('Announcements')), 'read, and never opened here: they are on the Chats page');
  news.unread = true;
  assert.equal(rows()[0], 'AnnouncementsRobin: Tag night on Friday', 'new: over everything, however old');
  // Read by opening them: one more thing you were in, no longer the head.
  news.unread = false;
  stampOpened('news', Date.parse('2026-06-01T12:00:00.000Z'));
  assert.deepEqual(rows().map((r) => r.slice(0, 4)), ['tank', 'Anno']);
});

// Everybody is asked to every playtime, so each is in the sidebar whichever
// game is open: the game, when, how many are in — and I'm in, until you are.
test('the playtimes coming are under Lately, over the tree, each with its one thing to say', async (t) => {
  store.clear();
  studio({ projects: [game('tag', { mine: true }), game('hop')] });
  const soon = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  S.playtimes = [
    { id: 1, slug: 'tag', name: 'Tag', at: soon(2), going: [{ id: 2, name: 'Robin' }] },
    { id: 2, slug: 'hop', name: 'Sky Hop', at: soon(30), going: [{ id: 1, name: 'Dann' }, { id: 2, name: 'Robin' }] },
    { id: 3, slug: 'tag', name: 'Tag', at: soon(50), going: [] },
    { id: 4, slug: 'tag', name: 'Tag', at: soon(70), going: [] },
    { id: 5, slug: 'hop', name: 'Sky Hop', at: soon(-3), going: [] },
  ];
  S.me.decorating = true;
  t.after(() => { S.playtimes = []; S.me.decorating = false; });
  const tree = renderSidebar();
  assert.deepEqual(withClass(tree, 'section-label').map(textOf), ['Lately', 'Playtimes']);
  // ⚠️ Where they do not scroll away: after Lately's list, before the tree.
  const at = (name) => tree.children.findIndex((c) => hasClass(c, name));
  assert.ok(at('lately') !== -1 && at('lately') < at('playtime-rows') && at('playtime-rows') < at('tree-row'));
  const rows = withClass(tree, 'playtime-row');
  assert.equal(rows.length, 2, 'the two soonest, and never one long over');
  assert.deepEqual(rows.map((r) => textOf(withClass(r, 'lately-name')[0])), ['Tag', 'Sky Hop']);
  assert.match(textOf(withClass(rows[0], 'lately-sub')[0]), / · 1 in$/);
  assert.equal(textOf(rows[0].children[1]), 'I’m in');
  assert.equal(rows[0].children[1].tag, 'button');
  assert.equal(textOf(rows[1].children[1]), 'You’re in');
  assert.equal(rows[1].children[1].tag, 'span', 'a state, not a button');
  for (const row of rows) assert.ok(pressable(row.children[0]), 'the row opens its game');
  assert.deepEqual(conventionBreaks(tree), []);

  // Pressed: said to the studio, and the row says so from the answer.
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const asked = [];
  globalThis.fetch = async (url, opts) => {
    asked.push(`${opts.method} ${url}`);
    return new Response(JSON.stringify({ playtimes: [{ id: 1, at: soon(2), going: [{ id: 2, name: 'Robin' }, { id: 1, name: 'Dann' }] }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  await press(rows[0].children[1]);
  assert.deepEqual(asked, ['PUT /api/projects/tag/playtimes/1/going']);
  const after = withClass(renderSidebar(), 'playtime-row');
  assert.equal(textOf(after[0].children[1]), 'You’re in');
  assert.equal(after.length, 2, 'the game’s list is the answer’s: its two later ones were not in it');

  // None coming: no heading for nothing.
  S.playtimes = [];
  assert.deepEqual(withClass(renderSidebar(), 'section-label').map(textOf), ['Lately']);
});

// Any room somebody is in is in the sidebar, whichever game is open: the
// way to join the game that is on, and the link to hand to somebody else.
test('who is playing now is over the playtimes: the game, who is in it, Join and the room\'s link', async (t) => {
  store.clear();
  studio({ projects: [game('tag', { mine: true }), game('hop')] });
  const soon = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const url = (slug, room) => `http://games.test/${slug}/?room=${room}&invite=KEY-${room}`;
  S.me.games_url = 'http://games.test';
  S.me.decorating = true;
  S.playing = [
    { slug: 'tag', name: 'Tag', room: 'open-1', players: ['Ace', 'Sam'], full: false, mine: false, url: url('tag', 'open-1') },
    { slug: 'hop', name: 'Sky Hop', room: 'open-1', players: ['Bo'], full: true, mine: false, url: url('hop', 'open-1') },
    { slug: 'hop', name: 'Sky Hop', room: 'open-2', players: ['Captain'], full: false, mine: true, url: url('hop', 'open-2') },
    { slug: 'tag', name: 'Tag', room: 'den', players: ['Zed'], full: false, mine: false, url: url('tag', 'den') },
  ];
  // ⚠️ A playtime has no room of its own (2027-01-01): it is played in the
  // game's, so it is *on* when it has begun and somebody is playing the game.
  S.playtimes = [
    // Begun, and somebody is playing: it is the first row of Playing now.
    { id: 7, slug: 'tag', name: 'Tag', at: soon(-0.2), going: [] },
    // Begun, and nobody playing yet: the way in is on its own row.
    { id: 8, slug: 'run', name: 'Sky Run', at: soon(-0.1), going: [{ id: 1, name: 'Dann' }] },
    // Not begun: listed, whoever is playing the game meanwhile.
    { id: 9, slug: 'hop', name: 'Sky Hop', at: soon(5), going: [] },
    { id: 10, slug: 'hop', name: 'Sky Hop', at: soon(9), going: [] },
  ];
  t.after(() => { S.playing = []; S.playtimes = []; S.me.decorating = false; delete S.me.games_url; });

  const tree = renderSidebar();
  assert.deepEqual(withClass(tree, 'section-label').map(textOf), ['Lately', 'Playing now', 'Playtimes']);
  const [playing, coming] = withClass(tree, 'playtime-rows');
  const at = (node) => tree.children.indexOf(node);
  assert.ok(at(withClass(tree, 'lately')[0]) < at(playing) && at(playing) < at(coming)
    && at(coming) < at(withClass(tree, 'tree-row')[0]), 'under Lately, over the tree');

  const rows = withClass(playing, 'playtime-row');
  assert.deepEqual(rows.map((r) => textOf(r.children[0])), ['TagAce, Sam', 'Sky HopBo', 'Sky HopCaptain'],
    'three rooms at most: each is taken from Lately’s height');
  // The way in is the room's own link — a link, since it looks and changes
  // nothing — or what there is instead of one.
  const [join, copy] = rows[0].children.slice(1);
  assert.deepEqual([join.tag, textOf(join), join.attrs.href, join.attrs.target], ['a', 'Join', url('tag', 'open-1'), '_blank']);
  assert.equal(textOf(rows[1].children[1]), 'Full');
  assert.equal(textOf(rows[2].children[1]), 'You’re in');
  assert.deepEqual(rows.slice(1).map((r) => r.children[1].tag), ['span', 'span'], 'a state, not a way in');
  for (const row of rows) assert.ok(pressable(row.children[0]), 'the row opens its game');

  // ⚠️ The link handed on is the one that lets a guest in, and says so.
  assert.equal(copy.attrs['aria-label'], 'Copy the link to this room');
  assert.match(copy.attrs.title, /as a guest$/);
  const copied = [];
  const clip = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async (text) => { copied.push(text); } } }, configurable: true,
  });
  t.after(() => (clip ? Object.defineProperty(globalThis, 'navigator', clip) : delete globalThis.navigator));
  await press(copy);
  assert.deepEqual(copied, [url('tag', 'open-1')]);

  // The playtimes under it: not the one whose game is a row above, and one
  // that has begun with nobody playing yet has the way in where I'm in was —
  // the game's plain address, which is where everybody lands.
  const later = withClass(coming, 'playtime-row');
  assert.equal(later.length, 2);
  assert.match(textOf(later[0].children[0]), /^Sky RunOn now · 1 in$/);
  assert.doesNotMatch(textOf(later[1].children[0]), /On now/);
  assert.deepEqual([later[0].children[1].tag, textOf(later[0].children[1]), later[0].children[1].attrs.href],
    ['a', 'Join', 'http://games.test/run/']);
  assert.equal(textOf(later[1].children[1]), 'I’m in');
  assert.deepEqual(conventionBreaks(tree), []);

  // Everybody gone: no heading for nothing.
  S.playing = [];
  assert.deepEqual(withClass(renderSidebar(), 'section-label').map(textOf), ['Lately', 'Playtimes']);
});

// Your face, your name and your two numbers at the foot are one button to
// your own page; the bell is beside it.
test('you, at the foot, are one button to your wardrobe, with your joy and chips', async () => {
  store.clear();
  studio();
  const [who] = withClass(renderSidebar(), 'who');
  const [you] = withClass(who, 'you');
  assert.equal(you.tag, 'button');
  assert.equal(withClass(you, 'avatar')[0].textContent, 'D', 'the initial, until a head is worn');
  assert.equal(withClass(you, 'name-text')[0].textContent, 'Dann');
  assert.equal(withClass(you, 'you-numbers')[0].textContent, '12 joy, 7 chips');

  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { headers: { 'content-type': 'application/json' } });
  try {
    await press(you);
  } finally {
    globalThis.fetch = real;
  }
  assert.ok(S.wardrobe, 'the wardrobe is open');
  S.wardrobe = null;
});

/* The Crew ------------------------------------------------------------------- */

// The Crew is everybody lined up: a whole figure each — every piece in its
// place, the bare shape where nothing is worn — over their name.
test('the Crew shows everybody\'s whole avatar, not only a head', () => {
  store.clear();
  studio({ place: 'crew' });
  S.people = [
    { id: 1, display_name: 'Dann', avatar: {} },
    { id: 2, display_name: 'Robin', avatar: { head: 7, versions: { head: 2 } } },
  ];
  const tree = renderPlace();
  const [line] = withClass(tree, 'crew-line');
  const cards = withClass(line, 'crew-card');
  assert.equal(cards.length, 2);
  for (const card of cards) {
    const [figure] = withClass(card, 'avatar-figure');
    assert.ok(hasClass(figure, 'crew'));
    assert.deepEqual(figure.children.map((n) => n.className), ['head', 'body', 'legs'], 'no hair worn, so none drawn');
    assert.ok(pressable(withClass(card, 'hname')[0]), 'the whole card opens their page');
  }
  assert.equal(withClass(cards[1], 'head')[0].attrs.src, '/api/gear/7/picture?v=2', 'the version its wearer sees');
  assert.deepEqual(conventionBreaks(tree), []);
  // The helpers and the way to make one. The way out of the studio is on
  // your own page.
  assert.deepEqual(counts(tree), ['Humans2', 'Helpers0']);
  assert.ok(all(tree).some((n) => n.tag === 'button' && textOf(n) === 'New helper'));
  assert.ok(!all(tree).some((n) => textOf(n) === 'Sign out'));
  assert.ok(!all(tree).some((n) => textOf(n) === 'Studio settings'), 'an admin’s alone');
  S.me.admin = true;
  assert.ok(all(renderPlace()).some((n) => n.tag === 'button' && textOf(n) === 'Studio settings'));
});

// Somebody asking to join made no mark anywhere: the list is in Studio
// settings, behind a button at the foot of the Crew, and only drawn when it
// holds somebody. An admin's Crew says so at its head, and the sidebar dots it.
test('an admin’s Crew says somebody is waiting to join, at its head and in the sidebar', () => {
  store.clear();
  studio({ place: 'crew' });
  const row = () => withClass(renderPlace(), 'chat-card').find((n) => /Waiting to join/.test(textOf(n)));
  const dotted = () => withClass(renderSidebar(), 'place').filter((p) => withClass(p, 'place-dot').length).map(textOf);
  S.me.admin = true;
  S.me.waiting = 0;
  assert.equal(row(), undefined, 'nobody waiting: nothing said');
  assert.deepEqual(dotted(), []);

  S.me.waiting = 2;
  assert.equal(textOf(withClass(row(), 'lately-sub')[0]), '2 people asked');
  assert.ok(pressable(row()));
  assert.deepEqual(dotted(), ['Crew']);
  assert.equal(withClass(renderSidebar(), 'place-dot')[0].attrs.title, 'Somebody is waiting to join');
  assert.deepEqual(conventionBreaks(renderPlace()), []);
  press(row());
  assert.deepEqual(S.dialog, { kind: 'studio' }, 'where they are let in or turned away');
  S.dialog = null;

  S.me.waiting = 1;
  assert.equal(textOf(withClass(row(), 'lately-sub')[0]), '1 person asked');
  // The server tells nobody else; were it to, they would still see nothing.
  S.me.admin = false;
  assert.equal(row(), undefined);
});

// Both names: the alias they chose — who they are on every scoreboard — and
// under it the studio's (flipped 2026-12-27; the alias was the small one), so
// the Crew is where the two are matched up. Your own is the one you just set,
// not the list's copy of it; the row at the foot of the sidebar keeps the
// studio's name alone.
test('the Crew shows each person\'s real name under their chosen one', () => {
  store.clear();
  studio({ place: 'crew' });
  S.me.alias = 'Captain';
  S.people = [
    { id: S.me.id, display_name: S.me.display_name, alias: 'Alias 1', avatar: {} },
    { id: 2, display_name: 'Robin', alias: 'Sparrow', avatar: {} },
  ];
  const said = () => withClass(renderPlace(), 'crew-card').map((card) => withClass(card, 'hname')[0].children
    .filter((n) => n.tag === 'span').map(textOf));
  assert.deepEqual(said(), [['Captain', S.me.display_name], ['Sparrow', 'Robin']]);
  assert.deepEqual(withClass(renderPlace(), 'crew-under').map(textOf), [S.me.display_name, 'Robin'], 'the real name is the small one');
  const foot = withClass(renderSidebar(), 'who')[0];
  assert.equal(textOf(withClass(foot, 'name-text')[0]), S.me.display_name);
  assert.ok(!textOf(foot).includes('Captain'), 'the foot keeps the real name');
  // Somebody with no alias yet is their name, once.
  S.people = [{ id: 2, display_name: 'Robin', alias: null, avatar: {} }];
  assert.deepEqual(said(), [['Robin']]);
});

test('Chats is every chat with the last thing said in it, the announcements first', () => {
  store.clear();
  const from = { kind: null, user_id: 2, user_name: 'Robin', agent_id: null };
  studio({
    place: 'chats',
    projects: [
      game('tank', { mine: true }),
      game('old', { kind: 'chat', name: 'Old talk', last_message_at: '2026-09-01T12:00:00.000Z' }),
      game('new', {
        kind: 'chat', name: 'New talk', last_message_at: '2026-09-05T12:00:00.000Z', preview: 'hello', preview_from: from, unread: true,
      }),
      game('news', { kind: 'chat', name: 'Announcements', announce: true, last_message_at: '2026-08-01T12:00:00.000Z' }),
    ],
  });
  const tree = renderPlace();
  const rows = withClass(tree, 'chat-card');
  assert.deepEqual(rows.map((r) => textOf(withClass(r, 'lately-name')[0])), ['Announcements', 'New talk', 'Old talk']);
  assert.equal(textOf(withClass(rows[1], 'lately-sub')[0]), 'Robin: hello');
  assert.equal(textOf(withClass(rows[2], 'lately-sub')[0]), 'Nothing said yet');
  assert.ok(hasClass(rows[1], 'marked'));
  for (const row of rows) assert.ok(pressable(row));
  assert.deepEqual(conventionBreaks(tree), []);
  press(all(tree).find((n) => n.tag === 'button' && textOf(n) === 'New chat'));
  assert.deepEqual(S.dialog, { kind: 'new-project', what: 'chat' });
  S.dialog = null;
});

// The line under a thing says who spoke last: You, as the thread says it; a
// person by name; every helper as Bot; the studio's own notices — a paused
// plan, a fork's first line — as Studio, even when one carries the builder's
// id.
test('the line under a thing says who said the last thing', () => {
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
