// The file under an editor of the whole game — the track, the adventure, the
// story, the achievements (spec.md §6). Every one of them reads its config
// file the same way (present or not, readable or not, still in the shape its
// model can read) and writes it the same way (against the etag it read, a
// 409 being somebody else's save), and all of them hold it the same way
// (holdFile, below — four copies of it until 2026-12-29, each with a bug the
// others had fixed). What each does with the model and the selection stays
// its own.

import {
  S, send, say, render, problem, encodePath, frozen,
} from './main.js';
import { refreshFiles } from './files.js';

// A file that could not be read has not grown past anything: its editor says
// why in a sentence of its own — the connection, as often as not — rather
// than inside the one that blames the file.
export const unreadState = (res, file) => ({ grown: problem(res, `Could not read ${file}.`), unread: true });

export const grownLine = (st, file, editor) => (st.unread
  ? st.grown
  : `${file} has grown past the ${editor} editor — ${st.grown}.`);

// `parse(text)` is the editor's model reader: `{ ok: true, … }`, or
// `{ ok: false, reason }` when the file has grown past it. The answer is
// `{ missing }`, `{ grown }` — the editor's state as it stands — or
// `{ text, etag, read }`; null when the person left the game meanwhile.
export async function readEditorFile(slug, file, parse) {
  if (!S.files.some((f) => f.path === file)) {
    return { state: { grown: `${file} is not in this game`, missing: true } };
  }
  const res = await send(`/api/projects/${slug}/files/${encodePath(file)}`);
  if (S.slug !== slug) return null;
  if (!res.ok) return { state: unreadState(res, file) };
  const text = await res.text();
  if (S.slug !== slug) return null;
  const read = parse(text);
  if (!read.ok) return { state: { grown: read.reason } };
  return { text, etag: res.headers.get('etag'), read };
}

// The PUT, against the etag the editor holds unless `force`. A 409 opens the
// one conflict dialog, which asks the editor named by `editor` (dialogs.js)
// to keep theirs or write over them; any other failure is said here. The new
// etag on success, or null.
export async function writeEditorFile(file, text, {
  etag, force = false, keepalive = false, editor, noun,
}) {
  const headers = { 'content-type': 'text/plain' };
  if (!force && etag) headers['if-match'] = etag;
  const res = await send(`/api/projects/${S.slug}/files/${encodePath(file)}`, {
    method: 'PUT', headers, body: text, keepalive,
  });
  const body = await res.json().catch(() => null);
  if (res.status === 409) {
    S.dialog = { kind: 'editor-conflict', editor };
    render();
    return null;
  }
  if (!res.ok) {
    say(problem(res, body?.error ?? `Could not save the ${noun}.`), true);
    return null;
  }
  return body.etag;
}

// ⚠️ A function's property and not a `const` up here: the forms call holdFile
// on the way in, and this module's own body may not have run yet — they
// import main.js, which imports them. A declaration is there from the start.
function held() {
  holdFile.held ??= new Map();
  return holdFile.held;
}

// The editor holding a file, by its key: what the conflict dialog asks.
export function heldFile(key) {
  return held().get(key) ?? null;
}

