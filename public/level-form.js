// The level editor: config/level.js as the centre pane of a roll-a-ball game,
// or of any game that holds the grid library (game-types.js).
// The canvas is one level from above, one square a cell, drawn by the studio
// from the unsaved model: pick what a square is — wall, floor, hole, coin,
// start, goal, or a kind of square the game made up — then click or drag
// across the grid to paint it. A game that names its own squares
// (level-editor.js, `lentAll`) is painted with those and nothing else, and
// nothing here says "ball" to it. Beside it the levels in the order they are
// played, the kinds to paint with, the grid's size and the checks; a made-up
// kind's row opens in place to say what it does, and is where it is named
// and coloured. The model and the checks are level-editor.js; the drag plumbing
// is plan-canvas.js; the file, the bar and the levels' rows are
// plan-editor.js, shared with the track and the world; this is what is
// drawn, what a press paints, and the column beside it.
//
// Explicit Save, like the track's and the world's: a maze half-painted is a
// level the ball cannot finish, and Save is what puts the preview on it. The
// game draws the level in 3D; this is the plan of it, flat, which is all the
// studio ever draws (ideas/modularity.md).

import {
  levelModel, levelText, levelChecks, levelShape, paint, addRow, removeRow,
  addColumn, removeColumn, reachable, rollable, addLevel, duplicateLevel,
  moveLevel, deleteLevel, addSquare, deleteSquare, usesOf, CHARS, legend, lentAll,
  tagsOf, toggleTag, groupOf, placeInGroup, levelName, symbolProblem, setSymbol,
  MAX_SIDE, MIN_SIDE, MAX_NAME, MAX_ONLY, MAX_TAG, MAX_TAGS, LEVEL_FILE,
} from './level-editor.js';
import { h, inspector, fieldRow } from './dom.js';
import {
  S, api, say, render, frozen, more,
} from './main.js';
import { avatarHead, avatarOf } from './avatar.js';
import { toPerson } from './person.js';
import { chooseFile } from './files.js';
import { planCanvas } from './plan-canvas.js';
import {
  planEditor, planColours, clampAt, levelParam, levelRows,
} from './plan-editor.js';

export { LEVEL_FILE };

const PLAY_FILE = 'config/play.js';
// How big a square is drawn, in the plan's own pixels.
const CELL = 40;
// What each of the six does, in a game that is lent them: Roll a ball's
// words. A kind a game names is its name and whether it is solid.
const WHAT = {
  '#': 'The ball cannot roll through it.',
  '.': 'Where the ball rolls.',
  ' ': 'Nothing at all: roll in and the ball falls, then starts again.',
  o: 'A coin on the floor, picked up by rolling over it.',
  S: 'Where the ball starts. There is one; painting another moves it.',
  G: 'Where the ball is going. There is one; painting another moves it.',
};
// The order the six are offered in: the maze first, then what is in it.
const PALETTE = ['#', '.', ' ', 'o', 'S', 'G'];

// Who is on the grid, in this column's words: the ball where the squares are
// Roll a ball's, and in a game that names its own, whoever plays it.
const who = (squares) => (lentAll(squares) ? 'The ball' : 'A player');
// What being solid, or not, means for a kind: the words beside its Solid box,
// which say what the box is set to — a floor that read "bumps into it, like a
// wall" beside an empty box read as a wall (Dann, 2026-12-28).
const does = (sq, squares) => (sq.solid
  ? `${who(squares)} bumps into it, like a wall`
  : `${who(squares)} ${lentAll(squares) ? 'rolls' : 'goes'} over it`);

const labelOf = (ch, squares) => legend(squares)[ch]?.name ?? ch;
function whatOf(ch, squares) {
  const sq = squares[ch];
  const lent = lentAll(squares);
  if (!sq) return lent ? WHAT[ch] : 'Plain floor.';
  return `${lent ? 'Made up for this game. ' : ''}${does(sq, squares)}.${sq.only ? ` A level has ${sq.only}, or none.` : ''}`;
}

/* State --------------------------------------------------------------------- */

