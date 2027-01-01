// Quests as the studio shows them (public/quests.js, spec/ §6; Dann,
// 2026-12-28): the dot on a game you started that is not dressed, the list
// on your own page, and a trophy case. What pays, and when, is
// test/quests.test.js's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, textOf, press,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

const { S } = await import('../public/main.js');
const { renderSidebar } = await import('../public/sidebar.js');
const { renderTabs } = await import('../public/chat.js');
const { renderEdit } = await import('../public/edit.js');
const { renderPlace } = await import('../public/places.js');
const {
  needsDressing, questSection, trophyCase, doneWords, gamesToLevel,
} = await import('../public/quests.js');

const game = (slug, extra) => ({
  slug, name: slug, kind: 'game', type: null, mine: true, originator: true, open_edit: false, archived: false,
  authors: [], preview: '', unread: false, mentions: 0, dressing: {}, ...extra,
});

test('the dot is for a game you started that is not dressed, and no other', () => {
  S.slug = null;
  S.files = [];
  S.projects = [];
  assert.equal(needsDressing(game('bare')), true);
  assert.equal(needsDressing(game('half', { dressing: { icon: true } })), true, 'a hero and an icon, both');
  assert.equal(needsDressing(game('dressed', { dressing: { hero: true, icon: true } })), false);
  assert.equal(needsDressing(game('theirs', { originator: false })), false, 'only games you started');
  assert.equal(needsDressing(game('away', { archived: true })), false);
  assert.equal(needsDressing(game('idea', { type: 'design' })), false, 'not while it is still being designed');
  assert.equal(needsDressing(game('talk', { kind: 'chat' })), false);
  assert.equal(needsDressing(game('pics', { kind: 'gallery' })), false);

  // What it wears is the studio's list to say, whatever copy of the game is
  // asked about: the list is what a change to its files keeps current.
  S.projects = [game('bare', { dressing: { hero: true, icon: true } })];
  assert.equal(needsDressing(game('bare')), false);
  S.projects = [];
});

// The trail's first step, wherever the game is listed: its row in Lately and
// its card on the Games page.
test('the sidebar and the Games page wear the dot on that game alone, in the studio’s cyan', () => {
  Object.assign(S, {
    me: { id: 1, display_name: 'Dann', admin: false },
    projects: [
      game('bare'),
      game('dressed', { dressing: { hero: true, icon: true } }),
      game('theirs', { originator: false, mine: false, helped: true }),
    ],
    icons: new Map(), heroes: new Map(), people: [], agents: [], place: 'games',
    narrowPane: null, slug: null, project: null, wardrobe: null, person: null, decorations: null,
  });
  for (const [tree, row] of [[renderSidebar(), 'lately-row'], [renderPlace(), 'thing-card']]) {
    const rows = withClass(tree, row);
    assert.equal(rows.length, 3);
    const dotted = rows.filter((r) => withClass(r, 'quest-dot').length).map((r) => textOf(withClass(r, 'lately-name')[0]));
    assert.deepEqual(dotted, ['bare'], row);
    const dot = withClass(rows.find((r) => textOf(r).includes('bare')), 'quest-dot')[0];
    assert.match(dot.attrs.title, /Not dressed yet/);
    assert.equal(textOf(dot), '', 'a dot, not a word');
  }
});

// The next two steps: the Edit tab, while you are somewhere else in the
// game, and then the Pictures card on it — where it is dressed.
test('Edit carries the dot while you are somewhere else in the game, and then Pictures’ card does', () => {
  const p = { ...game('bare'), can_edit: true, chats: [] };
  Object.assign(S, {
    slug: 'bare', project: p, projects: [p], files: [{ path: 'index.html' }], chats: [], mode: 'chat', room: false, find: null,
  });
  const tab = (label) => withClass(renderTabs(p), 'tab').find((n) => textOf(n).startsWith(label));
  assert.equal(withClass(tab('Edit'), 'quest-dot').length, 1);
  assert.equal(withClass(tab('Test'), 'quest-dot').length, 0);
  S.mode = 'edit';
  assert.equal(withClass(tab('Edit'), 'quest-dot').length, 0, 'you are in it: the card says the rest');
  const cards = () => withClass(renderEdit(), 'edit-card').filter((c) => withClass(c, 'quest-dot').length);
  assert.deepEqual(cards().map((c) => textOf(c).slice(0, 8)), ['Pictures']);
  S.mode = 'pics';
  assert.equal(withClass(tab('Edit'), 'quest-dot').length, 0, 'you are looking at it');
  S.mode = 'chat';
  // Dressed: what the studio's list says it wears, which its files keep
  // current (dressing.js).
  p.dressing = { hero: true, icon: true };
  assert.equal(withClass(tab('Edit'), 'quest-dot').length, 0, 'dressed');
  S.mode = 'edit';
  assert.equal(cards().length, 0);
  Object.assign(S, {
    slug: null, project: null, projects: [], files: [],
  });
});

