// The grid library (spec/ §4): config/level.js asked about, in a vm the way a
// page loads it — the config's `const`s first, then the library, as classic
// scripts sharing one global scope. Its calls are the compatibility law's to
// keep from version 1, so each is held here by what it answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { levelModel, levelText } from '../public/level-editor.js';

const read = (rel) => fs.readFileSync(new URL(`../public/${rel}`, import.meta.url), 'utf8');
const GRID = read('studio-lib/grid/grid.js');

// What comes back is made in the vm, by its own Array: handed over as plain
// values, so a list is compared by what is in it.
function boot(config) {
  const context = vm.createContext({});
  if (config) vm.runInContext(config, context);
  vm.runInContext(GRID, context);
  const Grid = vm.runInContext('Grid', context);
  const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  return new Proxy(Grid, {
    get: (grid, name) => (typeof grid[name] === 'function'
      ? (...args) => plain(grid[name](...args))
      : grid[name]),
  });
}

const ARENA = `
const LEVELS = [
  [
    "#######",
    "#S..=1#",
    "#.#...#",
    "#1..~S#",
    "#######",
  ],
  [
    "###",
    "#S",
    "###",
  ],
];
const SQUARES = {
  "=": { name: "Crate", colour: "#aa7744", solid: true },
  "~": { name: "Water", colour: "#4d96ff", solid: false },
  "1": { name: "Door", colour: "#c77dff", solid: false, only: 2 },
};
`;

test('a level is asked about by row and column, and outside it is nothing solid can leave by', () => {
  const Grid = boot(ARENA);
  assert.equal(Grid.levels, 2);
  assert.equal(Grid.level, 0);
  assert.deepEqual([Grid.rows, Grid.cols], [5, 7]);
  assert.equal(Grid.at(1, 1), 'S');
  assert.equal(Grid.at(1, 4), '=');
  assert.equal(Grid.at(-1, 0), '', 'outside');
  assert.equal(Grid.at(0, 7), '');
  assert.equal(Grid.solid('#'), true, 'a wall, without SQUARES saying so');
  assert.equal(Grid.solid('='), true, 'what SQUARES says');
  assert.equal(Grid.solid('~'), false);
  assert.equal(Grid.solid('.'), false);
  assert.equal(Grid.solid(''), true, 'and outside');
  assert.equal(Grid.open(1, 1), true);
  assert.equal(Grid.open(1, 4), false);
  assert.equal(Grid.open(9, 9), false);
  assert.deepEqual(Grid.where('1'), [[1, 5], [3, 1]]);
  assert.deepEqual(Grid.where('S'), [[1, 1], [3, 5]]);
  assert.deepEqual(Grid.where('G'), []);
});

test('a square has a middle in the world, and a place in the world has a square', () => {
  const Grid = boot(ARENA);
  assert.deepEqual(Grid.toWorld(2, 3), [0, 0], 'the level\'s middle is the world\'s');
  assert.deepEqual(Grid.toWorld(0, 0), [-3, -2]);
  assert.deepEqual(Grid.toSquare(-3, -2), [0, 0]);
  assert.deepEqual(Grid.toSquare(0.4, -0.4), [2, 3], 'anywhere in the square');
  assert.deepEqual(Grid.toSquare(...Grid.toWorld(3, 5)), [3, 5]);
  assert.notEqual(Grid.key(1, 2), Grid.key(2, 1));
});

test('use changes which level is asked about, and a short row ends in spaces', () => {
  const Grid = boot(ARENA);
  assert.equal(Grid.use(2), false, 'there is no third');
  assert.equal(Grid.use(-1), false);
  assert.equal(Grid.use('1'), false);
  assert.equal(Grid.level, 0, 'and a level that is not there changes nothing');
  assert.equal(Grid.use(1), true);
  assert.deepEqual([Grid.level, Grid.rows, Grid.cols], [1, 3, 3]);
  assert.equal(Grid.at(1, 2), ' ', 'as the level editor reads it');
  assert.equal(Grid.open(1, 2), true, 'a hole is somewhere to fall, not a wall');
  assert.equal(Grid.at(1, 3), '');
  assert.deepEqual(Grid.where('S'), [[1, 1]]);
});