// One file held by an editor of the whole game, as `S[key]`: `{ text, etag,
// model, dirty, saving, stale, … }` while the file reads as the editor's,
// readEditorFile's `{ grown }` when it does not, null before it is read.
//
//   const file = holdFile({
//     key: 'story',            // S.story, and the conflict dialog's name
//     file, noun: 'story',     // which: the dialog's word, when not the noun
//     parse, write,            // text → { ok, … } and model → text
//     fresh(read, was, more),  // the state a fresh read makes: { model, … }
//     keep: ['scene'],         // what is parked beside the model
//     beside(slug, kept),      // optional: more state, read from another file
//     before(st),              // optional: ahead of a save; false stops it
//     autosave: 2000,          // ms of quiet before an edit saves itself; 0 is a Save button
//   });
//   file.load() park() changed() save({ force, keepalive }) discard() saveSoon(ms)
//
// Unsaved work is parked per game on the way out and put back while the file
// is still the one it was made on (spec.md §6).
export function holdFile({
  key, file, noun, which = noun, parse, write, fresh,
  keep = [], beside = null, before = null, autosave = 0,
}) {
  const parked = new Map();
  let timer = null;

  // Read the file off the disk into S[key]. What is on screen stays put until
  // the new one is ready: a render landing mid-read would otherwise write the
  // address without its scene.
  async function load() {
    const slug = S.slug;
    const kept = parked.get(slug);
    const [got, more] = await Promise.all([readEditorFile(slug, file, parse), beside?.(slug, kept)]);
    if (!got) return;
    if (got.state) {
      S[key] = got.state;
      return;
    }
    // ⚠️ Only now. Taken out before the read, a read that failed — the
    // connection, as often as not — cost somebody the work they had parked.
    parked.delete(slug);
    const { text, etag, read } = got;
    if (kept && kept.etag === etag) {
      S[key] = { text, ...kept, ...more, dirty: true };
      return;
    }
    if (kept) say(`${file} changed since you were last here, so the edits you had not saved were dropped.`, true);
    S[key] = {
      text, etag, ...more, dirty: false, ...fresh(read, S[key] ?? {}, more ?? {}),
    };
  }

  // Called on the way out of a game, before the slug moves.
  function park() {
    const st = S[key];
    if (!S.slug || !st?.model || !st.dirty) return;
    parked.set(S.slug, {
      model: st.model, etag: st.etag, ...Object.fromEntries(keep.map((k) => [k, st[k]])),
    });
  }

  // The file changed on disk — a helper's commit, a version brought back, a
  // save as text under Files. Read it again, unless there is unsaved work
  // here, which stays: the next save asks which to keep. Our own save's write
  // arrives this way too, usually before the PUT answers: while one is in
  // flight the answer to it is the truth, so the event is left alone.
  function changed() {
    const st = S[key];
    if (st?.saving) return;
    if (st?.model && st.dirty) {
      st.stale = true;
      const asks = autosave ? 'the studio will ask which to keep when it saves' : 'Save will ask which to keep';
      say(`${file} changed while you were working on it. What you have is still here — ${asks}.`);
      return;
    }
    load().then(render);
  }

  // One save at a time. ⚠️ A second sent while the first is on its way goes
  // out on the etag the first is about to replace, and is refused as
  // somebody else's: an editor that saves itself does that whenever a field
  // loses the focus mid-save, and the person is asked which story to keep
  // when both are theirs (two 409s three milliseconds apart, 2026-12-29).
  let flight = Promise.resolve();
  function save(opts) {
    const next = flight.then(() => saveNow(opts));
    flight = next.catch(() => {});
    return next;
  }

  // True when it landed. A 409 opens the conflict dialog, which comes back
  // here with `force` or through discard. A write, not yet a version: the
  // commit follows on its own (spec.md §5). `keepalive` for the tab closing.
  async function saveNow({ force = false, keepalive = false } = {}) {
    const st = S[key];
    if (!st?.model) return false;
    // This is the save the timer was waiting to make.
    clearTimeout(timer);
    timer = null;
    // ⚠️ Somebody is being asked which to keep, and only their answer saves.
    // An editor that saves itself tried again whenever its field lost the
    // focus, which the dialog's own render makes happen: 36 refused PUTs in
    // three seconds, for as long as the question stood (seen 2026-12-29).
    if (!force && S.dialog?.kind === 'editor-conflict' && S.dialog.editor === key) return false;
    if (before && (await before(st)) === false) return false;
    const text = write(st.model);
    // Changed and changed back, or only what `before` wrote: no commit that
    // changes nothing. And with nothing of their own left, somebody whose
    // file changed underneath is shown what is there now.
    if (text === st.text && !force) {
      st.dirty = false;
      if (st.stale) await load();
      render();
      return true;
    }
    st.saving = true;
    const etag = await writeEditorFile(file, text, {
      etag: st.etag, force, keepalive, editor: key, noun,
    });
    st.saving = false;
    if (etag === null) return false;
    // Only the editor that asked may finish the job: the commit is a
    // files.changed, and the game may have changed under it since.
    if (S[key] === st) {
      st.etag = etag;
      st.text = text;
      // ⚠️ Changed during the save: the model is ahead of what landed, so it
      // is still unsaved — three of the four copies called it saved.
      st.dirty = write(st.model) !== text;
      st.stale = false;
      if (st.dirty && autosave) saveSoon();
    }
    S.previewNonce += 1;
    await refreshFiles();
    say(`Saved ${file}.`);
    return true;
  }

  // Keep theirs: the unsaved work goes, and the file on disk is read again.
  async function discard() {
    if (S[key]) S[key].dirty = false;
    await load();
    render();
  }

  // A save after `delay` of quiet; another edit pushes it back.
  function saveSoon(delay = autosave) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (S[key]?.dirty && !frozen()) save();
    }, delay);
  }

  const holder = {
    key, file, noun, which, load, park, changed, save, discard, saveSoon,
  };
  held().set(key, holder);
  return holder;
}
