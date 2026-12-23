// Rooms (server/rooms.js, spec/ §7): where a multiplayer game's players meet,
// driven with Node's own WebSocket client against the games listener — the
// three doors, what the studio keeps for a room, and its caps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import {
  setup, signIn, startGames, playerSignIn,
} from './helpers.js';
import {
  MAX_STATE_BYTES, MAX_OWN_BYTES, MAX_PLAYERS, MAX_ROOMS_A_GAME, WHY, voiceConfig,
} from '../server/rooms.js';
import {
  levelOf, gearLevels, playedTogether, makeGear, wearGear, listGear,
} from '../server/gear.js';

// The studio's real public/, so the library a game is given is the real one.
const PUBLIC = path.resolve(import.meta.dirname, '..', 'public');

async function studio(t, { library = true } = {}) {
  const app = await setup({ publicDir: PUBLIC });
  const games = await startGames(app);
  t.after(async () => {
    await games.close();
    await app.close();
  });
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tag', slug: 'tag' } });
  if (library) {
    const added = await app.client.json('POST', '/api/projects/tag/libraries', { body: { name: 'multiplayer' } });
    assert.equal(added.status, 200);
  }
  return { app, games };
}

// Somebody's browser on the game's page: every message kept, and `next`
// resolving with the first that fits — one that already came included.
function connect(games, client, query = '', { origin = games.base, slug = 'tag' } = {}) {
  const ws = new WebSocket(`${games.base.replace('http', 'ws')}/_rooms/${slug}${query}`, {
    headers: { origin, ...(client?.peek() ? { cookie: client.peek() } : {}) },
  });
  const got = [];
  const waiting = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    const at = waiting.findIndex((w) => w.fits(m));
    if (at === -1) got.push(m);
    else waiting.splice(at, 1)[0].resolve(m);
  };
  ws.onerror = () => {};
  return {
    ws,
    got,
    send: (m) => ws.send(JSON.stringify(m)),
    next(fits = () => true) {
      const at = got.findIndex(fits);
      if (at !== -1) return Promise.resolve(got.splice(at, 1)[0]);
      return new Promise((resolve) => { waiting.push({ fits, resolve }); });
    },
    closed: new Promise((resolve) => { ws.onclose = (e) => resolve(e.code); }),
  };
}

// An upgrade handed straight to the door, for what no client would send.
function fakeUpgrade(url) {
  const socket = {
    destroyed: false, ended: false, end() { socket.ended = true; }, destroy() { socket.destroyed = true; }, on() {},
  };
  return { req: { url, method: 'GET', headers: {} }, socket };
}

const player = (app, games, n) => playerSignIn(app, games, {
  email: `p${n}@example.com`, displayName: `Player ${n}`, alias: `Ace${n}`, client: games.newClient(),
});
const is = (t) => (m) => m.t === t;

test('⚠️ the three doors: a game with the library, its own origin, and signed in', async (t) => {
  const { app, games } = await studio(t);
  const pat = await player(app, games, 1);

  // No library: a person never said this game is one to play together.
  await app.client.json('POST', '/api/projects', { body: { name: 'Solo', slug: 'solo' } });
  assert.equal(await connect(games, pat, '', { slug: 'solo' }).closed, 1006);
  assert.equal(await connect(games, pat, '', { slug: 'nothing-here' }).closed, 1006);
  // Somebody else's page, with this player's cookie riding along.
  assert.equal(await connect(games, pat, '', { origin: 'http://evil.example' }).closed, 1006);
  assert.equal(await connect(games, pat, '', { origin: 'null' }).closed, 1006, 'a page with no origin of its own');
  assert.equal(await connect(games, pat, '?room=Not%20A%20Name').closed, 1006);

  // An address that is not one: refused, and the studio is still standing.
  const junk = fakeUpgrade('//');
  games.rooms.upgrade(junk.req, junk.socket, Buffer.alloc(0));
  assert.ok(junk.socket.destroyed || junk.socket.ended);

  // Nobody signed in: taken, told why, and closed with the code that says so.
  const stranger = connect(games, null);
  assert.deepEqual(await stranger.next(), { t: 'no', why: 'sign-in' });
  assert.equal(await stranger.closed, WHY['sign-in']);
  // Nor somebody taken out of the studio, whose cookie is still in a browser.
  const gone = await player(app, games, 9);
  app.db.prepare("UPDATE users SET deleted = 1 WHERE email = 'p9@example.com'").run();
  assert.deepEqual(await connect(games, gone).next(), { t: 'no', why: 'sign-in' });

  const inside = connect(games, pat);
  const welcome = await inside.next(is('welcome'));
  assert.equal(welcome.room, 'open-1');
  assert.equal(welcome.max, MAX_PLAYERS);
  assert.equal(games.rooms.playing(app.db.prepare("SELECT id FROM projects WHERE slug = 'tag'").get().id), 1);
});

