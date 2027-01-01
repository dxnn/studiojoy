// The level editor's model layer: config/level.js in, grids out, and back to
// file text again — the bargain the track and world editors make. Reading
// goes through the config reader, never running the file; writing regenerates
// it whole with the template's comments; anything the shape does not cover
// makes levelModel decline with a reason, and the file opens as text instead.
//
// The file is every level, in the order they are played, and the kinds of
// square the game has made up. A level is rows of characters seen from above,
// the top row the far end — the move-and-collect heart ideas/templates.md
// sketched, and the one grid a 3D game and a 2D one can both be built from.
// Six characters are the studio's own; any other is a **kind of square** the
// game declared in SQUARES — a name, a colour, whether things bump into it,
// and how many a level has when that is fixed — which the editor paints with
// like the six, and which the game draws and gives something to do. What only
// a whole level can say is levelChecks: no start, no goal, a goal the ball
// cannot roll to, a coin nobody can reach, a level too big for a phone.
//
// A level may carry **tags** (2026-12-28): words the game makes up for who or
// what a level is for — "2 players", "race". ⚠️ They are a third list, TAGS,
// one entry a level and written only when some level has one: a level is
// rows and nothing else to every game that reads LEVELS[n][row], so the
// words cannot live in the level itself (the compatibility law, spec/ §4).
//
// ⚠️ Two kinds of file, told apart by SQUARES alone (`lentAll`). One that
// names none of the six is **lent** all of them, with Roll a ball's meanings
// and its checks: that template, and every game made from it. One that names
// any of the six has said which it has — a game holding the grid library
// (spec/ §4), whose squares are its own — and is lent only the floor, which
// every grid has: no hole, goal or coin it never asked for, and no check
// about a ball.

import { parseConfigFile } from './config-file.js';
import {
  MAX_TAG, MAX_TAGS, tagOf, isTag,
} from './tags.js';

export const LEVEL_FILE = 'config/level.js';
export const isLevelPath = (p) => p === LEVEL_FILE;

// What a square can be, by the character the file writes for it — the six
// the studio knows. The rest are the game's own, in SQUARES.
export const TILES = {
  '#': 'wall',
  '.': 'floor',
  ' ': 'hole',
  S: 'start',
  G: 'goal',
  o: 'coin',
};
export const CHARS = Object.keys(TILES);
// The six as a file is lent them: one start and one goal, since the ball
// starts in one place and has one place to get to.
const LENT = {
  '#': { name: 'Wall', solid: true },
  '.': { name: 'Floor', solid: false },
  ' ': { name: 'Hole', solid: false },
  o: { name: 'Coin', solid: false },
  S: { name: 'Start', solid: false, only: 1 },
  G: { name: 'Goal', solid: false, only: 1 },
};
export const lentAll = (squares) => !CHARS.some((ch) => ch in squares);
// Every kind of square a game has, by its character: what it is lent, then
// what it names — which is also what it says of one of the six.
export const legend = (squares) => ({
  ...(lentAll(squares) ? LENT : { '.': LENT['.'] }), ...squares,
});
export const MIN_SIDE = 3;
// Past this a phone crawls and a kid gets lost. A sentence, and the most the
// editor grows a level to. 24 until 2026-12-28: Tag's arena is 25 across.
export const MAX_SIDE = 32;
// A kind the editor makes up is one letter the six do not already use — a
// letter so it can be the key in SQUARES as written, and reads as itself in
// a row. A file may name any one character.
const SQUARE_CHARS = [...'abcdefghijklmnpqrstuvwxyzABCDEFHIJKLMNOPQRTUVWXYZ'];
const isKindChar = (ch) => [...ch].length === 1 && ch >= ' ';
export const MAX_NAME = 30;
// The most of one kind a level can be held to.
export const MAX_ONLY = 99;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const SQUARE_KEYS = ['colour,name,solid', 'colour,name,only,solid'];
// What the file may declare, in this order: the levels, the kinds of square,
// then who each level is for and what each is called — either, both or
// neither.
const SHAPES = [
  'LEVELS', 'LEVELS,SQUARES', 'LEVELS,SQUARES,TAGS', 'LEVELS,SQUARES,NAMES', 'LEVELS,SQUARES,TAGS,NAMES',
];
// A level's name as it is kept: a line of plain words, trimmed, and no
// longer than a kind of square's.
export const levelName = (text) => String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  .slice(0, MAX_NAME);
// A tag is a few words, and a level has a few of them: the studio's one set
// of rules for a tag (tags.js), which an achievement's follow too.
export { MAX_TAG, MAX_TAGS, tagOf };

