// The track, the world and the level editors around their canvas
// (public/plan-editor.js, ideas/level-editors.md): three editors that read,
// park, save and say the same things about a file each, held to it here so
// the part they share stays one thing. What each draws and what a drag does
// are its own, and a browser's to judge (CLAUDE.md, the last dev gotcha).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  install, all, textOf, press,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// An open ··· is placed on the next frame, which nothing here ever draws.
globalThis.requestAnimationFrame = () => {};

const { S } = await import('../public/main.js');
const { h } = await import('../public/dom.js');
const { planEditor } = await import('../public/plan-editor.js');
const { heldFile } = await import('../public/editor-file.js');
const level = await import('../public/level-form.js');
const world = await import('../public/world-form.js');
const track = await import('../public/track-form.js');

const template = (name) => fs.readFileSync(new URL(`../public/game-templates/${name}`, import.meta.url), 'utf8');

const EDITORS = [
  {
    key: 'level', type: 'rollball', file: 'config/level.js', text: template('rollball/config/level.js'),
    load: level.loadLevel, park: level.parkLevel, changed: level.levelChanged, save: level.saveLevel,
    render: level.renderLevelEditor,
    gone: /There is no config\/level\.js in this game, so there is no level to paint here\./,
    edit: (m) => { m.levels[0].rows[1][2] = 'o'; },
  },
  {
    key: 'world', type: 'knockdown', file: 'config/bodies.js', text: template('knockdown/config/bodies.js'),
    load: world.loadWorld, park: world.parkWorld, changed: world.worldChanged, save: world.saveWorld,
    render: world.renderWorldEditor,
    gone: /There is no config\/bodies\.js in this game, so there is no world to build here\./,
    edit: (m) => { m.levels[0].sling[0] += 10; },
  },
  {
    key: 'track', type: 'racing', file: 'config/track.js', text: template('racing/config/track.js'),
    load: track.loadTrack, park: track.parkTrack, changed: track.trackChanged, save: track.saveTrack,
    render: track.renderTrackEditor,
    gone: /There is no config\/track\.js in this game, so there is no track to draw here\./,
    edit: (m) => { m.width += 10; },
  },
];

const JSON_TYPE = { 'content-type': 'application/json' };

// A studio holding one game's files: what was asked of it, and what it holds.
function studio(files) {
  const asked = [];
  let saves = 0;
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method ?? 'GET';
    asked.push({ url: String(url), method, headers: opts.headers ?? {}, body: opts.body });
    const path = String(url).match(/\/files\/(.+)$/)?.[1];
    if (path && method === 'GET') {
      const file = files[path];
      if (!file) return new Response('{"error":"not found"}', { status: 404, headers: JSON_TYPE });
      return new Response(file.text, { headers: { etag: file.etag } });
    }
    if (path && method === 'PUT') {
      saves += 1;
      files[path] = { text: opts.body, etag: `"saved-${saves}"` };
      return new Response(JSON.stringify({ etag: files[path].etag }), { headers: JSON_TYPE });
    }
    if (/\/files$/.test(String(url))) {
      return new Response(JSON.stringify({ files: Object.keys(files).map((p) => ({ path: p, text: true })) }), { headers: JSON_TYPE });
    }
    return new Response('{}', { headers: JSON_TYPE });
  };
  return asked;
}

function inGame(e, files) {
  Object.assign(S, {
    slug: 'frog', loading: true, open: null, banner: null, menu: null, look: {}, mode: e.key,
    project: {
      slug: 'frog', kind: 'game', type: e.type, can_edit: true, archived: false, agents: [], messages: [],
    },
    files: Object.keys(files).map((path) => ({ path, text: true })),
    level: null, world: null, track: null,
  });
}

const buttons = (tree) => all(tree).filter((n) => n.tag === 'button');
const button = (tree, text) => buttons(tree).find((n) => n.textContent === text);
const byId = (tree, id) => all(tree).find((n) => n.attrs?.id === id || n.id === id);

