// Playtimes (server/playtimes.js, spec/ §6): a time a multiplayer game will
// be played together, who may set and call one off, where it shows, and the
// two reminders that get people there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  setup, signIn, startGames, openStream, playerSignIn,
} from './helpers.js';
import {
  remind, dueReminders, EARLY_MS, PLAYTIMES_A_GAME, DAYS_AHEAD,
} from '../server/playtimes.js';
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
const set = (client, when, slug = 'tag') => client.json('POST', `/api/projects/${slug}/playtimes`, { body: { at: when } });

test('a playtime is a time for a game that can be played together', async (t) => {
  const { app, dann } = await studio(t);
  assert.equal((await set(app.client, at(60 * MINUTE))).status, 409, 'not a game to play together yet');
  await multiplayer(app);

  for (const bad of [undefined, 'soon', at(-MINUTE), at((DAYS_AHEAD + 1) * 24 * 60 * MINUTE)]) {
    assert.equal((await set(app.client, bad)).status, 400, String(bad));
  }
  const stream = await openStream(app.client);
  t.after(() => stream.close());
  const made = await set(app.client, at(3 * 60 * MINUTE));
  assert.equal(made.status, 201);
  const [playtime] = made.body.playtimes;
  assert.deepEqual(playtime, {
    // ⚠️ No room of its own: it is played in the game's (2027-01-01).
    id: playtime.id, at: at(3 * 60 * MINUTE), made_by: dann.id, maker: 'Dann',
    // Whoever names a time is in for it.
    going: [{ id: dann.id, name: 'Dann' }],
  });
  const told = await stream.waitFor((e) => e.event === 'playtimes.changed');
  assert.deepEqual(told.data, { project_slug: 'tag', playtimes: [playtime] });

  // Soonest first, on the open game, and listed until an hour after it began.
  await set(app.client, at(60 * MINUTE));
  const open = () => app.client.json('GET', '/api/projects/tag').then((r) => r.body.playtimes.map((p) => p.at));
  assert.deepEqual(await open(), [at(60 * MINUTE), at(3 * 60 * MINUTE)]);
  t.mock.timers.setTime(NOW + 119 * MINUTE);
  assert.equal((await open()).length, 2, 'the first is on now');
  t.mock.timers.setTime(NOW + 121 * MINUTE);
  assert.deepEqual(await open(), [at(3 * 60 * MINUTE)]);

  for (let i = 1; i < PLAYTIMES_A_GAME; i += 1) assert.equal((await set(app.client, at((200 + i) * MINUTE))).status, 201);
  assert.equal((await set(app.client, at(400 * MINUTE))).status, 409, 'ten coming is enough');
});

test('anybody sets a playtime; whoever set it, or an editor, calls it off', async (t) => {
  const { app } = await studio(t);
  await multiplayer(app);
  // Dann's game, editors only.
  await app.client.json('POST', '/api/projects/tag/open', { body: { open_edit: false } });
  const robin = app.newClient();
  await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  const sam = app.newClient();
  await signIn(app, { email: 'sam@example.com', displayName: 'Sam', client: sam });

  const theirs = await set(robin, at(60 * MINUTE));
  assert.equal(theirs.status, 201, 'asking people to a game changes nothing of it');
  const [playtime] = theirs.body.playtimes;
  assert.equal(playtime.maker, 'Robin');
  assert.equal((await sam.json('DELETE', `/api/projects/tag/playtimes/${playtime.id}`)).status, 403);
  assert.equal((await robin.json('DELETE', '/api/projects/tag/playtimes/999')).status, 404);
  assert.deepEqual((await robin.json('DELETE', `/api/projects/tag/playtimes/${playtime.id}`)).body, { playtimes: [] });

  const again = (await set(robin, at(60 * MINUTE))).body.playtimes[0];
  assert.equal((await app.client.json('DELETE', `/api/projects/tag/playtimes/${again.id}`)).status, 200, 'the game\'s editor');
});