/* Reading ------------------------------------------------------------------ */

// One kind as the file wrote it, or null when it is not one.
function squareOf(node) {
  if (node.kind !== 'object') return null;
  if (!SQUARE_KEYS.includes(node.props.map((p) => p.key).sort().join(','))) return null;
  const get = (key) => node.props.find((p) => p.key === key)?.node;
  const name = get('name');
  const colour = get('colour');
  const solid = get('solid');
  const only = get('only');
  if (name.kind !== 'string' || !name.value.trim() || name.value.length > MAX_NAME) return null;
  if (colour.kind !== 'string' || !COLOUR.test(colour.value)) return null;
  if (solid.kind !== 'boolean') return null;
  if (!only) return { name: name.value, colour: colour.value, solid: solid.value };
  if (only.kind !== 'number' || !Number.isInteger(only.value)) return null;
  if (only.value < 1 || only.value > MAX_ONLY) return null;
  return { name: name.value, colour: colour.value, solid: solid.value, only: only.value };
}

// The `//` lines a file has over a declaration, as they are: a game's own
// words about its levels outlive a save. Anything else up there and the
// studio's note is written instead.
function noteOver(text, from, to) {
  const lines = text.slice(from, to).split('\n').map((l) => l.trimEnd()).filter(Boolean);
  return lines.length && lines.every((l) => l.startsWith('//')) ? lines : null;
}

export function levelModel(text) {
  const parsed = parseConfigFile(text);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const grown = {
    ok: false, reason: 'the file has grown past what the level editor understands',
  };
  const names = parsed.decls.map((d) => d.name).join(',');
  if (!SHAPES.includes(names)) return grown;
  const decl = (name) => parsed.decls.find((d) => d.name === name) ?? null;

  const squares = {};
  const named = decl('SQUARES')?.node;
  if (named) {
    if (named.kind !== 'object') return grown;
    for (const { key, node } of named.props) {
      const square = isKindChar(key) && !(key in squares) ? squareOf(node) : null;
      if (!square) return grown;
      squares[key] = square;
    }
  }
  const kinds = legend(squares);

  const list = parsed.decls[0].node;
  if (list.kind !== 'array' || list.items.length === 0) return grown;
  const levels = [];
  for (const node of list.items) {
    if (node.kind !== 'array' || node.items.length === 0) return grown;
    if (node.items.some((item) => item.kind !== 'string')) return grown;
    const lines = node.items.map((item) => item.value);
    const strange = lines.flatMap((line) => [...line]).find((ch) => !(ch in kinds));
    if (strange !== undefined) {
      return { ok: false, reason: `a level has a "${strange}" in it, which SQUARES does not name` };
    }
    const width = Math.max(...lines.map((line) => line.length));
    if (width === 0) return grown;
    // A short row is a row with holes at its end: spaces are holes anyway, and
    // a text editor is apt to trim them. A game with no holes has nothing to
    // end one with.
    if (!(' ' in kinds) && lines.some((line) => line.length !== width)) {
      return { ok: false, reason: 'a level has a row shorter than the others' };
    }
    levels.push({ rows: lines.map((line) => [...line.padEnd(width, ' ')]), tags: [], name: '' });
  }

  // What each level is called, a word or two a level: '' is one with no
  // name, fewer than there are levels is the later ones having none.
  const called = decl('NAMES')?.node;
  if (called) {
    if (called.kind !== 'array' || called.items.length > levels.length) return grown;
    for (const [i, node] of called.items.entries()) {
      if (node.kind !== 'string') return grown;
      levels[i].name = levelName(node.value);
    }
  }

  // The tags, a list a level: fewer lists than levels is the later ones
  // having none, and never more.
  const tagged = decl('TAGS')?.node;
  if (tagged) {
    if (tagged.kind !== 'array' || tagged.items.length > levels.length) return grown;
    for (const [i, node] of tagged.items.entries()) {
      if (node.kind !== 'array' || node.items.length > MAX_TAGS) return grown;
      const words = node.items.map((item) => (item.kind === 'string' ? item.value : null));
      if (words.some((w) => w === null || !isTag(w)) || new Set(words).size !== words.length) return grown;
      levels[i].tags = words;
    }
  }

  // A declaration's own `//` lines: whatever is between the one before it
  // and it.
  const over = (i) => {
    if (!parsed.decls[i]) return null;
    const from = i === 0 ? 0 : text.indexOf('\n', parsed.decls[i - 1].node.end);
    return from < 0 ? null : noteOver(text, from, parsed.decls[i].start);
  };
  const at = (name) => parsed.decls.findIndex((d) => d.name === name);
  return {
    ok: true,
    levels,
    squares,
    notes: {
      levels: over(0), squares: over(at('SQUARES')), tags: over(at('TAGS')), names: over(at('NAMES')),
    },
  };
}