// The part every plan editor has, with no editor around it: an edit shows
// what the bar has to say about saving, where it is. A render there would
// take the field or the slider from under the finger.
test('a plan\'s first change shows Not saved yet and Save in place, without a render', (t) => {
  const find = document.getElementById;
  t.after(() => { document.getElementById = find; });
  inGame({ key: 'thing', type: null }, {});
  const plan = planEditor({ key: 'thing', file: 'config/thing.js', noun: 'thing', verb: 'draw' });
  S.thing = { model: {}, dirty: false };
  const bar = plan.frame({ canvas: h('canvas', {}), side: null, tryTitle: 'Try it' });
  assert.equal(byId(bar, 'thing-status').attrs.hidden, '');
  assert.equal(byId(bar, 'thing-save').attrs.hidden, '');

  document.getElementById = (id) => byId(bar, id) ?? null;
  plan.unsaved();
  assert.equal(S.thing.dirty, true);
  assert.equal(byId(bar, 'thing-status').hidden, false);
  assert.equal(byId(bar, 'thing-status').textContent, 'Not saved yet');
  assert.equal(byId(bar, 'thing-save').hidden, false);
  S.thing = null;
});

for (const e of EDITORS) {
  test(`the ${e.key} editor says why there is no plan, in the pane`, async (t) => {
    const real = globalThis.fetch;
    t.after(() => { globalThis.fetch = real; });
    studio({});
    inGame(e, {});
    assert.match(textOf(e.render()), new RegExp(`Reading the ${e.key}…`));

    await e.load();
    assert.equal(S[e.key].missing, true);
    assert.match(textOf(e.render()), e.gone);

    // Grown past the editor: said, with the way to the text.
    const files = { [e.file]: { text: 'const SOMETHING_ELSE = 1;\n', etag: '"a"' } };
    studio(files);
    inGame(e, files);
    await e.load();
    const grown = e.render();
    assert.match(textOf(grown), new RegExp(`${e.file.replace('.', '\\.')} has grown past the ${e.key} editor`));
    assert.ok(button(grown, 'Open it under Files'));

    // Open as text under Files: one thing writes a file at a time.
    files[e.file] = { text: e.text, etag: '"b"' };
    await e.load();
    S.open = { path: e.file, content: e.text };
    assert.match(textOf(e.render()), new RegExp(`is open as text under Files\\. Close it there to come back to the ${e.key}\\.`));
  });

  test(`the ${e.key} editor reads its file, parks unsaved work, and saves against what it read`, async (t) => {
    const real = globalThis.fetch;
    t.after(() => { globalThis.fetch = real; });
    const files = { [e.file]: { text: e.text, etag: '"one"' } };
    const asked = studio(files);
    inGame(e, files);
    await e.load();
    const st = S[e.key];
    assert.ok(st.model, 'the template\'s own file is one the editor reads');
    assert.equal(st.dirty, false);
    assert.equal(st.etag, '"one"');

    // The bar: the text and a try. Nothing about saving until there is work
    // in it — no idle "Saved", and never a Save that cannot be pressed.
    const tree = e.render();
    assert.equal(byId(tree, `${e.key}-status`).attrs.hidden, '');
    assert.equal(byId(tree, `${e.key}-save`).attrs.hidden, '');
    assert.doesNotMatch(textOf(tree), /Saved/);
    assert.ok(all(tree).every((n) => n.disabled === undefined), 'nothing greyed');
    assert.ok(button(tree, 'Show the text'));
    assert.ok(button(tree, 'Try it'));
    assert.ok(all(tree).some((n) => n.tag === 'canvas'), 'and the plan itself');

    // Somebody who may not save has no Save at all, changed or not.
    S.project.archived = true;
    assert.equal(byId(e.render(), `${e.key}-save`), undefined);
    S.project.archived = false;

    // Unsaved work is parked on the way out, and is back while the file is
    // the one it was made on.
    st.dirty = true;
    e.edit(st.model);
    st.model.marked = 'mine';
    e.park();
    S[e.key] = null;
    await e.load();
    assert.equal(S[e.key].dirty, true);
    assert.equal(S[e.key].model.marked, 'mine');
    assert.equal(byId(e.render(), `${e.key}-status`).textContent, 'Not saved yet');
    assert.equal(byId(e.render(), `${e.key}-status`).attrs.hidden, undefined);
    assert.equal(byId(e.render(), `${e.key}-save`).attrs.hidden, undefined);

    // Changed on disk meanwhile: what is here stays, and Save will ask.
    e.changed();
    assert.equal(S[e.key].stale, true);
    assert.match(S.banner.message, /changed while you were working on it/);

    // Save writes the model's own text against the etag it read.
    delete S[e.key].model.marked;
    asked.length = 0;
    assert.equal(await e.save(), true);
    const put = asked.find((a) => a.method === 'PUT');
    assert.match(put.url, new RegExp(`/api/projects/frog/files/${e.file}$`));
    assert.equal(put.headers['if-match'], '"one"');
    assert.equal(S[e.key].dirty, false);
    assert.equal(S[e.key].stale, false);
    assert.equal(S[e.key].etag, '"saved-1"');
    assert.equal(S.banner.message, `Saved ${e.file}.`);
    // And what it wrote is a file it reads back to the same model.
    const model = JSON.stringify(S[e.key].model);
    S[e.key] = null;
    await e.load();
    assert.equal(JSON.stringify(S[e.key].model), model);

    // Save with nothing different in it writes nothing: no version that
    // changes nothing.
    S[e.key].dirty = true;
    asked.length = 0;
    assert.equal(await e.save(), true);
    assert.equal(asked.some((a) => a.method === 'PUT'), false);
    assert.equal(S[e.key].dirty, false);

    // Parked work outlives a read that fails — the connection, as often as
    // not — and is back at the next one that does not.
    S[e.key].dirty = true;
    S[e.key].model.marked = 'kept';
    e.park();
    const saved = files[e.file];
    delete files[e.file];
    S[e.key] = null;
    await e.load();
    assert.equal(S[e.key].unread, true);
    files[e.file] = saved;
    await e.load();
    assert.equal(S[e.key].dirty, true);
    assert.equal(S[e.key].model.marked, 'kept');

    // Parked on a file that has since changed: dropped, and said.
    e.park();
    files[e.file] = { text: files[e.file].text, etag: '"somebody-else"' };
    S[e.key] = null;
    await e.load();
    assert.equal(S[e.key].dirty, false);
    assert.match(S.banner.message, /changed since you were last here/);

    // Keep theirs, from the conflict dialog, which finds the editor by its
    // key: read again, nothing unsaved.
    S[e.key].dirty = true;
    await heldFile(e.key).discard();
    assert.equal(S[e.key].dirty, false);
  });
}

