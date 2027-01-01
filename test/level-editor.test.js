// The level editor's model: config/level.js read without running it, written
// back byte for byte, the checks only a whole level can make, the list of
// levels, and the kinds of square a game makes up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  levelModel, levelText, levelChecks, levelShape, paint, addRow, removeRow,
  addColumn, removeColumn, reachable, find, isLevelPath, addLevel, duplicateLevel,
  moveLevel, deleteLevel, addSquare, deleteSquare, usesOf, legend, lentAll,
  tagsOf, toggleTag, groupOf, placeInGroup, MAX_TAGS,
  MAX_SIDE, MIN_SIDE, levelName, symbolProblem, setSymbol,
} from '../public/level-editor.js';

const grid = (lines) => ({ rows: lines.map((l) => [...l]) });
const text = (levels, squares = {}) => levelText({ levels: levels.map(grid), squares });
const model = (levels, squares = {}) => levelModel(text(levels, squares));
const one = (lines, squares = {}) => {
  const m = model([lines], squares);
  return [m.levels[0], m.squares];
};

const BOMB = { name: 'Bomb', colour: '#ff5533', solid: false };
const CRATE = { name: 'Crate', colour: '#aa7744', solid: true };

test('the file is its own path and nothing else', () => {
  assert.equal(isLevelPath('config/level.js'), true);
  assert.equal(isLevelPath('config/world.js'), false);
});

test('levels and made-up squares read and write back byte for byte', () => {
  const src = text([['#####', '#S G#', '#.o.#', '#####'], ['#####', '#SbG#', '#####']], { b: BOMB });
  const m = levelModel(src);
  assert.equal(m.ok, true, m.reason);
  assert.equal(m.levels.length, 2);
  assert.equal(m.levels[0].rows[1][2], ' ', 'a space is a hole');
  assert.deepEqual(m.squares, { b: BOMB });
  assert.equal(levelText(m), src);
  assert.match(src, /const SQUARES = \{\n {2}b: \{ name: "Bomb", colour: "#ff5533", solid: false \},\n\};/);
  assert.match(text([['#S.G#']]), /const SQUARES = \{\};/, 'none made up is an empty legend, still there');
});

test('a short row is padded with holes, as a trimmed line would be', () => {
  const m = levelModel('const LEVELS = [\n  [\n    "####",\n    "#S",\n  ],\n];\n');
  assert.equal(m.ok, true, m.reason);
  assert.deepEqual(m.levels[0].rows[1], ['#', 'S', ' ', ' ']);
  assert.deepEqual(m.squares, {}, 'SQUARES may be left out');
});

test('anything past the shape declines', () => {
  const grown = (s) => assert.equal(levelModel(s).ok, false, s);
  grown('const LEVEL = ["#S.G#"];\n');
  grown('const LEVELS = [["#x#"]];\n');
  grown('const LEVELS = ["###"];\n');
  grown('const LEVELS = [[1, 2]];\n');
  grown('const LEVELS = [];\n');
  grown('const LEVELS = [[]];\n');
  grown('const LEVELS = [[""]];\n');
  grown('const LEVELS = [["###"]];\nconst MORE = 1;\n');
  grown('const SQUARES = {};\nconst LEVELS = [["###"]];\n');
  const legend = (entry) => `const LEVELS = [["#Sb#"]];\nconst SQUARES = { ${entry} };\n`;
  assert.equal(levelModel(legend('b: { name: "Bomb", colour: "#ff5533", solid: false }')).ok, true);
  grown(legend('b: { name: "Bomb", colour: "#ff5533", solid: false, hurts: 2 }'));
  grown(legend('b: { name: "Bomb", colour: "#ff5533" }'));
  grown(legend('b: { name: "Bomb", colour: "red", solid: false }'));
  grown(legend('b: { name: "", colour: "#ff5533", solid: false }'));
  grown(legend('b: { name: "Bomb", colour: "#ff5533", solid: "no" }'));
  grown(legend('b: { name: "Bomb", colour: "#ff5533", solid: false, only: 0 }'));
  grown(legend('b: { name: "Bomb", colour: "#ff5533", solid: false, only: 1.5 }'));
  grown(legend('b: { name: "Bomb", colour: "#ff5533", solid: false, only: "2" }'));
  grown(legend('bb: { name: "Bomb", colour: "#ff5533", solid: false }'));
  grown(legend('b: { name: "Bomb", colour: "#ff5533", solid: false }, "b": { name: "Bell", colour: "#ff5533", solid: false }'));
  // Naming one of the six is saying which of them the game has: this one
  // has a coin and a floor, and no wall or start to make a level of.
  const orb = levelModel('const LEVELS = [["#So#"]];\nconst SQUARES = { o: { name: "Orb", colour: "#ff5533", solid: false } };\n');
  assert.equal(orb.ok, false);
  assert.match(orb.reason, /"#"/, 'and the reason names the character');
});

