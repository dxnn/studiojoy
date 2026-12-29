// Who gets told, and the three routes a browser uses to say where it is
// (server/notify.js, server/routes/push.js, spec/ §6). The crypto is
// test/push.test.js; this is the deciding, which is where a mistake would be
// somebody hearing about a conversation they are not in — or not hearing at
// all, which is worse and quieter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn } from './helpers.js';
import { createUser, removeAccount } from '../server/auth.js';
import { makeKeys } from '../server/push.js';
import {
  subscribe, unsubscribe, audience, messageText, tell, createWaitingBell,
} from '../server/notify.js';
import { createSignup } from '../server/players.js';

const KEYS = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};
const sub = (endpoint) => ({ endpoint, ...KEYS });
const person = (db, name) => createUser(db, {
  email: `${name.toLowerCase()}@example.com`, password: 'hunter2', displayName: name,
});
const vapid = async () => ({ ...await makeKeys(), subject: 'mailto:s@example.com' });

/* Who hears -------------------------------------------------------------- */

test('everybody who asked, except whoever spoke', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = person(app.db, 'Robin');
  const sam = person(app.db, 'Sam');
  subscribe(app.db, robin.id, sub('https://push.test/robin'));
  subscribe(app.db, sam.id, sub('https://push.test/sam'));

  assert.deepEqual(
    audience(app.db, robin.id).map((r) => r.endpoint),
    ['https://push.test/sam'],
  );
  // A helper's reply has no user_id at all, so nobody is left out of it.
  assert.equal(audience(app.db, null).length, 2);
});

// Every studio account can see every project (§3) — the broker says the same
// thing — so there is no membership to narrow to. What narrows it is having
// asked, which is what a row means.
test('somebody who never pressed the bell hears nothing', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  person(app.db, 'Robin');
  const sam = person(app.db, 'Sam');
  subscribe(app.db, sam.id, sub('https://push.test/sam'));
  assert.equal(audience(app.db, sam.id).length, 0);
});

test('a player and a removed account are not in the studio to tell', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = person(app.db, 'Robin');
  const player = person(app.db, 'Player');
  const gone = person(app.db, 'Gone');
  subscribe(app.db, player.id, sub('https://push.test/player'));
  subscribe(app.db, gone.id, sub('https://push.test/gone'));
  app.db.prepare('UPDATE users SET studio_access = 0 WHERE id = ?').run(player.id);
  app.db.prepare('UPDATE users SET deleted = 1 WHERE id = ?').run(gone.id);
  assert.deepEqual(audience(app.db, robin.id), []);
});

// ⚠️ Removal drops the rows outright, unlike everything else about an
// account: a push reaches a browser rather than a session, so a row left
// behind keeps telling somebody who has been taken out what was said here.
test('taking somebody out of the studio takes their notifications', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const gone = person(app.db, 'Gone');
  subscribe(app.db, gone.id, sub('https://push.test/gone'));
  removeAccount(app.db, gone.id);
  assert.equal(
    app.db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 0,
  );
});

/* One browser, one subscription ------------------------------------------ */

test('a second person on the same browser takes the row over', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = person(app.db, 'Robin');
  const sam = person(app.db, 'Sam');
  subscribe(app.db, robin.id, sub('https://push.test/shared'));
  subscribe(app.db, sam.id, sub('https://push.test/shared'));
  const rows = app.db.prepare('SELECT user_id FROM push_subscriptions').all();
  assert.deepEqual(rows.map((r) => r.user_id), [sam.id], 'one row, and it is the newer person');
});

test('unsubscribing is yours alone', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = person(app.db, 'Robin');
  const sam = person(app.db, 'Sam');
  subscribe(app.db, robin.id, sub('https://push.test/robin'));
  // Sam knows Robin's endpoint and it does them no good.
  assert.equal(unsubscribe(app.db, sam.id, 'https://push.test/robin'), 0);
  assert.equal(unsubscribe(app.db, robin.id, 'https://push.test/robin'), 1);
});

/* What it says ----------------------------------------------------------- */

test('the words are the game, then who said what', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = await signIn(app, { email: 'robin@example.com', displayName: 'Robin' });
  await app.client.post('/api/projects', { name: 'Tank' });
  const said = messageText(app.db, {
    project_slug: 'tank', chat_id: 3, user_id: robin.id, user_name: 'Robin',
    agent_id: null, body: 'look   at\nthe new level',
  });
  assert.deepEqual(said, {
    title: 'Tank', body: 'Robin: look at the new level', slug: 'tank', chat: 3,
  });
});

