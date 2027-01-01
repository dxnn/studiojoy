// The Overview (public/overview.js, spec/ §6): a game's first tab — the game
// itself across the top, with its link and whether the public can find it;
// then a card a thing: the step of its arc it is on, which opens every step
// in place; its scores; its versions; when it is next played together and
// who is in; who may change it; what it is made of. Its rarer choices are at
// the foot, from the list every surface asks, so what somebody may not press
// is left out. And at the top of Building, the arc as one line that opens it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  install, all, withClass, hasClass, textOf, pressable, press, conventionBreaks, goldIn,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// Nothing here needs a request answered but one: the templates' index, where
// a type's own name is.
const TEMPLATES = readFileSync(new URL('../public/game-templates/index.json', import.meta.url), 'utf8');
const NOT_FOUND = {
  ok: false, status: 404, headers: new Headers(), json: async () => ({}), text: async () => '', blob: async () => new Blob(),
};
globalThis.fetch = async (url) => (String(url).endsWith('/game-templates/index.json')
  ? new Response(TEMPLATES, { headers: { 'content-type': 'application/json' } }) : NOT_FOUND);

const { S, renderModeBody } = await import('../public/main.js');
const { renderArcCard, arcShown, showArc } = await import('../public/arc-card.js');
const { arcFor } = await import('../public/arc.js');
const { renderEdit } = await import('../public/edit.js');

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
    authors: [{ id: 1, display_name: 'Dann' }, { id: 2, display_name: 'Robin' }], started_by: 1,
    play_url: 'http://games.test/tank/', messages: [], scores_on: true,
    updated_at: new Date().toISOString(), ...extra,
  };
  S.projects = [];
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
  S.worn = new Map();
  S.scores = [];
  S.history = [];
  S.historyTotal = 0;
  S.historyPath = null;
  S.realNames = false;
  S.open = null;
  S.dialog = null;
  S.menu = null;
  return renderModeBody();
}

const buttons = (tree) => all(tree).filter((n) => n.tag === 'button').map(textOf);
const button = (tree, text) => all(tree).find((n) => n.tag === 'button' && textOf(n) === text);
// A card, by the name on its head — less whether the game is open, which
// Editors says beside its own.
const cardNamed = (tree, name) => withClass(tree, 'overview-card')
  .find((n) => textOf(all(n).find((k) => k.tag === 'h3')).replace(/ \((open|closed)\)$/, '') === name);
const facts = (tree) => textOf(withClass(tree, 'overview-facts')[0]);

// A type's name is read from the templates' index, once: the first page does
// not say it, and asks. Done here so every page below does — the short
// page's count most of all.
test('the type is on the page by its own name: its template\'s, or a blank page', async () => {
  assert.doesNotMatch(facts(game({ type: 'rollball' })), /Roll a ball/, 'not before its name is known');
  await new Promise((done) => { setTimeout(done, 20); });

  // The template's own title, less its article. A game no template made is
  // a blank page's, and a type the index has lost is its key.
  for (const [type, title] of [
    ['rollball', 'Roll a ball'], ['racing', 'Racing game'], ['arcade', 'Arcade game'],
    [null, 'Blank page'], ['long-gone', 'Long-gone'],
  ]) {
    assert.equal(facts(game({ type })), `${title} · Changed today`);
  }
  // Still in Game Design: it has not said what it is yet.
  assert.equal(facts(game({ type: 'design' })), 'Changed today');
  // One played together says so.
  game();
  S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' });
  assert.equal(facts(renderModeBody()), 'Blank page · Played together · Changed today');
  // …and when it was started, before when it last changed.
  const week = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  assert.equal(facts(game({ created_at: week })), 'Blank page · Started 3 days ago · Changed today');
});

// The game's own words, from its SPEC.md as the server read it: the first
// thing on the page when there are some, and nothing made up when not.
test('what the game says it is heads the page, in its own words', () => {
  assert.equal(withClass(game(), 'overview-sentence').length, 0);
  const tree = game({ about: 'A tank drives round a maze. It shoots.' });
  const about = withClass(tree, 'overview-about')[0];
  assert.equal(textOf(about.children[0]), 'A tank drives round a maze. It shoots.');
  assert.ok(hasClass(about.children[0], 'overview-sentence'));
});

// What a person reads on the page that is the studio's and not theirs: every
// word outside a row — a name, a score, what a version changed — and outside
// what the game and its step say for themselves.
const THEIRS = ['overview-row', 'overview-sentence', 'overview-principle', 'arc-checks'];
const words = (tree) => {
  const own = (n) => (THEIRS.some((c) => hasClass(n, c)) ? '' : n.children.length
    ? n.children.map(own).join(' ') : n.textContent ?? '');
  return own(tree).split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));
};