test('levels are rows in the order they are played, each with the same four choices', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  for (const e of EDITORS.slice(0, 2)) {
    const files = { [e.file]: { text: e.text, etag: '"one"' } };
    studio(files);
    inGame(e, files);
    await e.load();
    const st = S[e.key];
    const count = st.model.levels.length;
    assert.ok(count >= 1);

    let tree = e.render();
    const rows = () => all(tree).filter((n) => /canvas-row/.test(n.className) && /^Level \d+/.test(textOf(n)));
    assert.equal(rows().length, count);
    assert.match(rows()[st.at].className, /\bon\b/);

    // + Add a level: one more, opened, and the file now differs.
    press(button(tree, '+ Add a level'));
    assert.equal(st.model.levels.length, count + 1);
    assert.equal(st.at, 1, 'the new one, right after the one that was open');
    assert.equal(st.dirty, true);

    // Its ··· — Duplicate, Move earlier, Move later, Delete — in that order.
    S.menu = e.key === 'level' ? 'level:1' : 'world-level:1';
    tree = e.render();
    const items = all(tree).filter((n) => /menu-item|item/.test(n.className) && n.tag === 'button').map((n) => n.textContent);
    const wanted = ['Duplicate', 'Move earlier', count > 1 ? 'Move later' : null, 'Delete'].filter(Boolean);
    assert.deepEqual(items.filter((text) => ['Duplicate', 'Move earlier', 'Move later', 'Delete'].includes(text)), wanted);
    S.menu = null;
  }
});