test('steps counts the walk from a square, and next takes one of them', () => {
  const Grid = boot(ARENA);
  const steps = Grid.steps(1, 1);
  assert.equal(steps[Grid.key(1, 1)], 0);
  assert.equal(steps[Grid.key(1, 3)], 2);
  assert.equal(steps[Grid.key(1, 5)], 6, 'round the crate, never through it');
  assert.equal(steps[Grid.key(1, 4)], -1, 'nobody walks onto a crate');
  assert.equal(steps[Grid.key(0, 0)], -1);
  assert.deepEqual(Grid.steps(0, 0).filter((n) => n >= 0), [], 'from inside a wall there is nowhere');

  assert.deepEqual(Grid.next(steps, 1, 3, true), [1, 2], 'nearer');
  assert.deepEqual(Grid.next(steps, 3, 3, false), [3, 4], 'further');
  assert.deepEqual(Grid.next(steps, 1, 5, false), [1, 5], 'nowhere further: staying is an answer');
  // A tie goes where the fifth argument tips it: [1, 3] and [2, 4] are both
  // two steps from [3, 3], and the first asked about is the one nudged.
  const from = Grid.steps(3, 3);
  const picks = [0, 0.99];
  assert.deepEqual(Grid.next(from, 2, 3, false, () => picks.shift() ?? 0), [1, 3]);
  const others = [0, 0, 0.99];
  assert.deepEqual(Grid.next(from, 2, 3, false, () => others.shift() ?? 0), [2, 4]);
});

test('keepOut pushes a round body out of what is solid and stops it going in', () => {
  const Grid = boot(ARENA);
  // Running left into the wall on the left of [2, 1].
  const [x, y] = Grid.toWorld(2, 1);
  const body = { x: x - 0.4, y, vx: -3, vy: 1 };
  Grid.keepOut(body, 0.3);
  assert.ok(Math.abs(body.x - (x - 0.2)) < 1e-9, 'out to its own size from the wall');
  assert.equal(body.vx, 0, 'and no longer going in');
  assert.equal(body.vy, 1, 'still sliding along it');

  // On a 3D floor a body is { x, z }: the same sums, read off the other name.
  const flat = { x: x - 0.4, z: y, vx: -3, vz: 1 };
  Grid.keepOut(flat, 0.3);
  assert.ok(Math.abs(flat.x - (x - 0.2)) < 1e-9);
  assert.deepEqual([flat.vx, flat.vz], [0, 1]);
  assert.equal('y' in flat, false);

  // In the open nothing is touched; its middle inside a crate, it is put out.
  const free = { x: Grid.toWorld(2, 3)[0], y: Grid.toWorld(2, 3)[1], vx: 2, vy: 2 };
  Grid.keepOut(free, 0.3);
  assert.deepEqual(free, { x: 0, y: 0, vx: 2, vy: 2 });
  const [cx, cy] = Grid.toWorld(1, 4);
  const stuck = { x: cx, y: cy, vx: 0, vy: 0 };
  Grid.keepOut(stuck, 0.3);
  assert.equal(Grid.open(...Grid.toSquare(stuck.x, stuck.y)), true);
});

