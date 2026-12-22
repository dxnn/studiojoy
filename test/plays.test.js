// Scheduled plays (server/plays.js, spec/ §6): a time a multiplayer game
// will be played together, who may name and call one off, where it shows,
// and the two reminders that get people there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  setup, signIn, startGames, openStream,
} from './helpers.js';
import {
  remind, dueReminders, roomOf, EARLY_MS, PLAYS_A_GAME, DAYS_AHEAD,
} from '../server/plays.js';
import { subscribe } from '../server/notify.js';
import { makeKeys } from '../server/push.js';

const PUBLIC = path.resolve(import.meta.dirname, '..', 'public');
const MINUTE = 60 * 1000;
const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const at = (ms) => new Date(NOW + ms).toISOString();

async function studio(t) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const app = await setup({ publicDir: PUBLIC });
  t.after(() => app.close());
  const dann = await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tag', slug: 'tag' } });
  return { app, dann };
}
const multiplayer = (app) => app.client.json('POST', '/api/projects/tag/libraries', { body: { name: 'multiplayer' } });
const schedule = (client, when, slug = 'tag') => client.json('POST', `/api/projects/${slug}/plays`, { body: { at: when } });

test('a play is a time for a game that can be played together', async (t) => {
  const { app, dann } = await studio(t);
  assert.equal((await schedule(app.client, at(60 * MINUTE))).status, 409, 'not a game to play together yet');
  await multiplayer(app);

  for (const bad of [undefined, 'soon', at(-MINUTE), at((DAYS_AHEAD + 1) * 24 * 60 * MINUTE)]) {
    assert.equal((await schedule(app.client, bad)).status, 400, String(bad));
  }
  const stream = await openStream(app.client);
  t.after(() => stream.close());
  const made = await schedule(app.client, at(3 * 60 * MINUTE));
  assert.equal(made.status, 201);
  const [play] = made.body.plays;
  assert.deepEqual(play, {
    id: play.id, at: at(3 * 60 * MINUTE), made_by: dann.id, maker: 'Dann', room: roomOf(play.id),
  });
  const told = await stream.waitFor((e) => e.event === 'plays.changed');
  assert.deepEqual(told.data, { project_slug: 'tag', plays: [play] });

  // Soonest first, on the open game, and listed until an hour after it began.
  await schedule(app.client, at(60 * MINUTE));
  const open = () => app.client.json('GET', '/api/projects/tag').then((r) => r.body.plays.map((p) => p.at));
  assert.deepEqual(await open(), [at(60 * MINUTE), at(3 * 60 * MINUTE)]);
  t.mock.timers.setTime(NOW + 119 * MINUTE);
  assert.equal((await open()).length, 2, 'the first is on now');
  t.mock.timers.setTime(NOW + 121 * MINUTE);
  assert.deepEqual(await open(), [at(3 * 60 * MINUTE)]);

  for (let i = 1; i < PLAYS_A_GAME; i += 1) assert.equal((await schedule(app.client, at((200 + i) * MINUTE))).status, 201);
  assert.equal((await schedule(app.client, at(400 * MINUTE))).status, 409, 'ten coming is enough');
});

test('anybody names a time; whoever named it, or an editor, calls it off', async (t) => {
  const { app } = await studio(t);
  await multiplayer(app);
  // Dann's game, editors only.
  await app.client.json('POST', '/api/projects/tag/open', { body: { open_edit: false } });
  const robin = app.newClient();
  await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  const sam = app.newClient();
  await signIn(app, { email: 'sam@example.com', displayName: 'Sam', client: sam });

  const theirs = await schedule(robin, at(60 * MINUTE));
  assert.equal(theirs.status, 201, 'asking people to a game changes nothing of it');
  const [play] = theirs.body.plays;
  assert.equal(play.maker, 'Robin');
  assert.equal((await sam.json('DELETE', `/api/projects/tag/plays/${play.id}`)).status, 403);
  assert.equal((await robin.json('DELETE', '/api/projects/tag/plays/999')).status, 404);
  assert.deepEqual((await robin.json('DELETE', `/api/projects/tag/plays/${play.id}`)).body, { plays: [] });

  const again = (await schedule(robin, at(60 * MINUTE))).body.plays[0];
  assert.equal((await app.client.json('DELETE', `/api/projects/tag/plays/${again.id}`)).status, 200, 'the game\'s editor');
});

