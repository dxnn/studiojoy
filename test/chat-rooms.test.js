// Chat, in a game (public/chat.js, renderRooms; spec/ §6): a card a room,
// and inside a room the bar that goes back to them. They were a row of pills
// over the thread until 2026-12-28.
//
// One rule about marks, and it is most of the file. A card wears a mark when
// there is something in that room you have not read — a plain dot for
// "something happened", `@n` for "somebody called you n times" — and never
// otherwise. Humans only used to carry a second dot that was always on,
// meaning "no helper is listening in here"; always-on, it said nothing and
// read as unread. That room says so in words now.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, textOf, pressable, press, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// A room asked for is answered with it, the way the studio does.
globalThis.fetch = async (url) => {
  const id = Number(/[?&]chat=(\d+)/.exec(String(url))?.[1]);
  const body = id ? {
    chat: S.chats.find((c) => c.id === id), chats: S.chats, messages: [], agents: [],
  } : {};
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
};

const { S, openMode, inRoom } = await import('../public/main.js');
const { renderRooms, renderChatTabs, gameChoices } = await import('../public/chat.js');
const { openChat } = await import('../public/chats.js');

const said = (who, text) => ({ preview: text, preview_from: { kind: null, user_id: who, user_name: 'Robin', agent_id: null } });

// A game with three rooms: the two it is born with, and a builder room
// somebody added. `chats` is what the server sends.
const rooms = () => [
  {
    id: 1, name: 'Humans only', bots: false, unread: false, mentions: 0, ...said(2, 'try it on your phone'),
    recent: [
      { id: 11, body: 'who is around on Saturday?', kind: null, user_id: 2, user_name: 'Robin', agent_id: null },
      { id: 12, body: 'me! after lunch', kind: null, user_id: 1, user_name: 'Dann', agent_id: null },
      { id: 13, body: 'try it on your phone', kind: null, user_id: 2, user_name: 'Robin', agent_id: null },
    ],
  },
  {
    id: 3, name: 'Building', bots: true, builder: true, unread: false, mentions: 0,
  },
  {
    id: 2, name: 'Sound effects', bots: true, builder: true, unread: false, mentions: 0,
  },
];

function game(chats = rooms(), { at = 3, room = false, extra = {} } = {}) {
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  S.project = {
    kind: 'game', slug: 'tank', name: 'Tank', can_edit: true, archived: false, agents: [], messages: [],
    mine: true, originator: true, plan: null, ...extra,
  };
  S.projects = [];
  S.slug = 'tank';
  S.mode = 'chat';
  S.room = room;
  S.chats = chats;
  S.chat = chats.find((c) => c.id === at);
  S.open = null;
  S.dialog = null;
  S.menu = null;
  return renderRooms(S.project);
}

const cardFor = (tree, name) => [...withClass(tree, 'room-card'), ...withClass(tree, 'room-small')]
  .find((card) => textOf(withClass(card, 'lately-name')[0]) === name);
const names = (cards) => cards.map((c) => textOf(withClass(c, 'lately-name')[0]));

test('two cards, the Builder’s and the humans’: who answers there, and the last few things said', () => {
  const tree = game();
  assert.deepEqual(names(withClass(tree, 'room-card')), ['Building', 'Humans only'], 'the Builder’s first');
  assert.equal(textOf(withClass(cardFor(tree, 'Humans only'), 'lately-sub')[0]), 'Just the people');
  assert.equal(textOf(withClass(cardFor(tree, 'Building'), 'lately-sub')[0]), 'Say it, and it gets built');
  // The last few, oldest first: whose, then the words. You are You.
  assert.deepEqual(
    withClass(cardFor(tree, 'Humans only'), 'room-said').map((n) => [textOf(withClass(n, 'room-from')[0]), textOf(withClass(n, 'room-text')[0])]),
    [['Robin', 'who is around on Saturday?'], ['You', 'me! after lunch'], ['Robin', 'try it on your phone']],
  );
  assert.equal(textOf(withClass(cardFor(tree, 'Building'), 'room-last')[0]), 'Nothing said yet');
  assert.deepEqual(conventionBreaks(tree), []);
  // The head is the button: pressed anywhere, it is the room.
  for (const card of withClass(tree, 'room-card')) assert.ok(pressable(withClass(card, 'room-open')[0]));
});