test('the big choices are on the page, each a button that asks in its dialog', () => {
  const tree = game();
  assert.equal(textOf(all(cardNamed(tree, 'Editors')).find((n) => n.tag === 'h3')), 'Editors (open)');
  for (const word of ['Copy the link', 'Publish', 'Add somebody', 'Rename', 'Fork', 'Archive', 'Add multiplayer']) {
    assert.ok(buttons(tree).includes(word), `${word} is a button here`);
  }
  press(button(tree, 'Publish'));
  assert.deepEqual(S.dialog, { kind: 'publish' }, 'the dialog that says what publishing means');
  assert.deepEqual(conventionBreaks(tree), [], 'what lights up opens, and nothing scrolls nameless');
  // The rarer ones are the foot's, Archive alone at its far end.
  const foot = withClass(tree, 'overview-foot')[0];
  assert.deepEqual(foot.children.map((n) => textOf(n) || 'spacer'), ['Rename', 'Fork', 'spacer', 'Archive']);
  assert.ok(hasClass(button(foot, 'Archive'), 'danger'));

  const out = game({ published: true });
  assert.deepEqual(withClass(out, 'pill').map(textOf), ['Published']);
  assert.ok(buttons(out).includes('Unpublish'));
  assert.ok(!buttons(out).includes('Archive'), 'a published game is not archived');
});

// ⚠️ The page is short on purpose: everything a press away, and no more on
// it than that takes. A card that grows a sentence fails here before it
// ships. The operator let this page past the studio's 50 (2026-12-28: *don't
// sweat the 50 word limit for this, it looks fine*), so the bound is the
// cards as they were drawn, at their busiest, counted (CLAUDE.md, Budgets) —
// the studio's own words: what the game says it is and what its step asks
// for are theirs.
const SHORT = 65;
test('⚠️ the Overview stays short until a step is opened', () => {
  showArc(false);
  S.files = [];
  const plain = words(game());
  assert.ok(plain.length <= SHORT, `${plain.length} words: ${plain.join(' ')}`);
  // With everything going on at once — and the type with the longest name.
  for (const type of [null, 'visual-novel']) {
    game({ type, playtimes: [] });
    S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' });
    S.scores = [{ name: 'Fox', score: 1240 }];
    S.history = [{ sha: 'a', subject: 'The tank turns', author: 'Dann', at: new Date().toISOString() }];
    S.historyTotal = 1;
    const busy = words(renderModeBody());
    assert.match(busy.join(' '), /^(Blank page|Story with choices) Played together/, 'the type is counted');
    assert.ok(busy.length <= SHORT, `${busy.length} words: ${busy.join(' ')}`);
  }
});

test('a choice somebody may not make is left out, never greyed', () => {
  const theirs = game({ mine: false, originator: false, can_edit: true });
  for (const word of ['Publish', 'Add somebody', 'Archive']) assert.ok(!buttons(theirs).includes(word), word);
  assert.ok(buttons(theirs).includes('Rename'), 'an open game is anybody\'s to rename');
  const locked = game({ mine: false, originator: false, can_edit: false, open_edit: false });
  assert.match(textOf(cardNamed(locked, 'Editors')), /^Editors \(closed\)/);
  for (const word of ['Publish', 'Add somebody', 'Rename', 'Archive', 'Add multiplayer', 'Add levels', 'This one’s done ✓']) {
    assert.ok(!buttons(locked).includes(word), word);
  }
  assert.ok(buttons(locked).includes('Fork'), 'a copy is anybody\'s to take');
  assert.ok(buttons(locked).includes('Copy the link'), 'and the link anybody\'s to send');
  for (const node of all(locked)) assert.equal(node.disabled, undefined);

  const away = game({ archived: true });
  assert.match(textOf(away), /Archived/);
  assert.ok(buttons(away).includes('Unarchive'));
  assert.ok(!buttons(away).includes('Publish'));

  // Still in Game Design: no game yet, so no link to one.
  assert.ok(!buttons(game({ type: 'design' })).includes('Copy the link'));
});