// The file and everything around the canvas (plan-editor.js). What a fresh
// read keeps of where the person was: the kind they were painting with, when
// the game still has it, and the level they were on.
const plan = planEditor({
  key: 'level',
  file: LEVEL_FILE,
  noun: 'level',
  verb: 'paint',
  parse: levelModel,
  write: levelText,
  keep: ['tool', 'open', 'at', 'tagging', 'naming'],
  fresh: (read, {
    tool = '#', open, at, tagging, naming,
  }) => {
    const model = { levels: read.levels, squares: read.squares, notes: read.notes };
    const kinds = legend(model.squares);
    // Who made each, once this read is the editor's (a beat from now).
    setTimeout(() => whoMade(read.levels.slice()), 0);
    return {
      model,
      tool: tool in kinds ? tool : '#' in kinds ? '#' : '.',
      // The kind whose fields are open under its row, apart from the one
      // being painted with: a second press on the row closes them.
      open: open in model.squares ? open : null,
      // The level whose tags are open under its row, or null. Kept across a
      // save, as the level on the canvas is: a tag added and saved left the
      // panel shut on the next one.
      tagging: tagging != null && tagging < model.levels.length ? tagging : null,
      // And the one whose name is open, the same way.
      naming: naming != null && naming < model.levels.length ? naming : null,
      at: clampAt(at, model),
    };
  },
});
export const loadLevel = () => plan.load();
export const parkLevel = () => plan.park();
export const levelChanged = () => plan.changed();
export const saveLevel = (opts) => plan.save(opts);
const markUnsaved = () => plan.unsaved();

/* Who made a level ----------------------------------------------------------- */

// Each level's maker, by the level itself: a level moved up the list takes
// its maker with it. Filled in from the studio's list (`GET …/levels`,
// server/levels.js), which is in the file's own order — asked after every
// read of the file, when the file and the model are the same, never waited
// for, and ⚠️ laid over the levels as they were when it was asked, so an
// answer that comes back to a list somebody has since changed lands on the
// right ones or on none. A level made here since is yours (`mine`).
const makers = new WeakMap();
const mine = new WeakSet();

async function whoMade(levels) {
  const slug = S.slug;
  if (!slug) return;
  const res = await api('GET', `/api/projects/${slug}/levels`);
  if (!res.ok || S.slug !== slug || res.body.levels?.length !== levels.length) return;
  levels.forEach((lv, i) => makers.set(lv, res.body.levels[i]));
  if (S.mode === 'level') render();
}

// Their face — a head, and hair — and their alias, as the way to their page;
// a helper's name, plain.
function makerOf(lv) {
  const made = makers.get(lv) ?? (mine.has(lv) && S.me ? { by_id: S.me.id, alias: S.me.alias } : null);
  if (!made) return null;
  const avatar = made.by_id ? avatarOf(S, made.by_id) : null;
  return h('span', { class: 'level-maker' }, toPerson(made.by_id,
    avatar?.head || avatar?.hair ? avatarHead(avatar) : null,
    h('span', { text: made.alias ?? made.by })));
}

export const levelView = () => levelParam(S.level);

export function selectLevel(n) {
  const st = S.level;
  if (!st?.model) return;
  st.at = clampAt(Number(n) - 1 || 0, st.model);
}

/* Drawing ------------------------------------------------------------------- */

