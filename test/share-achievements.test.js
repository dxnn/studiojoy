// A game's achievements (public/achievements-form.js, spec/ §6) as they were
// asked for on 2026-12-27: said once; nothing about saving until something
// has changed; the way to the file itself, on the left; an open achievement
// saying its joy as a number and who holds it; and the file's text, closed,
// going back to them as the note over it says. They were a section of Share
// until 2026-12-28 and are a page of Edit now; the link that was Share's
// first section is on the Overview.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  install, all, withClass, hasClass, textOf, press,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// The bin beside Delete is an SVG, which the stand-in has no namespace for.
document.createElementNS = (ns, tag) => document.createElement(tag);

const { S, renderModeBody } = await import('../public/main.js');
const { achievementsModel } = await import('../public/achievements-editor.js');
const { openFile } = await import('../public/files.js');
const { renderFilesTab } = await import('../public/files-tab.js');

const FILE = 'config/achievements.js';
const TEXT = `
const ACHIEVEMENTS = [
  { id: "first-run", name: "First run", how: "Finish a run", icon: "🚀", when: { moment: "run-over" } },
  { id: "halfway", name: "Halfway there", how: "Reach level 5", when: { moment: "level", atLeast: 5 } },
];
`;
const JSON_TYPE = { 'content-type': 'application/json' };
const settled = () => new Promise((done) => { setImmediate(done); });
const byId = (tree, id) => all(tree).find((n) => n.attrs?.id === id);
// Everything a tree says, whether it is one node or the Files tab's several.
const words = (tree) => [tree].flat(Infinity).map(textOf).join('');
const button = (tree, text) => all(tree).find((n) => n.tag === 'button' && textOf(n) === text);

// What the studio holds about the game's achievements, and what was asked.
let held = [];
// …and the moments its code says by name.
let said = [];
// …and the reader's chips, and whether they may put them on this game.
let chips = { stash: 0, can_put: false };
const asked = [];
globalThis.fetch = async (url, opts = {}) => {
  const method = opts.method ?? 'GET';
  asked.push(`${method} ${url}`);
  if (String(url).endsWith('/achievements')) {
    return new Response(JSON.stringify({ achievements: held, moments: said, ...chips }), { headers: JSON_TYPE });
  }
  if (String(url).endsWith(`/files/${FILE}`) && method === 'GET') {
    return new Response(TEXT, { headers: { etag: '"1"' } });
  }
  if (String(url).endsWith(`/files/${FILE}`)) {
    return new Response('{"etag":"\\"2\\""}', { headers: JSON_TYPE });
  }
  if (String(url).endsWith('/scores')) return new Response('{"scores":[],"scores_on":true}', { headers: JSON_TYPE });
  if (String(url).endsWith('/files')) {
    return new Response(JSON.stringify({ files: [{ path: FILE, text: true }] }), { headers: JSON_TYPE });
  }
  return new Response('{}', { headers: JSON_TYPE });
};

// A game on its Achievements page, each test its own, since what the studio
// said about a game's holders is kept for half a minute.
let games = 0;
function share(extra = {}) {
  games += 1;
  const slug = `tank-${games}`;
  const read = achievementsModel(TEXT);
  assert.equal(read.ok, true, read.reason);
  Object.assign(S, {
    slug, mode: 'achievements', open: null, draw: null, sound: null, dialog: null, menu: null, banner: null,
    realNames: false, chats: [], chat: null, scores: [], history: [], projects: [], people: [],
    me: { id: 1, display_name: 'Dann', avatar: {} },
    icons: new Map(), images: { hero: null, chat: null },
    files: [{ path: FILE, text: true }],
    project: {
      slug, name: 'Tank', kind: 'game', type: null, can_edit: true, archived: false, agents: [], messages: [],
      mine: true, originator: true, published: false, scores_on: true, play_url: 'http://games.test/tank/',
      authors: [{ id: 1, display_name: 'Dann' }], started_by: 1, open_edit: true, playtimes: [], ...extra,
    },
    achievements: {
      text: TEXT, etag: '"1"', model: { entries: read.entries }, dirty: false,
    },
  });
  return renderModeBody();
}

