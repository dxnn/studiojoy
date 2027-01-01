// Whether the studio tells somebody something happened while they were not
// looking (ideas/notifications.md, rung 1). Four decisions live in notify.js
// and none of them can be checked in a browser without a real permission
// prompt, which is exactly why they are here: what state the switch is in,
// when a notification is shown at all, what it says, and that a burst from
// one conversation is one of them rather than four.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` and the stored rail width on the
// way in — and a real store, because whether you want them is remembered.
install();
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

// What this browser was asked to show. No service worker is registered here,
// so notify.js takes the constructor path — the one a laptop in development
// takes, and the one a test can see.
const shown = [];
class FakeNotification {
  static permission = 'granted';

  constructor(title, options) {
    shown.push({ title, options });
    this.title = title;
  }

  addEventListener() {}

  close() {}
}
globalThis.Notification = FakeNotification;

const { S } = await import('../public/main.js');
const {
  notifyState, notifyMessage, notifyPlaytime, toggleNotify, keyBytes, renewPush,
} = await import('../public/notify.js');

function studio({ permission = 'granted', want = 'on', hidden = true } = {}) {
  FakeNotification.permission = permission;
  store.clear();
  store.set('gs.notify', want);
  globalThis.document.hidden = hidden;
  S.me = { id: 1, display_name: 'Dann' };
  S.projects = [{ slug: 'tank', name: 'Tank', kind: 'game' }];
  S.agents = [{ id: 7, name: 'Steve' }];
  shown.length = 0;
}

const message = (extra) => ({
  project_slug: 'tank', chat_id: 3, user_id: 2, user_name: 'Robin',
  agent_id: null, body: 'look at the new level', ...extra,
});

test('the browser outranks the switch', () => {
  studio({ permission: 'granted', want: 'on' });
  assert.equal(notifyState(), 'on');
  studio({ permission: 'granted', want: 'off' });
  assert.equal(notifyState(), 'off');
  // Said yes here, never asked there: the switch cannot be on ahead of the
  // permission, or it is a switch that does nothing.
  studio({ permission: 'default', want: 'on' });
  assert.equal(notifyState(), 'off');
  studio({ permission: 'denied', want: 'on' });
  assert.equal(notifyState(), 'blocked');
});

// An iPhone or iPad has notifications only for the studio opened from the
// Home Screen. In a Safari tab the bell stays, to say so; anywhere else
// without them it goes, and so does a Home Screen app on an iPadOS too old
// to have them.
test('a Safari tab on an iPad is told to use the Home Screen', () => {
  studio();
  delete globalThis.Notification;
  try {
    for (const [standalone, state] of [[false, 'install'], [undefined, 'unsupported'], [true, 'unsupported']]) {
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });
      assert.equal(notifyState(), state, `standalone ${standalone}`);
    }
  } finally {
    delete navigator.standalone;
    globalThis.Notification = FakeNotification;
  }
});

test('it says who, in which game, and what they said', () => {
  studio();
  notifyMessage(message());
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, 'Tank');
  assert.equal(shown[0].options.body, 'Robin: look at the new level');
});

// A helper's name is the client's to look up: the message carries a person's
// name and an agent's id, never an agent's name (§6).
test('a helper is named too', () => {
  studio();
  notifyMessage(message({ user_id: null, user_name: null, agent_id: 7 }));
  assert.equal(shown[0].options.body, 'Steve: look at the new level');
  studio();
  notifyMessage(message({ user_id: null, user_name: null, agent_id: 999 }));
  assert.equal(shown[0].options.body, 'Somebody: look at the new level');
});

