// The Overview (public/overview.js, spec/ §6): a game's first tab — the game
// itself across the top, with its link and the way onto the games page; then
// a card a thing, in the order they matter: a playtime that is coming, the
// Wizard while it has a step left, what a published game has to earn and has
// given, what it is made of, its newest levels and who made them, its
// scores, who may change it. Its rarer choices are at the foot, from the
// list every surface asks, so what somebody may not press is left out — and
// whatever is red is the last of them.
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
// …and, for a game that has them, what the Overview asks for on the way in:
// its achievements' numbers and who made its levels.
const answers = new Map();
const asJson = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url) => {
  if (String(url).endsWith('/game-templates/index.json')) return new Response(TEMPLATES, { headers: { 'content-type': 'application/json' } });
  // A file of the game's, opened from a card: its text, and a tag to save by.
  if (/\/files\/(config\/(words|play)\.js|SPEC\.md)$/.test(String(url))) return new Response('// a file\n', { headers: { etag: '"1"' } });
  return answers.has(String(url)) ? asJson(answers.get(String(url))) : NOT_FOUND;
};

const { S, renderModeBody } = await import('../public/main.js');
const { arcFor } = await import('../public/arc.js');
const { renderEdit } = await import('../public/edit.js');
const { overviewNeeds } = await import('../public/overview.js');
const { searchActions } = await import('../public/search.js');
const tick = () => new Promise((done) => { setTimeout(done, 5); });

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
test('the type is on the page by its own name: its template\'s, and a blank page says none', async () => {
  assert.doesNotMatch(facts(game({ type: 'rollball' })), /Roll a ball/, 'not before its name is known');
  await new Promise((done) => { setTimeout(done, 20); });

  // The template's own title, less its article; a type the index has lost
  // is its key.
  for (const [type, title] of [
    ['rollball', 'Roll a ball'], ['racing', 'Racing game'], ['arcade', 'Arcade game'], ['long-gone', 'Long-gone'],
  ]) {
    assert.equal(facts(game({ type })), `${title} · Changed today`);
  }
  // A game no template made is a blank page's, which is no type worth
  // saying; nor is one still in Game Design, which has not said yet.
  assert.equal(facts(game({ type: null })), 'Changed today');
  assert.equal(facts(game({ type: 'design' })), 'Changed today');
  // One played together says so, in the word the button that made it so has.
  game();
  S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' });
  assert.equal(facts(renderModeBody()), 'Multiplayer · Changed today');
  // …and when it was started, before when it last changed.
  const week = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  assert.equal(facts(game({ created_at: week })), 'Started 3 days ago · Changed today');
});

// The game's own words — the tagline of its config/words.js, as the server
// read it: the first thing on the page when there are some, and nothing made
// up when not. After it, for whoever may change the game, the way to the
// file the words are in.
test('what the game says it is heads the page, in its own words, with the way to change them', async () => {
  assert.equal(withClass(game(), 'overview-sentence').length, 0);
  const tree = game({ about: 'A tank drives round a maze. It shoots.' });
  const about = withClass(tree, 'overview-about')[0];
  assert.equal(textOf(about.children[0]), 'A tank drives round a maze. It shoots.');
  assert.ok(hasClass(about.children[0], 'overview-sentence'));
  assert.equal(withClass(tree, 'overview-pencil').length, 0, 'no words file, no pencil');

  const pencil = () => {
    S.files.push({ path: 'config/words.js', mime: 'text/javascript' });
    return withClass(renderModeBody(), 'overview-pencil');
  };
  game({ about: 'A tank.' });
  const [edit] = pencil();
  assert.equal(edit.attrs['aria-label'], 'Change these words');
  assert.equal(edit.attrs.title.split('\n').length, 3, 'what it does, where it goes, what it costs');
  game({ about: 'A tank.', can_edit: false, mine: false, originator: false, open_edit: false });
  assert.equal(pencil().length, 0, 'somebody else’s game: no pencil');
  game({ about: 'A tank.', archived: true });
  assert.equal(pencil().length, 0);

  // ⚠️ It opens a place — the file, under Files — and closing it comes back.
  game({ about: 'A tank.' });
  const going = press(pencil()[0]);
  assert.equal(typeof going?.then, 'function');
  await going;
  assert.equal(S.mode, 'code');
  assert.equal(S.open?.path, 'config/words.js');
  assert.equal(S.open.back, 'overview');
  S.open = null;
});