/* Writing ------------------------------------------------------------------ */

const LEVEL_NOTE = [
  '// The levels, in the order they are played, each from above: one character',
  '// a square, the top row the far end. Roll into the goal and the next one',
  '// starts; the last one\'s goal is the end of the run.',
  '//   #  a wall          .  floor          (a space)  a hole — fall in, start again',
  '//   S  where the ball starts   G  the goal   o  a coin on the floor',
  '// and any kind of square in SQUARES, below. Paint them in the studio\'s level',
  '// editor rather than typing: pick what a square is, then click or drag.',
];

const SQUARES_NOTE = [
  '// Kinds of square this game has made up, beyond those six: the letter each',
  '// is painted as, what it is called, its colour, and whether the ball bumps',
  '// into it like a wall (solid) or rolls over it. js/roll.js draws each one in',
  '// its colour, and ON_SQUARE there is what one does when the ball rolls on.',
];

// The same two, over a file whose squares are the game's own to say.
const OWN_LEVEL_NOTE = [
  '// The levels, in the order they are played, each from above: one character',
  '// a square, the top row the far end. What each character is, is in SQUARES,',
  '// below. Paint them in the studio\'s level editor rather than typing: pick',
  '// what a square is, then click or drag.',
];

const OWN_SQUARES_NOTE = [
  '// Every kind of square this game has: the character it is painted as, what',
  '// it is called, its colour, and whether things bump into it like a wall',
  '// (solid). `only` is how many of it a level has, when that is fixed — one',
  '// start, a pair of doors. What a kind does is the game\'s own code.',
];

const TAGS_NOTE = [
  '// Who or what each level is for, in the levels\' own order: words this game',
  '// makes up — "2 players", "race" — and reads its own way. [] is none.',
];

const NAMES_NOTE = [
  '// What each level is called, in the levels\' own order: for the studio\'s',
  '// list, and for the game to show if it likes. "" is a level with no name.',
];

// A letter is its own key; anything else is written as a string.
const keyOf = (ch) => (/^[A-Za-z]$/.test(ch) ? ch : JSON.stringify(ch));
const entryOf = (s) => `{ name: ${JSON.stringify(s.name)}, colour: ${JSON.stringify(s.colour)}, solid: ${s.solid}${
  s.only ? `, only: ${s.only}` : ''} }`;