test('the studio keeps the room: who is here, what each said, what all share', async (t) => {
  const { app, games } = await studio(t);
  const [one, two, three] = await Promise.all([1, 2, 3].map((n) => player(app, games, n)));
  const id = (n) => app.db.prepare('SELECT id FROM users WHERE email = ?').get(`p${n}@example.com`).id;

  const a = connect(games, one);
  const first = await a.next(is('welcome'));
  assert.equal(first.you, id(1));
  assert.equal(first.host, id(1), 'whoever came first runs the room');
  assert.deepEqual(first.players.map((p) => [p.id, p.name]), [[id(1), 'Ace1']], '⚠️ an alias, never a name');
  assert.deepEqual(first.state, {});
  assert.deepEqual(Object.keys(first.players[0].avatar).sort(), ['body', 'hair', 'head', 'legs', 'levels', 'versions']);

  a.send({ t: 'me', s: { x: 1, y: 2 } });
  a.send({ t: 'set', s: { round: 1, coin3: { x: 5 } } });
  assert.deepEqual(await a.next(is('set')), { t: 'set', s: { round: 1, coin3: { x: 5 } }, by: id(1) },
    'what all share comes back to whoever set it, in its place in the order');

  // Somebody who joins late is handed the game as it stands.
  const b = connect(games, two);
  const second = await b.next(is('welcome'));
  assert.equal(second.host, id(1));
  assert.deepEqual(second.state, { round: 1, coin3: { x: 5 } });
  assert.deepEqual(second.players.map((p) => [p.id, p.state]), [[id(1), { x: 1, y: 2 }], [id(2), {}]]);
  assert.deepEqual((await a.next(is('join'))).p, { ...second.players[1] });

  // A player's own is theirs: merged, a null taking a key away, told to the others only.
  b.send({ t: 'me', s: { x: 9 } });
  b.send({ t: 'me', s: { x: null, hp: 3 } });
  assert.deepEqual(await a.next(is('me')), { t: 'me', id: id(2), s: { x: 9 } });
  assert.deepEqual(await a.next(is('me')), { t: 'me', id: id(2), s: { x: null, hp: 3 } });
  b.send({ t: 'set', s: { coin3: null, round: 2 } });
  await a.next(is('set'));
  await b.next(is('set'));

  // What just happened goes to everybody else, or to one.
  const c = connect(games, three);
  const third = await c.next(is('welcome'));
  assert.deepEqual(third.state, { round: 2 });
  assert.deepEqual(third.players.map((p) => p.state), [{ x: 1, y: 2 }, { hp: 3 }, {}]);
  a.send({ t: 'say', e: 'boom', d: { x: 4 } });
  a.send({ t: 'say', e: 'gift', d: 1, to: id(3) });
  a.send({ t: 'say', e: 'done' });
  assert.deepEqual(await b.next(is('say')), { t: 'say', e: 'boom', d: { x: 4 }, from: id(1) });
  assert.deepEqual(await c.next(is('say')), { t: 'say', e: 'boom', d: { x: 4 }, from: id(1) });
  assert.deepEqual(await c.next(is('say')), { t: 'say', e: 'gift', d: 1, from: id(1) });
  assert.deepEqual(await b.next(is('say')), { t: 'say', e: 'done', d: null, from: id(1) }, 'the gift was not b\'s');
  assert.equal(a.got.filter(is('say')).length, 0, 'never back to whoever said it');

  // The host leaves: the next one in is the host, and the room goes on.
  a.ws.close();
  assert.deepEqual(await b.next(is('leave')), { t: 'leave', id: id(1), host: id(2) });
  b.send({ t: 'say', e: 'still here' });
  assert.equal((await c.next((m) => m.e === 'still here')).from, id(2));
});