// A helper is pink and goes by its own name; the studio's notices are the
// studio's.
test('a helper’s line says its name, and is the one that is pink', () => {
  const chats = rooms();
  S.agents = [{ id: 9, name: 'Builder' }];
  chats[1].recent = [
    { id: 1, body: 'make it faster', kind: null, user_id: 1, user_name: 'Dann', agent_id: null },
    { id: 2, body: 'Faster now.', kind: null, user_id: null, user_name: null, agent_id: 9 },
    { id: 3, body: 'Dann published it.', kind: 'system', user_id: null, user_name: null, agent_id: null },
  ];
  const lines = withClass(cardFor(game(chats), 'Building'), 'room-from');
  assert.deepEqual(lines.map(textOf), ['You', 'Builder', 'Studio']);
  assert.deepEqual(lines.map((n) => hasClass(n, 'helper')), [false, true, false]);
});

// ⚠️ Nothing makes a third room any more (2026-12-28); a game that has more
// keeps their threads, as smaller cards under the two.
test('a room somebody added before is a smaller card under the two, and nothing adds another', () => {
  const tree = game();
  assert.deepEqual(names(withClass(tree, 'room-small')), ['Sound effects']);
  const [small] = withClass(tree, 'room-small');
  assert.ok(pressable(small));
  assert.equal(all(small).filter((n) => n.tag === 'input').length, 0, 'no box of its own');
  assert.ok(!all(tree).some((n) => n.tag === 'button' && /Add a chat/.test(textOf(n))));
  assert.ok(!gameChoices(S.project).some((c) => c.kind === 'new-chat'));
  // A game with only its two has nothing under them.
  assert.equal(withClass(game(rooms().slice(0, 2)), 'room-small').length, 0);
});

test('a room with nothing new in it wears no mark at all', () => {
  const tree = game();
  assert.equal(withClass(tree, 'unread').length, 0, 'no dots');
  assert.equal(withClass(tree, 'called').length, 0, 'no counts');
  for (const card of withClass(tree, 'room-card')) assert.equal(hasClass(card, 'marked'), false);
});

test('something new in a room puts a dot on its card', () => {
  const chats = rooms();
  chats[0].unread = true;
  const tree = game(chats);
  const dots = withClass(tree, 'unread');
  assert.equal(dots.length, 1, 'one room, one dot');
  assert.ok(all(cardFor(tree, 'Humans only')).includes(dots[0]), 'on the room it happened in');
});

test('being called by name shows the count instead of the dot', () => {
  const chats = rooms();
  chats[2].unread = true;
  chats[2].mentions = 3;
  const tree = game(chats);
  assert.equal(withClass(tree, 'unread').length, 0, 'a count already says it is unread');
  const called = withClass(tree, 'called');
  assert.equal(called.length, 1);
  assert.equal(called[0].textContent, '@3');
});

// The words as well as the mark: the last line comes up out of muted while
// the card wears one — .marked in modes.css. ⚠️ The two cannot be allowed to
// disagree: a lit card with no mark on it is a room shouting about nothing.
test('a card brightens exactly when it wears a mark', () => {
  const chats = rooms();
  chats[0].unread = true;
  chats[2].mentions = 2;
  const tree = game(chats);
  for (const [name, want] of [['Humans only', true], ['Sound effects', true], ['Building', false]]) {
    assert.equal(hasClass(cardFor(tree, name), 'marked'), want, `${name} is marked: ${want}`);
  }
});