test('the arc is one card until its button is pressed; then every step: the earned ticked, the next opened, the rest named', () => {
  const arc = arcFor(null);
  showArc(false);
  const shut = cardNamed(game({ stage: 1 }), 'Next step');
  assert.equal(withClass(shut, 'arc-step').length, 0, 'closed, so the page is short');
  assert.equal(textOf(withClass(shut, 'num')[0]), `1 of ${arc.length}`, 'how many it holds');
  assert.equal(withClass(shut, 'segments')[0].children.filter((n) => hasClass(n, 'on')).length, 1, 'a segment a step');
  assert.equal(textOf(withClass(shut, 'overview-strong')[0]), arc[1].name, 'the one it is on');
  const opener = button(shut, 'Every step');
  assert.equal(opener.attrs['aria-expanded'], 'false');
  press(opener);
  const tree = cardNamed(renderModeBody(), 'Next step');
  const again = button(tree, 'Hide the steps');
  assert.equal(again.attrs['aria-expanded'], 'true', 'the same button shuts it again');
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
  const done = cardNamed(game({ stage: arc.length }), 'Next step');
  assert.equal(textOf(withClass(done, 'overview-strong')[0]), 'Every step done');
  showArc();
  S.slug = 'other';
  assert.equal(withClass(renderModeBody(), 'arc-step').length, 0, 'open for the game it was opened in, and no other');
  showArc(false);
});

test('scores and versions: the last few, and the way to all of them', async () => {
  // Neither card until there is something to put on it — but a board with
  // nobody on it yet still says it is there.
  const bare = game();
  assert.equal(cardNamed(bare, 'Versions'), undefined);
  assert.match(textOf(cardNamed(bare, 'Scores')), /None yet/);
  assert.equal(cardNamed(game({ scores_on: false }), 'Scores'), undefined, 'a board that is off has no card');

  game();
  S.scores = [1240, 980, 610, 12].map((score, i) => ({ name: `Fox ${i}`, real: `Kid ${i}`, score }));
  const day = (ago) => new Date(Date.now() - ago * 24 * 3600 * 1000).toISOString();
  S.history = ['The tank turns', 'A shell', 'A score', 'A title']
    .map((subject, i) => ({
      sha: `a${i}`, subject, author: 'Dann', at: day(i),
    }));
  S.historyTotal = 15;
  const tree = renderModeBody();
  const scores = cardNamed(tree, 'Scores');
  assert.deepEqual(withClass(scores, 'overview-row').map(textOf), ['Fox 01,240', 'Fox 1980', 'Fox 2610'], 'the top three, by alias');
  assert.equal(textOf(withClass(scores, 'overview-card-head')[0]), 'Scores4 players', 'how many people are on it');
  // ⚠️ Gold is a number and nothing else: here, a score and a count.
  assert.ok(goldIn(tree).length >= 5);
  assert.deepEqual(goldIn(tree).filter((n) => !/\d/.test(textOf(n))), []);
  const versions = cardNamed(tree, 'Versions');
  assert.equal(textOf(withClass(versions, 'overview-card-head')[0]), 'Versions15', 'every one there is, not the three shown');
  assert.deepEqual(withClass(versions, 'overview-row').map(textOf), ['The tank turnstoday', 'A shellyesterday', 'A score2 days ago']);
  assert.match(withClass(versions, 'overview-row')[0].attrs.title, /Dann/, 'who changed it is under the pointer');
  assert.deepEqual(conventionBreaks(tree), []);
  // One player twice on the board is one player; one file's versions are
  // not the game's.
  S.scores = [{ name: 'Fox', score: 9 }, { name: 'Fox', score: 4 }];
  S.historyPath = 'index.html';
  const narrow = renderModeBody();
  assert.equal(textOf(withClass(cardNamed(narrow, 'Scores'), 'overview-card-head')[0]), 'Scores1 player');
  assert.equal(cardNamed(narrow, 'Versions'), undefined);
  S.historyPath = null;
  S.scores = [1240, 980, 610, 12].map((score, i) => ({ name: `Fox ${i}`, real: `Kid ${i}`, score }));

  // ⚠️ Each way on is a link, and returns its promise (spec/ §17).
  for (const [card, text, mode] of [[scores, 'See everybody', 'scores'], [versions, 'Go back to one', 'versions']]) {
    game();
    const link = button(card, text);
    assert.ok(hasClass(link, 'link'), 'looking at something is a link');
    const going = press(link);
    assert.equal(typeof going?.then, 'function');
    await going;
    assert.equal(S.mode, mode);
  }
});

