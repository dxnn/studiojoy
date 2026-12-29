// One file held by an editor of the whole game (public/editor-file.js,
// holdFile): read, parked, met when it changes on disk, saved. Four editors
// each carried a copy of this, and each copy had a bug another had fixed —
// so the part they share is held here once, on a holder with nothing around
// it, and then on the story's, which has the title screen's words beside it.
// The plan editors' side of it is test/plan-editors.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { install } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.requestAnimationFrame = () => {};

const { S } = await import('../public/main.js');
const { holdFile, heldFile } = await import('../public/editor-file.js');
const story = await import('../public/story-form.js');

const JSON_TYPE = { 'content-type': 'application/json' };
const FILE = 'config/note.js';
const template = (name) => fs.readFileSync(new URL(`../public/game-templates/${name}`, import.meta.url), 'utf8');

// A studio holding one game's files. `gate.hold()` keeps the next PUT open
// until `gate.release()`; `refuse` answers every PUT with that status.
function studio(files) {
  const asked = [];
  const gate = { waiting: null, release: null, refuse: 0 };
  gate.hold = () => { gate.waiting = new Promise((resolve) => { gate.release = resolve; }); };
  let saves = 0;
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method ?? 'GET';
    asked.push({ method, path: String(url).match(/\/files\/(.+)$/)?.[1] ?? String(url), headers: opts.headers ?? {} });
    const path = asked.at(-1).path;
    if (method === 'GET' && files[path]) return new Response(files[path].text, { headers: { etag: files[path].etag } });
    if (method === 'GET' && /\/files$/.test(path)) {
      return new Response(JSON.stringify({ files: Object.keys(files).map((p) => ({ path: p, text: true })) }), { headers: JSON_TYPE });
    }
    if (method === 'GET') return new Response('{"error":"not found"}', { status: 404, headers: JSON_TYPE });
    if (gate.refuse) return new Response('{"error":"changed"}', { status: gate.refuse, headers: JSON_TYPE });
    if (gate.waiting) {
      const { waiting } = gate;
      gate.waiting = null;
      await waiting;
    }
    saves += 1;
    files[path] = { text: opts.body, etag: `"saved-${saves}"` };
    return new Response(JSON.stringify({ etag: files[path].etag }), { headers: JSON_TYPE });
  };
  return { asked, gate, puts: () => asked.filter((a) => a.method === 'PUT').map((a) => a.path) };
}

function inGame(files, type = null) {
  Object.assign(S, {
    slug: 'frog', loading: true, open: null, banner: null, menu: null, dialog: null, look: {}, mode: 'chat',
    project: {
      slug: 'frog', kind: 'game', type, can_edit: true, archived: false, agents: [], messages: [],
    },
    files: Object.keys(files).map((path) => ({ path, text: true })),
    note: null, story: null,
  });
}

// A file that is one JSON value, and an editor that holds it.
const note = (more = {}) => holdFile({
  key: 'note',
  file: FILE,
  noun: 'note',
  parse: (text) => {
    try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false, reason: 'it is not a note any more' }; }
  },
  write: (model) => JSON.stringify(model.value),
  fresh: (read) => ({ model: { value: read.value } }),
  ...more,
});
const later = (ms = 5) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('an edit made while a save is on its way is still unsaved when it lands', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const files = { [FILE]: { text: '"one"', etag: '"a"' } };
  const { gate } = studio(files);
  inGame(files);
  const held = note();
  await held.load();
  assert.deepEqual(S.note.model, { value: 'one' });

  S.note.model.value = 'two';
  S.note.dirty = true;
  gate.hold();
  const saving = held.save();
  await later();
  assert.equal(S.note.saving, true);
  // The file's own echo arrives mid-save and is left alone.
  held.changed();
  assert.equal(S.note.stale, undefined);
  S.note.model.value = 'three';
  gate.release();
  assert.equal(await saving, true);
  assert.equal(files[FILE].text, '"two"');
  assert.equal(S.note.etag, '"saved-1"');
  assert.equal(S.note.dirty, true, 'three has not been saved, and the editor must not say it has');

  assert.equal(await held.save(), true);
  assert.equal(files[FILE].text, '"three"');
  assert.equal(S.note.dirty, false);
});