test('seats: a room fills, the next opens, and an account has one seat', async (t) => {
  const { app, games } = await studio(t);
  const [one, two, three] = await Promise.all([1, 2, 3].map((n) => player(app, games, n)));

  // Whoever opens a room says how many it seats.
  const a = connect(games, one, '?max=2');
  const b = connect(games, two, '?max=2');
  assert.equal((await a.next(is('welcome'))).max, 2);
  assert.equal((await b.next(is('welcome'))).room, 'open-1');
  const c = connect(games, three, '?max=2');
  assert.equal((await c.next(is('welcome'))).room, 'open-2', 'the open room was full');

  // A room asked for by name is that room or nothing. ⚠️ And an account has
  // one seat in a game: taking this one gives up the one it had.
  const d = connect(games, one, '?room=saturday&max=1');
  assert.equal((await d.next(is('welcome'))).room, 'saturday');
  assert.deepEqual(await a.next(is('no')), { t: 'no', why: 'elsewhere' });
  assert.equal(await a.closed, WHY.elsewhere);
  const e = connect(games, two, '?room=saturday');
  assert.deepEqual(await e.next(), { t: 'no', why: 'full' });
  assert.equal(await e.closed, WHY.full);
  assert.equal(b.ws.readyState, WebSocket.OPEN, 'refused a full room, the seat they had is still theirs');

  // The same account in another tab takes its seat over, full room or not.
  const again = connect(games, one, '?room=saturday');
  assert.equal((await again.next(is('welcome'))).players.length, 1);
  assert.deepEqual(await d.next(is('no')), { t: 'no', why: 'elsewhere' });
  assert.equal(await d.closed, WHY.elsewhere);

  // ⚠️ So one account cannot hold every room a game may have: each one it
  // leaves is empty, and an empty one makes way at the cap.
  let last = again;
  for (let i = 0; i < MAX_ROOMS_A_GAME + 2; i += 1) {
    last = connect(games, one, `?room=hop-${i}`);
    assert.equal((await last.next()).t, 'welcome', `room ${i}`);
  }
  const fresh = connect(games, three, '?room=somewhere-new');
  assert.equal((await fresh.next()).t, 'welcome');

  // Somebody taken out of the studio is out of the room within the minute.
  app.db.prepare('UPDATE users SET deleted = 1 WHERE email = ?').run('p3@example.com');
  games.rooms.tick();
  assert.equal(fresh.ws.readyState, WebSocket.OPEN, 'not before the minute');
  // (A tick is a ping too: a beat for its answer, or that is why it goes.)
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61 * 1000 });
  games.rooms.tick();
  assert.equal(await fresh.closed, WHY['sign-in']);
});

