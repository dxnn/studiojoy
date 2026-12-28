// The Overview (public/overview.js, spec/ §6): a game's first pill, one short
// page with everything that can be done a click away — its big choices, from
// the same list the ··· is made from, so what somebody may not press is left
// out of both; the step of its arc it is on, which opens every step in
// place; the plan it is in the middle of; each chat with the last thing said
// in it; and its pictures as thumbnails. And at the top of Building, the arc
// as one line that opens it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  install, all, withClass, hasClass, textOf, pressable, press, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// A thumbnail asks for its picture; nothing here needs it answered. The one
// thing that is: the templates' index, where a type's own name is.
const TEMPLATES = readFileSync(new URL('../public/game-templates/index.json', import.meta.url), 'utf8');
globalThis.fetch = async (url) => (String(url).endsWith('/game-templates/index.json')
  ? new Response(TEMPLATES, { headers: { 'content-type': 'application/json' } })
  : {
    ok: false, status: 404, headers: new Headers(), json: async () => ({}), text: async () => '', blob: async () => new Blob(),
  });

const { S, renderModeBody } = await import('../public/main.js');
const { renderArcCard, arcShown, showArc } = await import('../public/arc-card.js');
const { arcFor } = await import('../public/arc.js');

const BUILDING = {
  id: 2, name: 'Building', builder: true, bots: true, mentions: 0, unread: false,
  preview: 'Done — the tank turns now.', preview_from: { kind: null, user_id: null, user_name: null, agent_id: 9 },
};
const HUMANS = {
  id: 1, name: 'Humans only', builder: false, bots: false, mentions: 0, unread: true,
  preview: 'try it on your phone', preview_from: { kind: null, user_id: 2, user_name: 'Robin', agent_id: null },
};

function game(extra = {}) {
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  S.people = [{ id: 2, display_name: 'Robin', avatar: {} }];
  S.project = {
    slug: 'tank', name: 'Tank', kind: 'game', type: null, can_edit: true, archived: false, agents: [],
    mine: true, originator: true, published: false, open_edit: true, stage: 1, plan: null,
    authors: [{ id: 1, display_name: 'Dann' }, { id: 2, display_name: 'Robin' }],
    play_url: 'http://games.test/tank/', messages: [], ...extra,
  };
  S.slug = 'tank';
  S.mode = 'overview';
  S.chats = [HUMANS, BUILDING];
  S.chat = BUILDING;
  S.files = [
    { path: 'index.html', mime: 'text/html' },
    { path: 'assets/sprites/tank.png', mime: 'image/png' },
    { path: 'assets/sprites/shell.png', mime: 'image/png' },
    { path: 'assets/sounds/boom.wav', mime: 'audio/wav' },
  ];
  S.icons = new Map();
  S.images = { hero: null, chat: null };
  S.open = null;
  S.dialog = null;
  S.menu = null;
  return renderModeBody();
}

const buttons = (tree) => all(tree).filter((n) => n.tag === 'button').map((n) => n.textContent);

const lineNamed = (tree, name) => withClass(tree, 'overview-line')
  .find((n) => withClass(n, 'overview-line-name')[0]?.textContent === name);

// A type's name is read from the templates' index, once: the first page has
// no line for it, and asks. Done here so every page below has the line —
// the short page's count most of all.
test('the type is on the page by its own name: its template\'s, or a blank page', async () => {
  assert.equal(lineNamed(game({ type: 'rollball' }), 'Type'), undefined, 'not before its name is known');
  await new Promise((done) => { setTimeout(done, 20); });

  // The template's own title, less its article beside the label. A game no
  // template made is a blank page's, and a type the index has lost is its key.
  for (const [type, title] of [
    ['rollball', 'Roll a ball'], ['racing', 'Racing game'], ['arcade', 'Arcade game'],
    [null, 'Blank page'], ['long-gone', 'Long-gone'],
  ]) {
    const line = lineNamed(game({ type }), 'Type');
    assert.equal(textOf(withClass(line, 'overview-line-about')[0]), title);
    assert.equal(all(line).filter((n) => n.tag === 'button').length, 0, 'a state, with nothing to press');
  }
  // Still in Game Design: it has not said what it is yet.
  assert.equal(lineNamed(game({ type: 'design' }), 'Type'), undefined);
});

// What a person reads on the page that is the studio's and not theirs: every
// word outside a chat's row, an editor's name and a file's path.
const words = (tree) => {
  const own = (n) => (hasClass(n, 'overview-row') || hasClass(n, 'overview-person') ? '' : n.children.length
    ? n.children.map(own).join(' ') : n.textContent ?? '');
  return own(tree).split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));
};