const quest = (id, have, need, extra) => ({
  id, about: 'yours', name: `${id} ${need}`, have, need, chips: 2, experience: 10, steps: 0, of: 4, done: false, ...extra,
});

test('your page says your rank, and the quests nearest done first', () => {
  S.projects = [game('bare')];
  S.quests = {
    rank: 2, experience: 60, from: 50, next: 150, stash: 12, fresh: [],
    quests: [
      quest('published', 0, 1),
      quest('dressed', 0, 1),
      quest('rules', 4, 5),
      quest('questions', 5, 10),
      quest('levels', 1, 3),
      quest('scenes', 1, 5),
      quest('players', 1, 10),
      quest('figure', 1, 1, { done: true, steps: 1, of: 1 }),
    ],
  };
  const st = {};
  let page = questSection(st);
  assert.match(textOf(withClass(page, 'rank')[0]), /^Rank 2$/);
  assert.match(withClass(page, 'rank-bar')[0].attrs.title, /60 experience — rank 3 at 150/);
  assert.equal(withClass(page, 'rank-bar')[0].children[0].attrs.style, 'width:10%');

  const names = () => withClass(page, 'quest-name').map(textOf);
  assert.deepEqual(names(), ['rules 5', 'questions 10', 'levels 3', 'scenes 5', 'players 10'], 'five, nearest done first');
  assert.match(textOf(withClass(page, 'quest')[0]), /4 \/ 5.*2 chips/);

  // The rest, and the finished ones, are behind one button, flipped.
  const more = () => all(page).find((n) => n.tag === 'button' && /quests|fewer/.test(textOf(n)));
  assert.equal(textOf(more()), 'All 8 quests');
  press(more());
  page = questSection(st);
  assert.equal(names().length, 8);
  assert.equal(names().at(-1), 'figure 1');
  // Done is a green tick, said for somebody who cannot see it — and only
  // on the ones that are.
  const ticks = withClass(page, 'quest-check');
  assert.deepEqual(ticks.map((n) => [textOf(n), n.attrs['aria-label']]), [['✓', 'Done']]);
  assert.ok(withClass(page, 'quest').at(-1).children.includes(ticks[0]));
  assert.equal(textOf(more()), 'Show fewer');

  // Every quest still open has somewhere to go (Dann, 2027-01-01): the game
  // it is about on the right page, a new game when none of yours fits…
  const goOf = (id) => all(withClass(page, 'quest').find((n) => textOf(withClass(n, 'quest-name')[0]).startsWith(id)))
    .find((n) => (n.tag === 'button' || n.tag === 'a') && textOf(n) === 'Go');
  assert.match(goOf('dressed').attrs.title, /Open bare on Pictures/);
  assert.match(goOf('published').attrs.title, /Open bare on its Overview, where Publish is/);
  assert.match(goOf('rules').attrs.title, /Open bare on Achievements/);
  assert.match(goOf('players').attrs.title, /Open bare on its Overview, where its link is/);
  assert.match(goOf('questions').attrs.title, /Start a new game/, 'no quiz of yours: a new game');
  // ⚠️ A quest that is done keeps its Go: where it was done is still
  // somewhere worth going.
  page = questSection(st, { figure: { title: 'Draw a head, here', go: () => {} } });
  assert.match(goOf('figure').attrs.title, /Draw a head/);
  assert.ok(hasClass(withClass(page, 'quest').at(-1), 'done'));
  press(goOf('questions'));
  assert.deepEqual(S.dialog, { kind: 'new-project', what: 'game' });
  S.dialog = null;

  // …a game of the right type on its own editor, the games page in a tab of
  // its own, a place of the studio, and what your own page says of itself.
  S.projects = [game('bare'), game('ask', { type: 'quiz' }), game('out', { type: 'rollball', published: true })];
  S.me = { id: 1, games_url: 'http://games.test' };
  S.quests.quests = [quest('questions', 5, 10), quest('levels', 1, 3), quest('gold', 0, 1), quest('earned', 1, 5),
    quest('helped', 0, 1), quest('gear', 0, 1)];
  let drew = 0;
  page = questSection(st, { gear: { title: 'Draw a head, here', go: () => { drew += 1; } } });
  assert.match(goOf('questions').attrs.title, /Open ask where they are made/);
  assert.match(goOf('levels').attrs.title, /Open out where they are made/);
  assert.match(goOf('gold').attrs.title, /Open out on Achievements, where chips go on/);
  assert.deepEqual([goOf('earned').tag, goOf('earned').attrs.href, goOf('earned').attrs.target], ['a', 'http://games.test/', '_blank']);
  assert.match(goOf('helped').attrs.title, /ones you can help with/);
  press(goOf('gear'));
  assert.equal(drew, 1);
  assert.equal(withClass(page, 'quest').every((n) => all(n).some((k) => textOf(k) === 'Go')), true, 'a Go on every one');

  // A level in somebody else's game: the level editor of a published game
  // of theirs that has levels — whatever its type, by the grid library it
  // holds — and one you may change before one you may not. Never your own,
  // never one that is not out, and the games page while there is none.
  S.quests.quests = [quest('leveled', 0, 1)];
  page = questSection(st);
  assert.match(goOf('leveled').attrs.title, /none of anybody else’s has levels yet/, 'yours do not count');
  const theirs = (slug, extra) => game(slug, { originator: false, mine: false, published: true, ...extra });
  S.projects = [
    game('out', { type: 'rollball', published: true }),
    theirs('hidden', { type: 'rollball', published: false }),
    theirs('plain'),
    theirs('locked', { type: 'knockdown' }),
    theirs('tag', { grid: true, open_edit: true }),
  ];
  page = questSection(st);
  assert.match(goOf('leveled').attrs.title, /^Somebody else’s game, where its levels are made\n/);
  assert.deepEqual(gamesToLevel().map((p) => p.slug), ['tag'], 'the one you may change');
  S.projects.at(-1).open_edit = false;
  assert.deepEqual(gamesToLevel().map((p) => p.slug), ['locked', 'tag'], 'none you may change: the ones to look at');

  S.quests = null;
  S.projects = [];
  assert.equal(questSection({}), null, 'nothing until the studio has said');
});