// ⚠️ The kinds come out in the order a JS object keeps them: a kind painted
// as a digit before every other, whatever the file had.
export function levelText({ levels, squares, notes }) {
  const kinds = Object.entries(squares);
  const lent = lentAll(squares);
  return [
    ...(notes?.levels ?? (lent ? LEVEL_NOTE : OWN_LEVEL_NOTE)),
    'const LEVELS = [',
    ...levels.flatMap(({ rows }) => [
      '  [',
      ...rows.map((row) => `    ${JSON.stringify(row.join(''))},`),
      '  ],',
    ]),
    '];',
    '',
    ...(notes?.squares ?? (lent ? SQUARES_NOTE : OWN_SQUARES_NOTE)),
    kinds.length ? 'const SQUARES = {' : 'const SQUARES = {};',
    ...kinds.map(([ch, s]) => `  ${keyOf(ch)}: ${entryOf(s)},`),
    ...(kinds.length ? ['};'] : []),
    '',
    // Only a file with a tag in it has the list: one from before reads, and
    // is written, as it always was.
    ...(levels.some((lv) => lv.tags?.length) ? [
      ...(notes?.tags ?? TAGS_NOTE),
      'const TAGS = [',
      ...levels.map((lv) => `  ${JSON.stringify(lv.tags ?? [])},`),
      '];',
      '',
    ] : []),
    // And the names, the same way: only a file with a named level has them.
    // Tidied on the way out: a name is kept as it is typed, and a save can
    // come mid-word.
    ...(levels.some((lv) => levelName(lv.name)) ? [
      ...(notes?.names ?? NAMES_NOTE),
      'const NAMES = [',
      ...levels.map((lv) => `  ${JSON.stringify(levelName(lv.name))},`),
      '];',
      '',
    ] : []),
  ].join('\n');
}

/* Finding things -------------------------------------------------------------- */

export const size = ({ rows }) => ({ rows: rows.length, cols: rows[0]?.length ?? 0 });

// Every square of a level holding `ch`, as [row, col].
export function find(level, ch) {
  const out = [];
  level.rows.forEach((row, r) => row.forEach((c, k) => { if (c === ch) out.push([r, k]); }));
  return out;
}

// Whether the ball can roll across a square, by the game's legend: any kind
// that is not solid, and never a hole.
export const rollable = (ch, kinds) => ch !== ' ' && ch in kinds && !kinds[ch].solid;

// Every square the ball can roll to from the start, four ways, never through
// a wall or over a hole. A set of "r,c".
export function reachable(level, squares) {
  const [start] = find(level, 'S');
  const seen = new Set();
  if (!start) return seen;
  const kinds = legend(squares);
  const { rows, cols } = size(level);
  const queue = [start];
  seen.add(start.join(','));
  while (queue.length) {
    const [r, c] = queue.shift();
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr;
      const nc = c + dc;
      const key = `${nr},${nc}`;
      if (nr < 0 || nc < 0 || nr >= rows || nc >= cols || seen.has(key)) continue;
      if (!rollable(level.rows[nr][nc], kinds)) continue;
      seen.add(key);
      queue.push([nr, nc]);
    }
  }
  return seen;
}

// How many squares, in every level, are made-up kind `ch`.
export const usesOf = (model, ch) => model.levels.reduce((n, level) => n + find(level, ch).length, 0);

/* Changing a level ------------------------------------------------------------ */

// A square becomes `ch`. One more of a kind a level has only so many of
// moves the first of them: the old square becomes floor — a second start, a
// third of a pair. Answers whether anything changed.
export function paint(level, r, c, ch, squares) {
  const kind = legend(squares)[ch];
  if (!kind) return false;
  if (!level.rows[r] || level.rows[r][c] === undefined) return false;
  if (level.rows[r][c] === ch) return false;
  if (kind.only) {
    const there = find(level, ch);
    for (const [or, oc] of there.slice(0, there.length - kind.only + 1)) level.rows[or][oc] = '.';
  }
  level.rows[r][c] = ch;
  return true;
}