test('a long message is one line, and a helper is named', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  await app.client.post('/api/agents', { name: 'Steve', description: 'builds' });
  const { id } = app.db.prepare('SELECT id FROM agents WHERE name = ?').get('Steve');
  const said = messageText(app.db, {
    project_slug: 'nothing-here', chat_id: null, user_id: null, user_name: null,
    agent_id: id, body: 'ha'.repeat(200),
  });
  // Cut at a count of characters and not at a word, so it can land mid-"ha".
  assert.match(said.body, /^Steve: [ah]+…$/);
  assert.ok(said.body.length < 140);
  // A slug that names no project still says something rather than "undefined".
  assert.equal(said.title, 'The studio');
});

/* The routes ------------------------------------------------------------- */

test('with no keys set up, push is a 404 rather than a complaint', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  assert.equal((await app.client.get('/api/push/key')).status, 404);
  const res = await app.client.post('/api/push/subscribe', {
    endpoint: 'https://push.test/x', keys: KEYS,
  });
  assert.equal(res.status, 404);
});

test('a browser subscribes, and gets the key it needs to', async (t) => {
  const push = await vapid();
  const app = await setup({ push });
  t.after(() => app.close());
  const robin = await signIn(app, { email: 'robin@example.com', displayName: 'Robin' });

  const key = await app.client.json('GET', '/api/push/key');
  assert.equal(key.body.public_key, push.publicKey);

  const res = await app.client.post('/api/push/subscribe', {
    endpoint: 'https://push.test/robin', keys: KEYS,
  });
  assert.equal(res.status, 204);
  const row = app.db.prepare('SELECT * FROM push_subscriptions').get();
  assert.equal(row.user_id, robin.id);
  assert.equal(row.p256dh, KEYS.p256dh);

  const off = await app.client.post('/api/push/unsubscribe', {
    endpoint: 'https://push.test/robin',
  });
  assert.equal(off.status, 204);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 0);
});

test('a subscription without its keys is refused', async (t) => {
  const app = await setup({ push: await vapid() });
  t.after(() => app.close());
  await signIn(app);
  for (const body of [
    {},
    { endpoint: 'https://push.test/x' },
    { endpoint: 'https://push.test/x', keys: { p256dh: KEYS.p256dh } },
    { endpoint: `https://push.test/${'x'.repeat(3000)}`, keys: KEYS },
  ]) {
    assert.equal(
      (await app.client.post('/api/push/subscribe', body)).status, 400,
      JSON.stringify(body).slice(0, 60),
    );
  }
});

test('signed out, none of it answers', async (t) => {
  const app = await setup({ push: await vapid() });
  t.after(() => app.close());
  const stranger = app.newClient();
  assert.equal((await stranger.get('/api/push/key')).status, 401);
  assert.equal((await stranger.post('/api/push/subscribe', {
    endpoint: 'https://push.test/x', keys: KEYS,
  })).status, 401);
});

/* The whole way out ------------------------------------------------------ */

test('one message, one encrypted request per browser that asked', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = person(app.db, 'Robin');
  const sam = person(app.db, 'Sam');
  subscribe(app.db, robin.id, sub('https://push.test/robin'));
  subscribe(app.db, sam.id, sub('https://push.test/sam-phone'));
  subscribe(app.db, sam.id, sub('https://push.test/sam-laptop'));

  const seen = [];
  const sent = await tell(app.db, await vapid(), {
    project_slug: 'tank', chat_id: 2, user_id: robin.id, user_name: 'Robin',
    agent_id: null, body: 'look at the new level',
  }, async (url, options) => { seen.push({ url, options }); return { status: 201 }; });

  assert.equal(sent, 2, 'both of Sam’s browsers, and not the person who spoke');
  assert.deepEqual(
    seen.map((r) => r.url).sort(),
    ['https://push.test/sam-laptop', 'https://push.test/sam-phone'],
  );
  // ⚠️ The words never travel in the clear. A push service carries the body
  // and cannot read it, which is why the encryption is worth hand-rolling.
  for (const { options } of seen) {
    assert.equal(options.headers['Content-Encoding'], 'aes128gcm');
    assert.ok(!Buffer.from(options.body).includes('new level'));
  }
});