// ⚠️ A builder working on somebody else's ask was a notification a piece, to
// everybody (2026-11-21). A person is told what people say, and a helper only
// when it answers them — then every word of it, plan pieces included.
test('a helper is told only to whoever it answers, every piece; a person to everybody', async () => {
  const { applyMessage, tellsMe } = await import('../public/stream.js');
  const helper = (extra) => message({
    user_id: null, user_name: null, agent_id: 7, ...extra,
  });
  assert.equal(tellsMe(message()), true, 'a person, always');
  assert.equal(tellsMe(helper({ answers: 2 })), false, 'Robin asked');
  assert.equal(tellsMe(helper({ answers: null })), false, 'nobody asked');
  assert.equal(tellsMe(helper({ answers: 1 })), true, 'you asked');

  studio();
  S.slug = null;
  S.chats = [];
  applyMessage(helper({ id: 10, answers: 2, body: 'done for Robin' }));
  assert.equal(shown.length, 0);
  applyMessage(helper({ id: 11, answers: 1, kind: 'plan', body: 'your plan' }));
  applyMessage(helper({ id: 12, answers: 1, plan_message_id: 11, body: 'piece 1' }));
  applyMessage(helper({ id: 13, answers: 1, plan_message_id: 11, body: 'piece 2' }));
  assert.deepEqual(shown.map((n) => n.options.body), ['Steve: your plan', 'Steve: piece 1', 'Steve: piece 2'],
    'all of it, nothing held back');
  applyMessage(helper({ id: 14, answers: 2, plan_message_id: 10, body: 'Robin’s piece' }));
  applyMessage(message({ id: 15, body: 'Robin says hi' }));
  assert.equal(shown.length, 4);
  assert.equal(shown[3].options.body, 'Robin: Robin says hi');
});

// The same decision marks the thing's row, and says which room to open on
// it: a press on it in Lately goes there (sidebar.js, changeIn).
test('a message landing elsewhere says which room a press on its row opens: the one that named you first', async () => {
  const { applyMessage } = await import('../public/stream.js');
  const { readChat } = await import('../public/chats.js');
  studio();
  S.slug = null;
  S.chats = [];
  const [row] = S.projects;
  applyMessage(message({ id: 20, chat_id: 3, created_at: '2026-12-31T10:00:00.000Z' }));
  assert.deepEqual([row.unread, row.unread_in], [true, 3]);
  // …and when it was said, which is what orders Lately and picks a game's line.
  assert.equal(row.last_message_at, '2026-12-31T10:00:00.000Z');
  applyMessage(message({ id: 21, chat_id: 5 }));
  assert.equal(row.unread_in, 5, 'the newest');
  applyMessage(message({ id: 22, chat_id: 3, mentions: [1] }));
  assert.deepEqual([row.mentions, row.unread_in], [1, 3], 'named: that room');
  applyMessage(message({ id: 23, chat_id: 5 }));
  assert.equal(row.unread_in, 3, 'a later one that names nobody does not take its place');
  // Your own words mark nothing.
  applyMessage(message({ id: 24, chat_id: 9, user_id: 1 }));
  assert.equal(row.unread_in, 3);

  // Reading the room that named you leaves the other one waiting.
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 204 });
  try {
    S.slug = 'tank';
    S.project = { slug: 'tank', mentions: 1, unread: true };
    S.chats = [{ id: 3, mentions: 1, unread: true }, { id: 5, mentions: 0, unread: true }];
    [S.chat] = S.chats;
    await readChat();
    assert.deepEqual([row.mentions, row.unread, row.unread_in], [0, true, 5]);
    [, S.chat] = S.chats;
    await readChat();
    assert.deepEqual([row.unread, row.unread_in], [false, null]);
  } finally {
    globalThis.fetch = real;
    S.slug = null;
    S.project = null;
    S.chats = [];
    S.chat = null;
  }
});

test('nothing while the studio is the thing on screen', () => {
  studio({ hidden: false });
  notifyMessage(message());
  assert.deepEqual(shown, [], 'the unread marks are already saying this');
});

test('nothing while the switch is off, or the browser is blocking', () => {
  studio({ want: 'off' });
  notifyMessage(message());
  studio({ permission: 'denied' });
  notifyMessage(message());
  assert.deepEqual(shown, []);
});