// A row or a column more or less, at the near end or the right: a new one is
// floor, and never past MAX_SIDE or below MIN_SIDE.
export function addRow(level) {
  const { rows, cols } = size(level);
  if (rows >= MAX_SIDE) return false;
  level.rows.push(Array(cols).fill('.'));
  return true;
}
export function removeRow(level) {
  if (size(level).rows <= MIN_SIDE) return false;
  level.rows.pop();
  return true;
}
export function addColumn(level) {
  if (size(level).cols >= MAX_SIDE) return false;
  for (const row of level.rows) row.push('.');
  return true;
}
export function removeColumn(level) {
  if (size(level).cols <= MIN_SIDE) return false;
  for (const row of level.rows) row.pop();
  return true;
}

/* Changing the list of levels ------------------------------------------------- */

// A new level is a small walled room with a start and a goal already in it,
// so it is one the ball can finish the moment it is made. In a game without
// one of those, that square is floor.
const FRESH = ['########', '#.....G#', '#......#', '#......#', '#S.....#', '########'];

// Each answers where the level it made or moved now is, or null when it
// could not: the list is never empty.
// A new level is for whoever the one it follows is for: it takes its tags.
export function addLevel(model, after) {
  const kinds = legend(model.squares);
  const rows = FRESH.map((line) => [...line].map((ch) => (ch in kinds ? ch : '.')));
  model.levels.splice(after + 1, 0, { rows, tags: [...(model.levels[after]?.tags ?? [])], name: '' });
  return after + 1;
}
// A copy has no name: two levels called the same are one too many.
export function duplicateLevel(model, at) {
  const { rows, tags = [] } = model.levels[at];
  model.levels.splice(at + 1, 0, { rows: rows.map((row) => [...row]), tags: [...tags], name: '' });
  return at + 1;
}
export function moveLevel(model, at, by) {
  const to = at + by;
  if (to < 0 || to >= model.levels.length) return null;
  const [level] = model.levels.splice(at, 1);
  model.levels.splice(to, 0, level);
  return to;
}
export function deleteLevel(model, at) {
  if (model.levels.length <= 1) return null;
  model.levels.splice(at, 1);
  return Math.min(at, model.levels.length - 1);
}

/* Tags ---------------------------------------------------------------------- */

// Every tag any level has, in the order they first appear.
export const tagsOf = (model) => [...new Set(model.levels.flatMap((lv) => lv.tags ?? []))];

// A level's tag put on or taken off; a new word is kept as tagOf keeps it.
// Answers whether anything changed: never an empty word, one too long, or a
// fifth.
export function toggleTag(level, word) {
  const tag = tagOf(word);
  const tags = level.tags ?? [];
  if (tags.includes(tag)) {
    level.tags = tags.filter((t) => t !== tag);
    return true;
  }
  if (!isTag(tag) || tags.length >= MAX_TAGS) return false;
  level.tags = [...tags, tag];
  return true;
}

// Which group a level is in — every level with the very same tags — and
// which of that group it is, counted in the file's order from 1. A game with
// levels for two players and for four counts each from its own first, and
// so does this. '' is the group of a level with no tag.
export const groupOf = (level) => [...(level.tags ?? [])].sort().join(' · ');
export function placeInGroup(model, at) {
  const group = groupOf(model.levels[at]);
  return model.levels.slice(0, at + 1).filter((lv) => groupOf(lv) === group).length;
}

/* Changing the kinds of square -------------------------------------------------- */

// Colours a new kind is offered in, one after another: none of them the
// studio's gold, and none the floor's or the walls'.
const NEW_COLOURS = ['#ff6b6b', '#6bcb77', '#c77dff', '#ff9f43', '#4d96ff', '#f368e0'];