// ⚠️ A builder working through somebody else's plan was a push a piece to
// everybody who had the bell on (2026-11-21). A helper's message, the studio's
// and every piece are told to the person they answer, all of them; a person's
// to everybody else, as before.
test('a helper is told only to the person it answers, and to nobody when nobody asked', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = person(app.db, 'Robin');
  const sam = person(app.db, 'Sam');
  subscribe(app.db, robin.id, sub('https://push.test/robin'));
  subscribe(app.db, sam.id, sub('https://push.test/sam'));
  const keys = await vapid();
  const told = async (message) => {
    const seen = [];
    await tell(app.db, keys, { project_slug: 'tank', chat_id: 2, body: 'hi', ...message }, async (url) => {
      seen.push(url);
      return { status: 201 };
    });
    return seen;
  };
  const helper = { user_id: null, agent_id: 7 };
  assert.deepEqual(await told({ ...helper, answers: robin.id }), ['https://push.test/robin']);
  assert.deepEqual(await told({ ...helper, answers: robin.id, plan_message_id: 40 }), ['https://push.test/robin'],
    'every piece of the plan Robin asked for');
  assert.deepEqual(await told({ ...helper, answers: null }), [], 'nobody asked');
  assert.deepEqual(await told({ user_id: null, agent_id: null, kind: 'system', answers: sam.id }), ['https://push.test/sam'],
    'the studio\'s own line too');
  assert.deepEqual(await told({ user_id: robin.id, user_name: 'Robin', agent_id: null }), ['https://push.test/sam'],
    'a person, to everybody else');
});

// A bell on mentions (2026-12-27): that browser hears a message that names
// its person and the announcements, and nothing else — not what anybody else
// says, not a helper answering them, not a playtime.
test('a bell on mentions hears its person named, and the announcements, and nothing else', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = person(app.db, 'Robin');
  const sam = person(app.db, 'Sam');
  const kit = person(app.db, 'Kit');
  subscribe(app.db, sam.id, { ...sub('https://push.test/sam'), mentionsOnly: true });
  subscribe(app.db, kit.id, sub('https://push.test/kit'));
  const keys = await vapid();
  const told = async (message) => {
    const seen = [];
    await tell(app.db, keys, { project_slug: 'tank', chat_id: 2, body: 'hi', ...message }, async (url) => {
      seen.push(url);
      return { status: 201 };
    });
    return seen.sort();
  };
  const robinSays = { user_id: robin.id, user_name: 'Robin', agent_id: null };
  assert.deepEqual(await told(robinSays), ['https://push.test/kit'], 'what somebody says, to the bell that is on');
  assert.deepEqual(await told({ ...robinSays, mentions: [sam.id] }), ['https://push.test/kit', 'https://push.test/sam'],
    'and named, to Sam too');
  assert.deepEqual(await told({ ...robinSays, mentions: [kit.id] }), ['https://push.test/kit'], 'somebody else named is not Sam');
  assert.deepEqual(await told({ user_id: null, agent_id: 7, answers: sam.id }), [], 'a helper answering Sam names nobody');

  const ends = (rows) => rows.map((r) => r.endpoint).sort();
  assert.deepEqual(ends(audience(app.db, null)), ['https://push.test/kit'], 'a playtime: bells that are on');
  assert.deepEqual(ends(audience(app.db, null, { announcement: true })), ['https://push.test/kit', 'https://push.test/sam'],
    'an announcement: everybody');
});

test('the bell a browser subscribes with is the one it is kept with', async (t) => {
  const app = await setup({ push: await vapid() });
  t.after(() => app.close());
  await signIn(app);
  const row = () => app.db.prepare('SELECT announcements_only, mentions_only FROM push_subscriptions').get();
  const as = (extra) => app.client.post('/api/push/subscribe', { endpoint: 'https://push.test/x', keys: KEYS, ...extra });
  await as({ mentions_only: true });
  assert.deepEqual({ ...row() }, { announcements_only: 0, mentions_only: 1 });
  await as({ announcements_only: true });
  assert.deepEqual({ ...row() }, { announcements_only: 1, mentions_only: 0 }, 'off, and no longer on mentions');
  await as({});
  assert.deepEqual({ ...row() }, { announcements_only: 0, mentions_only: 0 }, 'on');
});