test('⚠️ a room is capped: its state, a player\'s own, and how fast anybody talks', async (t) => {
  const { app, games } = await studio(t);
  const [one, two] = await Promise.all([1, 2].map((n) => player(app, games, n)));
  const a = connect(games, one);
  const b = connect(games, two);
  await a.next(is('welcome'));
  await b.next(is('welcome'));

  // One message is at most 16 KB, so a room fills a piece at a time.
  const piece = 'x'.repeat(15000);
  const fits = Math.floor(MAX_STATE_BYTES / 15010);
  a.send({ t: 'set', s: { fine: 1 } });
  for (let i = 0; i < fits; i += 1) a.send({ t: 'set', s: { [`k${i}`]: piece } });
  a.send({ t: 'set', s: { fine: 2, over: piece } });
  assert.match((await a.next(is('oops'))).why, /64 KB/);
  a.send({ t: 'me', s: { big: 'x'.repeat(MAX_OWN_BYTES) } });
  assert.match((await a.next(is('oops'))).why, /4 KB/);
  // ⚠️ A name that is no key at all: it would be what the state *is*.
  a.ws.send('{"t":"set","s":{"__proto__":{"polluted":true},"sneaked":1}}');
  assert.match((await a.next(is('oops'))).why, /64 KB/);
  // Nothing of a patch that did not fit was kept, and nobody else heard it.
  // Taking a key away makes room again.
  a.send({ t: 'set', s: { k0: null, after: piece } });
  await b.next((m) => m.t === 'set' && m.s.after);
  assert.equal(b.got.filter(is('me')).length, 0);
  assert.equal(b.got.filter((m) => m.t === 'set' && m.s.over).length, 0);
  const late = connect(games, await player(app, games, 3));
  const { state } = await late.next(is('welcome'));
  assert.equal(state.fine, 1);
  assert.deepEqual(Object.keys(state).sort(), ['after', 'fine', 'k1', 'k2', 'k3']);
  assert.equal(state.polluted, undefined);

  // What is not a message is not answered, and does not end anything.
  a.ws.send('not json');
  a.ws.send(JSON.stringify({ t: 'set', s: [1, 2] }));
  a.ws.send(JSON.stringify({ t: 'say', e: 'x'.repeat(41) }));
  a.ws.send(JSON.stringify({ t: 'nonsense' }));

  // A flood: a burst gets through and the rest is dropped, not queued.
  for (let i = 0; i < 400; i += 1) a.send({ t: 'say', e: 'spam', d: i });
  a.send({ t: 'say', e: 'last' });
  await new Promise((resolve) => { setTimeout(resolve, 150); });
  const heard = b.got.filter((m) => m.e === 'spam').length;
  assert.ok(heard >= 100 && heard < 200, `${heard} of 400 got through`);
  // Whoever sent it is told, once: the library is waiting for its own back.
  assert.equal(a.got.filter(is('oops')).length, 1);
  assert.match(a.got.find(is('oops')).why, /too much at once/);

  // ⚠️ And by weight: the biggest message a seat may send, as fast as it
  // may, was 1.9 MB in one burst to every other seat — and a reader a
  // megabyte behind is dropped, so one seat could empty its room.
  const big = 'x'.repeat(15 * 1024);
  for (let i = 0; i < 30; i += 1) b.send({ t: 'say', e: 'big', d: big });
  await new Promise((resolve) => { setTimeout(resolve, 150); });
  const heavy = a.got.filter((m) => m.e === 'big').length;
  assert.ok(heavy >= 7 && heavy <= 9, `${heavy} of 30 big ones got through`);
  assert.equal(b.got.filter(is('oops')).length, 1);
});

test('⚠️ voice is the operator\'s switch: on with no server named, off when they say so, and every welcome says which', async (t) => {
  assert.deepEqual(voiceConfig({}), [], 'on, for players on one network, and nobody outside is told');
  assert.deepEqual(voiceConfig({ VOICE_ICE_SERVERS: ' ' }), []);
  assert.deepEqual(voiceConfig({ VOICE_ICE_SERVERS: '[]' }), []);
  assert.equal(voiceConfig({ VOICE_ICE_SERVERS: 'off' }), null);
  assert.equal(voiceConfig({ VOICE_ICE_SERVERS: ' OFF ' }), null);
  assert.deepEqual(voiceConfig({ VOICE_ICE_SERVERS: '[{"urls":"stun:stun.example:3478"}]' }), [{ urls: 'stun:stun.example:3478' }]);
  t.mock.method(console, 'error', () => {});
  assert.equal(voiceConfig({ VOICE_ICE_SERVERS: 'stun:stun.example' }), null, 'meant something, unclear what: off, and said');
  assert.equal(voiceConfig({ VOICE_ICE_SERVERS: '{"urls":"x"}' }), null);
  assert.equal(voiceConfig({ VOICE_ICE_SERVERS: 'false' }), null);
  assert.equal(console.error.mock.callCount(), 3);

  const { app, games } = await studio(t);
  const pat = await player(app, games, 1);
  assert.equal((await connect(games, pat).next(is('welcome'))).voice, null);
  const loud = await startGames(app, { rooms: { voice: [{ urls: 'stun:stun.example:3478' }] } });
  t.after(() => loud.close());
  const there = loud.newClient();
  there.use(pat.peek());
  assert.deepEqual((await connect(loud, there).next(is('welcome'))).voice, [{ urls: 'stun:stun.example:3478' }]);
});