// ⚠️ Sent together, the second went out on the etag the first was about to
// replace and came back a 409: somebody asked which of their own two saves
// to keep.
test('two saves asked for at once go one after the other, and the second has nothing to send', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const files = { [FILE]: { text: '"one"', etag: '"a"' } };
  const { gate, asked, puts } = studio(files);
  inGame(files);
  const held = note();
  await held.load();

  S.note.model.value = 'two';
  S.note.dirty = true;
  gate.hold();
  const first = held.save();
  const second = held.save();
  await later();
  assert.equal(puts().length, 1, 'the second waits for the first');
  gate.release();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(puts().length, 1);
  assert.equal(S.dialog, null);

  // With something new in it, the second goes out on the first's answer.
  S.note.model.value = 'three';
  S.note.dirty = true;
  gate.hold();
  const third = held.save();
  await later();
  S.note.model.value = 'four';
  const fourth = held.save();
  await later();
  gate.release();
  assert.deepEqual(await Promise.all([third, fourth]), [true, true]);
  assert.deepEqual(asked.filter((a) => a.method === 'PUT').map((a) => a.headers['if-match']), ['"a"', '"saved-1"', '"saved-2"']);
  assert.equal(files[FILE].text, '"four"');
  assert.equal(S.note.dirty, false);
});

test('an editor that saves itself goes round again for what was typed during the save', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const files = { [FILE]: { text: '"one"', etag: '"a"' } };
  const { gate, puts } = studio(files);
  inGame(files);
  const held = note({ autosave: 1 });
  await held.load();

  S.note.model.value = 'two';
  S.note.dirty = true;
  gate.hold();
  held.saveSoon(0);
  await later();
  S.note.model.value = 'three';
  gate.release();
  await later(40);
  assert.equal(files[FILE].text, '"three"');
  assert.equal(puts().length, 2);
  assert.equal(S.note.dirty, false);

  // Somebody who may not change the game is not saved for.
  S.note.model.value = 'four';
  S.note.dirty = true;
  S.project.can_edit = false;
  held.saveSoon(0);
  await later(20);
  assert.equal(puts().length, 2);
});

test('what runs ahead of a save can stop it, and a save with nothing in it writes nothing', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const files = { [FILE]: { text: '"one"', etag: '"a"' } };
  const { puts } = studio(files);
  inGame(files);
  let answer = false;
  const held = note({ before: (st) => { st.model.value = st.model.value.trim(); return answer; } });
  await held.load();

  S.note.model.value = ' two ';
  S.note.dirty = true;
  assert.equal(await held.save(), false);
  assert.deepEqual(puts(), []);
  assert.equal(S.note.dirty, true);

  // And what it tidied is what is written.
  answer = undefined;
  assert.equal(await held.save(), true);
  assert.equal(files[FILE].text, '"two"');

  // Changed and changed back: no version that changes nothing.
  S.note.dirty = true;
  assert.equal(await held.save(), true);
  assert.equal(puts().length, 1);
  assert.equal(S.note.dirty, false);
});

test('with nothing of their own left, somebody whose file changed underneath is shown theirs', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const files = { [FILE]: { text: '"one"', etag: '"a"' } };
  const { puts } = studio(files);
  inGame(files);
  const held = note();
  await held.load();

  S.note.model.value = 'two';
  S.note.dirty = true;
  files[FILE] = { text: '"theirs"', etag: '"b"' };
  held.changed();
  assert.equal(S.note.stale, true);
  assert.match(S.banner.message, /Save will ask which to keep/);
  assert.equal(S.note.model.value, 'two', 'what they have is still here');

  S.note.model.value = 'one';
  assert.equal(await held.save(), true);
  assert.deepEqual(puts(), []);
  assert.deepEqual(S.note.model, { value: 'theirs' });
  assert.equal(S.note.etag, '"b"');
  assert.equal(S.note.dirty, false);
});