// Tag's arena, as a game that holds the grid library keeps it: every kind
// its own to name, some of them not letters, one of them a pair.
const WALL = { name: 'Wall', colour: '#98c1d9', solid: true };
const START = { name: 'Start', colour: '#5ad1ff', solid: false };
const DOOR = { name: 'Door', colour: '#c77dff', solid: false, only: 2 };
const OWN = { 1: DOOR, '#': WALL, '=': CRATE, S: START, '>': BOMB };

test('a game that names its own squares has those, the floor, and nothing lent', () => {
  const src = text([['#####', '#S>1#', '#=S1#', '#####']], OWN);
  const m = levelModel(src);
  assert.equal(m.ok, true, m.reason);
  assert.equal(lentAll(m.squares), false);
  assert.deepEqual(Object.keys(legend(m.squares)).sort(), ['#', '.', '1', '=', '>', 'S'].sort());
  assert.equal(levelText(m), src, 'and it writes back byte for byte');
  assert.match(src, /\n {2}"1": \{ name: "Door", colour: "#c77dff", solid: false, only: 2 \},\n {2}"#": \{/, 'a digit first, as a JS object keeps it; what is not a letter in quotes');
  assert.match(src, /\n {2}S: \{ name: "Start"/);
  assert.doesNotMatch(src, /ball|roll/i, 'none of Roll a ball’s words over it');

  // No hole, goal or coin it never asked for — in a row, or to end one with.
  for (const row of ['#S G#', '#SoG#', '#S']) {
    const bad = levelModel(text([['#####', row, '#####']], OWN));
    assert.equal(bad.ok, false, row);
    assert.ok(bad.reason, row);
  }
  // A file lent all six takes a kind painted as a digit too.
  assert.equal(levelModel(text([['#S1G#']], { 1: DOOR })).ok, true);
});

test('a file keeps its own words over its levels and its squares', () => {
  const own = [
    '// Our arena.', '//   1  a door, always two', 'const LEVELS = [', '  [', '    "#S1#",', '  ],', '];', '',
    '// What is in it.', 'const SQUARES = {',
    '  "1": { name: "Door", colour: "#c77dff", solid: false, only: 2 },',
    '  "#": { name: "Wall", colour: "#98c1d9", solid: true },',
    '  S: { name: "Start", colour: "#5ad1ff", solid: false },', '};', '',
  ].join('\n');
  const m = levelModel(own);
  assert.equal(m.ok, true, m.reason);
  assert.equal(levelText(m), own);
  // Anything but comments up there, and the studio's note stands in.
  const strict = levelModel(`"use strict";\n${own}`);
  assert.equal(strict.ok, true, strict.reason);
  assert.match(levelText(strict), /^\/\/ The levels, in the order they are played/);
  assert.match(levelText(strict), /\/\/ What is in it\.\nconst SQUARES/, 'each note on its own');
});

test('a kind a level has only so many of is moved, checked, and never the ball’s business', () => {
  const [m, squares] = one(['######', '#S1.1#', '#....#', '######'], OWN);
  assert.equal(paint(m, 2, 2, '1', squares), true);
  assert.deepEqual(find(m, '1'), [[1, 4], [2, 2]], 'a third of a pair moves the first');
  assert.equal(m.rows[1][2], '.');
  assert.equal(paint(m, 2, 3, 'S', squares), true);
  assert.equal(find(m, 'S').length, 2, 'and a kind with no number is as many as you like');
  assert.equal(paint(m, 2, 4, 'G', squares), false, 'a goal is not a kind this game has');
  assert.deepEqual(levelChecks(m, squares), []);

  m.rows[2][2] = '.';
  assert.deepEqual(levelChecks(m, squares), ['Door: a level has 2 or none, and this one has 1.']);
  m.rows[1][4] = '.';
  assert.deepEqual(levelChecks(m, squares), [], 'none is fine');
  m.rows[1][1] = '.';
  m.rows[2][3] = '#';
  assert.deepEqual(levelChecks(m, squares), ['There is nowhere to start — put a Start down.']);
  // Walled off from everything, and nobody says a ball cannot roll there.
  const [sealed, legendOf] = one(['#####', '#S#.#', '#####'], { ...OWN, G: { name: 'Flag', colour: '#6bcb77', solid: false } });
  assert.deepEqual(levelChecks(sealed, legendOf), ['There is no Flag to get to.']);
});

test('a new level is made of what the game has, and its six are never deleted', () => {
  const m = model([['#####', '#S>.#', '#####']], OWN);
  assert.equal(addLevel(m, 0), 1);
  const fresh = m.levels[1].rows.map((row) => row.join(''));
  assert.equal(fresh[1], '#......#', 'floor where a goal would be');
  assert.equal(fresh[4], '#S.....#');
  assert.equal(levelModel(levelText(m)).ok, true);
  assert.equal(usesOf(m, '='), 0);
  assert.equal(deleteSquare(m, '='), true, 'a kind of its own goes');
  for (const row of m.levels) row.rows = row.rows.map((r) => r.map((ch) => (ch === '#' ? '.' : ch)));
  assert.equal(deleteSquare(m, '#'), false, 'a wall nobody painted stays: it is one of the six');
  assert.equal(addSquare(m), 'a');
});

test('reachable rolls four ways, never through a wall, a solid square or over a hole', () => {
  const [level, squares] = one(['######', '#S# .#', '#.  ##', '#o..##', '######']);
  const can = reachable(level, squares);
  assert.ok(can.has('3,1'), 'down the side');
  assert.ok(can.has('3,3'));
  assert.ok(!can.has('1,3'), 'a hole is never a way on');
  assert.ok(!can.has('1,4'), 'so the floor past it, walled in, is out of reach');
  const [made, legend] = one(['#######', '#SbcG.#', '#######'], { b: BOMB, c: CRATE });
  const across = reachable(made, legend);
  assert.ok(across.has('1,2'), 'a made-up square the ball rolls over');
  assert.ok(!across.has('1,3') && !across.has('1,4'), 'a solid one is a wall');
});

test('the checks say what only the whole level can', () => {
  const say = (lines, squares = {}) => levelChecks(...one(lines, squares)).join('\n');
  assert.equal(say(['#####', '#S.G#', '#####']), '');
  assert.match(say(['#####', '#..G#', '#####']), /nowhere for the ball to start/);
  assert.match(say(['#####', '#S..#', '#####']), /no goal/);
  assert.match(say(['#####', '#S#G#', '#####']), /cannot roll from the start to the goal/);
  assert.match(say(['#####', '#S G#', '#####']), /cannot roll from the start to the goal/, 'a hole is in the way too');
  assert.match(say(['#####', '#ScG#', '#####'], { c: CRATE }), /cannot roll from the start to the goal/, 'and a solid square');
  assert.equal(say(['#####', '#SbG#', '#####'], { b: BOMB }), '', 'a square it rolls over is not in the way');
  assert.match(say(['######', '#S.G#o', '######']), /A coin is where the ball cannot roll/);
  const wide = '#'.repeat(MAX_SIDE + 1);
  assert.match(say([wide, `#S.G${'.'.repeat(MAX_SIDE - 4)}#`, wide]), /phone starts to crawl/);
});

test('painting keeps one start and one goal, and the grid stays in bounds', () => {
  const [m, squares] = one(['#####', '#S.G#', '#####'], { b: BOMB });
  assert.equal(paint(m, 1, 2, 'S', squares), true);
  assert.deepEqual(find(m, 'S'), [[1, 2]], 'the start moved');
  assert.equal(m.rows[1][1], '.', 'and left floor behind');
  assert.equal(paint(m, 1, 2, 'S', squares), false, 'painting what is there changes nothing');
  assert.equal(paint(m, 9, 9, '#', squares), false, 'off the grid');
  assert.equal(paint(m, 1, 1, 'x', squares), false, 'not a kind of square this game has');
  assert.equal(paint(m, 1, 1, 'b', squares), true, 'a made-up kind is painted like the six');
  assert.equal(addRow(m), true);
  assert.deepEqual(levelShape(m), { rows: 4, cols: 5, coins: 0 });
  assert.equal(m.rows[3].join(''), '.....', 'a new row is floor');
  assert.equal(addColumn(m), true);
  assert.equal(m.rows[0].length, 6);
  assert.equal(removeColumn(m), true);
  assert.equal(removeRow(m), true);
  const [small] = one(['###', '#S#', '###']);
  assert.equal(removeRow(small), false, `never below ${MIN_SIDE}`);
  assert.equal(removeColumn(small), false);
});

test('a new level is one the ball can already finish, and the list is never empty', () => {
  const m = model([['#####', '#S.G#', '#####']]);
  assert.equal(addLevel(m, 0), 1);
  assert.deepEqual(levelChecks(m.levels[1], m.squares), []);
  assert.equal(duplicateLevel(m, 0), 1, 'a copy lands right after');
  m.levels[1].rows[1][2] = '#';
  assert.equal(m.levels[0].rows[1][2], '.', 'and is its own grid, not the same one');
  assert.equal(m.levels.length, 3);
  assert.equal(moveLevel(m, 2, -1), 1);
  assert.equal(moveLevel(m, 0, -1), null, 'nothing before the first');
  assert.equal(deleteLevel(m, 2), 1, 'the one before it is next');
  assert.equal(deleteLevel(m, 0), 0);
  assert.equal(deleteLevel(m, 0), null, 'the last one stays');
  assert.equal(m.levels.length, 1);
});

test('a made-up kind takes the next free letter, and goes only when nothing is painted with it', () => {
  const m = model([['#####', '#SaG#', '#####']], { a: BOMB });
  const ch = addSquare(m);
  assert.equal(ch, 'b', 'a is taken');
  assert.equal(m.squares.b.solid, false);
  assert.equal(usesOf(m, 'a'), 1);
  assert.equal(deleteSquare(m, 'a'), false, 'painted on a square');
  assert.equal(deleteSquare(m, 'b'), true);
  assert.equal('b' in m.squares, false);
  const full = model([['#S.G#']]);
  let added = 0;
  while (addSquare(full)) added += 1;
  assert.equal(added, 49, 'every letter but o, S and G');
  assert.equal(levelModel(levelText(full)).ok, true, 'and every one of them reads back');
});

// Tags (2026-12-28): who or what a level is for, a third list beside the two,
// because a level cannot stop being its rows (the compatibility law).
test('a level\'s tags are a third list, written only when there is one', () => {
  const m = model([['#S.G#'], ['#S.G#'], ['#S.G#']]);
  const plain = levelText(m);
  assert.doesNotMatch(plain, /TAGS/, 'a file with no tag is the file it always was');
  assert.deepEqual(m.levels.map((lv) => lv.tags), [[], [], []]);

  assert.equal(toggleTag(m.levels[0], '  2   players '), true);
  assert.deepEqual(m.levels[0].tags, ['2 players'], 'kept trimmed, its spaces single');
  assert.equal(toggleTag(m.levels[2], 'race'), true);
  const src = levelText(m);
  assert.match(src, /\nconst TAGS = \[\n {2}\["2 players"\],\n {2}\[\],\n {2}\["race"\],\n\];\n$/);
  const back = levelModel(src);
  assert.equal(back.ok, true, back.reason);
  assert.deepEqual(back.levels.map((lv) => lv.tags), [['2 players'], [], ['race']]);
  assert.equal(levelText(back), src, 'and reads and writes back byte for byte');

  // The same word again takes it off; with the last one gone, so is the list.
  assert.equal(toggleTag(back.levels[0], '2 players'), true);
  assert.equal(toggleTag(back.levels[2], 'race'), true);
  assert.equal(levelText(back), plain);
});

test('a tag is a few words, a level has a few, and anything else declines', () => {
  const m = model([['#S.G#']]);
  const [lv] = m.levels;
  assert.equal(toggleTag(lv, '   '), false, 'never an empty one');
  assert.equal(toggleTag(lv, 'x'.repeat(21)), false, 'never one too long');
  for (let i = 0; i < MAX_TAGS; i += 1) assert.equal(toggleTag(lv, `tag ${i}`), true);
  assert.equal(toggleTag(lv, 'one more'), false, 'never a fifth');
  assert.equal(lv.tags.length, MAX_TAGS);

  const base = text([['#S.G#'], ['#S.G#']]);
  const withTags = (list) => `${base}const TAGS = ${list};\n`;
  assert.equal(levelModel(withTags('[["a"]]')).ok, true, 'fewer lists than levels: the rest have none');
  assert.deepEqual(levelModel(withTags('[["a"]]')).levels[1].tags, []);
  for (const bad of [
    '[["a"], ["b"], ["c"]]', // more lists than levels
    '["a", "b"]', // a word where a list goes
    '[["a", "a"]]', // the same tag twice
    '[[" a"]]', // not as it would be kept
    '[[""]]',
    '[[1]]',
    `[["${'x'.repeat(21)}"]]`,
    '{}',
  ]) assert.equal(levelModel(withTags(bad)).ok, false, bad);
  // TAGS is the third and nothing else is: no fourth, and not before SQUARES.
  assert.equal(levelModel(`${base}const TAGS = [];\nconst MORE = 1;\n`).ok, false);
  assert.equal(levelModel('const LEVELS = [["#S.G#"]];\nconst TAGS = [];\n').ok, false);
});

test('a file keeps its own words over its tags', () => {
  const src = [
    'const LEVELS = [', '  [', '    "#S.G#",', '  ],', '];', '',
    'const SQUARES = {};', '',
    '// One, two, four or eight: how many a level is for.',
    'const TAGS = [', '  ["1 player"],', '];', '',
  ].join('\n');
  const m = levelModel(src);
  assert.equal(m.ok, true, m.reason);
  assert.deepEqual(m.notes.tags, ['// One, two, four or eight: how many a level is for.']);
  assert.match(levelText(m), /\/\/ One, two, four or eight: how many a level is for\.\nconst TAGS = \[/);
});

test('levels with the same tags are a group, each counted from its own first', () => {
  const m = model([['#S.G#'], ['#S.G#'], ['#S.G#'], ['#S.G#'], ['#S.G#']]);
  ['1 player', '1 player', '2 players', '1 player'].forEach((tag, i) => toggleTag(m.levels[i], tag));
  assert.deepEqual(tagsOf(m), ['1 player', '2 players']);
  assert.deepEqual(m.levels.map(groupOf), ['1 player', '1 player', '2 players', '1 player', '']);
  assert.deepEqual(m.levels.map((_, i) => placeInGroup(m, i)), [1, 2, 1, 3, 1]);
  // The same tags in another order are the same group.
  toggleTag(m.levels[0], 'race');
  toggleTag(m.levels[1], 'race');
  toggleTag(m.levels[1], '1 player');
  toggleTag(m.levels[1], '1 player');
  assert.deepEqual(m.levels[1].tags, ['race', '1 player']);
  assert.equal(groupOf(m.levels[0]), groupOf(m.levels[1]));

  // A new level is for whoever the one it follows is for, and so is a copy;
  // a move carries a level's tags with it.
  assert.equal(addLevel(m, 2), 3);
  assert.deepEqual(m.levels[3].tags, ['2 players']);
  assert.equal(duplicateLevel(m, 3), 4);
  m.levels[4].tags.push('x');
  assert.deepEqual(m.levels[3].tags, ['2 players'], 'a copy of the list, not the same one');
  assert.equal(moveLevel(m, 2, -1), 1);
  assert.deepEqual(m.levels[1].tags, ['2 players']);
});

// What a level is called (Dann, 2027-01-01): a fourth list beside the other
// three, a name a level, written only when some level has one — so a game
// from before is the file it always was, and a game that never reads it
// loses nothing.
test('a level\'s name is a fourth list, written only when there is one', () => {
  const m = model([['#S.G#'], ['#S.G#'], ['#S.G#']]);
  const plain = levelText(m);
  assert.doesNotMatch(plain, /NAMES/);
  assert.deepEqual(m.levels.map((lv) => lv.name), ['', '', '']);

  m.levels[1].name = levelName('  The   yard\n ');
  assert.equal(m.levels[1].name, 'The yard', 'a line of plain words, trimmed');
  const src = levelText(m);
  assert.match(src, /\nconst NAMES = \[\n {2}"",\n {2}"The yard",\n {2}"",\n\];\n$/);
  const back = levelModel(src);
  assert.equal(back.ok, true, back.reason);
  assert.deepEqual(back.levels.map((lv) => lv.name), ['', 'The yard', '']);
  assert.equal(levelText(back), src, 'and reads and writes back byte for byte');

  // With tags too, it comes after them; a name goes where its level goes,
  // and a copy or a new level starts with none.
  toggleTag(back.levels[1], 'race');
  assert.match(levelText(back), /const TAGS = \[[^]*\];\n\n\/\/ What each level is called[^]*\nconst NAMES = \[/);
  assert.equal(levelModel(levelText(back)).ok, true);
  assert.equal(moveLevel(back, 1, 1), 2);
  assert.deepEqual(back.levels.map((lv) => lv.name), ['', '', 'The yard']);
  assert.equal(duplicateLevel(back, 2), 3);
  assert.equal(back.levels[3].name, '');
  assert.equal(addLevel(back, 3), 4);
  assert.equal(back.levels[4].name, '');

  // The last name taken off: the list goes with it.
  back.levels[2].name = '';
  assert.doesNotMatch(levelText(back), /NAMES/);
});

test('a name is kept short and plain, and a list that does not fit its levels declines', () => {
  assert.equal(levelName('x'.repeat(80)).length, 30);
  assert.equal(levelName(null), '');
  assert.equal(levelName('a\tb\u0007c'), 'a b c');
  const base = text([['#S.G#'], ['#S.G#']]);
  // ⚠️ Lenient about what a hand wrote — a space left on the end costs
  // nobody their editor — and strict about the shape.
  const roomy = levelModel(`${base}\nconst NAMES = [\n  " One ",\n];\n`);
  assert.equal(roomy.ok, true, roomy.reason);
  assert.deepEqual(roomy.levels.map((lv) => lv.name), ['One', ''], 'fewer names than levels: the later ones have none');
  for (const list of ['["One", "Two", "Three"]', '["One", 2]', '"One"', '[["One"], []]']) {
    assert.equal(levelModel(`${base}\nconst NAMES = ${list};\n`).ok, false, list);
  }
});

// The sign a kind is painted as (Dann, 2027-01-01): any one character the
// file has no other use for. Changing it moves every square painted with it.
test('a kind\'s sign is any one character nothing else has, and never one of the studio\'s six', () => {
  const m = model([['#####', '#SbG#', '#b.b#', '#####']], { b: BOMB });
  assert.equal(symbolProblem(m, 'b', '!'), null);
  assert.equal(symbolProblem(m, 'b', 'b'), null, 'itself is no change');
  assert.match(symbolProblem(m, 'b', '#'), /taken/);
  assert.match(symbolProblem(m, 'b', ''), /One letter/);
  assert.match(symbolProblem(m, 'b', 'ab'), /One letter/);
  assert.match(symbolProblem(m, 'b', ' '), /One letter/, 'a space is a hole');
  assert.match(symbolProblem(m, 'b', 'é'), /One letter/, 'plain characters only');
  addSquare(m);
  const other = Object.keys(m.squares).find((ch) => ch !== 'b');
  assert.match(symbolProblem(m, 'b', other), /taken/);
  // ⚠️ One of the six keeps its sign: naming one is what says the squares
  // are the game's own.
  const own = model([['###']], { '#': CRATE });
  assert.equal(own.ok, true, own.reason);
  assert.match(symbolProblem(own, '#', 'w'), /keeps its sign/);
  assert.equal(setSymbol(own, '#', 'w'), false);

  assert.equal(setSymbol(m, 'b', '!'), true);
  assert.equal(usesOf(m, '!'), 3);
  assert.equal(usesOf(m, 'b'), 0);
  assert.deepEqual(Object.keys(m.squares), ['!', other], 'in the place it had');
  assert.deepEqual(m.squares['!'], BOMB);
  const back = levelModel(levelText(m));
  assert.equal(back.ok, true, back.reason);
  assert.equal(back.levels[0].rows[1][2], '!');
  assert.equal(setSymbol(m, '!', other), false, 'taken: nothing moves');
  assert.equal(usesOf(m, '!'), 3);
});