test('what a read has just paid is said in one line', () => {
  assert.equal(doneWords([{ name: 'Dress a game', chips: 2 }]), 'Quest done — Dress a game. 2 chips for your stash.');
  assert.equal(doneWords([{ name: 'a', chips: 2 }, { name: 'b', chips: 5 }]), '2 quests done. 7 chips for your stash.');
  // A step done a while ago that pays more now is not done again.
  assert.equal(doneWords([{ name: 'Make a trophy', chips: 18, raised: true }]), 'A quest you did pays more now. 18 chips for your stash.');
});

test('a trophy case is the best first, and nothing at all when empty', () => {
  assert.equal(trophyCase([], 'Your trophies'), null);
  assert.equal(trophyCase(undefined, 'Your trophies'), null);
  const got = '2026-12-28T10:00:00.000Z';
  const box = trophyCase([
    {
      slug: 'tank', game: 'Tank', id: 'a', name: 'First run', icon: '🚀', rank: 'bronze', tags: [], got,
    },
    {
      slug: 'pong', game: 'Pong', id: 'b', name: 'Rally', icon: null, rank: 'gold', tags: ['boss', 'fast'], got,
    },
    {
      slug: 'kart', game: 'Kart', id: 'c', name: 'Lap', icon: '🏁', rank: 'silver', tags: [], got,
    },
  ], 'Your trophies');
  assert.deepEqual(withClass(box, 'trophy-name').map(textOf), ['Rally', 'Lap', 'First run']);
  assert.deepEqual(withClass(box, 'trophy-medal').map(textOf), ['🥇', '🥈', '🥉']);
  assert.match(withClass(box, 'trophy')[0].attrs.title, /Gold trophy — earned .* — boss · fast$/);
  assert.doesNotMatch(withClass(box, 'trophy')[1].attrs.title, / — $/, 'no tags, no dash');
  assert.match(textOf(withClass(box, 'trophy')[0]), /Pong/);
  // ⚠️ Gold is a number and nothing else: a gold trophy is a medal and a
  // word, never the studio's gold.
  assert.equal(all(box).some((n) => hasClass(n, 'ach-joy') || hasClass(n, 'gold')), false);
});
