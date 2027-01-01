// A game's tabs and the pages inside them: what each says, and what the code
// calls it (spec/ §6). The words on screen have moved twice and the ids
// never, so this is where the split is held still — a rename of one half
// that drags the other along is the bug these are here to catch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './dom-stand-in.js';

// ⚠️ game-types.js reaches the editors, which reach the client's core.
install();

const {
  modesFor, tabsFor, pagesIn, editorsFor, firstEditor, tabOpens,
} = await import('../public/game-types.js');

const game = (type = null) => ({ kind: 'game', type });
const idsOf = (project) => modesFor(project).map((m) => m.id);
const labelsOf = (project) => modesFor(project).map((m) => m.label);
const labels = (modes) => modes.map((m) => m.label);
const ids = (modes) => modes.map((m) => m.id);

// Four, since 2026-12-28: nine pills in a row were hard to find anything in
// (the pills were Overview, Speak, See, Hear, Touch, Files, Recall, Share
// and Play). Everything else is a page inside one of these.
test('a game is four tabs: Overview, Chat, Edit and Test', () => {
  assert.deepEqual(labels(tabsFor(game())), ['Overview', 'Chat', 'Edit', 'Test']);
  assert.deepEqual(ids(tabsFor(game())), ['overview', 'chat', 'edit', 'play'], 'Test is the code’s `play`');
  assert.deepEqual(labels(tabsFor(game('visual-novel'))), ['Overview', 'Chat', 'Edit', 'Test'], 'whatever its type');
  for (const tab of tabsFor(game())) assert.ok(tab.icon, `${tab.label} has a picture`);
});

test('every other page is inside a tab: the Overview’s two, and Edit’s cards', () => {
  // The Wizard is the Overview's, and a game's versions are Edit's last
  // (since 2027-01-01: they were the Overview's, and took seconds to show).
  assert.deepEqual(labels(pagesIn(game(), 'overview')), ['Wizard', 'Scores']);
  assert.deepEqual(labels(pagesIn(game(), 'edit')), ['Pictures', 'Sounds', 'Controls', 'Achievements', 'Files', 'Versions']);
  assert.deepEqual(pagesIn(game(), 'chat'), [], 'a room is not a page: it is chosen from Chat’s cards');
  assert.deepEqual(pagesIn(game(), 'play'), []);
  // No page is nowhere: each is a tab or in one.
  const tabs = new Set(ids(tabsFor(game('quiz'))));
  for (const m of modesFor(game('quiz'))) assert.ok(tabs.has(m.tab), `${m.label} is in ${m.tab}`);
});

test('a game in Game Design has no Test: there is no game yet', () => {
  assert.ok(!idsOf(game('design')).includes('play'));
  assert.deepEqual(labels(tabsFor(game('design'))), ['Overview', 'Chat', 'Edit']);
  assert.ok(!idsOf({ kind: 'chat', type: null }).includes('play'), 'nor a chat');
});

// A tab opens on itself — its cards — every time, never on where you were
// last. But for one: a game with nothing to edit yet but its design.
test('a tab opens on its own cards, and Edit on the design while that is all there is', () => {
  for (const tab of ['overview', 'chat', 'edit', 'play']) assert.equal(tabOpens(game(), tab), tab);
  assert.equal(tabOpens(game('design'), 'edit'), 'design');
  assert.equal(tabOpens(game('design'), 'chat'), 'chat');
  assert.equal(modesFor(game('design')).find((m) => m.id === 'design').tab, 'edit', 'which keeps Edit lit');
});

test('⚠️ the ids are the code\'s own words, whatever the buttons say', () => {
  // An id is not a label with a different case: it is in every `?mode=` link
  // anybody has ever sent and in `mode-<slug>` in every browser here, so a
  // label moving must never move one. See spec/ §6.
  assert.deepEqual(
    idsOf(game()),
    ['overview', 'wizard', 'scores', 'chat', 'edit', 'pics', 'hear', 'controls', 'achievements', 'code', 'versions', 'play'],
  );
  const byId = Object.fromEntries(modesFor(game()).map((m) => [m.id, m.label]));
  assert.deepEqual(
    [byId.pics, byId.hear, byId.controls, byId.code, byId.versions, byId.play],
    ['Pictures', 'Sounds', 'Controls', 'Files', 'Versions', 'Test'],
  );
});

test('a type\'s editors are Edit\'s first cards, keeping their plain names', () => {
  const first = (type) => pagesIn(game(type), 'edit')[0];
  for (const [type, label, id] of [
    ['visual-novel', 'Write', 'story'], ['quiz', 'Questions', 'quiz'], ['adventure', 'Scenes', 'adventure'],
    ['racing', 'Track', 'track'], ['knockdown', 'World', 'world'], ['rollball', 'Level', 'level'],
  ]) {
    assert.equal(first(type).label, label);
    assert.equal(first(type).id, id);
    assert.ok(first(type).icon, 'a card has a picture, its own or Edit’s');
  }
  assert.equal(editorsFor(null).length, 0, 'a free-form game brings none');
});