// Whom it answers is the last person to speak in that conversation before it,
// worked out when the message is sent — and nothing on a person's own.
test('a helper\'s message answers whoever spoke last in its chat', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const robin = await signIn(app, { email: 'robin@example.com', displayName: 'Robin' });
  const made = await app.client.json('POST', '/api/projects', { body: { name: 'Tank' } });
  const chat = made.body.chats[0].id;
  const project = app.db.prepare("SELECT id FROM projects WHERE slug = 'tank'").get().id;
  const said = await app.client.json('POST', '/api/projects/tank/messages', { body: { chat_id: chat, body: 'make it red' } });
  assert.equal(said.body.answers, null, 'a person answers nobody');
  const { messagePublic } = await import('../server/routes/helpers.js');
  const reply = (chatId) => {
    const id = Number(app.db.prepare(
      "INSERT INTO messages (project_id, chat_id, agent_id, kind, body, created_at) VALUES (?, ?, NULL, 'system', 'done', ?)",
    ).run(project, chatId, new Date().toISOString()).lastInsertRowid);
    return messagePublic(app.db, app.db.prepare('SELECT * FROM messages WHERE id = ?').get(id), 'tank');
  };
  assert.equal(reply(chat).answers, robin.id);
  const other = app.db.prepare(
    "INSERT INTO chats (project_id, name, created_at) VALUES (?, 'Elsewhere', ?)",
  ).run(project, new Date().toISOString()).lastInsertRowid;
  assert.equal(reply(Number(other)).answers, null, 'nobody spoke in that one');
});

test('a browser the push service says is gone loses its row', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const sam = person(app.db, 'Sam');
  subscribe(app.db, sam.id, sub('https://push.test/gone'));
  subscribe(app.db, sam.id, sub('https://push.test/here'));

  await tell(app.db, await vapid(), {
    project_slug: 'tank', chat_id: 2, user_id: null, agent_id: null, answers: sam.id, body: 'hi',
  }, async (url) => ({ status: url.endsWith('/gone') ? 410 : 201 }));

  assert.deepEqual(
    app.db.prepare('SELECT endpoint FROM push_subscriptions').all().map((r) => r.endpoint),
    ['https://push.test/here'],
  );
});

// A push service that is down, or a studio behind a proxy that will not let it
// out, must not cost anybody the message — which is in the thread either way.
test('a push service that will not answer costs nothing', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const sam = person(app.db, 'Sam');
  subscribe(app.db, sam.id, sub('https://push.test/sam'));
  let tried = 0;
  const sent = await tell(app.db, await vapid(), {
    project_slug: 'tank', chat_id: 2, user_id: null, agent_id: null, answers: sam.id, body: 'hi',
  }, async () => { tried += 1; throw new Error('ENOTFOUND'); });
  assert.equal(tried, 1);
  assert.equal(sent, 0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 1);
});

/* Somebody asked to join -------------------------------------------------- */

// What an open studio heard, per account: the frames the broker wrote it.
const listen = (app, ...people) => {
  const heard = new Map(people.map((p) => [p.id, []]));
  for (const p of people) app.broker.subscribe(p.id, (frame) => heard.get(p.id).push(frame));
  return (p) => heard.get(p.id).map((frame) => {
    const [event, data] = frame.trim().split('\ndata: ');
    return [event.replace('event: ', ''), JSON.parse(data)];
  });
};
const asks = (app, name) => createSignup(app.db, {
  email: `${name.toLowerCase()}@example.com`, displayName: name, password: 'hunter2222',
});