test('the link says one thing, published or not; Publish is green and Unpublish red', () => {
  held = [];
  // On the Overview: the link at the top, beside the game's picture, with
  // the green way on; the red way off at the foot, where red things are.
  let page;
  const card = (extra) => {
    share(extra);
    S.mode = 'overview';
    page = renderModeBody();
    return withClass(page, 'overview-top')[0];
  };
  for (const published of [false, true]) {
    const tree = card({ published });
    const [copy, press1] = all(tree).filter((n) => n.tag === 'button');
    assert.equal(textOf(copy), 'Copy the link');
    assert.match(copy.attrs.title, /^Anyone with this link can play this game\n/);
    assert.equal(withClass(tree, 'pill').map(textOf).join(), published ? 'Published' : '', 'the state, said');
    const off = all(withClass(page, 'overview-foot')[0]).find((n) => n.tag === 'button' && textOf(n) === 'Unpublish');
    if (published) {
      assert.equal(press1, undefined, 'nothing red beside the link');
      assert.ok(hasClass(off, 'danger'), 'red to take it off');
    } else {
      assert.equal(textOf(press1), 'Publish');
      assert.ok(hasClass(press1, 'ok') && hasClass(press1, 'filled'), 'green to publish');
      assert.equal(off, undefined);
    }
  }
  // Somebody else's game: the link, and no button to wonder about.
  assert.deepEqual(all(card({ mine: false, originator: false })).filter((n) => n.tag === 'button').map(textOf), ['Copy the link']);
});

test('the page says Achievements once, and nothing about saving until something changed', () => {
  held = [];
  const tree = share();
  // Its name is on the bar over it (chat.js, subBar): the page has no
  // heading of its own, and nothing else of Share's came with it.
  assert.deepEqual(withClass(tree, 'section-label').map(textOf), []);
  assert.doesNotMatch(words(tree), /Achievements|kept forever|2 achievements|Scoreboard|The link/);

  // The way to the file, first in the bar; Save and its words are there for
  // `commit` to show, and not shown.
  const bar = withClass(tree, 'editor-bar')[0];
  assert.equal(textOf(bar.children[0]), 'Edit the achievements.js file directly');
  assert.ok(hasClass(bar.children[0], 'link'));
  assert.equal(byId(tree, 'ach-save').attrs.hidden, '');
  assert.equal(byId(tree, 'ach-status').attrs.hidden, '');
  assert.doesNotMatch(words(tree), /Saved/);
  assert.ok(!all(tree).some((n) => n.disabled && n.tag === 'button' && textOf(n) === 'Save'), 'nothing greyed');
});

test('typing in an achievement shows Save, without a render', () => {
  held = [];
  let tree = share();
  press(withClass(tree, 'ach-row')[0]);
  tree = renderModeBody();
  const real = document.getElementById;
  document.getElementById = (id) => byId(tree, id) ?? null;
  try {
    byId(tree, 'ach-name-0').handlers.get('input')({ currentTarget: { value: 'First run!' } });
  } finally {
    document.getElementById = real;
  }
  assert.equal(S.achievements.dirty, true);
  assert.equal(byId(tree, 'ach-save').hidden, false);
  assert.equal(byId(tree, 'ach-status').hidden, false);
  assert.equal(textOf(byId(tree, 'ach-status')), 'Not saved yet');
  // …and a render after it keeps them there.
  tree = renderModeBody();
  assert.equal(byId(tree, 'ach-save').attrs.hidden, undefined);
});

test('somebody who may not change the game reads the text, and has no Save', () => {
  held = [];
  const tree = share({ can_edit: false, mine: false });
  assert.equal(textOf(withClass(tree, 'editor-bar')[0].children[0]), 'Show the text');
  assert.equal(byId(tree, 'ach-save'), undefined);
});