test('anybody says they are in, and takes it back; it is told to everybody with the game open', async (t) => {
  const { app, dann } = await studio(t);
  await multiplayer(app);
  // Dann's game, editors only: being in for a playtime changes nothing of it.
  await app.client.json('POST', '/api/projects/tag/open', { body: { open_edit: false } });
  const robin = app.newClient();
  const robinIs = await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  const [playtime] = (await set(app.client, at(60 * MINUTE))).body.playtimes;
  const going = (client, method, id = playtime.id) => client.json(method, `/api/projects/tag/playtimes/${id}/going`);
  const who = (res) => res.body.playtimes[0].going.map((g) => g.name);

  const stream = await openStream(app.client);
  t.after(() => stream.close());
  const said = await going(robin, 'PUT');
  assert.equal(said.status, 200);
  assert.deepEqual(who(said), ['Dann', 'Robin'], 'in the order they said so');
  const told = await stream.waitFor((e) => e.event === 'playtimes.changed');
  assert.deepEqual(told.data.playtimes[0].going, [{ id: dann.id, name: 'Dann' }, { id: robinIs.id, name: 'Robin' }]);

  assert.deepEqual(who(await going(robin, 'PUT')), ['Dann', 'Robin'], 'said twice is said once');
  assert.deepEqual(who(await going(robin, 'DELETE')), ['Dann']);
  assert.deepEqual(who(await going(app.client, 'DELETE')), [], 'whoever set it may be out of it too');
  assert.equal((await going(robin, 'PUT', 999)).status, 404);
  assert.equal((await app.newClient().json('PUT', `/api/projects/tag/playtimes/${playtime.id}/going`)).status, 401);

  // Called off, it takes who was going with it.
  await going(robin, 'PUT');
  await app.client.json('DELETE', `/api/projects/tag/playtimes/${playtime.id}`);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM playtime_goers').get().c, 0);
});

