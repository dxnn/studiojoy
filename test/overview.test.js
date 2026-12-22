// The Overview (public/overview.js, spec/ §6): a game's first pill, one page
// with its big choices on it — the same list the ··· is made from, so what
// somebody may not press is left out of both — every step of its arc, the
// plan it is in the middle of, each chat with the last thing said in it, and
// its pictures as thumbnails. And at the top of Building, the arc as one line
// that opens it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, textOf, pressable, press, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// A thumbnail asks for its picture; nothing here needs it answered.
globalThis.fetch = async () => ({
  ok: false, status: 404, headers: new Headers(), json: async () => ({}), text: async () => '', blob: async () => new Blob(),
});

const { S, renderModeBody } = await import('../public/main.js');
const { renderArcCard } = await import('../public/arc-card.js');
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

test('the big choices are on the page, each a button that asks in its dialog', () => {
  const tree = game();
  const text = textOf(tree);
  assert.match(text, /Not published/);
  assert.match(text, /Only somebody with the link can play it/);
  assert.match(text, /Open to the studio/);
  for (const word of ['Publish', 'Editors', 'Rename', 'Fork', 'Archive', 'Add chat']) {
    assert.ok(buttons(tree).includes(word), `${word} is a button here`);
  }
  press(all(tree).find((n) => n.tag === 'button' && n.textContent === 'Publish'));
  assert.deepEqual(S.dialog, { kind: 'publish' }, 'the same dialog the ··· opens');
  assert.deepEqual(conventionBreaks(tree), [], 'what lights up opens, and nothing scrolls nameless');

  const out = game({ published: true });
  assert.match(textOf(out), /On the games page, for everybody/);
  assert.ok(buttons(out).includes('Unpublish'));
  assert.ok(!buttons(out).includes('Archive'), 'a published game is not archived');
  assert.ok(hasClass(withClass(out, 'overview-card')[0], 'on'));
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
  assert.ok(!buttons(away).includes('Publish'));
});

test('every step of the arc: the earned ticked, the next opened, the rest named', () => {
  const tree = game({ stage: 1 });
  const arc = arcFor(null);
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
  assert.match(textOf(tree), new RegExp(`1 of ${arc.length} steps`));
  // The last stamp earned is the one that can be taken back.
  assert.equal(withClass(steps[0], 'more').length, 1);
  assert.equal(withClass(steps[1], 'more').length, 0);
});

test('the plan the builder is in the middle of, and the way to it', () => {
  assert.equal(all(game()).filter((n) => /The plan/.test(n.textContent)).length, 0, 'none, so no row');
  const tree = game({
    plan: {
      chat_id: 2, message_id: 40, status: 'paused', summary: 'A tank game',
      pieces: [{ title: 'The tank', status: 'done' }, { title: 'The shells', status: 'todo' }, { title: 'The score', status: 'todo' }],
    },
  });
  const row = withClass(tree, 'overview-row').find((n) => /The plan/.test(textOf(n)));
  assert.match(textOf(row), /1 of 3 pieces done — paused/);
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

test('playing together: the way to make it a game for more than one, then its plays', () => {
  // Not a multiplayer game yet: offered to whoever could make it one.
  const plain = game();
  assert.match(textOf(plain), /Up to 16 players/);
  assert.ok(buttons(plain).includes('Add multiplayer'));
  const theirs = game({ can_edit: false, mine: false, originator: false, open_edit: false });
  assert.doesNotMatch(textOf(theirs), /Playing together/i, 'nothing to say to somebody who cannot add it');

  // Holding the library: a time can be named, by anybody.
  const soon = new Date(Date.now() + 3600 * 1000).toISOString();
  const held = () => { S.files.push({ path: 'studio/multiplayer.js', mime: 'text/javascript' }); return renderModeBody(); };
  game({ plays: [] });
  const empty = held();
  assert.match(textOf(empty), /No time set yet/);
  assert.ok(!buttons(empty).includes('Add multiplayer'));
  press(all(empty).find((n) => n.tag === 'button' && n.textContent === 'Schedule a play'));
  assert.deepEqual(S.dialog, { kind: 'schedule-play' });
  S.dialog = null;

  game({
    can_edit: false, mine: false, originator: false, open_edit: false,
    plays: [
      { id: 3, at: soon, made_by: 2, maker: 'Robin', room: 'play-3' },
      { id: 4, at: new Date(Date.now() - 60 * 1000).toISOString(), made_by: 1, maker: 'Dann', room: 'play-4' },
    ],
  });
  const tree = held();
  assert.ok(buttons(tree).includes('Schedule a play'), 'asking people to a game is anybody\'s');
  const rows = withClass(tree, 'overview-play');
  assert.equal(rows.length, 2);
  const [link] = withClass(rows[0], 'overview-row');
  assert.equal(link.tag, 'a');
  assert.equal(link.attrs.href, 'http://games.test/tank/?room=play-3', 'the play\'s own room');
  assert.match(textOf(rows[0]), /Robin set it up/);
  assert.match(textOf(rows[1]), /On now — come and join/);
  assert.equal(withClass(rows[0], 'more').length, 0, 'somebody else\'s, in a game that is not yours to change');
  assert.equal(withClass(rows[1], 'more').length, 1, 'your own to call off');
  assert.deepEqual(conventionBreaks(tree), []);
});

test('its pictures are thumbnails, and the counts are links into the rest', () => {
  const tree = game();
  const thumbs = withClass(tree, 'overview-thumb');
  assert.deepEqual(thumbs.map((n) => n.attrs.title), ['assets/sprites/tank.png', 'assets/sprites/shell.png']);
  const links = withClass(tree, 'link').map((n) => n.textContent);
  assert.deepEqual(links, ['2 pictures', '1 sound', '4 files', 'Every version']);
});

test('at the top of Building the arc is one line, and it opens the Overview', () => {
  game({ stage: 2 });
  S.mode = 'chat';
  const card = renderArcCard(S.project);
  const [head] = withClass(card, 'arc-head');
  assert.ok(pressable(head));
  assert.equal(withClass(card, 'arc-body').length, 0, 'no card to unfold any more');
  assert.equal(withClass(card, 'arc-dot').filter((d) => hasClass(d, 'earned')).length, 2);
  assert.match(withClass(card, 'arc-next')[0].textContent, /^Step 3: /);
  S.chat = HUMANS;
  assert.equal(renderArcCard(S.project), null, 'only in the builder\'s room');
});
