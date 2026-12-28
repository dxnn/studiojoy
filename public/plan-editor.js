// What the track, the world and the level editors are around their canvas
// (ideas/level-editors.md, step 1). Each carried its own copy of this until
// 2026-12-27, the same but for the nouns: the file read into `S[key]`, unsaved
// work parked per game on the way out and put back while the file is still
// the one it was made on, a change on disk met, an explicit Save, the note
// that stands in when there is no plan to draw, the bar under one, and — for
// a game that has levels — their rows. What is drawn, what a press picks up,
// the checks and the side column's own sections stay each editor's; the
// pointer is plan-canvas.js and the reading and writing editor-file.js.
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
import {
  S, render, say, frozen, more,
} from './main.js';
import { refreshFiles, chooseFile } from './files.js';
import { readEditorFile, writeEditorFile, grownLine } from './editor-file.js';
import { tryFrom } from './preview-player.js';

export function planEditor({
  key, file, noun, verb, parse, write, fresh, keep = [], beside = null,
}) {
  const parked = new Map();

  async function load() {
    const slug = S.slug;
    const [got, more_] = await Promise.all([readEditorFile(slug, file, parse), beside?.(slug)]);
    if (!got) return;
    if (got.state) {
      S[key] = got.state;
      return;
    }
    const kept = parked.get(slug);
    parked.delete(slug);
    const { text, etag, read } = got;
    if (kept && kept.etag === etag) {
      S[key] = { text, ...more_, ...kept, dirty: true };
      return;
    }
    if (kept) say(`${file} changed since you were last here, so the edits you had not saved were dropped.`, true);
    S[key] = {
      text, etag, ...more_, dirty: false, ...fresh(read, S[key] ?? {}),
    };
  }

  function park() {
    const st = S[key];
    if (!S.slug || !st?.model || !st.dirty) return;
    parked.set(S.slug, {
      model: st.model, etag: st.etag, ...Object.fromEntries(keep.map((k) => [k, st[k]])),
    });
  }

  function changed() {
    const st = S[key];
    if (st?.saving) return;
    if (st?.model && st.dirty) {
      st.stale = true;
      say(`${file} changed while you were working on it. What you have is still here — Save will ask which to keep.`);
      render();
      return;
    }
    load().then(render);
  }

  async function save({ force = false } = {}) {
    const st = S[key];
    if (!st?.model) return false;
    const text = write(st.model);
    st.saving = true;
    const etag = await writeEditorFile(file, text, {
      etag: st.etag, force, editor: key, noun,
    });
    st.saving = false;
    if (etag === null) return false;
    if (S[key] === st) {
      st.etag = etag;
      st.text = text;
      st.dirty = false;
      st.stale = false;
    }
    S.previewNonce += 1;
    await refreshFiles();
    say(`Saved ${file}.`);
    render();
    return true;
  }

  async function discard() {
    if (S[key]) S[key].dirty = false;
    await load();
    render();
  }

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

/* Levels -------------------------------------------------------------------- */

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
// ··· has before the four; `under` is what is open beneath its row.
export function levelRows(st, {
  menu, problems, about, go, changed, ops, addTitle, only = null,
  group = () => '', place = (lv, i) => i + 1, extra = () => [], under = () => null,
}) {
  const { model } = st;
  const ro = frozen();
  const count = model.levels.length;
  const grouped = model.levels.some((lv) => group(lv));
  const row = (lv, i) => {
    const bad = problems(lv);
    const name = `Level ${place(lv, i)}`;
    const head = group(lv);
    const first = grouped && (i === 0 || group(model.levels[i - 1]) !== head);
    return [
      first ? h('div', { class: 'level-group', text: head || 'No tag' }) : null,
      h('div', {
        class: `canvas-row${st.at === i ? ' on' : ''}`,
        onclick: (e) => {
          if (e.target.closest('button')) return;
          go(i);
        },
      },
      h('span', { class: 'label', text: name }),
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