// A letter in the middle of a square, in the plan's dark.
function letter(ctx, ch, mid, deep, px) {
  ctx.fillStyle = deep;
  ctx.font = `bold ${Math.round(CELL * 0.4)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, mid[0], mid[1] + px(0.5));
}

function paintPlan(ctx, px, st) {
  const { squares } = st.model;
  const level = st.model.levels[st.at];
  const { rows } = level;
  const c = planColours();
  const kinds = legend(squares);
  // Where the ball can roll is Roll a ball's question: a game with squares of
  // its own has other ways across.
  const can = lentAll(squares) ? reachable(level, squares) : new Set();
  const floor = squares['.']?.colour ?? '#3d5a80';
  ctx.fillStyle = c.deep;
  ctx.fillRect(0, 0, rows[0].length * CELL, rows.length * CELL);
  rows.forEach((row, r) => row.forEach((ch, k) => {
    const x = k * CELL;
    const y = r * CELL;
    // A kind the game names: one of the six keeps its shape here and takes
    // the game's colour; any other is a square or a marker in its own.
    const named = squares[ch];
    const made = CHARS.includes(ch) ? null : named;
    if (ch !== ' ') {
      // A solid made-up kind is a wall in its own colour.
      ctx.fillStyle = ch === '#' ? named?.colour ?? '#98c1d9' : made?.solid ? made.colour : floor;
      ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 1.5, y + 1.5, CELL - 3, CELL - 3);
    }
    // A square the ball can never reach is dimmed, so a sealed-off corner
    // shows as one.
    if (rollable(ch, kinds) && can.size && !can.has(`${r},${k}`)) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
    }
    const mid = [x + CELL / 2, y + CELL / 2];
    if (ch === 'o') {
      // Pale, not gold: in the studio gold is a number and nothing else.
      ctx.fillStyle = named?.colour ?? '#e2ecff';
      ctx.beginPath();
      ctx.arc(mid[0], mid[1], CELL * 0.18, 0, Math.PI * 2);
      ctx.fill();
    } else if (ch === 'S' || ch === 'G') {
      ctx.fillStyle = named?.colour ?? (ch === 'S' ? c.primary : c.accent);
      ctx.beginPath();
      ctx.arc(mid[0], mid[1], CELL * 0.32, 0, Math.PI * 2);
      ctx.fill();
      letter(ctx, ch, mid, c.deep, px);
    } else if (made && !made.solid) {
      // A marker on the floor, as the game draws it, with its letter.
      ctx.fillStyle = made.colour;
      ctx.fillRect(x + CELL * 0.2, y + CELL * 0.2, CELL * 0.6, CELL * 0.6);
      letter(ctx, ch, mid, c.deep, px);
    } else if (made) {
      letter(ctx, ch, mid, c.deep, px);
    }
  }));
}

/* The editor ----------------------------------------------------------------- */

export function renderLevelEditor() {
  const instead = plan.note();
  if (instead) return instead;

  const st = S.level;
  const { model } = st;
  const { squares } = model;
  const level = model.levels[st.at];
  const ro = frozen();
  const lent = lentAll(squares);
  const kinds = legend(squares);
  const checks = levelChecks(level, squares);
  const shape = levelShape(level);
  const go = (at) => { if (at !== null) st.at = at; render(); };
  const changed = (at) => { markUnsaved(); go(at); };

  const cellAt = (p) => [Math.floor(p.y / CELL), Math.floor(p.x / CELL)];
  const { canvas } = planCanvas({
    world: { width: shape.cols * CELL, height: shape.rows * CELL },
    className: 'plan-canvas',
    readOnly: ro,
    paint: (ctx, px) => paintPlan(ctx, px, st),
    // A press paints the square under it, and the drag goes on painting.
    press: (p) => {
      const [r, c] = cellAt(p);
      const held = { moved: paint(level, r, c, st.tool, squares) };
      if (held.moved) markUnsaved();
      return held;
    },
    drag: (held, p) => {
      const [r, c] = cellAt(p);
      if (paint(level, r, c, st.tool, squares)) {
        held.moved = true;
        markUnsaved();
      }
    },
    // The column's counts and checks follow the paint once the finger is up.
    lift: (held) => { if (held.moved) render(); },
    remove: () => false,
  });

  // A level's tags, open under its row: every tag the file has, each a
  // button that puts it on this level or takes it off, and a field for a
  // word nobody has used yet. Nearly wordless: the column is narrow.
  const tagFields = (lv) => {
    const mine = lv.tags ?? [];
    const pick = (word) => { if (toggleTag(lv, word)) changed(null); };
    // ⚠️ The field is emptied before its word is taken: Enter redraws the
    // panel, the field it was typed in goes, and a browser then says it
    // changed — which took the tag straight back off (seen in Chromium).
    const add = (e) => {
      const word = e.currentTarget.value;
      e.currentTarget.value = '';
      pick(word);
    };
    return inspector('Tags', mine.join(' · ') || 'None',
      h('div', { class: 'row wrap level-tools' }, ...tagsOf(model).map((tag) => h('button', {
        class: `quiet tiny${mine.includes(tag) ? ' on' : ''}`,
        text: tag,
        'aria-pressed': mine.includes(tag) ? 'true' : 'false',
        onclick: () => pick(tag),
      }))),
      mine.length < MAX_TAGS ? h('input', {
        type: 'text', class: 'cfg-text', id: 'level-tag-new', maxlength: String(MAX_TAG),
        placeholder: 'A new tag', 'aria-label': 'A new tag for this level',
        onkeydown: (e) => { if (e.key === 'Enter') add(e); },
        onchange: add,
      }) : null,
      h('p', { class: 'hint muted', text: 'Who or what this level is for. The game says what a tag means.' }));
  };

  // A level's name, open under its row: kept as it is typed, so a background
  // render keeps it too, and tidied when the field is left. Enter is done.
  const nameField = (lv) => {
    const field = h('input', {
      type: 'text', class: 'cfg-text', id: 'level-name', maxlength: String(MAX_NAME),
      placeholder: 'A name for this level', 'aria-label': 'A name for this level',
      oninput: (e) => { lv.name = e.currentTarget.value; markUnsaved(); },
      onchange: () => { lv.name = levelName(lv.name); render(); },
      onkeydown: (e) => {
        if (e.key !== 'Enter') return;
        lv.name = levelName(lv.name);
        st.naming = null;
        render();
      },
    });
    field.value = lv.name ?? '';
    return inspector('Name', lv.name || 'None', field);
  };

  // The levels, in the order they are played (plan-editor.js): what a row
  // says of one here is how big it is. Levels with tags are in groups — a
  // heading over each run of the same tags, counted from its own first — so
  // the levels for two players and the ones for four are not one long list.
  const levels = levelRows(st, {
    menu: 'level',
    problems: (lv) => levelChecks(lv, squares).length,
    about: (lv) => {
      const { rows, cols } = levelShape(lv);
      return h('span', { class: 'hint muted mono', text: `${cols} × ${rows}` });
    },
    group: groupOf,
    place: (lv, i) => placeInGroup(model, i),
    by: makerOf,
    extra: (lv, i) => [{
      text: st.naming === i ? 'Done naming' : 'Name',
      title: 'What this level is called',
      onPick: () => {
        st.naming = st.naming === i ? null : i;
        go(i);
        const field = document.getElementById('level-name');
        field?.focus();
        field?.select?.();
      },
    }, {
      text: st.tagging === i ? 'Hide tags' : 'Tags',
      title: 'Who or what this level is for',
      onPick: () => { st.tagging = st.tagging === i ? null : i; go(i); },
    }],
    under: (lv, i) => (ro ? null : [st.naming === i ? nameField(lv) : null, st.tagging === i ? tagFields(lv) : null]),
    go,
    changed,
    // A level made, moved or gone moves the rows under the open name or tags.
    ops: Object.fromEntries(Object.entries({
      add: addLevel, duplicate: duplicateLevel, move: moveLevel, remove: deleteLevel,
    }).map(([name, fn]) => [name, (...args) => {
      st.tagging = null;
      st.naming = null;
      const at = fn(...args);
      // One made here is yours until the studio's list says so itself.
      if (at !== null && (name === 'add' || name === 'duplicate')) mine.add(model.levels[at]);
      return at;
    }])),
    addTitle: lent ? 'A new level after this one, walled, with a start and a goal' : 'A new level after this one',
  });

  // A kind of square the game made up, as a row: picking it paints with it,
  // and opens under the row where it is named and coloured. The same press
  // on the open one closes it again, and it is still what is painted with.
  const squareRow = ([ch, sq]) => h('div', {
    class: `canvas-row${st.tool === ch ? ' on' : ''}`,
    'aria-expanded': st.open === ch ? 'true' : 'false',
    onclick: (e) => {
      if (e.target.closest('button')) return;
      st.open = st.open === ch ? null : ch;
      st.tool = ch;
      render();
    },
  },
  h('span', { class: 'kind-colour', style: `background:${sq.colour}` }),
  h('span', { class: 'label', text: sq.name }),
  h('span', { class: 'hint muted mono', text: ch }),
  ro ? null : more(`square:${ch}`, [
    // Never one of the six (level-editor.js, deleteSquare).
    usesOf(model, ch) === 0 && !CHARS.includes(ch) && {
      text: 'Delete', danger: true,
      onPick: () => {
        deleteSquare(model, ch);
        if (st.tool === ch) st.tool = '.';
        if (st.open === ch) st.open = null;
        changed(null);
      },
    },
  ], { label: `More about ${sq.name}` }));

  const tool = (ch) => h('button', {
    class: `quiet tiny${st.tool === ch ? ' on' : ''}`,
    text: kinds[ch].name,
    title: whatOf(ch, squares),
    'aria-pressed': st.tool === ch ? 'true' : 'false',
    onclick: () => { st.tool = ch; render(); },
  });
  const grow = (text, title, fn, able) => (ro ? null : h('button', {
    class: 'quiet tiny', text, title, disabled: !able,
    onclick: () => { if (fn(level)) { markUnsaved(); render(); } },
  }));
  const made = Object.entries(squares);

  const side = h('div', { class: 'plan-side scroll', 'data-scroll': 'level-side' },
    h('div', { class: 'section-label', text: 'Levels' }),
    ...levels,
    h('div', { class: 'section-label', text: 'Paint with' }),
    // What the game is lent, as buttons; what it names, as rows under them.
    ro ? null : h('div', { class: 'row wrap level-tools' },
      ...PALETTE.filter((ch) => ch in kinds && !(ch in squares)).map(tool)),
    made.length && lent ? h('div', { class: 'section-label', text: 'Made up for this game' }) : null,
    ...made.map(([ch, sq]) => [squareRow([ch, sq]), st.open === ch ? squareFields(st) : null]),
    ro ? null : h('button', {
      class: 'quiet tiny', text: '+ A new kind of square',
      title: 'A square of your own — a bomb, a power-up, anything — to name, colour and paint with',
      onclick: () => {
        const ch = addSquare(model);
        if (!ch) return;
        st.tool = ch;
        st.open = ch;
        markUnsaved();
        render();
        const name = document.getElementById('level-square-name');
        name?.focus();
        name?.select?.();
      },
    }),
    h('p', { class: 'hint muted', text: ro ? '' : `${labelOf(st.tool, squares)}: ${whatOf(st.tool, squares)} Click a square, or drag across several.` }),
    h('div', { class: 'section-label', text: 'The grid' }),
    h('p', { class: 'hint muted', text: `${shape.cols} across · ${shape.rows} down${'o' in kinds ? ` · ${shape.coins} coins` : ''}` }),
    h('div', { class: 'row wrap' },
      grow('+ Row', 'A row of floor at the near end', addRow, shape.rows < MAX_SIDE),
      grow('− Row', 'Take the near row away', removeRow, shape.rows > MIN_SIDE),
      grow('+ Column', 'A column of floor on the right', addColumn, shape.cols < MAX_SIDE),
      grow('− Column', 'Take the right-hand column away', removeColumn, shape.cols > MIN_SIDE)),
    checks.length ? h('div', { class: 'section-label', text: 'To look at' }) : null,
    ...checks.map((line) => h('p', { class: 'hint warn problem', text: `⚠ ${line}` })),
    S.files.some((f) => f.path === PLAY_FILE) ? h('p', { class: 'hint muted' },
      lent ? 'How it rolls — speed, bounce, falling, points — is ' : 'How it plays is ',
      h('button', { class: 'link tiny', text: PLAY_FILE, onclick: () => chooseFile(PLAY_FILE) }),
      '.') : null);

  return plan.frame({
    canvas,
    side,
    tryTitle: lent
      ? 'Save, then roll through this level and the ones after it in the preview'
      : 'Save, then play it in the preview',
    // The template's State: this level, arrived at fresh — no coins in State
    // is what makes Roll a ball build them again. ⚠️ A game with squares of
    // its own keeps its State its own way, so it is tried from its start.
    tryState: lent ? () => ({ playing: true, at: st.at, coins: null }) : null,
  });
}

/* A made-up square's fields ---------------------------------------------------- */

// The chosen kind of square, when the game made it up: named, coloured and
// made solid in place under its row (spec.md §6). The six the studio
// knows say what they do on their buttons and in the line under them.
function squareFields(st) {
  const { model } = st;
  const { squares } = model;
  const ro = frozen();

  const sq = squares[st.open];
  if (sq) {
    const ch = st.open;
    const uses = usesOf(model, ch);
    const name = h('input', {
      type: 'text', class: 'cfg-text', id: 'level-square-name', maxlength: String(MAX_NAME), disabled: ro,
      // Kept as it is typed, so a background render keeps it too; an empty
      // name is never kept, and leaving the field puts the last one back.
      oninput: (e) => {
        const v = e.currentTarget.value;
        if (v.trim()) { sq.name = v; markUnsaved(); }
      },
      onchange: () => render(),
    });
    name.value = sq.name;
    const colour = h('input', {
      type: 'color', id: 'level-square-colour', disabled: ro,
      oninput: (e) => { sq.colour = e.currentTarget.value; markUnsaved(); },
      onchange: () => render(),
    });
    colour.value = sq.colour;
    // What happens when somebody meets it: the two things a kind can be,
    // each in its own words, rather than a box marked Solid whose meaning
    // had to be read off the line beside it (Dann, 2027-01-01).
    const solid = h('select', {
      id: 'level-square-solid', class: 'cfg-text', disabled: ro,
      onchange: (e) => { sq.solid = e.currentTarget.value === 'solid'; markUnsaved(); render(); },
    },
    h('option', { value: 'over', text: does({ solid: false }, squares) }),
    h('option', { value: 'solid', text: does({ solid: true }, squares) }));
    solid.value = sq.solid ? 'solid' : 'over';
    // The character it is painted as, in the file and on the plan: any one
    // letter, number or sign nothing else has. Changed as soon as it is one
    // that can be; anything else waits, with why, and leaving puts back
    // what the kind has.
    const sign = h('input', {
      type: 'text', class: 'cfg-text cfg-num', id: 'level-square-sign', maxlength: '1',
      disabled: ro || CHARS.includes(ch), 'aria-label': 'The sign it is painted as',
      oninput: (e) => {
        const to = e.currentTarget.value;
        if (to === '' || to === ch) return;
        const why = symbolProblem(model, ch, to);
        if (why) { say(why, true); return; }
        setSymbol(model, ch, to);
        if (st.tool === ch) st.tool = to;
        st.open = to;
        markUnsaved();
        render();
        document.getElementById('level-square-sign')?.focus();
      },
      onchange: () => render(),
    });
    sign.value = ch;
    // `only` (Dann, 2026-12-28): how many of it a level has, or none — a
    // start, a pair of doors. Empty is as many as you like. A whole number is
    // kept as it is typed; anything else waits, and leaving puts back what
    // the kind has.
    const only = h('input', {
      type: 'number', class: 'cfg-text cfg-num', id: 'level-square-only', disabled: ro,
      min: '1', max: String(MAX_ONLY), step: '1', placeholder: 'any',
      oninput: (e) => {
        const raw = e.currentTarget.value.trim();
        const n = Number(raw);
        if (raw === '') delete sq.only;
        else if (Number.isInteger(n) && n >= 1 && n <= MAX_ONLY) sq.only = n;
        else return;
        markUnsaved();
      },
      onchange: () => render(),
    });
    only.value = sq.only ? String(sq.only) : '';
    return inspector('Kind of square', sq.name,
      fieldRow('Name', name),
      fieldRow('Colour', colour),
      CHARS.includes(ch) ? null : fieldRow('Sign', sign),
      fieldRow('Interaction', solid),
      fieldRow('How many', h('label', { class: 'row' }, only, h('span', {
        class: 'hint muted', text: sq.only ? 'in a level, or none' : 'as many as you like',
      }))),
      h('p', { class: 'hint muted', text: CHARS.includes(ch)
        ? `On ${uses} ${uses === 1 ? 'square' : 'squares'}.`
        : uses
          ? `On ${uses} ${uses === 1 ? 'square' : 'squares'}. Paint over ${uses === 1 ? 'it' : 'them'} before it can be deleted.`
          : 'Not on any square yet.' }),
      h('p', { class: 'hint muted', text: lentAll(squares)
        ? `Painted as ${ch} in the file. The game draws it in its colour; what it does when the ball rolls on is up to the game — ask the helper to make it do something.`
        : `Painted as ${ch === ' ' ? 'a space' : ch} in the file. What it does is up to the game — ask the helper to make it do something.` }));
  }
  return null;
}