// ⚠️ The one thing the switch being off does not stop (spec/ §6): what is
// said in the announcements, wherever the browser allows it.
test('an announcement is told with the switch off, and not past a blocking browser', () => {
  const news = message({ project_slug: 'announcements', chat_id: 1, body: 'Pizza on Friday' });
  const withRoom = () => { S.projects.push({ slug: 'announcements', name: 'Announcements', kind: 'chat', announce: true }); };
  studio({ want: 'off' });
  withRoom();
  notifyMessage(news);
  assert.deepEqual(shown.map((n) => n.title), ['Announcements']);
  studio({ want: 'off', permission: 'denied' });
  withRoom();
  notifyMessage(news);
  assert.deepEqual(shown, []);
});

// The bell on mentions (2026-12-27): your name alone. A message that names
// you is told; what anybody else says is not, nor a helper answering you —
// it names nobody — nor a playtime. The announcements still are.
test('on mentions, only a message that names you — and the announcements', async () => {
  const { applyMessage } = await import('../public/stream.js');
  studio({ want: 'mentions' });
  assert.equal(notifyState(), 'mentions');
  S.slug = null;
  S.chats = [];
  applyMessage(message({ id: 20, body: 'look at the new level' }));
  applyMessage(message({ id: 21, body: 'hey @Kit', mentions: [5] }));
  applyMessage(message({ id: 22, user_id: null, user_name: null, agent_id: 7, answers: 1, body: 'done' }));
  notifyPlaytime({ project_slug: 'tank', title: 'Playtime soon', body: 'Tank in ten minutes' });
  assert.deepEqual(shown, [], 'none of those named you');
  applyMessage(message({ id: 23, body: 'hey @Dann come and see', mentions: [1] }));
  assert.deepEqual(shown.map((n) => n.options.body), ['Robin: hey @Dann come and see']);

  S.projects.push({ slug: 'announcements', name: 'Announcements', kind: 'chat', announce: true });
  applyMessage(message({ id: 24, project_slug: 'announcements', chat_id: 1, body: 'Pizza on Friday' }));
  assert.deepEqual(shown.map((n) => n.title), ['Tank', 'Announcements']);
});

// Somebody asked to join (2026-12-29): an admin's stream says how many are
// waiting, which is the dot on the Crew, and — for a new ask, with nobody
// looking — a notification. On mentions too: it is said to the admins alone.
test('an admin is told somebody asked to join: the number always, a notification while away', async () => {
  const { onEvent } = await import('../public/stream.js');
  const asked = { title: 'The studio', body: 'Sam asked to join', place: 'crew', tag: 'waiting' };

  studio({ want: 'mentions' });
  S.me.admin = 1;
  onEvent('signups.waiting', { waiting: 1, asked });
  assert.equal(S.me.waiting, 1);
  assert.deepEqual(shown.map((n) => [n.title, n.options.body, n.options.tag, n.options.data]), [
    ['The studio', 'Sam asked to join', 'waiting', { place: 'crew' }],
  ]);

  // The number alone — somebody was let in — is no noise.
  onEvent('signups.waiting', { waiting: 0 });
  assert.equal(S.me.waiting, 0);
  assert.equal(shown.length, 1);

  // On screen, the dot says it; off, nothing does.
  studio({ hidden: false });
  onEvent('signups.waiting', { waiting: 2, asked });
  assert.equal(S.me.waiting, 2);
  studio({ want: 'off' });
  onEvent('signups.waiting', { waiting: 3, asked });
  assert.deepEqual(shown, []);
});

// Three presses round, and the one that narrows it says so: on a touchscreen
// nothing but the notification tells what the bell has just become.
test('the bell goes round: everything, your name alone, off', async () => {
  studio({ want: 'on' });
  // The cheapest page: each press renders, and the bell is all that is asked about.
  S.loading = true;
  try {
    await toggleNotify();
    assert.equal(notifyState(), 'mentions');
    assert.deepEqual(shown.map((n) => n.options.body), ['Only when somebody calls you by name.']);
    await toggleNotify();
    assert.equal(notifyState(), 'off');
    assert.equal(shown.length, 1, 'off says nothing');
    await toggleNotify();
    assert.equal(notifyState(), 'on');
    assert.equal(shown.at(-1).options.body, 'When somebody says something while you are away.');
  } finally {
    S.loading = false;
  }
});