// A new kind of square, the next free letter, answered; null when all of
// them are taken.
export function addSquare(model) {
  const ch = SQUARE_CHARS.find((c) => !(c in model.squares));
  if (!ch) return null;
  const n = Object.keys(model.squares).length;
  model.squares[ch] = { name: 'New square', colour: NEW_COLOURS[n % NEW_COLOURS.length], solid: false };
  return ch;
}

// The character a made-up kind is painted as, changed (Dann, 2027-01-01):
// every square of it in every level goes with it, and it keeps its place
// among the kinds. Why it cannot be, in words for the field, or null when it
// was. ⚠️ Never from or to one of the six: naming one of them is what says a
// file's squares are its own (`lentAll`), so moving a kind onto `#` would
// turn a Roll a ball into something else, and its walls into this.
export function symbolProblem(model, ch, to) {
  if ([...to].length !== 1 || to < '!' || to > '~') return 'One letter, number or sign';
  if (to === ch) return null;
  if (CHARS.includes(ch)) return 'This one is the studio’s, and keeps its sign';
  if (CHARS.includes(to) || to in model.squares) return `${to} is taken`;
  return null;
}
export function setSymbol(model, ch, to) {
  if (!(ch in model.squares) || to === ch || symbolProblem(model, ch, to)) return false;
  model.squares = Object.fromEntries(Object.entries(model.squares).map(([k, v]) => [k === ch ? to : k, v]));
  for (const level of model.levels) level.rows = level.rows.map((row) => row.map((c) => (c === ch ? to : c)));
  return true;
}

// Only a kind no level uses: taking one out from under its squares would
// leave characters the file could not be read back with. ⚠️ And never one of
// the six: a file that names the last of them no longer would be lent all
// six, and read as a Roll a ball.
export function deleteSquare(model, ch) {
  if (!(ch in model.squares) || CHARS.includes(ch) || usesOf(model, ch) > 0) return false;
  delete model.squares[ch];
  return true;
}

/* Checks ------------------------------------------------------------------- */

export function levelChecks(level, squares) {
  const out = [];
  const kinds = legend(squares);
  const starts = find(level, 'S');
  const goals = find(level, 'G');
  if (lentAll(squares)) {
    if (starts.length === 0) out.push('There is nowhere for the ball to start — put an S down.');
    if (starts.length > 1) out.push('There is more than one start; the ball can only start in one place.');
    if (goals.length === 0) out.push('There is no goal to roll to — put a G down.');
    if (goals.length > 1) out.push('There is more than one goal.');
    if (starts.length && goals.length) {
      const can = reachable(level, squares);
      if (!goals.some(([r, c]) => can.has(`${r},${c}`))) {
        out.push('The ball cannot roll from the start to the goal: a wall or a hole is in the way.');
      }
      const stuck = find(level, 'o').filter(([r, c]) => !can.has(`${r},${c}`));
      if (stuck.length) {
        out.push(`${stuck.length === 1 ? 'A coin is' : `${stuck.length} coins are`} where the ball cannot roll.`);
      }
    }
  } else {
    // A game's own squares: the studio knows a start and a goal by their
    // characters, and nothing about how anybody gets from one to the other.
    if ('S' in kinds && starts.length === 0) out.push(`There is nowhere to start — put a ${kinds.S.name} down.`);
    if ('G' in kinds && goals.length === 0) out.push(`There is no ${kinds.G.name} to get to.`);
  }
  for (const [ch, kind] of Object.entries(squares)) {
    const n = kind.only ? find(level, ch).length : 0;
    if (n && n !== kind.only) out.push(`${kind.name}: a level has ${kind.only} or none, and this one has ${n}.`);
  }
  const { rows, cols } = size(level);
  if (rows > MAX_SIDE || cols > MAX_SIDE) {
    out.push(`The level is ${cols} by ${rows} — past ${MAX_SIDE} a side, a phone starts to crawl.`);
  }
  return out;
}

// How a level reads as a whole.
export const levelShape = (level) => ({
  ...size(level), coins: find(level, 'o').length,
});