test('a save that meets somebody else\'s asks, and the dialog finds the editor by its key', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const files = { [FILE]: { text: '"one"', etag: '"a"' } };
  const { asked, gate } = studio(files);
  inGame(files);
  const held = note({ which: 'words' });
  await held.load();

  S.note.model.value = 'mine';
  S.note.dirty = true;
  gate.refuse = 409;
  assert.equal(await held.save(), false);
  assert.deepEqual(S.dialog, { kind: 'editor-conflict', editor: 'note' });
  assert.equal(S.note.dirty, true);
  // ⚠️ While the question stands, only its answer saves: an editor that
  // saves itself asked again every time its field lost the focus, which the
  // dialog's own render makes happen — a dozen refused PUTs a second.
  asked.length = 0;
  assert.equal(await held.save(), false);
  held.saveSoon(0);
  await later(20);
  assert.deepEqual(asked, []);
  const e = heldFile('note');
  assert.deepEqual([e.file, e.noun, e.which], [FILE, 'note', 'words']);
  assert.equal(heldFile('nobody'), null);

  // Keep mine: written over theirs, with no etag to refuse it by — the
  // dialog closes first, but its answer is taken either way.
  gate.refuse = 0;
  assert.equal(await e.save({ force: true }), true);
  S.dialog = null;
  assert.equal(asked.find((a) => a.method === 'PUT').headers['if-match'], undefined);
  assert.equal(files[FILE].text, '"mine"');

  // Keep theirs: read again, nothing unsaved.
  S.note.model.value = 'mine again';
  S.note.dirty = true;
  await e.discard();
  assert.deepEqual(S.note.model, { value: 'mine' });
  assert.equal(S.note.dirty, false);

  // Every editor of a whole game is there to be found.
  for (const key of ['story', 'adventure', 'track', 'world', 'level', 'achievements']) {
    assert.equal(heldFile(key)?.key, key);
  }
  assert.equal(heldFile('achievements').which, 'list');
});

test('the story\'s title is saved to its own file, ahead of a story that has nothing new', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const files = {
    'config/story.js': { text: template('visual-novel/config/story.js'), etag: '"s"' },
    'config/words.js': { text: template('visual-novel/config/words.js'), etag: '"w"' },
  };
  const { puts } = studio(files);
  inGame(files, 'visual-novel');
  await story.loadStory();
  assert.ok(S.story.model, 'the template\'s own story is one the editor reads');
  assert.equal(S.story.words.title, 'My Story');
  assert.equal(S.story.dirty, false);

  S.story.words.title = 'The Frog Prince';
  S.story.words.dirty = true;
  S.story.dirty = true;
  // Parked with the title typed, and back with it over what the file says.
  story.parkStory();
  S.story = null;
  await story.loadStory();
  assert.equal(S.story.dirty, true);
  assert.equal(S.story.words.title, 'The Frog Prince');
  assert.equal(S.story.words.dirty, true);

  assert.equal(await story.saveStory(), true);
  assert.deepEqual(puts(), ['config/words.js']);
  assert.match(files['config/words.js'].text, /title: "The Frog Prince"/);
  assert.equal(S.story.words.dirty, false);
  assert.equal(S.story.dirty, false);

  // A title that cannot be written stops the story's save with it.
  S.story.words.title = 'Another';
  S.story.words.dirty = true;
  S.story.words.text = 'const WORDS = 1;\n';
  S.story.dirty = true;
  assert.equal(await story.saveStory(), false);
  assert.match(S.banner.message, /has changed shape, so the title could not be written/);
  assert.equal(puts().length, 1);
});