// Version 2, for a game whose levels have an edge to fall off and a ball that
// bounces (Roll a ball): both are said by the game, and a game that says
// neither has version 1's wall and version 1's stop.
test('a game may say outside is a hole, and how much a body bounces back', () => {
  const Grid = boot(ARENA);
  assert.equal(Grid.outside, '', 'a wall, until a game says otherwise');
  Grid.use(1);
  // The short row's end is a space; past it, outside.
  assert.equal(Grid.open(1, 3), false);
  const before = Grid.steps(1, 1);
  Grid.outside = ' ';
  assert.equal(Grid.outside, ' ');
  assert.equal(Grid.at(1, 3), ' ');
  assert.equal(Grid.at(-1, 0), ' ');
  assert.equal(Grid.open(1, 3), true, 'somewhere to roll off to');
  // ⚠️ A walk still ends at the level's edge: outside has no end to count to.
  assert.deepEqual(Grid.steps(1, 1), before);
  assert.deepEqual(Grid.next(before, 1, 2, false), [1, 2], 'nowhere further than here, in the level');
  const off = { x: Grid.toWorld(1, 2)[0] + 0.45, y: Grid.toWorld(1, 2)[1], vx: 3, vy: 0 };
  Grid.keepOut(off, 0.3);
  assert.equal(off.vx, 3, 'nothing keeps it in');
  // Anything but one character is not an answer; "" has the wall back.
  Grid.outside = 'no';
  Grid.outside = 7;
  assert.equal(Grid.outside, ' ');
  Grid.outside = '';
  assert.equal(Grid.open(1, 3), false);

  Grid.use(0);
  const [x, y] = Grid.toWorld(2, 1);
  const hit = (bounce) => {
    const body = { x: x - 0.4, y, vx: -3, vy: 1 };
    Grid.keepOut(body, 0.3, bounce);
    return [body.vx, body.vy];
  };
  assert.deepEqual(hit(), [0, 1], 'stopped, as in version 1');
  assert.deepEqual(hit(0), [0, 1]);
  assert.deepEqual(hit(0.5), [1.5, 1], 'half of what it hit with, the other way');
  assert.deepEqual(hit(1), [3, 1]);
  assert.deepEqual(hit(5), [3, 1], 'never more than it came with');
  assert.deepEqual(hit(-1), [0, 1]);
});

// Version 3: who or what a level is for, a third list in the file. A file
// from before has none, so every question about one answers nothing.
test('tagged is the levels holding a tag, and none in a file with no TAGS', () => {
  const Grid = boot(`${ARENA}const TAGS = [["2 players", "race"], ["race"]];\n`);
  assert.deepEqual(Grid.tagged('race'), [0, 1]);
  assert.deepEqual(Grid.tagged('2 players'), [0]);
  assert.deepEqual(Grid.tagged('nobody'), []);
  assert.deepEqual(boot(ARENA).tagged('race'), []);
  // Fewer lists than levels, or something that is no list: that level has none.
  assert.deepEqual(boot(`${ARENA}const TAGS = [["race"]];\n`).tagged('race'), [0]);
  assert.deepEqual(boot(`${ARENA}const TAGS = ["race", null];\n`).tagged('race'), []);
  assert.deepEqual(boot(null).tagged('race'), []);
});

test('a page with no level file has no levels, and nothing throws', () => {
  const Grid = boot(null);
  assert.equal(Grid.levels, 0);
  assert.deepEqual([Grid.rows, Grid.cols], [0, 0]);
  assert.equal(Grid.at(0, 0), '');
  assert.equal(Grid.open(0, 0), false);
  assert.deepEqual(Grid.where('S'), []);
  assert.deepEqual(Grid.steps(0, 0), []);
  assert.equal(Grid.use(0), false);
  const body = { x: 0, y: 0, vx: 1, vy: 1 };
  assert.doesNotThrow(() => Grid.keepOut(body, 0.3));
});

// The file a game is handed with the library: the level editor opens it, as
// it stands, and the library reads the same squares.
test('the level a game starts from opens in the level editor and reads back byte for byte', () => {
  const seed = read('templates/level.js');
  const m = levelModel(seed);
  assert.equal(m.ok, true, m.reason);
  assert.equal(levelText(m), seed);
  const Grid = boot(seed);
  assert.equal(Grid.levels, 1);
  assert.equal(Grid.where('S').length, 1);
  assert.equal(Grid.solid('#'), true);
  // The studio's own note, so a game with no words of its own gets these.
  assert.equal(levelText({ levels: m.levels, squares: m.squares }), seed);
});
