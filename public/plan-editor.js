// What the track, the world and the level editors are around their canvas
// (ideas/level-editors.md, step 1). Each carried its own copy of this until
// 2026-12-27, the same but for the nouns: the note that stands in when there
// is no plan to draw, the bar under one with its explicit Save, and — for a
// game that has levels — their rows. What is drawn, what a press picks up,
// the checks and the side column's own sections stay each editor's; the
// pointer is plan-canvas.js, and the file — read into `S[key]`, parked,
// met when it changes on disk, saved — is editor-file.js's holdFile.
//
//   const plan = planEditor({
//     key: 'level',            // S.level, the conflict dialog's name, the bar's ids
//     file, noun: 'level', verb: 'paint',
//     parse, write,            // text → { ok, … } and model → text (level-editor.js)
//     fresh(read, was),        // the state a fresh read makes, beside text and etag
//     keep: ['tool', 'at'],    // what is parked beside the model
//     beside(slug),            // optional: more state, read from another file
//   });
//   plan.load() park() changed() save({ force }) discard() unsaved()
//   plan.note()                // what the pane says instead, or null
//   plan.frame({ canvas, side, tryTitle, tryState })
//
// ⚠️ planEditor is a function declaration that touches nothing at module
// scope, because each form calls it on the way in and these modules import
// main.js, which imports them (game-types.js).

import { h } from './dom.js';
import { S, frozen, more } from './main.js';
import { chooseFile } from './files.js';
import { holdFile, grownLine } from './editor-file.js';
import { tryFrom } from './preview-player.js';

export function planEditor({
  key, file, noun, verb, parse, write, fresh, keep = [], beside = null,
}) {
  // The file itself — read, parked, met when it changes, saved — is
  // editor-file.js's, the same for every editor of a whole game.
  const {
    load, park, changed, save, discard,
  } = holdFile({
    key, file, noun, parse, write, fresh, keep, beside,
  });

  // An edit: the file will differ, and the bar says so in place — a render
  // here would replace the field or the slider under the finger. That is
  // when the bar first has anything to say about saving (frame).
  function unsaved() {
    S[key].dirty = true;
    for (const id of [`${key}-status`, `${key}-save`]) {
      const node = document.getElementById(id);
      if (node) node.hidden = false;
    }
  }

  const pad = (...kids) => h('div', { class: 'plan-editor' }, h('div', { class: 'pad muted' }, ...kids));

  // What the pane says when there is no plan to draw, or null when there is.
  function note() {
    const st = S[key];
    if (!st) return pad(h('p', { text: `Reading the ${noun}…` }));
    if (st.missing) return pad(h('p', { text: `There is no ${file} in this game, so there is no ${noun} to ${verb} here.` }));
    if (st.grown) {
      return pad(
        h('p', { text: grownLine(st, file, noun) }),
        h('p', {}, h('button', { class: 'link', text: 'Open it under Files', onclick: () => chooseFile(file) })),
      );
    }
    if (S.open?.path === file) {
      return pad(h('p', { text: `${file} is open as text under Files. Close it there to come back to the ${noun}.` }));
    }
    return null;
  }

  // The plan, its column, and the bar under both. `tryState` is the fields
  // Try it lays over the game's State (preview-player.js, tryFrom), or
  // nothing for a game that starts at its start. ⚠️ Nothing about saving
  // until something has changed (2026-12-27): an idle *Saved* over a greyed
  // Save was a claim about nothing and a button that did nothing. Both are
  // there and hidden, for `unsaved` to show without a render, and somebody
  // who may not save has no Save at all.
  function frame({
    canvas, side, tryTitle, tryState = null,
  }) {
    const st = S[key];
    const bar = h('div', { class: 'editor-bar row' },
      h('span', {
        class: 'hint muted', id: `${key}-status`, text: 'Not saved yet', hidden: !st.dirty,
      }),
      h('div', { class: 'spacer' }),
      h('button', {
        class: 'link', text: 'Show the text', title: `Open ${file} as text under Files`,
        onclick: async () => {
          if (st.dirty && !(await save())) return;
          await chooseFile(file);
        },
      }),
      h('button', {
        class: 'link', text: 'Try it', title: tryTitle,
        onclick: async () => {
          if (st.dirty && !(await save())) return undefined;
          return tryFrom(tryState?.() ?? null);
        },
      }),
      frozen() ? null : h('button', {
        class: 'filled', id: `${key}-save`, text: 'Save', hidden: !st.dirty,
        onclick: () => save(),
      }));
    return h('div', { class: 'plan-editor' },
      h('div', { class: 'plan-body' },
        h('div', { class: 'plan-canvas-box' }, canvas),
        side),
      bar);
  }

  return {
    load, park, changed, save, discard, unsaved, note, frame,
  };
}

// The game's own colours, since a plan stands in for the game. ⚠️ From
// S.look, which is what the shell wears: all three editors read `--look-*`
// off the root, where only the studio's fallback is (base.css), so no plan
// was ever drawn in its game's colours. A role the game left out is the
// studio's.
export function planColours() {
  const css = typeof getComputedStyle === 'function'
    ? getComputedStyle(document.documentElement) : null;
  const read = (name, fallback) => (css?.getPropertyValue(name)?.trim() || fallback);
  const look = (role, fallback) => S.look?.[role] || read(`--look-${role}`, fallback);
  return {
    primary: look('primary', '#4fc3f7'),
    accent: look('accent', '#b39ddb'),
    deep: look('deep', '#0e1726'),
    danger: read('--danger', '#ff5470'),
  };
}