// One line that keeps changing, not four lines. The tag is the conversation,
// so two chats in one game stay two of them.
test('a burst from one conversation collapses into one', () => {
  studio();
  notifyMessage(message({ body: 'one' }));
  notifyMessage(message({ body: 'two' }));
  notifyMessage(message({ chat_id: 4, body: 'elsewhere' }));
  assert.deepEqual(shown.map((n) => n.options.tag), ['tank:3', 'tank:3', 'tank:4']);
  for (const one of shown) assert.equal(one.options.renotify, true);
});

test('a long message is cut, and it knows where to go back to', () => {
  studio();
  notifyMessage(message({ body: `${'ha'.repeat(200)} end` }));
  const { body, data } = shown[0].options;
  assert.ok(body.length < 140, `one line, got ${body.length}`);
  assert.ok(body.endsWith('…'), 'and it says it was cut');
  assert.deepEqual(data, { slug: 'tank', chat: 3 });
});

// The studio is what is talking, not the game — the same reason the sidebar
// stays the studio's own cyan whatever game is open.
test('it wears the studio icon, never the game’s', () => {
  studio();
  notifyMessage(message());
  assert.equal(shown[0].options.icon, '/icons/icon-192.png');
});

// The press is not the only time the studio subscribes: a browser loses its
// subscription without saying so, and the bell goes on reading 🔔. So every
// open asks again — with the switch on for everything, with it off for the
// announcements alone where the browser has said yes, and nothing at all in a
// browser that never has.
test('an open subscribes again: everything, the announcements, or nothing', async () => {
  const asked = [];
  const bodies = [];
  const subscription = { toJSON: () => ({ endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } }) };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    asked.push(url);
    if (options?.body) bodies.push(JSON.parse(options.body));
    return url === '/api/push/key'
      ? { ok: true, json: async () => ({ public_key: 'BAAA' }) }
      : { ok: true };
  };
  globalThis.PushManager = class {};
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager: { subscribe: async () => subscription } }) },
  });
  try {
    studio({ want: 'off', permission: 'default' });
    await renewPush();
    assert.deepEqual(asked, [], 'never said yes: nothing');
    studio({ want: 'off' });
    await renewPush();
    assert.deepEqual(asked, ['/api/push/key', '/api/push/subscribe']);
    assert.equal(bodies.at(-1).announcements_only, true, 'off still carries the announcements');
    assert.equal(bodies.at(-1).mentions_only, false);
    studio({ want: 'on' });
    await renewPush();
    assert.equal(bodies.at(-1).announcements_only, false, 'on carries everything');
    assert.equal(bodies.at(-1).mentions_only, false);
    studio({ want: 'mentions' });
    await renewPush();
    assert.deepEqual(
      [bodies.at(-1).announcements_only, bodies.at(-1).mentions_only], [false, true],
      'on mentions carries your name, and says so',
    );
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.PushManager;
    delete navigator.serviceWorker;
  }
});

// ⚠️ The VAPID key arrives as base64url and `pushManager.subscribe` wants
// bytes, and `atob` is base64 proper. Whether this is wrong depends on which
// pair a studio happened to generate, which is the worst kind of bug: it
// works on the machine it was written on. Checked against Node's own decoder
// over keys that do and do not carry the two URL-safe characters.
test('a VAPID key of any shape decodes to the same 65 bytes', async () => {
  const { makeKeys } = await import('../server/push.js');
  const keys = [
    'BFt25_zo5fCD7VGBy5F8fWMMM6EUOQ8YxEydSJlGyT1wQwmHXob2fO51uU0MlJcCuaIBoHMJX_U8pS5gJchnKEU',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    (await makeKeys()).publicKey,
  ];
  for (const key of keys) {
    const bytes = keyBytes(key);
    assert.equal(bytes.length, 65, key);
    assert.equal(bytes[0], 0x04, 'an uncompressed point');
    assert.deepEqual(Buffer.from(bytes), Buffer.from(key, 'base64url'), key);
  }
});
