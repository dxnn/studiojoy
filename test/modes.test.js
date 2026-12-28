// The mode row: what the pills say, and what the code calls them (spec/ §6).
// The two are deliberately different words now, so this is where the split is
// held still — a rename of one half that drags the other along is the bug
// these are here to catch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './dom-stand-in.js';

// ⚠️ game-types.js reaches the editors, which reach the client's core.
install();

const { modesFor, editorsFor, firstEditor } = await import('../public/game-types.js');

const game = (type = null) => ({ kind: 'game', type });
const idsOf = (project) => modesFor(project).map((m) => m.id);
const labelsOf = (project) => modesFor(project).map((m) => m.label);

// …with Files, Share and Play plainly named: Files was Taste and Share was
// Smell until 2026-10-29, and Play is the game itself, which was the rail
// beside every other mode until 2026-10-05 (spec/ §6).
// …and the Overview first, the map of the rest, since 2026-12-21.
test('the pills are the Overview, the senses and three plain words, in the row order the code has always had', () => {
  assert.deepEqual(
    labelsOf(game()),
    ['Overview', 'Speak', 'See', 'Hear', 'Touch', 'Files', 'Recall', 'Share', 'Play'],
  );
});

test('a game in Game Design has no Play: there is no game yet', () => {
  assert.ok(!idsOf(game('design')).includes('play'));
  assert.ok(!idsOf({ kind: 'chat', type: null }).includes('play'), 'nor a chat');
});

test('⚠️ the ids are the code\'s own words, whatever the pills say', () => {
  // An id is not a label with a different case: it is in every `?mode=` link
  // anybody has ever sent and in `mode-<slug>` in every browser here, so a
  // label moving must never move one. See spec/ §6.
  assert.deepEqual(
    idsOf(game()),
    ['overview', 'chat', 'pics', 'hear', 'controls', 'code', 'versions', 'share', 'play'],
  );
});

test('a type\'s editors sit after the chat, keeping their plain names', () => {
  assert.deepEqual(labelsOf(game('visual-novel')).slice(1, 3), ['Speak', 'Write']);
  assert.deepEqual(labelsOf(game('quiz')).slice(1, 3), ['Speak', 'Questions']);
  assert.deepEqual(labelsOf(game('adventure')).slice(1, 3), ['Speak', 'Scenes']);
  assert.deepEqual(labelsOf(game('racing')).slice(1, 3), ['Speak', 'Track']);
  assert.deepEqual(idsOf(game('visual-novel')).slice(1, 3), ['chat', 'story']);
  assert.deepEqual(idsOf(game('adventure')).slice(1, 3), ['chat', 'adventure']);
  assert.deepEqual(idsOf(game('racing')).slice(1, 3), ['chat', 'track']);
  assert.deepEqual(labelsOf(game('knockdown')).slice(1, 3), ['Speak', 'World']);
  assert.deepEqual(idsOf(game('knockdown')).slice(1, 3), ['chat', 'world']);
  assert.deepEqual(labelsOf(game('rollball')).slice(1, 3), ['Speak', 'Level']);
  assert.deepEqual(idsOf(game('rollball')).slice(1, 3), ['chat', 'level']);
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
  assert.ok(idsOf(game('quiz')).includes('quiz'), 'and the pill stays: the type is a column');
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
  assert.deepEqual(labelsOf(game()).slice(1, 3), ['Speak', 'Level']);
  assert.deepEqual(idsOf(game()).slice(1, 3), ['chat', 'level']);
  S.files = [];
  assert.ok(!idsOf(game()).includes('level'));
  // Where a game opens is its type's to say: a library's editor is a pill.
  assert.equal(firstEditor(null, [...holding, { path: 'config/level.js' }]), undefined);
});

// A game born in Game Design opens on the cards, and has no Controls: how it
// is held is one of them, and Make it writes the file.
test('a game in Game Design has the cards and no Controls', () => {
  assert.deepEqual(idsOf(game('design')), ['overview', 'chat', 'design', 'pics', 'hear', 'code', 'versions', 'share']);
  assert.deepEqual(labelsOf(game('design')).slice(1, 3), ['Speak', 'Game Design']);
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

// None of a game's: a gallery is not played, has no tree and no editors.
test('a gallery is itself first, then its room', () => {
  assert.deepEqual(idsOf({ kind: 'gallery', type: null }), ['gallery', 'chat', 'share']);
  assert.deepEqual(labelsOf({ kind: 'gallery', type: null }), ['Gallery', 'Speak', 'Share']);
});

test('⚠️ every pill says what is behind it, because the senses do not', () => {
  // Recall is the versions and Touch is the controls: the words under the
  // pointer are the whole of the explanation, so an empty or circular `what`
  // leaves a button nobody can read.
  for (const mode of [...modesFor(game('visual-novel')), ...modesFor(game('quiz'))]) {
    assert.ok(mode.what?.length > 20, `${mode.label} says what it holds`);
    assert.ok(
      !mode.what.toLowerCase().startsWith(mode.label.toLowerCase()),
      `${mode.label} explains rather than repeating itself`,
    );
  }
});

test('no two pills read the same', () => {
  const labels = labelsOf(game('visual-novel'));
  assert.equal(new Set(labels).size, labels.length);
});