test('the big choices are on the page, each a button that asks in its dialog', () => {
  const tree = game();
  const text = textOf(tree);
  assert.match(text, /Not published/);
  assert.match(text, /Open to the studio/);
  for (const word of ['▶ Play', 'Publish', 'Editors', 'Rename', 'Fork', 'Archive', 'Add chat', 'Add multiplayer', 'Add levels']) {
    assert.ok(buttons(tree).includes(word), `${word} is a button here`);
  }
  press(all(tree).find((n) => n.tag === 'button' && n.textContent === 'Publish'));
  assert.deepEqual(S.dialog, { kind: 'publish' }, 'the same dialog the ··· opens');
  assert.deepEqual(conventionBreaks(tree), [], 'what lights up opens, and nothing scrolls nameless');

  const out = game({ published: true });
  const [state] = withClass(out, 'overview-line');
  assert.equal(withClass(state, 'overview-line-name')[0].textContent, 'Published');
  assert.ok(hasClass(state, 'on'), 'in the studio\'s cyan');
  assert.ok(buttons(out).includes('Unpublish'));
  assert.ok(!buttons(out).includes('Archive'), 'a published game is not archived');
});

// ⚠️ The page is short on purpose: everything a click away, and no more on it
// than that takes. A line that grows a sentence fails here before it ships.
test('⚠️ the Overview stays short: under 50 of the studio\'s own words until a step is opened', () => {
  S.files = [];
  const plain = words(game());
  assert.ok(plain.length <= 50, `${plain.length} words: ${plain.join(' ')}`);
  const full = () => { S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' }); return words(renderModeBody()); };
  // With everything going on at once — and the type with the longest name,
  // since the line that says it was the last one added (2026-12-27).
  for (const type of [null, 'visual-novel']) {
    game({
      type,
      playtimes: [],
      plan: { chat_id: 2, status: 'paused', pieces: [{ status: 'done' }, { status: 'todo' }] },
    });
    const busy = full();
    assert.match(busy.join(' '), /Type (Blank page|Story with choices)/, 'the type\'s line is counted');
    assert.ok(busy.length <= 50, `${busy.length} words: ${busy.join(' ')}`);
  }
});

test('a choice somebody may not make is left out, never greyed', () => {
  const theirs = game({ mine: false, originator: false, can_edit: true });
  for (const word of ['Publish', 'Editors', 'Archive']) assert.ok(!buttons(theirs).includes(word), word);
  assert.ok(buttons(theirs).includes('Rename'), 'an open game is anybody\'s to rename');
  const locked = game({ mine: false, originator: false, can_edit: false, open_edit: false });
  assert.match(textOf(locked), /Editors only/);
  for (const word of ['Publish', 'Editors', 'Rename', 'Archive', 'Add chat', 'This one’s done ✓']) {
    assert.ok(!buttons(locked).includes(word), word);
  }
  assert.ok(buttons(locked).includes('Fork'), 'a copy is anybody\'s to take');
  for (const node of all(locked)) assert.equal(node.disabled, undefined);

  const away = game({ archived: true });
  assert.match(textOf(away), /Archived/);
  assert.ok(buttons(away).includes('Unarchive'));

  // Still in Game Design: no game yet, so nothing to play here or in a tab.
  const design = game({ type: 'design' });
  assert.ok(!buttons(design).includes('▶ Play'));
  assert.doesNotMatch(textOf(design), /Open in a tab/);
  assert.ok(!buttons(away).includes('Publish'));
});

test('the arc is one line until it is pressed; then every step: the earned ticked, the next opened, the rest named', () => {
  const arc = arcFor(null);
  showArc(false);
  const shut = game({ stage: 1 });
  assert.equal(withClass(shut, 'arc-step').length, 0, 'closed, so the page is short');
  const line = withClass(shut, 'overview-line').find((n) => /^Step 2 of/.test(textOf(n)));
  assert.equal(withClass(line, 'overview-line-name')[0].textContent, `Step 2 of ${arc.length}`);
  assert.equal(withClass(line, 'overview-line-about')[0].textContent, arc[1].name);
  assert.equal(line.attrs['aria-expanded'], 'false');
  press(line);
  const tree = renderModeBody();
  const again = withClass(tree, 'overview-line').find((n) => /^Step 2 of/.test(textOf(n)));
  assert.equal(again.attrs['aria-expanded'], 'true', 'the same line shuts it again');
  const steps = withClass(tree, 'arc-step');
  assert.equal(steps.length, arc.length);
  assert.deepEqual(steps.map((s) => withClass(s, 'arc-next')[0].attrs['data-stamp']), arc.map((s) => s.id));
  assert.ok(hasClass(steps[0], 'earned'));
  assert.equal(withClass(steps[0], 'arc-tick')[0].textContent, '✓');
  assert.ok(hasClass(steps[1], 'next'));
  assert.equal(withClass(steps[1], 'arc-tick')[0].textContent, '2', 'its place in the arc until it is earned');
  assert.equal(withClass(tree, 'arc-body').length, 1, 'only the one the game is on is open');
  assert.match(textOf(steps[1]), new RegExp(arc[1].principle.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.ok(buttons(steps[1]).includes('This one’s done ✓'));
  // The last stamp earned is the one that can be taken back.
  assert.equal(withClass(steps[0], 'more').length, 1);
  assert.equal(withClass(steps[1], 'more').length, 0);
  assert.deepEqual(conventionBreaks(tree), []);

  // Another game starts closed, and a finished one says so.
  press(again);
  assert.equal(withClass(renderModeBody(), 'arc-step').length, 0);
  const done = game({ stage: arc.length });
  assert.match(textOf(done), new RegExp(`All ${arc.length} steps done`));
  showArc();
  S.slug = 'other';
  assert.equal(withClass(renderModeBody(), 'arc-step').length, 0, 'open for the game it was opened in, and no other');
  showArc(false);
});

test('the plan the builder is in the middle of, and the way to it', () => {
  assert.equal(lineNamed(game(), 'Plan'), undefined, 'none, so no row');
  const tree = game({
    plan: {
      chat_id: 2, message_id: 40, status: 'paused', summary: 'A tank game',
      pieces: [{ title: 'The tank', status: 'done' }, { title: 'The shells', status: 'todo' }, { title: 'The score', status: 'todo' }],
    },
  });
  const row = lineNamed(tree, 'Plan');
  assert.match(textOf(row), /1 of 3 done — paused/);
  assert.ok(pressable(row));
});

test('each chat with the last thing said in it, and who said it', () => {
  const rows = withClass(game(), 'overview-row');
  assert.deepEqual(rows.map((r) => withClass(r, 'overview-row-name')[0].children[0].textContent), ['Humans only', 'Building']);
  assert.equal(withClass(rows[0], 'overview-row-sub')[0].textContent, 'Robin: try it on your phone');
  assert.equal(withClass(rows[1], 'overview-row-sub')[0].textContent, 'Bot: Done — the tank turns now.');
  assert.ok(hasClass(rows[0], 'marked'), 'something in there is unread');
  assert.ok(!hasClass(rows[1], 'marked'));
  for (const row of rows) assert.ok(pressable(row), 'a row that lights up opens');
});

test('playtime: the way to make it a game for more than one, then its playtimes', () => {
  // Not a multiplayer game yet: a choice at the foot, for whoever could make
  // it one, and no line about playing together until it is.
  const plain = game();
  const add = all(plain).find((n) => n.tag === 'button' && n.textContent === 'Add multiplayer');
  assert.match(add.attrs.title, /Up to 16 players/);
  assert.ok(hasClass(all(plain).find((n) => n.children.includes(add)), 'overview-foot'));
  assert.doesNotMatch(textOf(plain), /Playtime/);
  const theirs = game({ can_edit: false, mine: false, originator: false, open_edit: false });
  assert.ok(!buttons(theirs).includes('Add multiplayer'), 'nothing to offer somebody who cannot add it');

  // Holding the library: a playtime can be set, by anybody.
  const soon = new Date(Date.now() + 3600 * 1000).toISOString();
  const held = () => { S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' }); return renderModeBody(); };
  game({ playtimes: [] });
  const empty = held();
  assert.match(textOf(withClass(empty, 'overview-line').find((n) => /^Playtime/.test(textOf(n)))), /None yet/);
  assert.ok(!buttons(empty).includes('Add multiplayer'));
  press(all(empty).find((n) => n.tag === 'button' && n.textContent === 'Set a playtime'));
  assert.deepEqual(S.dialog, { kind: 'playtime' });
  S.dialog = null;

  game({
    can_edit: false, mine: false, originator: false, open_edit: false,
    playtimes: [
      { id: 3, at: soon, made_by: 2, maker: 'Robin', room: 'play-3' },
      { id: 4, at: new Date(Date.now() - 60 * 1000).toISOString(), made_by: 1, maker: 'Dann', room: 'play-4' },
      // Still in a tab left open since this morning: over long ago.
      { id: 2, at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(), made_by: 1, maker: 'Dann', room: 'play-2' },
    ],
  });
  const tree = held();
  assert.ok(buttons(tree).includes('Set a playtime'), 'asking people to a game is anybody\'s');
  const rows = withClass(tree, 'overview-playtime');
  assert.equal(rows.length, 2, 'one that began over an hour ago is not on now');
  const [link] = withClass(rows[0], 'overview-line');
  assert.equal(link.tag, 'a');
  assert.equal(link.attrs.href, 'http://games.test/tank/?room=play-3', 'the playtime\'s own room');
  assert.match(textOf(rows[0]), /Robin set it up/);
  assert.match(textOf(rows[1]), /On now — come and join/);
  assert.equal(withClass(rows[0], 'more').length, 0, 'somebody else\'s, in a game that is not yours to change');
  assert.equal(withClass(rows[1], 'more').length, 1, 'your own to call off');
  assert.deepEqual(conventionBreaks(tree), []);
});

// Enter and then a click, or two taps on a slow phone: two playtimes, and two
// of every reminder. And the list is taken from the answer — a stream that
// has dropped says nothing, and *None yet* gets the playtime set again.
// The level editor comes with the grid library (game-types.js): offered at
// the foot to a game with no editor of its own, by whoever may change it.
test('levels: the way to make it a game on squares, once, and never over another editor', () => {
  S.files = [];
  const plain = game();
  const add = all(plain).find((n) => n.tag === 'button' && n.textContent === 'Add levels');
  assert.match(add.attrs.title, /level editor/);
  assert.ok(hasClass(all(plain).find((n) => n.children.includes(add)), 'overview-foot'));
  assert.ok(buttons(game({ type: 'arcade' })).includes('Add levels'), 'a type with no editor is offered it too');

  for (const type of ['rollball', 'racing', 'quiz', 'design']) {
    assert.ok(!buttons(game({ type })).includes('Add levels'), `${type} has its own`);
  }
  const theirs = game({ can_edit: false, mine: false, originator: false, open_edit: false });
  assert.ok(!buttons(theirs).includes('Add levels'), 'nothing to offer somebody who cannot add it');
  assert.ok(!buttons(game({ archived: true })).includes('Add levels'));

  // Holding the library: the editor is there, so the offer is gone.
  game();
  S.files.push({ path: 'studio/grid.js', mime: 'text/javascript' });
  assert.ok(!buttons(renderModeBody()).includes('Add levels'));
  S.files = [];
});

test('⚠️ Set it pressed twice is one playtime, shown from the answer itself',async (t) => {
  const { dialogFor } = await import('../public/dialogs.js');
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const posts = [];
  let answer;
  globalThis.fetch = (url, init) => {
    if (init?.method !== 'POST') return real(url, init);
    posts.push([url, JSON.parse(init.body)]);
    return new Promise((resolve) => { answer = resolve; });
  };
  game({ playtimes: [] });
  S.dialog = { kind: 'playtime' };
  const go = all(dialogFor(S.dialog)).find((n) => n.tag === 'button' && n.textContent === 'Set it');
  const first = press(go);
  press(go);
  assert.equal(posts.length, 1);
  assert.equal(posts[0][0], '/api/projects/tank/playtimes');
  assert.ok(Date.parse(posts[0][1].at) > Date.now(), 'the moment, which is everybody\'s');
  const made = [{ id: 9, at: posts[0][1].at, made_by: 1, maker: 'Dann', room: 'play-9' }];
  answer(new Response(JSON.stringify({ playtimes: made }), { status: 201, headers: { 'content-type': 'application/json' } }));
  await first;
  assert.deepEqual(S.project.playtimes, made);
  assert.equal(S.dialog, null);
});

test('its pictures are thumbnails, and the counts are links into the rest', () => {
  const tree = game();
  const thumbs = withClass(tree, 'overview-thumb');
  assert.deepEqual(thumbs.map((n) => n.attrs.title), ['assets/sprites/tank.png', 'assets/sprites/shell.png']);
  const links = withClass(tree, 'link').map((n) => n.textContent);
  assert.deepEqual(links, ['2 pictures', '1 sound', '4 files', 'Versions']);
});

test('at the top of Building the arc is one line, and it opens the Overview with the steps open', async () => {
  showArc(false);
  game({ stage: 2 });
  S.mode = 'chat';
  const card = renderArcCard(S.project);
  const [head] = withClass(card, 'arc-head');
  assert.ok(pressable(head));
  await press(head);
  assert.ok(arcShown(), 'what it promised is what is on screen');
  showArc(false);
  assert.equal(withClass(card, 'arc-body').length, 0, 'no card to unfold any more');
  assert.equal(withClass(card, 'arc-dot').filter((d) => hasClass(d, 'earned')).length, 2);
  assert.match(withClass(card, 'arc-next')[0].textContent, /^Step 3: /);
  S.chat = HUMANS;
  assert.equal(renderArcCard(S.project), null, 'only in the builder\'s room');
});