// ⚠️ Who is waiting is an admin's alone — the one thing the stream does not
// say to everybody. And an admin on mentions hears it: it is said to them.
test('an ask to join is told to the admins: bell on or on mentions, never off, never anybody else', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const boss = person(app.db, 'Boss'); // the first account runs the studio
  const second = person(app.db, 'Second');
  const quiet = person(app.db, 'Quiet');
  const robin = person(app.db, 'Robin');
  app.db.prepare('UPDATE users SET admin = 1 WHERE id IN (?, ?)').run(second.id, quiet.id);
  subscribe(app.db, boss.id, sub('https://push.test/boss'));
  subscribe(app.db, second.id, { ...sub('https://push.test/second'), mentionsOnly: true });
  subscribe(app.db, quiet.id, { ...sub('https://push.test/quiet'), announcementsOnly: true });
  subscribe(app.db, robin.id, sub('https://push.test/robin'));
  const heard = listen(app, boss, quiet, robin);

  const seen = [];
  const bell = createWaitingBell({
    db: app.db, broker: app.broker, push: await vapid(),
    fetcher: async (url, options) => { seen.push({ url, options }); return { status: 201 }; },
  });
  asks(app, 'Sam');
  assert.equal(await bell.asked('Sam', 0), 2);
  assert.deepEqual(seen.map((r) => r.url).sort(), ['https://push.test/boss', 'https://push.test/second']);
  for (const { options } of seen) assert.ok(!Buffer.from(options.body).includes('Sam'), 'encrypted, as a message is');

  const said = { title: 'The studio', body: 'Sam asked to join', place: 'crew', tag: 'waiting' };
  assert.deepEqual(heard(boss), [['signups.waiting', { waiting: 1, asked: said }]]);
  assert.deepEqual(heard(quiet), heard(boss), 'an open studio is told whatever its bell says: the dot is not a noise');
  assert.deepEqual(heard(robin), [], 'and nobody who does not run the studio hears a word');
});

// The form is the public's: it must not be a way to ring somebody's phone as
// often as it can be posted to.
test('a flood of asks rings once in ten minutes, and the number goes out every time', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const boss = person(app.db, 'Boss');
  subscribe(app.db, boss.id, sub('https://push.test/boss'));
  const heard = listen(app, boss);
  let pushes = 0;
  const bell = createWaitingBell({
    db: app.db, broker: app.broker, push: await vapid(), fetcher: async () => { pushes += 1; return { status: 201 }; },
  });
  const MINUTE = 60 * 1000;

  asks(app, 'Ann');
  assert.equal(await bell.asked('Ann', 0), 1);
  asks(app, 'Bo');
  assert.equal(await bell.asked('Bo', 9 * MINUTE), 0);
  asks(app, 'Cy');
  assert.equal(await bell.asked('Cy', 10 * MINUTE), 1);
  assert.equal(pushes, 2);
  assert.deepEqual(heard(boss).map(([, d]) => [d.waiting, d.asked?.body ?? null]), [
    [1, 'Ann asked to join'], [2, null], [3, 'Cy asked to join'],
  ]);
});

test('with no keys the open studios are still told, and deciding says the new number to every admin', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const boss = await signIn(app, { email: 'boss@example.com', displayName: 'Boss' });
  const robin = person(app.db, 'Robin');
  const heard = listen(app, { id: boss.id }, robin);
  const bell = createWaitingBell({ db: app.db, broker: app.broker });

  asks(app, 'Sam');
  asks(app, 'Kit');
  assert.equal(await bell.asked('Sam', 0), 0);
  const [sam, kit] = app.db.prepare('SELECT id FROM signups ORDER BY id').all();
  assert.equal((await app.client.post(`/api/admin/signups/${sam.id}/approve`, {})).status, 201);
  assert.equal((await app.client.post(`/api/admin/signups/${kit.id}/refuse`, {})).status, 204);
  assert.deepEqual(heard({ id: boss.id }).map(([event, d]) => [event, d.waiting]), [
    ['signups.waiting', 2], ['signups.waiting', 1], ['signups.waiting', 0],
  ]);
  assert.deepEqual(heard(robin), []);
});

/* Every message, wherever it was made ------------------------------------ */

// ⚠️ Hung on the broker rather than beside each `message.new`, because there
// are three of those and the fourth is the one that would forget.
test('a message broadcast from anywhere is one somebody is told about', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const told = [];
  app.broker.watchMessages((message) => told.push(message));
  app.broker.broadcast('message.new', { project_slug: 'tank', body: 'hello' });
  app.broker.broadcast('version.new', { project_slug: 'tank', sha: 'abc' });
  assert.deepEqual(told, [{ project_slug: 'tank', body: 'hello' }]);
});

test('a person posting really does reach it', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app, { email: 'robin@example.com', displayName: 'Robin' });
  const told = [];
  app.broker.watchMessages((message) => told.push(message));
  const made = await app.client.json('POST', '/api/projects', { body: { name: 'Tank' } });
  const chat = made.body.chats[0].id;
  const said = await app.client.post('/api/projects/tank/messages', {
    chat_id: chat, body: 'hello',
  });
  assert.equal(said.status, 201);
  assert.equal(told.length, 1);
  assert.equal(told[0].body, 'hello');
  assert.equal(told[0].project_slug, 'tank');
});