// "Racer" began as a quiz, had its questions deleted and was built into a
// racer: still a quiz by its column, with a Questions pill over no file. It
// opened there, on an error (2026-12-27).
test('a game opens on its first editor only while the file under it is there', () => {
  const files = (...paths) => paths.map((path) => ({ path }));
  assert.equal(firstEditor('quiz', files('config/questions.js', 'js/quiz.js')), 'quiz');
  assert.equal(firstEditor('quiz', files('js/game.js')), undefined, 'the chat, then');
  assert.equal(firstEditor('racing', files('config/track.js')), 'track');
  assert.equal(firstEditor('racing', files('config/play.js')), undefined);
  assert.equal(firstEditor('rollball', files()), undefined);
  assert.equal(firstEditor('design', files()), 'design', 'the cards write their own file');
  assert.equal(firstEditor(null, files('js/game.js')), undefined, 'a free-form game has none');
  assert.ok(idsOf(game('quiz')).includes('quiz'), 'and the card stays: the type is a column');
});

// The one editor a library brings (spec/ §4, since 2026-12-28): Tag and Sky
// Bridge were made on a blank page and keep their squares in config/level.js.
// ⚠️ Asked of a file under studio/, which no helper can write — so still no
// write_file changes which editors somebody sees (spec/ §12).
test('a game that holds the grid library has the level editor, whatever it was made from', async () => {
  const { S } = await import('../public/main.js');
  const holding = [{ path: 'index.html' }, { path: 'studio/grid.js' }];
  assert.deepEqual(editorsFor(null, holding).map((e) => e.id), ['level']);
  assert.deepEqual(editorsFor('arcade', holding).map((e) => e.id), ['level']);
  assert.deepEqual(editorsFor('quiz', holding).map((e) => e.id), ['quiz', 'level'], 'after its type\'s own');
  assert.deepEqual(editorsFor('rollball', holding).map((e) => e.id), ['level'], 'once, where the type brings it');
  assert.deepEqual(editorsFor('design', holding).map((e) => e.id), ['design'], 'not while it is still cards');
  assert.equal(editorsFor(null, holding)[0].isPath('config/level.js'), true);
  assert.doesNotMatch(editorsFor(null, holding)[0].what, /maze|ball|coin/, 'and says nothing of Roll a ball');

  // A file of the game's own by that name is not the library.
  for (const path of ['js/grid.js', 'config/grid.js', 'studio/grid.json', 'assets/studio/grid.js']) {
    assert.equal(editorsFor(null, [{ path }]).length, 0, path);
  }
  // With no list handed in it is the open game's files that are asked.
  S.files = holding;
  assert.deepEqual(labels(pagesIn(game(), 'edit')).slice(0, 2), ['Level', 'Pictures']);
  assert.equal(pagesIn(game(), 'edit')[0].id, 'level');
  S.files = [];
  assert.ok(!idsOf(game()).includes('level'));
  // Where a game opens is its type's to say: a library's editor is a card.
  assert.equal(firstEditor(null, [...holding, { path: 'config/level.js' }]), undefined);
});

// A game born in Game Design opens on the cards, and has no Controls: how it
// is held is one of them, and Make it writes the file.
test('a game in Game Design has the cards and no Controls', () => {
  assert.deepEqual(
    idsOf(game('design')),
    ['overview', 'wizard', 'scores', 'chat', 'edit', 'design', 'pics', 'hear', 'achievements', 'code', 'versions'],
  );
  assert.deepEqual(labels(pagesIn(game('design'), 'edit')).slice(0, 2), ['Game Design', 'Pictures']);
  assert.equal(editorsFor('design')[0].id, 'design', 'so it is what a new game opens on');
});

// Every type a template makes has its editor registered, and an editor over a
// file of its own is the type's heart — so the studio opens a new game in it.
test('every template with a heart it edits has that editor registered', async () => {
  const fs = await import('node:fs');
  const { templates } = JSON.parse(fs.readFileSync(new URL('../public/game-templates/index.json', import.meta.url), 'utf8'));
  for (const [type, t] of Object.entries(templates)) {
    for (const e of editorsFor(type).filter((x) => x.isPath)) {
      assert.equal(e.isPath(t.heart), true, `${type}: ${e.id} edits ${t.heart}`);
    }
  }
});

test('a chat project is one room and no row', () => {
  assert.deepEqual(idsOf({ kind: 'chat' }), ['chat']);
  assert.deepEqual(idsOf(null), ['chat']);
});

// None of a game's: a gallery is not played, has no tree and no editors. Its
// three are each a tab, with nothing inside any of them.
test('a gallery is itself first, then its room, then its link', () => {
  const gallery = { kind: 'gallery', type: null };
  assert.deepEqual(idsOf(gallery), ['gallery', 'chat', 'share']);
  assert.deepEqual(labelsOf(gallery), ['Gallery', 'Chat', 'Share']);
  assert.deepEqual(ids(tabsFor(gallery)), ['gallery', 'chat', 'share']);
});

test('⚠️ every page says what is behind it', () => {
  // The line on its card, under the pointer on its tab, and in the search:
  // an empty or circular `what` leaves a button nobody can read.
  for (const mode of [...modesFor(game('visual-novel')), ...modesFor(game('quiz'))]) {
    assert.ok(mode.what?.length > 20, `${mode.label} says what it holds`);
    assert.ok(
      !mode.what.toLowerCase().startsWith(mode.label.toLowerCase()),
      `${mode.label} explains rather than repeating itself`,
    );
  }
});

test('no two pages read the same', () => {
  const all = labelsOf(game('visual-novel'));
  assert.equal(new Set(all).size, all.length);
});