test('editors: who may change it and who started it; what is inside: a page of Edit a line', async () => {
  const tree = game({ type: 'rollball' });
  const editors = cardNamed(tree, 'Editors');
  assert.deepEqual(withClass(editors, 'overview-row').map(textOf), ['Dannstarted it', 'Robincan change it']);
  press(button(editors, 'Add somebody'));
  assert.equal(S.dialog.kind, 'authors', 'the dialog the open switch is in');

  const inside = cardNamed(game({ type: 'rollball' }), 'What’s inside');
  const lines = withClass(inside, 'overview-counts')[0].children;
  assert.deepEqual(lines.map(textOf), ['Level', '2 pictures', '1 sound', 'Controls', '0 to earn', '4 files']);
  for (const line of lines) assert.ok(hasClass(line, 'link') && pressable(line));
  const going = press(lines[1]);
  assert.equal(typeof going?.then, 'function', '⚠️ it opens a place');
  await going;
  assert.equal(S.mode, 'pics');
  game();
  await press(button(cardNamed(renderModeBody(), 'What’s inside'), 'Go to Edit'));
  assert.equal(S.mode, 'edit');
});

test('playtime: the way to make it a game for more than one, then its playtimes and who is in', () => {
  // Not a multiplayer game yet: the card is the way to make it one, for
  // whoever could — and is not there at all for anybody else.
  const plain = game();
  const add = button(cardNamed(plain, 'Playtimes'), 'Add multiplayer');
  assert.match(add.attrs.title, /Up to 16 players/);
  assert.match(textOf(cardNamed(plain, 'Playtimes')), /Not played together yet/);
  const theirs = game({ can_edit: false, mine: false, originator: false, open_edit: false });
  assert.equal(cardNamed(theirs, 'Playtimes'), undefined, 'nothing to offer somebody who cannot add it');
  assert.equal(cardNamed(game({ archived: true }), 'Playtimes'), undefined);

  // Holding the library: a playtime can be set, by anybody — by name while
  // there is none, and from the + in the card's corner once there is.
  const soon = new Date(Date.now() + 3600 * 1000).toISOString();
  const held = () => { S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' }); return renderModeBody(); };
  const setter = (tree) => all(tree).filter((n) => n.tag === 'button'
    && (textOf(n) === 'Set a playtime' || n.attrs['aria-label'] === 'Set a playtime'));
  game({ playtimes: [] });
  const empty = held();
  assert.match(textOf(cardNamed(empty, 'Playtimes')), /Nobody has picked a time/);
  assert.ok(!buttons(empty).includes('Add multiplayer'));
  assert.equal(setter(empty).length, 1);
  press(setter(empty)[0]);
  assert.deepEqual(S.dialog, { kind: 'playtime' });
  S.dialog = null;

  const DANN = { id: 1, name: 'Dann' };
  const ROBIN = { id: 2, name: 'Robin' };
  const robins = {
    id: 3, at: soon, made_by: 2, maker: 'Robin', room: 'play-3', going: [ROBIN, { id: 3, name: 'Mika' }],
  };
  const not = { can_edit: false, mine: false, originator: false, open_edit: false };
  game({ ...not, playtimes: [robins] });
  let tree = held();
  assert.equal(setter(tree).length, 1, 'asking people to a game is anybody\'s');
  assert.ok(hasClass(all(tree).find((n) => n.children.includes(setter(tree)[0])), 'overview-card-head'), 'in the corner');
  let rows = withClass(tree, 'overview-playtime');

  // An hour off, and not in: who is, and the one button that says you are.
  assert.match(textOf(rows[0]), /Robin set it up/);
  assert.match(textOf(rows[0]), /Robin and Mika are in/);
  assert.deepEqual(buttons(rows[0]), ['I’m in']);
  assert.ok(hasClass(button(rows[0], 'I’m in'), 'filled'));
  assert.equal(all(rows[0]).filter((n) => n.tag === 'a').length, 0, 'its room is not open yet');
  assert.equal(withClass(rows[0], 'more').length, 0, 'somebody else\'s, in a game that is not yours to change');

  // More than one coming: the soonest as drawn, whatever order they came
  // in, and each after it a line with its own button.
  game({
    ...not,
    playtimes: [
      robins,
      {
        id: 4, at: new Date(Date.now() - 60 * 1000).toISOString(), made_by: 1, maker: 'Dann', room: 'play-4', going: [DANN, ROBIN],
      },
      // Still in a tab left open since this morning: over long ago.
      {
        id: 2, at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(), made_by: 1, maker: 'Dann', room: 'play-2', going: [],
      },
    ],
  });
  tree = held();
  rows = withClass(tree, 'overview-playtime');
  assert.equal(rows.length, 1);

  // On now, and in: the way into the game — where a playtime is played, so
  // that any way in is the playtime — and the way out of going.
  assert.match(textOf(rows[0]), /On now/);
  assert.match(textOf(rows[0]), /You set it up/);
  assert.match(textOf(rows[0]), /Robin and you/);
  const [join] = all(rows[0]).filter((n) => n.tag === 'a');
  assert.equal(textOf(join), 'Join them');
  assert.equal(join.attrs.href, 'http://games.test/tank/', 'the game’s plain address');
  assert.ok(hasClass(rows[0], 'on'));
  assert.ok(buttons(rows[0]).includes('Can’t make it'));
  assert.deepEqual(withClass(rows[0], 'pill').map(textOf), ['You’re in'], 'said as a state, not a button');
  assert.equal(withClass(rows[0], 'more').length, 1, 'your own to call off');

  const card = all(tree).find((n) => hasClass(n, 'overview-card') && n.children.includes(rows[0]));
  const lines = withClass(card, 'overview-row');
  assert.equal(lines.length, 1, 'one that began over an hour ago is not on now, nor coming');
  assert.match(textOf(lines[0]), /Today · 2 in/);
  assert.deepEqual(buttons(lines[0]), ['I’m in']);
  assert.deepEqual(conventionBreaks(tree), []);
});

test('I’m in is said to the studio, and the card is drawn from its answer', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const asked = [];
  const soon = new Date(Date.now() + 3600 * 1000).toISOString();
  const playtime = (going) => ({
    id: 3, at: soon, made_by: 2, maker: 'Robin', room: 'play-3', going,
  });
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('/playtimes/')) return real(url, init);
    asked.push(`${init.method} ${url}`);
    const going = init.method === 'PUT' ? [{ id: 2, name: 'Robin' }, { id: 1, name: 'Dann' }] : [{ id: 2, name: 'Robin' }];
    return new Response(JSON.stringify({ playtimes: [playtime(going)] }), { headers: { 'content-type': 'application/json' } });
  };
  game({ playtimes: [playtime([{ id: 2, name: 'Robin' }])] });
  S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' });
  const row = () => withClass(renderModeBody(), 'overview-playtime')[0];
  assert.match(textOf(row()), /Robin is in/);
  await press(button(row(), 'I’m in'));
  assert.deepEqual(asked, ['PUT /api/projects/tank/playtimes/3/going']);
  assert.match(textOf(row()), /Robin and you/);
  await press(button(row(), 'Can’t make it'));
  assert.equal(asked[1], 'DELETE /api/projects/tank/playtimes/3/going');
  assert.match(textOf(row()), /Robin is in/);
});