test('the plan under way is on its room’s card, a piece a segment', () => {
  const tree = game(rooms(), {
    extra: {
      plan: {
        chat_id: 3, status: 'paused', pieces: [{ status: 'done' }, { status: 'todo' }, { status: 'todo' }],
      },
    },
  });
  const [box] = withClass(cardFor(tree, 'Building'), 'plan-box');
  assert.match(textOf(box), /Paused1 of 3/);
  assert.deepEqual(withClass(box, 'segments')[0].children.map((n) => hasClass(n, 'on')), [true, false, false]);
  assert.equal(withClass(cardFor(tree, 'Humans only'), 'plan-box').length, 0);
});

// Said on the card, the words go into the room and the room opens: what it
// says back is the next thing anybody wants to see.
test('a card’s box says something into its room, and what is typed outlives a render', () => {
  let tree = game();
  const box = () => all(cardFor(tree, 'Building')).find((n) => n.tag === 'input');
  assert.equal(box().attrs.placeholder, 'What should change?');
  assert.ok(box().attrs.id, '⚠️ a field with no id loses its place on every render');
  box().handlers.get('input')({ currentTarget: { value: 'make it faster' } });
  tree = renderRooms(S.project);
  assert.equal(box().value, 'make it faster');
  assert.equal(all(cardFor(tree, 'Humans only')).find((n) => n.tag === 'input').value, '', 'each room its own');

  // Nobody writes in a game that is put away, or the builder's room of a
  // game that is not theirs to change — the humans' room is anybody's.
  const away = game(rooms(), { extra: { archived: true } });
  assert.equal(all(away).filter((n) => n.tag === 'input').length, 0);
  const theirs = game(rooms(), { extra: { can_edit: false, mine: false, originator: false } });
  assert.deepEqual(
    withClass(theirs, 'room-card').filter((c) => all(c).some((n) => n.tag === 'input')).map((c) => textOf(withClass(c, 'lately-name')[0])),
    ['Humans only'],
  );
});

test('a card opens its room; Chat pressed from a room is the cards again', async () => {
  game();
  assert.equal(inRoom(), false, 'Chat opens on the cards');
  const going = press(withClass(cardFor(renderRooms(S.project), 'Humans only'), 'room-open')[0]);
  assert.equal(typeof going?.then, 'function', '⚠️ it opens a place (spec/ §17)');
  await going;
  assert.equal(S.chat.id, 1);
  assert.equal(inRoom(), true);
  // The tab you are on, pressed, is how it opens: its cards.
  await openMode('chat');
  assert.equal(inRoom(), false);
  assert.equal(S.mode, 'chat');
  // The room already chosen opens without asking for it again.
  await openChat(1);
  assert.equal(inRoom(), true);
});

test('over a room: the way back to the cards, the room’s name, and a dot when another has something', async () => {
  const chats = rooms();
  game(chats, { at: 3, room: true });
  let bar = renderChatTabs(S.project);
  assert.ok(hasClass(bar, 'sub-bar'));
  const [back] = withClass(bar, 'back');
  assert.equal(back.attrs['aria-label'], 'Back to Chat');
  assert.equal(textOf(withClass(bar, 'sub-title')[0]), 'Building');
  assert.equal(withClass(bar, 'unread').length, 0);
  assert.equal(withClass(bar, 'more').length, 0, 'the room a game is born with keeps its name');
  for (const node of all(bar)) assert.equal(node.disabled, undefined, 'nothing greyed');

  chats[0].unread = true;
  bar = renderChatTabs(S.project);
  assert.equal(withClass(withClass(bar, 'back')[0], 'unread').length, 1, 'somebody is waiting elsewhere');
  // A builder room somebody added is theirs to rename.
  game(chats, { at: 2, room: true });
  assert.equal(withClass(renderChatTabs(S.project), 'more').length, 1);

  await press(withClass(renderChatTabs(S.project), 'back')[0]);
  assert.equal(inRoom(), false);
});