// The sidebar's list (public/sidebar.js): everybody is asked to every
// playtime, so everybody is told of each, whichever game they have open.
test('every playtime coming in the studio is one list, soonest first, with its game', async (t) => {
  const { app, dann } = await studio(t);
  await multiplayer(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Sky Hop', slug: 'hop' } });
  await app.client.json('POST', '/api/projects/hop/libraries', { body: { name: 'multiplayer' } });
  await set(app.client, at(3 * 60 * MINUTE));
  await set(app.client, at(60 * MINUTE), 'hop');
  await set(app.client, at(26 * 60 * MINUTE));

  const robin = app.newClient();
  await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  const coming = await robin.json('GET', '/api/playtimes');
  assert.equal(coming.status, 200);
  assert.deepEqual(
    coming.body.map((p) => [p.slug, p.name, p.at, p.going.map((g) => g.id)]),
    [
      ['hop', 'Sky Hop', at(60 * MINUTE), [dann.id]],
      ['tag', 'Tag', at(3 * 60 * MINUTE), [dann.id]],
      ['tag', 'Tag', at(26 * 60 * MINUTE), [dann.id]],
    ],
  );
  assert.equal('room' in coming.body[0], false);
  assert.equal((await app.newClient().json('GET', '/api/playtimes')).status, 401, 'signed in or nothing');

  // Gone an hour after it began, as on its game; and never an archived game's.
  t.mock.timers.setTime(NOW + 121 * MINUTE);
  assert.deepEqual((await robin.json('GET', '/api/playtimes')).body.map((p) => p.slug), ['tag', 'tag']);
  app.db.prepare("UPDATE projects SET archived = 1 WHERE slug = 'tag'").run();
  assert.deepEqual((await robin.json('GET', '/api/playtimes')).body, []);
});

test('⚠️ two reminders a playtime, each said once: ten minutes ahead, and when it starts', async (t) => {
  const { app, dann } = await studio(t);
  await multiplayer(app);
  await set(app.client, at(30 * MINUTE));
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
  const kept = [];
  const fetcher = async (url, { headers, signal }) => {
    pushed.push(String(url));
    kept.push(headers.TTL);
    assert.ok(signal, 'a push service that never answers is not waited on for ever');
    return { status: String(url).endsWith('/gone') ? 410 : 201 };
  };
  const say = (ms) => remind(app.db, app.broker, null, new Date(NOW + ms), fetcher);

  assert.equal(await say(0), 0, 'half an hour ahead is not yet');
  assert.equal(await say(30 * MINUTE - EARLY_MS - 1000), 0);
  assert.equal(await say(20 * MINUTE + 15 * 1000), 1, 'the next look after the ten-minute mark');
  const soon = await stream.waitFor((e) => e.event === 'playtime.soon');
  assert.deepEqual(soon.data, { project_slug: 'tag', title: 'Tag', body: 'Playtime in 10 minutes' });
  assert.equal(await say(22 * MINUTE), 0, 'said once');
  assert.equal(await say(30 * MINUTE), 1);
  const now = await stream.waitFor((e) => e.event === 'playtime.soon' && /now/.test(e.data.body));
  assert.equal(now.data.body, 'Playtime now — come and join');
  assert.equal(await say(31 * MINUTE), 0);

  // A playtime the studio was down for: its start is said if it is not long
  // gone, the early one never late, and one long gone not at all.
  await set(app.client, at(60 * MINUTE));
  assert.deepEqual(dueReminders(app.db, new Date(NOW + 62 * MINUTE)).map((r) => r.body), ['Playtime now — come and join']);
  await set(app.client, at(90 * MINUTE));
  assert.deepEqual(dueReminders(app.db, new Date(NOW + 101 * MINUTE)), []);

  // An archived game reminds nobody.
  await set(app.client, at(200 * MINUTE));
  app.db.prepare("UPDATE projects SET archived = 1 WHERE slug = 'tag'").run();
  assert.equal(await say(195 * MINUTE), 0);
  app.db.prepare("UPDATE projects SET archived = 0 WHERE slug = 'tag'").run();

  // Through web push: every browser whose bell is on, and the payload opens
  // the game's Overview. A playtime found with less than ten minutes to go
  // says how long it really is, and one browser's bad keys cost nobody else
  // theirs.
  const [reminder] = dueReminders(app.db, new Date(NOW + 195 * MINUTE));
  assert.deepEqual(reminder, {
    slug: 'tag', title: 'Tag', body: 'Playtime in 5 minutes', mode: 'overview', chat: null,
  });
  const notAKey = Buffer.alloc(65);
  notAKey[0] = 4;
  subscribe(app.db, dann.id, { endpoint: 'https://push.example/broken', p256dh: notAKey.toString('base64url'), auth: KEYS.auth });
  assert.equal(await remind(app.db, app.broker, push, new Date(NOW + 200 * MINUTE), fetcher), 1);
  assert.deepEqual(pushed.sort(), ['https://push.example/gone', 'https://push.example/on'],
    'a bell that is off hears announcements only');
  assert.deepEqual(kept, ['600', '600'], 'kept ten minutes for a phone that is off, not four hours');
  assert.deepEqual(app.db.prepare('SELECT endpoint FROM push_subscriptions ORDER BY endpoint').all().map((r) => r.endpoint),
    ['https://push.example/broken', 'https://push.example/on', 'https://push.example/quiet'],
    'and a browser that is gone is forgotten');
});

test('⚠️ the games page says a game\'s next playtime to somebody signed in, and to nobody else', async (t) => {
  const { app } = await studio(t);
  await multiplayer(app);
  const games = await startGames(app);
  t.after(() => games.close());
  assert.equal((await app.client.json('POST', '/api/projects/tag/publish', { body: { published: true } })).status, 200);
  const pat = await playerSignIn(app, games, {
    email: 'pat@example.com', displayName: 'Pat', alias: 'Ace', client: games.newClient(),
  });
  const before = await (await pat.get('/')).text();
  assert.doesNotMatch(before, /Playtime/);
  assert.doesNotMatch(before, /playing now/);

  const [playtime] = (await set(app.client, at(60 * MINUTE))).body.playtimes;
  const page = await (await pat.get('/')).text();
  // The way into the game, which is where a playtime is played.
  assert.ok(page.includes('<a class="players" href="/tag/">Playtime '
    + `<time datetime="${playtime.at}">2026-12-21 13:00 UTC</time></a>`));
  // ⚠️ The page is public: when the kids here will be online is not.
  assert.doesNotMatch(await (await games.client.get('/')).text(), /Playtime/);
});