// `only` was the builder's alone to write until 2026-12-28: a field under a
// kind of square says how many a level has, or none; empty is any number.
test('a kind of square says how many of it a level has, under its row', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const e = EDITORS[0];
  const text = [
    'const LEVELS = [', '  [', '    "#####",', '    "#1.S#",', '    "#####",', '  ],', '];', '',
    'const SQUARES = {',
    '  "1": { name: "Door", colour: "#ff7ab8", solid: false, only: 2 },',
    '  "#": { name: "Wall", colour: "#98c1d9", solid: true },',
    '  ".": { name: "Floor", colour: "#3d5a80", solid: false },',
    '  S: { name: "Start", colour: "#5ad1ff", solid: false },',
    '};', '',
  ].join('\n');
  const files = { [e.file]: { text, etag: '"one"' } };
  studio(files);
  inGame(e, files);
  await e.load();
  const st = S.level;
  const field = (ch) => {
    st.tool = ch;
    st.open = ch;
    return byId(e.render(), 'level-square-only');
  };
  const typed = (node, value) => node.handlers.get('input')({ currentTarget: { value } });

  let only = field('1');
  assert.equal(only.value, '2');
  assert.match(textOf(e.render()), /How many/);
  assert.match(textOf(e.render()), /in a level, or none/);

  // A start with no number: as many as you like, until one is typed.
  only = field('S');
  assert.equal(only.value, '');
  assert.match(textOf(e.render()), /as many as you like/);
  typed(only, '1');
  assert.equal(st.model.squares.S.only, 1);
  assert.equal(st.dirty, true);
  // Half a number, nothing, and too many are never kept…
  for (const bad of ['1.5', '0', '-2', '100', 'two']) typed(only, bad);
  assert.equal(st.model.squares.S.only, 1);
  // …and emptied, the rule is gone from the kind and from the file.
  typed(only, '');
  assert.equal('only' in st.model.squares.S, false);
  typed(field('1'), '4');
  await e.save();
  assert.match(files[e.file].text, /"1": \{ name: "Door", colour: "#ff7ab8", solid: false, only: 4 \},/);
  assert.match(files[e.file].text, / S: \{ name: "Start", colour: "#5ad1ff", solid: false \},/);
});

// Two things a kid's dad walked into (2026-12-28): the open kind's row did
// not close it, and the words beside Solid said "bumps into it, like a wall"
// whatever the box held — so the floor read as a wall.
test('a kind\'s row opens and closes it, and Solid says what the box is set to', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const e = EDITORS[0];
  const text = [
    'const LEVELS = [', '  [', '    "#####",', '    "#..S#",', '    "#####",', '  ],', '];', '',
    'const SQUARES = {',
    '  "#": { name: "Wall", colour: "#98c1d9", solid: true },',
    '  ".": { name: "Floor", colour: "#3d5a80", solid: false },',
    '  S: { name: "Start", colour: "#5ad1ff", solid: false },',
    '};', '',
  ].join('\n');
  const files = { [e.file]: { text, etag: '"one"' } };
  studio(files);
  inGame(e, files);
  await e.load();
  const st = S.level;
  const row = (name) => all(e.render()).find((n) => /canvas-row/.test(n.className) && textOf(n).startsWith(name));
  // The words in the label around the Solid box, when a kind is open.
  const solid = () => {
    const label = all(e.render()).find((n) => n.tag === 'label' && byId(n, 'level-square-solid'));
    return label && textOf(label);
  };

  // Nothing is open on the way in, whatever is being painted with.
  assert.equal(st.open, null);
  assert.equal(solid(), undefined);

  press(row('Floor'));
  assert.equal(st.tool, '.');
  assert.equal(st.open, '.');
  assert.match(solid(), /A player goes over it/);
  assert.doesNotMatch(solid(), /like a wall/);

  // The same row again: closed, and still what is painted with.
  press(row('Floor'));
  assert.equal(st.open, null);
  assert.equal(st.tool, '.');
  assert.match(row('Floor').className, /\bon\b/);
  assert.equal(solid(), undefined);

  // Another kind's row opens that one instead: one open at a time.
  press(row('Floor'));
  press(row('Wall'));
  assert.equal(st.open, '#');
  assert.match(solid(), /A player bumps into it, like a wall/);
});