test('an open achievement says its joy as a number, and who holds it', async () => {
  held = [
    {
      id: 'first-run', players: 2, joy: 5, holders: [{ name: 'Zap', real: 'Robin' }, { name: 'Nova', real: 'Sam' }],
    },
    { id: 'halfway', players: 0, joy: 0, holders: [] },
  ];
  share();
  await settled();
  const row = (i) => {
    const before = renderModeBody();
    if (!withClass(before, 'ach-open').length || !textOf(withClass(before, 'ach-card')[i]).includes('Name')) {
      press(withClass(before, 'ach-row')[i]);
    }
    return withClass(renderModeBody(), 'ach-open')[0];
  };

  let open = row(0);
  const joy = withClass(open, 'ach-joy-row')[0];
  assert.deepEqual(joy.children.map(textOf), ['Joy', '5']);
  assert.ok(hasClass(joy.children[1], 'ach-joy'), 'a number worth looking at');
  const players = () => withClass(renderModeBody(), 'ach-players-row')[0];
  assert.equal(textOf(players().children[0]), 'Players');
  assert.deepEqual(withClass(players(), 'ach-players')[0].children.map(textOf), ['Zap', 'Nova'], 'aliases, in the order earned');

  // The scoreboard's own switch, here too.
  press(button(players(), 'Show real names'));
  assert.deepEqual(withClass(players(), 'ach-players')[0].children.map(textOf), ['Robin', 'Sam']);
  assert.ok(button(players(), 'Show aliases'));
  S.realNames = false;

  // One nobody holds, giving nothing: a plain 0, and no switch over no names.
  open = row(1);
  const none = withClass(open, 'ach-joy-row')[0];
  assert.deepEqual(none.children.map(textOf), ['Joy', '0']);
  assert.ok(!hasClass(none.children[1], 'ach-joy'), 'gold is a number above nothing');
  assert.doesNotMatch(textOf(open), /Gives no joy yet/);
  assert.deepEqual(withClass(open, 'ach-players')[0].children.map(textOf), ['nobody yet']);
  assert.equal(button(open, 'Show real names'), undefined);
});

// Fifty joy is the most there is, and makes a trophy (server/joy.js): from
// there chips raise the trophy, a few at a time or the rest of the way.
test('a trophy says which it is, and takes chips toward the next one', async () => {
  held = [
    {
      id: 'first-run', players: 0, joy: 50, chips: 60, trophy: 'bronze', holders: [],
    },
    {
      id: 'halfway', players: 0, joy: 20, chips: 20, trophy: null, holders: [],
    },
  ];
  chips = { stash: 45, can_put: true };
  share({ published: true });
  await settled();
  const row = (i) => {
    const before = renderModeBody();
    if (!withClass(before, 'ach-open').length || !textOf(withClass(before, 'ach-card')[i]).includes('Name')) {
      press(withClass(before, 'ach-row')[i]);
    }
    return withClass(renderModeBody(), 'ach-open')[0];
  };
  const puts = (open) => all(withClass(open, 'ach-chips-row')[0]).filter((n) => n.tag === 'button');

  let open = row(0);
  assert.deepEqual(withClass(open, 'ach-joy-row')[0].children.map(textOf), ['Joy', '50', '🥉 Bronze trophy']);
  assert.match(textOf(withClass(open, 'ach-chips-row')[0]), /40 chips to silver/);
  assert.deepEqual(puts(open).map(textOf), ['+5', '+10', '+20', 'Make it silver'], 'no more joy to make, only the next trophy');
  assert.match(puts(open).at(-1).attrs.title, /Puts 40 chips on it/);

  // Under fifty, the last step is the one that makes a trophy of it.
  open = row(1);
  assert.deepEqual(puts(open).map(textOf), ['50 joy']);
  assert.match(puts(open)[0].attrs.title, /Puts 30 chips on it from your stash, and makes it a bronze trophy/);

  // ⚠️ Publishing opens the row at once: it used to wait for the counts to
  // be read again, half a minute of a page that offered nothing.
  S.project.published = false;
  assert.match(textOf(withClass(row(1), 'ach-chips-row')[0]), /Publish to add joy/);
  S.project.published = true;
  assert.deepEqual(puts(row(1)).map(textOf), ['50 joy']);
  // The stash is your own row's, which a quest paying out moves.
  S.me = { id: 1, stash: 10 };
  assert.match(textOf(withClass(row(1), 'ach-chips-row')[0]), /10 in your stash — not enough for 50 joy yet/);
  S.me = undefined;

  // Gold is the last: nothing to press, and it says so.
  held = [{
    id: 'first-run', players: 0, joy: 50, chips: 200, trophy: 'gold', holders: [],
  }];
  share({ published: true });
  await settled();
  open = row(0);
  assert.deepEqual(withClass(open, 'ach-joy-row')[0].children.map(textOf), ['Joy', '50', '🥇 Gold trophy']);
  assert.equal(puts(open).length, 0);
  assert.match(textOf(withClass(open, 'ach-chips-row')[0]), /It takes no more chips/);
  chips = { stash: 0, can_put: false };
});