// A real PNG of a size, as the pixel editor saves one.
function png(width, height) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc((width * 4 + 1) * height))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// A room's name outlives the room: `?room=play-7` is asked for again after a
// restart, or after everybody was gone a minute, and what answers holds
// nothing. The library sets a room up on "ready", so it has to be able to
// tell — and a name alone cannot.
test('⚠️ a welcome says which making of the room it is, and a room made again says another', async (t) => {
  const { app, games } = await studio(t);
  const [one, two] = await Promise.all([1, 2].map((n) => player(app, games, n)));
  let clock = Date.now();
  const timed = await startGames(app, { rooms: { now: () => clock } });
  t.after(() => timed.close());
  const cookies = (client) => { const c = timed.newClient(); c.use(client.peek()); return c; };
  const beat = () => new Promise((resolve) => { setTimeout(resolve, 30); });

  const a = connect(timed, cookies(one), '?room=den');
  const first = await a.next(is('welcome'));
  assert.equal(typeof first.born, 'string');
  a.send({ t: 'set', s: { round: 3 } });
  await a.next(is('set'));
  const b = connect(timed, cookies(two), '?room=den');
  assert.equal((await b.next(is('welcome'))).born, first.born, 'one room, one making');

  // Everybody gone, and back within the minute: the same room, as it was.
  a.ws.close();
  b.ws.close();
  await beat();
  clock += 30 * 1000;
  timed.rooms.tick();
  const back = connect(timed, cookies(one), '?room=den');
  const kept = await back.next(is('welcome'));
  assert.equal(kept.born, first.born);
  assert.equal(kept.state.round, 3);

  // Gone for longer: the name is given to a new room, which says so.
  back.ws.close();
  await beat();
  clock += 61 * 1000;
  timed.rooms.tick();
  const later = connect(timed, cookies(one), '?room=den');
  const remade = await later.next(is('welcome'));
  assert.notEqual(remade.born, first.born);
  assert.deepEqual(remade.state, {});
});

// The catalog's *Playing now* list (server/games.js): every room somebody is
// in, of a game the catalog lists, with who is in it and a way in.
const playingNow = async (client) => {
  const res = await client.json('GET', '/_playing');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  return res.body.rooms;
};

test('⚠️ who is playing now: every room somebody is in, to a signed-in player and nobody else', async (t) => {
  const { app, games } = await studio(t);
  const [one, two, three] = await Promise.all([1, 2, 3].map((n) => player(app, games, n)));
  const tag = app.db.prepare("SELECT id FROM projects WHERE slug = 'tag'").get().id;
  assert.deepEqual(games.rooms.list(), []);

  const a = connect(games, one, '?room=den&max=2');
  await a.next(is('welcome'));
  const b = connect(games, two, '?room=den');
  await b.next(is('welcome'));
  const c = connect(games, three, '?max=4');
  await c.next(is('welcome'));
  assert.deepEqual(games.rooms.list(), [
    { game: tag, room: 'den', players: ['Ace1', 'Ace2'], max: 2, mine: false },
    { game: tag, room: 'open-1', players: ['Ace3'], max: 4, mine: false },
  ], 'host first, and a seat\'s name is its alias');

  // ⚠️ An unpublished game is not on the catalog, so nor are its rooms.
  assert.deepEqual(await playingNow(one), []);
  await app.client.json('POST', '/api/projects/tag/publish', { body: { published: true } });
  const row = { slug: 'tag', name: 'Tag', icon: false };
  assert.deepEqual(await playingNow(one), [
    { ...row, room: 'den', players: ['Ace1', 'Ace2'], max: 2, full: true, mine: true },
    { ...row, room: 'open-1', players: ['Ace3'], max: 4, full: false, mine: false },
  ]);
  // The room you are in is yours, and nobody else's is.
  assert.deepEqual((await playingNow(three)).map((r) => r.mine), [false, true]);

  // ⚠️ The page is public, and the people here are kids: signed out, an empty
  // list — never a refusal, which would say there is something to see — and
  // nothing on the page.
  assert.deepEqual(await games.client.json('GET', '/_playing').then((r) => r.body), { rooms: [] });
  const outside = await (await games.client.get('/')).text();
  assert.doesNotMatch(outside, /Playing now|class="playing"|_playing|Ace\d/);

  // Everybody gone: off the list, and the page is as it was.
  for (const s of [a, b, c]) s.ws.close();
  await Promise.all([a, b, c].map((s) => s.closed));
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  assert.deepEqual(games.rooms.list(), []);
  assert.deepEqual(await playingNow(one), []);
  assert.doesNotMatch(await (await one.get('/')).text(), /class="playing"/);
});

