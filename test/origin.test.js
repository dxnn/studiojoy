import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn } from './helpers.js';
import { hostnameFrom, gamesUrlFrom } from '../server/http/origin.js';

const req = (host) => ({ headers: host === undefined ? {} : { host } });

test('the hostname comes out of Host with any port dropped', () => {
  assert.equal(hostnameFrom('chunk.local:8100'), 'chunk.local');
  assert.equal(hostnameFrom('chunk.local'), 'chunk.local');
  assert.equal(hostnameFrom('localhost:8100'), 'localhost');
  assert.equal(hostnameFrom('192.168.1.7:8100'), '192.168.1.7');
  assert.equal(hostnameFrom('studio.example.com'), 'studio.example.com');
  // A fully-qualified Host may carry a trailing dot.
  assert.equal(hostnameFrom('studio.example.com.'), 'studio.example.com');
});

test('a bracketed IPv6 literal keeps its brackets', () => {
  assert.equal(hostnameFrom('[::1]:8100'), '[::1]');
  assert.equal(hostnameFrom('[::1]'), '[::1]');
  assert.equal(hostnameFrom('[2001:db8::7]:8100'), '[2001:db8::7]');
});

// ⚠️ Host is client-controlled, and whatever survives this lands in a URL the
// studio hands the browser. Anything that isn't a plain hostname is refused.
test('a Host that is not a plausible hostname is refused', () => {
  const bad = [
    '', ':8100', '.', '..', 'a..b', '-lead.example', 'trail-.example',
    'has space', 'evil.com/path', 'user@evil.com',
    'name_underscore', '[bad', '[fe80::1%25eth0]', 'x\ty',
  ];
  for (const host of bad) {
    assert.equal(hostnameFrom(host), null, `${JSON.stringify(host)} must be refused`);
  }
  assert.equal(hostnameFrom(undefined), null);
  assert.equal(hostnameFrom(null), null);
});

// Everything from the port separator onwards is discarded, so junk smuggled
// after it cannot reach the output — what comes back is a bare hostname or
// nothing. `evil.com/path` with no colon is refused outright, above.
test('anything past the port separator is dropped, not parsed', () => {
  assert.equal(hostnameFrom('evil.com:8100/path'), 'evil.com');
  assert.equal(hostnameFrom('chunk.local:8100:9000'), 'chunk.local');
  assert.equal(gamesUrlFrom(req('evil.com:8100/path'), 8101), 'http://evil.com:8101');
});

test('the games url is the request hostname on the games port', () => {
  assert.equal(gamesUrlFrom(req('chunk.local:8100'), 8101), 'http://chunk.local:8101');
  assert.equal(gamesUrlFrom(req('chunk.local'), 8101), 'http://chunk.local:8101');
  assert.equal(gamesUrlFrom(req('192.168.1.7:8100'), 9001), 'http://192.168.1.7:9001');
  assert.equal(gamesUrlFrom(req('[::1]:8100'), 8101), 'http://[::1]:8101');
});

test('no usable Host means no games origin at all', () => {
  assert.equal(gamesUrlFrom(req(undefined), 8101), null);
  assert.equal(gamesUrlFrom(req('evil.com/x'), 8101), null);
});

// The point of the whole exercise: nothing is configured, and the play link
// still names the host the studio was reached by. The fixture binds 127.0.0.1
// on an ephemeral port, so that is the hostname the request carries.
test('with no games url configured the play link follows the request host', async (t) => {
  const app = await setup({ gamesUrl: null });
  t.after(() => app.close());
  await signIn(app);

  await app.client.json('POST', '/api/projects', { body: { name: 'Tank' } });

  const res = await app.client.json('GET', '/api/projects/tank');
  assert.equal(res.status, 200);
  assert.equal(res.body.play_url, 'http://127.0.0.1:8101/tank/');

  const me = await app.client.json('GET', '/api/me');
  assert.equal(me.body.games_url, 'http://127.0.0.1:8101');
});