// The level editor comes with the grid library (game-types.js): offered as
// a dashed card of Edit — the card that is not there yet — to a game with
// no editor of its own, by whoever may change it.
test('levels: the way to make it a game on squares is a card of Edit, once, and never over another editor', () => {
  const offer = (extra) => {
    game(extra);
    S.files = [];
    return withClass(renderEdit(), 'dashed');
  };
  const [add] = offer();
  assert.equal(textOf(withClass(add, 'lately-name')[0]), 'Add levels');
  assert.match(add.attrs.title, /level editor/);
  assert.ok(pressable(add));
  assert.equal(offer({ type: 'arcade' }).length, 1, 'a type with no editor is offered it too');
  assert.ok(!buttons(game()).includes('Add levels'), 'and it is not on the Overview any more');

  for (const type of ['rollball', 'racing', 'quiz', 'design']) assert.equal(offer({ type }).length, 0, `${type} has its own`);
  assert.equal(offer({ can_edit: false, mine: false, originator: false, open_edit: false }).length, 0, 'nothing to offer somebody who cannot add it');
  assert.equal(offer({ archived: true }).length, 0);

  // Holding the library: the editor is there, so the offer is gone.
  game();
  S.files = [{ path: 'studio/grid.js', mime: 'text/javascript' }];
  assert.equal(withClass(renderEdit(), 'dashed').length, 0);
  S.files = [];
});

// Enter and then a click, or two taps on a slow phone: two playtimes, and two
// of every reminder. And the list is taken from the answer — a stream that
// has dropped says nothing, and *None yet* gets the playtime set again.
test('⚠️ Set it pressed twice is one playtime, shown from the answer itself', async (t) => {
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
  const made = [{
    id: 9, at: posts[0][1].at, made_by: 1, maker: 'Dann', room: 'play-9', going: [{ id: 1, name: 'Dann' }],
  }];
  answer(new Response(JSON.stringify({ playtimes: made }), { status: 201, headers: { 'content-type': 'application/json' } }));
  await first;
  assert.deepEqual(S.project.playtimes, made);
  assert.equal(S.dialog, null);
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