test('the catalog draws who is playing now: escaped, a Join into the room, Full where there is no seat, no way into your own', async (t) => {
  const { app, games } = await studio(t);
  await app.client.json('POST', '/api/projects/tag/publish', { body: { published: true } });
  await app.client.json('PATCH', '/api/projects/tag', { body: { name: '<b>Tag</b>' } });
  await app.client.json('PUT', '/api/projects/tag/files/icon.png', { rawBody: 'not really a png' });
  const one = await player(app, games, 1);
  const zed = await playerSignIn(app, games, {
    email: 'zed@example.com', displayName: 'Zed', alias: '<i>Z</i>', client: games.newClient(),
  });
  const two = await player(app, games, 2);

  const a = connect(games, one, '?room=den&max=2');
  await a.next(is('welcome'));
  const b = connect(games, zed, '?room=den');
  await b.next(is('welcome'));
  const c = connect(games, two, '?room=big-room');
  await c.next(is('welcome'));

  // Somebody in neither room: one is full, the other has a way in.
  const four = await player(app, games, 4);
  const bannerOf = (text) => text.slice(text.indexOf('<section class="playing"'), text.indexOf('</section>'));
  const page = await (await four.get('/')).text();
  const banner = bannerOf(page);
  assert.ok(banner.length > 0);
  assert.ok(page.indexOf(banner) < page.indexOf('<p class="tag">'), 'over the games');
  assert.doesNotMatch(page, /<b>Tag|<i>Z/);
  assert.ok(banner.includes('<li><span class="what"><span class="game"><img class="badge" src="/tag/icon.png" alt="">'
    + '&lt;b&gt;Tag&lt;/b&gt;</span><span class="who">Ace1, &lt;i&gt;Z&lt;/i&gt;</span></span>'
    + '<span class="full">Full</span></li>'));
  assert.ok(banner.includes('<span class="who">Ace2</span></span><a class="join" href="/tag/?room=big-room">Join</a></li>'));
  assert.doesNotMatch(banner, /room=den/, 'a room with no seat free has no way in');

  // ⚠️ Your own room has no Join — a second way in would take your seat from
  // the tab you are playing in — and says so even when it is full.
  const mine = bannerOf(await (await two.get('/')).text());
  assert.ok(mine.includes('<span class="who">Ace2</span></span><span class="mine">You’re in</span></li>'));
  assert.doesNotMatch(mine, /room=big-room/);
  assert.match(bannerOf(await (await one.get('/')).text()), /&lt;i&gt;Z&lt;\/i&gt;<\/span><\/span><span class="mine">You’re in<\/span>/);

  // The page keeps it current with a script of its own: one that parses.
  const [, script] = /<script>([\s\S]*?)<\/script>/.exec(page);
  assert.match(script, /fetch\('\/_playing'\)/);
  assert.doesNotThrow(() => new vm.Script(script));
  assert.doesNotMatch(script, /innerHTML/);

  // ⚠️ An archived game is off the catalog, and its rooms with it.
  app.db.prepare("UPDATE projects SET archived = 1 WHERE slug = 'tag'").run();
  assert.deepEqual(await playingNow(one), []);
  assert.doesNotMatch(await (await one.get('/')).text(), /class="playing"/);
});