// Sky Bridge's twenty levels were one list, numbered through, though each is
// for one, two, four or eight players (Dann, 2026-12-28). A level's tags put
// it in a group: a heading over each run, counted from its own first.
test('levels with tags are in groups, and a level\'s ··· is where its tags are', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const e = EDITORS[0];
  const text = [
    'const LEVELS = [', '  [', '    "#S.G#",', '  ],', '  [', '    "#S.G#",', '  ],', '  [', '    "#SSG#",', '  ],', '];', '',
    'const SQUARES = {};', '',
    'const TAGS = [', '  ["1 player"],', '  ["1 player"],', '  ["2 players"],', '];', '',
  ].join('\n');
  const files = { [e.file]: { text, etag: '"one"' } };
  studio(files);
  inGame(e, files);
  await e.load();
  const st = S.level;
  const side = () => all(e.render()).filter((n) => /level-group|canvas-row/.test(n.className ?? ''))
    .map((n) => (/level-group/.test(n.className)
      ? `[${textOf(n)}]`
      : all(n).map((c) => (c.className === 'label' ? textOf(c) : '')).find((name) => /^Level \d+$/.test(name))))
    .filter(Boolean);
  assert.deepEqual(side(), ['[1 player]', 'Level 1', 'Level 2', '[2 players]', 'Level 1']);

  // The third level's ···: Tags, ahead of the four every level has.
  S.menu = 'level:2';
  let items = all(e.render()).filter((n) => /menu-item/.test(n.className ?? ''));
  assert.deepEqual(items.map((n) => n.textContent), ['Tags', 'Duplicate', 'Move earlier', 'Delete']);
  press(items[0]);
  assert.equal(st.tagging, 2);
  assert.equal(st.at, 2, 'and it is the level on the canvas');

  // Open under its row: every tag the file has, its own pressed, and a field.
  const tags = () => all(e.render()).filter((n) => n.tag === 'button' && n.attrs?.['aria-pressed'] && /players?$/.test(n.textContent));
  assert.deepEqual(tags().map((n) => [n.textContent, n.attrs['aria-pressed']]), [['1 player', 'false'], ['2 players', 'true']]);
  assert.ok(byId(e.render(), 'level-tag-new'));
  press(tags()[1]);
  assert.deepEqual(st.model.levels[2].tags, []);
  assert.equal(st.dirty, true);
  assert.deepEqual(side(), ['[1 player]', 'Level 1', 'Level 2', '[No tag]', 'Level 1']);

  // A new word, typed: on this level, and offered to every other from now on.
  const field = byId(e.render(), 'level-tag-new');
  const typed = { value: ' race ' };
  field.handlers.get('keydown')({ key: 'Enter', currentTarget: typed });
  assert.deepEqual(st.model.levels[2].tags, ['race']);
  // ⚠️ Enter redraws the panel, the field goes, and Chromium then says the
  // field changed: the same word a second time took the tag straight back
  // off. The field is emptied as its word is taken, so that says nothing.
  field.handlers.get('change')({ currentTarget: typed });
  assert.deepEqual(st.model.levels[2].tags, ['race'], 'still on');

  // The same item closes it, its words flipped.
  S.menu = 'level:2';
  items = all(e.render()).filter((n) => /menu-item/.test(n.className ?? ''));
  assert.equal(items[0].textContent, 'Hide tags');
  press(items[0]);
  assert.equal(st.tagging, null);
  assert.equal(byId(e.render(), 'level-tag-new'), undefined);

  await e.save();
  assert.match(files[e.file].text, /const TAGS = \[\n {2}\["1 player"\],\n {2}\["1 player"\],\n {2}\["race"\],\n\];/);
});

// "Take the crate out" named a variable that was not there: the crate went,
// and nothing after it ran — still selected, not marked unsaved, not drawn.
test('taking the chosen thing out of the world clears the choice and marks it unsaved', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const e = EDITORS[1];
  const files = { [e.file]: { text: e.text, etag: '"one"' } };
  studio(files);
  inGame(e, files);
  await e.load();
  const st = S.world;
  const bodies = st.model.levels[st.at].bodies;
  const before = bodies.length;
  st.selected = bodies.findIndex((b) => b.kind === 'box');
  assert.ok(st.selected >= 0, 'the template has a crate');
  press(button(e.render(), 'Take the crate out'));
  assert.equal(bodies.length, before - 1);
  assert.equal(st.selected, null);
  assert.equal(st.dirty, true);
});

// All three read the game's colours off the root, where only the studio's
// fallback is: the look is set on the shell, from S.look (main.js).
test('a plan is drawn in the open game\'s colours', async () => {
  const { planColours } = await import('../public/plan-editor.js');
  S.look = { primary: '#112233', deep: '#000011' };
  const c = planColours();
  assert.equal(c.primary, '#112233');
  assert.equal(c.deep, '#000011');
  assert.ok(c.accent, 'a role the game left out still has a colour');
  S.look = {};
});