// What a plan is drawn on: the game's deep colour, ruled faintly every 60 of
// the world's own units, so a drag has something to be judged against.
export function paper(ctx, world, deep) {
  ctx.fillStyle = deep;
  ctx.fillRect(0, 0, world.width, world.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= world.width; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, world.height); ctx.stroke(); }
  for (let y = 0; y <= world.height; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(world.width, y); ctx.stroke(); }
}

/* Levels -------------------------------------------------------------------- */

// The row being dragged, and of which editor's list: a render mid-drag
// rebuilds the rows, and the drag is still on.
let dragged = null;

// The level being worked on, kept inside the list.
export const clampAt = (at, model) => Math.max(0, Math.min(model.levels.length - 1, at ?? 0));

// The address's ?level=, counted from 1, and only past the first: a link to
// the editor means its front door.
export const levelParam = (st) => (st?.model && st.at > 0 ? String(st.at + 1) : null);

// A game's levels in the order they are played. A row lights up because a
// click anywhere on it opens that level; its ··· is the same four in the
// same order in every editor, and the way to another is under the last.
// The editor's own: how many problems a level has, what its row says of it
// (`about`), and what a new one, a copy, a move and a delete are (`ops`,
// each answering where the level now is, or null). `only` is said in place
// of the ··· and the button, for a game that cannot have a second.
// A game whose levels are in groups (the level editor's tags) says so with
// three more: `group`, the heading a level is under — said once, over the
// first of a run — `place`, which of its group it is, and `extra`, what its
// ··· has before the four; `under` is what is open beneath its row. A level
// with a `name` is called it, and `by` is who made one — a node, under its
// name.
//
// A row is dragged to where it should be played (Dann, 2027-01-01): dropped
// on another, it takes that one's place. ⚠️ The browser's own drag, which a
// finger has only after a long press — so *Move earlier* and *Move later*
// stay in the ···, and are the way on a phone.
export function levelRows(st, {
  menu, problems, about, go, changed, ops, addTitle, only = null,
  group = () => '', place = (lv, i) => i + 1, extra = () => [], under = () => null,
  by = () => null,
}) {
  const { model } = st;
  const ro = frozen();
  const count = model.levels.length;
  const grouped = model.levels.some((lv) => group(lv));
  const drags = !ro && !only && count > 1;
  const row = (lv, i) => {
    const bad = problems(lv);
    const name = lv.name || `Level ${place(lv, i)}`;
    const head = group(lv);
    const first = grouped && (i === 0 || group(model.levels[i - 1]) !== head);
    const who = by(lv, i);
    return [
      first ? h('div', { class: 'level-group', text: head || 'No tag' }) : null,
      h('div', {
        class: `canvas-row${st.at === i ? ' on' : ''}`,
        'data-level': String(i),
        draggable: drags ? 'true' : null,
        ondragstart: drags ? (e) => {
          dragged = { st, from: i };
          e.dataTransfer.effectAllowed = 'move';
          // Firefox starts no drag that carries nothing.
          e.dataTransfer.setData('text/plain', name);
        } : null,
        ondragover: drags ? (e) => {
          if (dragged?.st !== st || dragged.from === i) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          e.currentTarget.classList.add('drop');
        } : null,
        ondragleave: drags ? (e) => e.currentTarget.classList.remove('drop') : null,
        ondragend: drags ? () => { dragged = null; } : null,
        ondrop: drags ? (e) => {
          e.preventDefault();
          const from = dragged?.st === st ? dragged.from : null;
          dragged = null;
          if (from === null || from === i) return;
          changed(ops.move(model, from, i - from));
        } : null,
        onclick: (e) => {
          if (e.target.closest('button')) return;
          go(i);
        },
      },
      h('span', { class: 'label level-words' }, h('span', { text: name }), who),
      bad ? h('span', { class: 'hint warn', text: `⚠ ${bad}` }) : null,
      about(lv),
      ro || only ? null : more(`${menu}:${i}`, [
        ...extra(lv, i),
        { text: 'Duplicate', title: 'A copy of this level right after it', onPick: () => changed(ops.duplicate(model, i)) },
        i > 0 && { text: 'Move earlier', onPick: () => changed(ops.move(model, i, -1)) },
        i < count - 1 && { text: 'Move later', onPick: () => changed(ops.move(model, i, 1)) },
        count > 1 && { text: 'Delete', danger: true, onPick: () => changed(ops.remove(model, i)) },
      ], { label: `More about ${name.toLowerCase()}${head ? `, ${head}` : ''}` })),
      under(lv, i),
    ];
  };
  return [
    ...model.levels.flatMap(row),
    only ? h('p', { class: 'hint muted', text: only }) : null,
    ro || only ? null : h('button', {
      class: 'quiet tiny', text: '+ Add a level', title: addTitle,
      onclick: () => changed(ops.add(model, st.at)),
    }),
  ];
}