// ⚠️ A name is as big as its value: the config form's 12.5px was smaller than
// the field beside it, and a touchscreen raises every field to 16px.
test('a field’s name in an open achievement is no smaller than what is in it', () => {
  const css = fs.readFileSync(
    path.resolve(import.meta.dirname, '..', 'public', 'css', 'achievements-editor.css'), 'utf8',
  );
  // Whole, too: at that size "Happens when" broke mid-word on a phone.
  const [, name] = /\.cfg \.ach-open \.cfg-name \{([^}]*)\}/.exec(css);
  assert.match(name, /font-size: inherit; white-space: nowrap;/);
  assert.match(css, /@media \(pointer: coarse\) \{\s*\.cfg \.ach-open \.cfg-name \{ font-size: 16px; \}/);
  // ⚠️ …and still not the value (2026-12-28): as big, they read as one thing.
  assert.match(name, /color: var\(--muted\)/, 'the quiet colour');
  assert.match(name, /flex: 0 0 8\.5em/, 'a column of its own');
});

test('an open achievement is rows of a name and a value, its id one of them', () => {
  held = [];
  let tree = share();
  // The rule on a row, said plainly.
  assert.deepEqual(
    withClass(tree, 'ach-row').map((r) => textOf(r.children.find((n) => hasClass(n, 'hint')))),
    ['run-over happens', 'level is at least 5'],
  );
  press(withClass(tree, 'ach-row')[0]);
  tree = renderModeBody();
  const open = withClass(tree, 'ach-open')[0];
  const names = withClass(open, 'cfg-name').map(textOf);
  assert.deepEqual(names, ['Name', 'How to get it', 'Icon', 'Tags', 'Happens when', 'Joy', 'Players', 'Id']);
  const id = withClass(open, 'cfg-name').find((n) => textOf(n) === 'Id');
  const row = all(open).find((n) => n.children?.includes(id));
  assert.equal(textOf(row.children[1]), 'first-run', 'the id, dressed as every other value');
  assert.ok(!hasClass(row.children[1], 'mono') && !hasClass(row.children[1], 'hint'));
  assert.doesNotMatch(textOf(open), /id: /);
  // Not published: four words about joy, and no more.
  assert.equal(textOf(withClass(open, 'ach-chips-row')[0]), 'Publish to add joy');
});

// Tags (Dann, 2026-12-28): each is the button that takes it off, a field
// adds one, and four is as many as there are.
test('an achievement\'s tags are added in a field and taken off by their own button', () => {
  held = [];
  share();
  press(withClass(renderModeBody(), 'ach-row')[0]);
  const row = () => withClass(renderModeBody(), 'ach-tags-row')[0];
  const field = () => byId(renderModeBody(), 'ach-tag-0');
  const tags = () => S.achievements.model.entries[0].tags;
  assert.ok(field());
  assert.equal(all(row()).filter((n) => n.tag === 'button').length, 0);

  // ⚠️ Emptied as its word is taken: the redraw takes the field away, and a
  // browser then says it changed.
  const typed = { value: '  boss  fight ' };
  field().handlers.get('keydown')({ key: 'Enter', currentTarget: typed });
  assert.deepEqual(tags(), ['boss fight']);
  assert.equal(typed.value, '');
  field().handlers.get('change')({ currentTarget: typed });
  field().handlers.get('change')({ currentTarget: { value: 'boss fight' } });
  assert.deepEqual(tags(), ['boss fight'], 'once');
  assert.equal(S.achievements.dirty, true);

  for (const word of ['a', 'b', 'c']) field().handlers.get('change')({ currentTarget: { value: word } });
  assert.deepEqual(tags(), ['boss fight', 'a', 'b', 'c']);
  assert.equal(field(), undefined, 'four is as many as there are');

  const off = all(row()).find((n) => n.tag === 'button' && textOf(n) === 'a ✕');
  assert.match(off.attrs.title, /Take “a” off/);
  press(off);
  assert.deepEqual(tags(), ['boss fight', 'b', 'c']);
  assert.ok(field());

  // Somebody who may not change the game reads them, with nothing to press.
  S.project.can_edit = false;
  assert.equal(textOf(row()), 'Tagsboss fight · b · c');
  assert.equal(all(row()).some((n) => n.tag === 'button' || n.tag === 'input'), false);
});

test('a rule that counts says how many times it happens', () => {
  held = [];
  share();
  S.achievements.model.entries[0].when = { moment: 'pop', test: 'times', value: 15 };
  const tree = renderModeBody();
  assert.equal(textOf(withClass(tree, 'ach-row')[0].children.find((n) => hasClass(n, 'hint'))), 'pop happens 15 times');
});