// ⚠️ The gate against a forged write (spec/ §7). A game's page is the same
// *site* as the studio — another port, or a sibling hostname — so a POST from
// it carries the studio's cookie, SameSite or not. A body has to say it is
// JSON, which needs a preflight the studio never grants; a route that reads
// no body had nothing. Eleven of them: archive, a gallery's new link, a
// signup approved, a plan built. This is the request a game would send.
test('⚠️ a write from the games origin is refused, whatever it has for a body', async (t) => {
  const app = await setup({ gamesUrl: 'https://games.example.com' });
  t.after(() => app.close());
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank' } });
  const archived = async () => (await app.client.json('GET', '/api/projects/tank')).body.archived;
  const forge = (origin, method = 'POST') => app.client.request(method, '/api/projects/tank/archive', {
    headers: origin === undefined ? {} : { origin },
  });

  for (const origin of ['https://games.example.com', 'null']) {
    const res = await forge(origin);
    assert.equal(res.status, 403, origin);
    assert.match((await res.json()).error, /from here/);
    assert.equal(await archived(), false, 'and nothing happened');
  }
  // With a body that says it is JSON too: the preflight is the browser's to
  // refuse, and this is the studio not counting on it.
  const typed = await app.client.request('PATCH', '/api/projects/tank', {
    body: { name: 'Sunk' }, headers: { origin: 'https://games.example.com' },
  });
  assert.equal(typed.status, 403);

  // A read is not a write: the browser keeps its answer from the page that
  // asked, and nothing changes by it.
  const read = await app.client.request('GET', '/api/projects/tank', { headers: { origin: 'https://games.example.com' } });
  assert.equal(read.status, 200);
  await read.text();

  // The studio's own page, and a script that says no origin at all, as ever.
  assert.equal((await forge(app.base)).status, 200);
  assert.equal(await archived(), true);
  assert.equal((await app.client.request('POST', '/api/projects/tank/unarchive')).status, 200);
});

// ⚠️ The strict rule (2026-12-29): where the browser says where a request
// came from, a write comes from the studio's own origin or it is refused —
// whatever its Origin reads as, and with no address of the studio's own
// anywhere in the question, so a proxy that rewrites Host changes nothing.
test('⚠️ a write is the studio\'s own page\'s, on the browser\'s word', async (t) => {
  const app = await setup({ gamesUrl: 'https://games.example.com' });
  t.after(() => app.close());
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank' } });
  const archived = async () => (await app.client.json('GET', '/api/projects/tank')).body.archived;
  const from = (site, origin, path = 'archive') => app.client.request('POST', `/api/projects/tank/${path}`, {
    headers: { 'sec-fetch-site': site, ...(origin ? { origin } : {}) },
  });

  // A game, the operator's other programs, and the rest of the web: all
  // refused, the third origin of the same site included, which the narrow
  // rule let by.
  for (const [site, origin] of [
    ['same-site', 'https://games.example.com'],
    ['same-site', 'https://wiki.example.com'],
    ['cross-site', 'https://elsewhere.example'],
    ['cross-site', undefined],
    ['same-site', app.base],
  ]) {
    const res = await from(site, origin);
    assert.equal(res.status, 403, `${site} ${origin}`);
    await res.text();
    assert.equal(await archived(), false, 'and nothing happened');
  }

  // The studio's own page — whatever a proxy has made of its address — and a
  // person rather than a page.
  assert.equal((await from('same-origin', 'https://studio.example.com')).status, 200);
  assert.equal(await archived(), true);
  assert.equal((await from('none', undefined, 'unarchive')).status, 200);

  // A read is never refused: an image or a link from anywhere still loads.
  const read = await app.client.request('GET', '/api/projects/tank', { headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(read.status, 200);
  await read.text();

  // A browser that says nothing of the kind is held to the narrow rule: the
  // games origin refused, a third origin let by.
  const old = await app.client.request('POST', '/api/projects/tank/archive', { headers: { origin: 'https://wiki.example.com' } });
  assert.equal(old.status, 200);
  await old.text();
});

// With no games address configured the games origin is this hostname on the
// games port, and it is held to the same thing.
test('⚠️ the gate knows the games origin with none configured', async (t) => {
  const app = await setup({ gamesUrl: null });
  t.after(() => app.close());
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank' } });
  const res = await app.client.request('POST', '/api/projects/tank/archive', {
    headers: { origin: 'http://127.0.0.1:8101' },
  });
  assert.equal(res.status, 403);
  await res.text();
});