test('⚠️ two reminders a play, each said once: ten minutes ahead, and when it starts', async (t) => {
  const { app, dann } = await studio(t);
  await multiplayer(app);
  await schedule(app.client, at(30 * MINUTE));
  const stream = await openStream(app.client);
  t.after(() => stream.close());
  // A browser with its bell on, one that keeps only the announcements, and
  // one its push service has forgotten.
  const KEYS = {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  subscribe(app.db, dann.id, { endpoint: 'https://push.example/on', ...KEYS });
  subscribe(app.db, dann.id, { endpoint: 'https://push.example/quiet', ...KEYS, announcementsOnly: true });
  subscribe(app.db, dann.id, { endpoint: 'https://push.example/gone', ...KEYS });
  const pushed = [];
  const push = { ...await makeKeys(), subject: 'mailto:a@example.com' };
  const fetcher = async (url) => {
    pushed.push(String(url));
    return { status: String(url).endsWith('/gone') ? 410 : 201 };
  };
  const say = (ms) => remind(app.db, app.broker, null, new Date(NOW + ms), fetcher);

  assert.equal(await say(0), 0, 'half an hour ahead is not yet');
  assert.equal(await say(30 * MINUTE - EARLY_MS - 1000), 0);
  assert.equal(await say(20 * MINUTE + 15 * 1000), 1, 'the next look after the ten-minute mark');
  const soon = await stream.waitFor((e) => e.event === 'play.soon');
  assert.deepEqual(soon.data, { project_slug: 'tag', title: 'Tag', body: 'Playing together in 10 minutes' });
  assert.equal(await say(22 * MINUTE), 0, 'said once');
  assert.equal(await say(30 * MINUTE), 1);
  const now = await stream.waitFor((e) => e.event === 'play.soon' && /now/.test(e.data.body));
  assert.equal(now.data.body, 'Playing together now — come and join');
  assert.equal(await say(31 * MINUTE), 0);

  // A play the studio was down for: its start is said if it is not long
  // gone, the early one never late, and one long gone not at all.
  await schedule(app.client, at(60 * MINUTE));
  assert.deepEqual(dueReminders(app.db, new Date(NOW + 62 * MINUTE)).map((r) => r.body), ['Playing together now — come and join']);
  await schedule(app.client, at(90 * MINUTE));
  assert.deepEqual(dueReminders(app.db, new Date(NOW + 101 * MINUTE)), []);

  // An archived game reminds nobody.
  await schedule(app.client, at(200 * MINUTE));
  app.db.prepare("UPDATE projects SET archived = 1 WHERE slug = 'tag'").run();
  assert.equal(await say(195 * MINUTE), 0);
  app.db.prepare("UPDATE projects SET archived = 0 WHERE slug = 'tag'").run();

  // Through web push: every browser whose bell is on, and the payload opens
  // the game's Overview. A play found with less than ten minutes to go says
  // how long it really is, and one browser's bad keys cost nobody else theirs.
  const [reminder] = dueReminders(app.db, new Date(NOW + 195 * MINUTE));
  assert.deepEqual(reminder, {
    slug: 'tag', title: 'Tag', body: 'Playing together in 5 minutes', mode: 'overview', chat: null,
  });
  const notAKey = Buffer.alloc(65);
  notAKey[0] = 4;
  subscribe(app.db, dann.id, { endpoint: 'https://push.example/broken', p256dh: notAKey.toString('base64url'), auth: KEYS.auth });
  assert.equal(await remind(app.db, app.broker, push, new Date(NOW + 200 * MINUTE), fetcher), 1);
  assert.deepEqual(pushed.sort(), ['https://push.example/gone', 'https://push.example/on'],
    'a bell that is off hears announcements only');
  assert.deepEqual(app.db.prepare('SELECT endpoint FROM push_subscriptions ORDER BY endpoint').all().map((r) => r.endpoint),
    ['https://push.example/broken', 'https://push.example/on', 'https://push.example/quiet'],
    'and a browser that is gone is forgotten');
});

test('the games page says when a published game is next played together, and who is in it now', async (t) => {
  const { app } = await studio(t);
  await multiplayer(app);
  const games = await startGames(app);
  t.after(() => games.close());
  assert.equal((await app.client.json('POST', '/api/projects/tag/publish', { body: { published: true } })).status, 200);
  const before = await (await games.client.get('/')).text();
  assert.doesNotMatch(before, /Playing together/);
  assert.doesNotMatch(before, /playing now/);

  const [play] = (await schedule(app.client, at(60 * MINUTE))).body.plays;
  const page = await (await games.client.get('/')).text();
  assert.ok(page.includes(`<a class="players" href="/tag/?room=play-${play.id}">Playing together `
    + `<time datetime="${play.at}">2026-12-21 13:00 UTC</time></a>`));
});