test('gear levels up with the minutes its owner plays together in it', async (t) => {
  assert.deepEqual([0, 4, 5, 19, 20, 45, 80, 500].map(levelOf), [1, 1, 2, 2, 3, 4, 5, 11]);

  const { app, games } = await studio(t);
  const [one, two] = await Promise.all([1, 2].map((n) => player(app, games, n)));
  const id = (n) => app.db.prepare('SELECT id FROM users WHERE email = ?').get(`p${n}@example.com`).id;
  const hat = makeGear(app.db, id(1), { slot: 'head', name: 'Hat', bytes: png(32, 32) });
  const spare = makeGear(app.db, id(1), { slot: 'body', name: 'Coat', bytes: png(32, 28) });
  wearGear(app.db, id(1), { head: hat.id });
  assert.deepEqual(gearLevels(app.db, id(1)), { head: 1 });

  for (let i = 0; i < 5; i += 1) playedTogether(app.db, id(1));
  assert.deepEqual(gearLevels(app.db, id(1)), { head: 2 }, 'five minutes in it');
  const mine = listGear(app.db, id(1));
  assert.equal(mine.find((g) => g.id === hat.id).level, 2);
  assert.equal(mine.find((g) => g.id === spare.id).level, 1, 'only what was worn');
  assert.equal(listGear(app.db, id(2)).find((g) => g.id === hat.id).level, 1, 'a level is its owner\'s own');

  // In a room: the avatar says its levels, and a minute counts for whoever
  // did something in it with somebody else there.
  let clock = Date.now();
  const timed = await startGames(app, { rooms: { now: () => clock } });
  t.after(() => timed.close());
  const cookies = (client) => { const c = timed.newClient(); c.use(client.peek()); return c; };
  const a = connect(timed, cookies(one));
  const welcome = await a.next(is('welcome'));
  assert.deepEqual(welcome.players[0].avatar.levels, { head: 2 });
  assert.equal(welcome.players[0].level, 2);

  const xp = () => app.db.prepare('SELECT xp FROM gear_owned WHERE user_id = ? AND gear_id = ?').get(id(1), hat.id).xp;
  a.send({ t: 'me', s: { x: 1 } });
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  clock += 61 * 1000;
  timed.rooms.tick();
  assert.equal(xp(), 5, 'alone in a room is not playing together');

  const b = connect(timed, cookies(two));
  await b.next(is('welcome'));
  a.send({ t: 'me', s: { x: 2 } });
  await b.next(is('me'));
  clock += 61 * 1000;
  timed.rooms.tick();
  assert.equal(xp(), 6);
  // A tick is a ping too, and a seat that has not answered the last is let
  // go: a beat for the answers, or the room is empty and proves nothing.
  const beat = () => new Promise((resolve) => { setTimeout(resolve, 30); });
  await beat();
  clock += 61 * 1000;
  timed.rooms.tick();
  assert.equal(xp(), 6, 'a minute nothing was done in is not played');
  assert.equal(timed.rooms.playing(app.db.prepare('SELECT id FROM projects WHERE slug = ?').get('tag').id), 2);

  // ⚠️ The ticks are 25 s apart, and a minute is still a minute: five in five.
  for (let i = 0; i < 12; i += 1) {
    a.send({ t: 'me', s: { x: 10 + i } });
    await beat();
    clock += 25 * 1000;
    timed.rooms.tick();
  }
  assert.equal(xp(), 11);

  // ⚠️ A minute an account, not a minute a seat: in two games at once it is
  // still one minute played — and a game's own code can open the other seat.
  await app.client.json('POST', '/api/projects', { body: { name: 'Chase', slug: 'chase' } });
  await app.client.json('POST', '/api/projects/chase/libraries', { body: { name: 'multiplayer' } });
  const a2 = connect(timed, cookies(one), '', { slug: 'chase' });
  await a2.next(is('welcome'));
  const b2 = connect(timed, cookies(two), '', { slug: 'chase' });
  await b2.next(is('welcome'));
  a.send({ t: 'me', s: { x: 99 } });
  a2.send({ t: 'me', s: { x: 99 } });
  await b2.next(is('me'));
  await beat();
  clock += 61 * 1000;
  timed.rooms.tick();
  assert.equal(xp(), 12);
});