test('the moments to wait for are the ones the game’s code names, before anybody has played', async () => {
  held = [];
  said = ['level', 'pop', 'run-over'];
  share();
  await settled();
  let tree = renderModeBody();
  assert.deepEqual(
    byId(tree, 'ach-moments').children.map((o) => o.attrs.value), ['level', 'pop', 'run-over'],
    'offered where a rule names one',
  );
  press(withClass(tree, 'ach-row')[0]);
  tree = renderModeBody();
  assert.match(textOf(withClass(tree, 'ach-open')[0]), /The game says: level · pop · run-over/);
  assert.doesNotMatch(words(tree), /Play the game in the preview/);

  // A game whose code names none says so, and what to do about it.
  said = [];
  share();
  await settled();
  tree = renderModeBody();
  press(withClass(tree, 'ach-row')[0]);
  assert.match(textOf(withClass(renderModeBody(), 'ach-open')[0]), /This game says no moments yet\. Ask the builder to add some\./);
});

/* The file itself ------------------------------------------------------------ */

test('⚠️ the achievements’ text, closed, goes back to them — ✕ and Save and close alike', async () => {
  held = [];
  share();
  await press(button(renderModeBody(), 'Edit the achievements.js file directly'));
  assert.equal(S.mode, 'code');
  assert.equal(S.open.path, FILE);
  let tree = renderFilesTab();
  assert.match(words(tree), /This is the text behind the achievements under Edit\. Close it here to go back to editing there\./);
  // Nothing changed: nothing about saving on screen.
  assert.equal(byId(tree, 'save-bar').attrs.hidden, '');
  assert.doesNotMatch(words(tree).replace(textOf(byId(tree, 'save-bar')), ''), /Saved|Save/);

  await press(withClass(tree, 'icon').find((b) => textOf(b) === '✕'));
  assert.equal(S.open, null);
  assert.equal(S.mode, 'achievements', '✕ goes back');

  // Changed: Save and close goes back the same way, once the save has landed.
  await press(button(renderModeBody(), 'Edit the achievements.js file directly'));
  S.open.content = `${TEXT}\n`;
  S.open.dirty = true;
  tree = renderFilesTab();
  assert.equal(byId(tree, 'save-bar').attrs.hidden, undefined);
  asked.length = 0;
  await press(button(tree, 'Save and close'));
  assert.ok(asked.includes(`PUT /api/projects/${S.slug}/files/${FILE}`));
  assert.equal(S.open, null);
  assert.equal(S.mode, 'achievements', 'Save and close goes back');
});

test('opened from the list under Files, it closes to the list and promises nothing else', async () => {
  held = [];
  share();
  S.mode = 'code';
  await openFile(FILE);
  assert.equal(S.open.back, null);
  const tree = renderFilesTab();
  assert.match(words(tree), /This is the text behind the achievements under Edit\./);
  assert.doesNotMatch(words(tree), /go back to editing there/);
  await press(withClass(tree, 'icon').find((b) => textOf(b) === '✕'));
  assert.equal(S.open, null);
  assert.equal(S.mode, 'code');
});

test('a file with nothing behind it has no bar until it is typed in, and none at all for a reader', async () => {
  held = [];
  share();
  S.mode = 'code';
  // Plain text, which nothing colours: the stand-in keeps one listener a
  // name, and the colouring's own `input` would stand in front of this one.
  S.files.push({ path: 'notes.txt', text: true });
  S.open = {
    path: 'notes.txt', content: 'a note\n', etag: '"1"', dirty: false, back: null,
  };
  let tree = renderFilesTab();
  assert.equal(byId(tree, 'save-bar').attrs.hidden, '');
  assert.doesNotMatch(words(tree).replace(textOf(byId(tree, 'save-bar')), ''), /Saved|Save/);
  // Typed in: the bar shows itself, with no render to take the text away.
  const real = document.getElementById;
  document.getElementById = (id) => byId(tree, id) ?? null;
  try {
    all(tree).find((n) => n.tag === 'textarea').handlers.get('input')({ currentTarget: { value: 'a longer note\n' } });
  } finally {
    document.getElementById = real;
  }
  assert.equal(S.open.dirty, true);
  assert.equal(byId(tree, 'save-bar').hidden, false);
  tree = renderFilesTab();
  assert.equal(byId(tree, 'save-bar').attrs.hidden, undefined);
  assert.deepEqual(
    all(byId(tree, 'save-bar')).filter((n) => n.tag === 'button').map(textOf), ['Save', 'Save and close'],
  );
  S.project.can_edit = false;
  assert.equal(byId(renderFilesTab(), 'save-bar'), undefined);
  S.open = null;
});