// What a person reads on the page that is the studio's and not theirs: every
// word outside a row — a name, a score, a level — and outside what the game
// says for itself.
const THEIRS = ['overview-row', 'overview-sentence'];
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

  // ⚠️ Published: the way off the games page is red, and where the red
  // thing always is — the far end of the foot, in Archive's place, never at
  // the top beside the link. It asks first, in the dialog Publish has.
  const out = game({ published: true });
  assert.deepEqual(withClass(out, 'pill').map(textOf), ['Published']);
  assert.ok(!buttons(out).includes('Archive'), 'a published game is not archived');
  assert.ok(!buttons(withClass(out, 'overview-top')[0]).includes('Unpublish'));
  const last = withClass(out, 'overview-foot')[0];
  assert.deepEqual(last.children.map((n) => textOf(n) || 'spacer'), ['Rename', 'Fork', 'spacer', 'Unpublish']);
  assert.ok(hasClass(button(last, 'Unpublish'), 'danger'));
  press(button(last, 'Unpublish'));
  assert.deepEqual(S.dialog, { kind: 'publish' });
  // Nothing red anywhere but there.
  assert.deepEqual(all(out).filter((n) => hasClass(n, 'danger')).map(textOf), ['Unpublish']);
});

// ⚠️ The page is short on purpose: everything a press away, and no more on
// it than that takes. A card that grows a sentence fails here before it
// ships. The operator let this page past the studio's 50 (2026-12-28: *don't
// sweat the 50 word limit for this, it looks fine*), so the bound is the
// cards as they were drawn, at their busiest, counted (CLAUDE.md, Budgets) —
// the studio's own words: what the game says it is is the game's.
// ⚠️ 65 until 2027-01-01, when the operator asked for two more cards — what
// a published game has to earn and has given, six numbers with a word or two
// each, and its newest levels — and Versions went to Edit: 80 is the page
// with every card it can have on it at once, counted (79, a story with
// choices, published, played together, with levels). A new line still takes
// a word from somewhere else.
const SHORT = 80;
test('⚠️ the Overview stays short, with every card it has on it', async () => {
  S.files = [];
  const plain = words(game());
  assert.ok(plain.length <= SHORT, `${plain.length} words: ${plain.join(' ')}`);
  // With everything going on at once — published, so its numbers are there,
  // with levels somebody made — and the type with the longest name.
  answers.set('/api/projects/tank/achievements', {
    achievements: [{
      id: 'a', players: 2, joy: 50, chips: 50, trophy: 'bronze', holders: [],
    }],
    joy_paid: 100,
  });
  answers.set('/api/projects/tank/levels', {
    levels: [{
      n: 1, name: '', by: 'Dann', by_id: 1, alias: 'Captain', at: new Date().toISOString(),
    }],
  });
  for (const type of [null, 'visual-novel']) {
    game({ type, playtimes: [], published: true });
    S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' }, { path: 'studio/grid.js' }, { path: 'config/level.js' });
    S.scores = [{ name: 'Fox', score: 1240 }];
    overviewNeeds();
    await tick();
    const tree = renderModeBody();
    for (const name of ['Wizard', 'Achievements', 'What’s inside', 'Levels', 'Playtimes', 'Scores', 'Editors']) {
      assert.ok(cardNamed(tree, name), `${name} is on the page being counted`);
    }
    const busy = words(tree);
    assert.match(busy.join(' '), /^(Story with choices )?Multiplayer/, 'the type is counted');
    assert.ok(busy.length <= SHORT, `${busy.length} words: ${busy.join(' ')}`);
  }
  answers.clear();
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

// The cards, by the name on each, in the order the page has them.
const order = (tree) => withClass(tree, 'overview-card')
  .map((n) => textOf(all(n).find((k) => k.tag === 'h3')).replace(/ \((open|closed)\)$/, ''));

test('the cards are in the order they matter: a playtime coming first, the Wizard until it is done, then last', () => {
  const arc = arcFor(null);
  // Nothing picked, a step to do: the Wizard leads.
  assert.deepEqual(order(game({ stage: 1 })), ['Wizard', 'What’s inside', 'Playtimes', 'Scores', 'Editors']);
  // A playtime somebody picked goes ahead of everything.
  game({ stage: 1, playtimes: [{ id: 3, at: new Date(Date.now() + 3600 * 1000).toISOString(), made_by: 2, maker: 'Robin', going: [] }] });
  S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' });
  assert.deepEqual(order(renderModeBody()), ['Playtimes', 'Wizard', 'What’s inside', 'Scores', 'Editors']);
  // Every step done: the Wizard is the last thing on the page.
  assert.deepEqual(order(game({ stage: arc.length })), ['What’s inside', 'Playtimes', 'Scores', 'Editors', 'Wizard']);
  // No Versions card: that is the last card of Edit now.
  game();
  S.history = [{ sha: 'a', subject: 'The tank turns', author: 'Dann', at: new Date().toISOString() }];
  S.historyTotal = 1;
  assert.equal(cardNamed(renderModeBody(), 'Versions'), undefined);
});

test('the Wizard’s card: how many steps it holds, the one it is on, and the way to its page', async () => {
  const arc = arcFor(null);
  const card = cardNamed(game({ stage: 1 }), 'Wizard');
  assert.equal(textOf(withClass(card, 'num')[0]), `1 of ${arc.length}`, 'how many it holds');
  assert.equal(withClass(card, 'segments')[0].children.filter((n) => hasClass(n, 'on')).length, 1, 'a segment a step');
  assert.equal(textOf(withClass(card, 'overview-strong')[0]), arc[1].name, 'the one it is on');
  assert.deepEqual(conventionBreaks(card), []);
  // ⚠️ A step the tree says is done is not the one it is on: a game with a
  // SPEC.md is past "what is this game", whatever its column says.
  game({ stage: 0 });
  S.files.push({ path: 'SPEC.md', mime: 'text/markdown' });
  assert.equal(textOf(withClass(cardNamed(renderModeBody(), 'Wizard'), 'overview-strong')[0]), arc[1].name);

  const done = cardNamed(game({ stage: arc.length }), 'Wizard');
  assert.equal(textOf(withClass(done, 'overview-strong')[0]), 'Every step done');
  assert.ok(button(done, 'See every step'));

  // ⚠️ The way there is a link, and returns its promise (spec/ §17).
  const link = button(cardNamed(game({ stage: 1 }), 'Wizard'), 'Do this step');
  assert.ok(hasClass(link, 'link'));
  const going = press(link);
  assert.equal(typeof going?.then, 'function');
  await going;
  assert.equal(S.mode, 'wizard');
});

test('scores: the top few, each the way to whose they are, and the way to all of them', async () => {
  // A board with nobody on it yet still says it is there.
  const bare = game();
  assert.match(textOf(cardNamed(bare, 'Scores')), /None yet/);
  assert.equal(cardNamed(game({ scores_on: false }), 'Scores'), undefined, 'a board that is off has no card');

  game();
  S.scores = [1240, 980, 610, 12].map((score, i) => ({
    name: `Fox ${i}`, real: `Kid ${i}`, score, by: i === 0 ? 2 : null,
  }));
  const tree = renderModeBody();
  const scores = cardNamed(tree, 'Scores');
  assert.deepEqual(withClass(scores, 'overview-row').map(textOf), ['Fox 01,240', 'Fox 1980', 'Fox 2610'], 'the top three, by alias');
  assert.equal(textOf(withClass(scores, 'overview-card-head')[0]), 'Scores4 players', 'how many people are on it');
  // Whose it is leads to their page; a score with nobody behind it leads nowhere.
  assert.deepEqual(all(scores).filter((n) => n.tag === 'a').map((n) => [n.attrs.href, textOf(n)]), [['/people/2', 'Fox 0']]);
  // ⚠️ Gold is a number and nothing else: here, a score and a count.
  assert.ok(goldIn(tree).length >= 4);
  assert.deepEqual(goldIn(tree).filter((n) => !/\d/.test(textOf(n))), []);
  assert.deepEqual(conventionBreaks(tree), []);
  // One player twice on the board is one player.
  S.scores = [{ name: 'Fox', score: 9 }, { name: 'Fox', score: 4 }];
  assert.equal(textOf(withClass(cardNamed(renderModeBody(), 'Scores'), 'overview-card-head')[0]), 'Scores1 player');

  // ⚠️ The way on is a link, and returns its promise (spec/ §17).
  game();
  const link = button(scores, 'See everybody');
  assert.ok(hasClass(link, 'link'), 'looking at something is a link');
  const going = press(link);
  assert.equal(typeof going?.then, 'function');
  await going;
  assert.equal(S.mode, 'scores');
});

// What a published game has to earn and has given — asked for on the way in,
// never waited for, and never by a render.
test('a published game says what there is to earn in it and what it has given, zeros and all', async () => {
  const boat = (extra) => { game({ slug: 'boat', ...extra }); S.slug = 'boat'; };
  answers.set('/api/projects/boat/achievements', {
    achievements: [
      {
        id: 'a', players: 3, joy: 50, chips: 120, trophy: 'silver', holders: [],
      },
      {
        id: 'b', players: 1, joy: 20, chips: 20, trophy: null, holders: [],
      },
    ],
    joy_paid: 170,
  });
  // Unpublished: no joy is paid yet, so no card, and nothing is asked.
  boat();
  overviewNeeds();
  await tick();
  assert.equal(cardNamed(renderModeBody(), 'Achievements'), undefined);

  boat({ published: true });
  S.scores = [{ name: 'Fox', score: 1240 }, { name: 'Owl', score: 3 }];
  assert.equal(cardNamed(renderModeBody(), 'Achievements'), undefined, 'not before its numbers are read');
  overviewNeeds();
  await tick();
  const card = cardNamed(renderModeBody(), 'Achievements');
  assert.equal(textOf(withClass(card, 'overview-card-head')[0]), 'Achievements2');
  assert.deepEqual(withClass(card, 'overview-number').map(textOf),
    ['Joy to earn70', 'Trophies1', 'Joy given170', 'Trophies won3', 'High score1,240']);
  assert.deepEqual(goldIn(card).filter((n) => !/\d/.test(textOf(n))), [], 'gold is the numbers');

  // None of anything is said as none; a board that is off has no high score.
  answers.set('/api/projects/bare/achievements', { achievements: [], joy_paid: 0 });
  game({ published: true, slug: 'bare', scores_on: false });
  S.slug = 'bare';
  overviewNeeds();
  await tick();
  const none = cardNamed(renderModeBody(), 'Achievements');
  assert.deepEqual(withClass(none, 'overview-number').map(textOf), ['Joy to earn0', 'Trophies0', 'Joy given0', 'Trophies won0']);
  answers.clear();
});

test('levels: the newest, what each is called and who made it, the way to their page and to the levels', async () => {
  const day = (ago) => new Date(Date.now() - ago * 24 * 3600 * 1000).toISOString();
  answers.set('/api/projects/tank/levels', {
    levels: [
      {
        n: 1, name: 'The yard', by: 'Dann', by_id: 1, alias: 'Captain', at: day(9),
      },
      {
        n: 2, name: '', by: 'Robin', by_id: 2, alias: 'Sparrow', at: day(0),
      },
      {
        n: 3, name: 'Ice', by: 'Builder', by_id: null, alias: null, at: day(2),
      },
      {
        n: 4, name: '', by: 'Dann', by_id: 1, alias: 'Captain', at: day(5),
      },
    ],
  });
  const held = () => { S.files.push({ path: 'studio/grid.js' }, { path: 'config/level.js' }); return renderModeBody(); };
  game();
  overviewNeeds();
  await tick();
  assert.equal(cardNamed(renderModeBody(), 'Levels'), undefined, 'a game with no levels has no card, and asks nothing');

  game();
  held();
  overviewNeeds();
  await tick();
  const card = cardNamed(held(), 'Levels');
  assert.equal(textOf(withClass(card, 'overview-card-head')[0]), 'Levels4', 'how many there are');
  assert.deepEqual(withClass(card, 'overview-row').map(textOf),
    ['Level 2Sparrowtoday', 'IceBuilder2 days ago', 'Level 4Captain5 days ago'], 'the three made last, newest first');
  // A person is the way to their page — yourself, to your wardrobe — and a
  // helper is a name.
  assert.deepEqual(all(card).filter((n) => n.tag === 'a').map((n) => n.attrs.href), ['/people/2', '/wardrobe']);
  const going = press(button(card, 'Make one'));
  assert.equal(typeof going?.then, 'function', '⚠️ it opens a place');
  await going;
  assert.equal(S.mode, 'level');
  answers.clear();
});

test('editors: who may change it and who started it; what is inside: a page of Edit a line', async () => {
  const tree = game({ type: 'rollball' });
  const editors = cardNamed(tree, 'Editors');
  assert.deepEqual(withClass(editors, 'overview-row').map(textOf), ['Dannstarted it', 'Robincan change it']);
  press(button(editors, 'Add somebody'));
  assert.equal(S.dialog.kind, 'authors', 'the dialog the open switch is in');

  // Their name, and their head once they wear one, is the way to their page.
  assert.deepEqual(all(editors).filter((n) => n.tag === 'a').map((n) => [n.attrs.href, textOf(n)]),
    [['/wardrobe', 'Dann'], ['/people/2', 'Robin']]);

  const inside = cardNamed(game({ type: 'rollball' }), 'What’s inside');
  const lines = withClass(inside, 'overview-counts')[0].children;
  assert.deepEqual(lines.map(textOf), ['Level', '2 pictures', '1 sound', 'Controls', '0 to earn', '4 files', 'Versions']);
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

// The level editor comes with the grid library (game-types.js). ⚠️ The way to
// add it is one of the things to do in the search, and on no page: it was a
// dashed card of Edit on every game with no editor of its own, which made no
// sense on a game of asteroids (Dann, 2027-01-01).
test('levels: the way to make it a game on squares is in the search, once, and never over another editor', () => {
  const offered = (extra) => {
    game(extra);
    S.files = [];
    return searchActions().some((a) => a.title === 'Add levels');
  };
  assert.ok(offered());
  assert.ok(offered({ type: 'arcade' }), 'a type with no editor is offered it too');
  assert.equal(withClass(renderEdit(), 'dashed').length, 0, 'and it is no card of Edit any more');
  assert.ok(!buttons(renderEdit()).some((b) => /Add levels/.test(b)));
  assert.ok(!buttons(game()).includes('Add levels'), 'nor on the Overview');

  for (const type of ['rollball', 'racing', 'quiz', 'design']) assert.ok(!offered({ type }), `${type} has its own`);
  assert.ok(!offered({ can_edit: false, mine: false, originator: false, open_edit: false }), 'nothing to offer somebody who cannot add it');
  assert.ok(!offered({ archived: true }));

  // Holding the library: the editor is there, so the offer is gone.
  game();
  S.files = [{ path: 'studio/grid.js', mime: 'text/javascript' }];
  assert.ok(!searchActions().some((a) => a.title === 'Add levels'));
  S.files = [];
});

// Edit's cards (public/edit.js): after its pages, three of the game's files
// by name — the numbers it plays by beside Controls — and last its versions,
// there from the start.
test('Edit: a card for play.js, SPEC.md and words.js when the game has them, and Versions last, at once', async () => {
  const names = (tree) => withClass(tree, 'edit-card').map((c) => textOf(withClass(c, 'lately-name')[0]));
  game();
  assert.deepEqual(names(renderEdit()), ['Pictures', 'Sounds', 'Controls', 'Achievements', 'Files', 'Versions'],
    'a game with none of the three has no card for one');
  S.files.push({ path: 'config/play.js' }, { path: 'SPEC.md' }, { path: 'config/words.js' });
  const tree = renderEdit();
  assert.deepEqual(names(tree),
    ['Pictures', 'Sounds', 'Controls', 'play.js', 'Achievements', 'Files', 'SPEC.md', 'words.js', 'Versions']);
  assert.deepEqual(conventionBreaks(tree), []);

  // Versions: there before the log is, saying where it goes; then the newest
  // few and how many, in gold.
  const versions = () => withClass(renderEdit(), 'edit-card').at(-1);
  assert.equal(textOf(withClass(versions(), 'lately-sub')[0]), 'See all versions');
  assert.equal(goldIn(versions()).length, 0);
  S.history = ['The tank turns', 'A shell', 'A score', 'A title'].map((subject, i) => ({
    sha: `a${i}`, subject, author: 'Dann', at: new Date().toISOString(),
  }));
  S.historyTotal = 15;
  assert.deepEqual(withClass(versions(), 'names')[0].children.map(textOf), ['The tank turns', 'A shell', 'A score']);
  assert.deepEqual(goldIn(versions()).map(textOf), ['15'], 'every one there is, not the three shown');
  // ⚠️ One file's versions are not the game's.
  S.historyPath = 'index.html';
  assert.equal(withClass(versions(), 'names').length, 0);
  S.historyPath = null;

  // ⚠️ A file's card opens the file, under Files, and closing it comes back.
  const card = withClass(renderEdit(), 'edit-card').find((c) => c.attrs['data-file'] === 'config/play.js');
  assert.equal(card.attrs.title.split('\n').length, 3);
  const going = press(card);
  assert.equal(typeof going?.then, 'function');
  await going;
  assert.equal(S.open?.path, 'config/play.js');
  assert.equal(S.open.back, 'edit');
  S.open = null;
  S.history = [];
  S.historyTotal = 0;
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

