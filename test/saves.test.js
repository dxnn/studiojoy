// A game's save (server/saves.js, studio/saves.js, spec/ §3, §6): one per
// player per game, kept by the studio for a signed-in player and in the
// browser for anybody else, every game its own and the preview apart. Before
// it, every game shared the games origin's one localStorage, and three games
// that copied the same code wiped each other's progress under "vroom_save".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  setup, signIn, playerSignIn, startGames,
} from './helpers.js';
import { WRAPPER_PATH } from '../server/reporter.js';
import { MAX_SAVE_BYTES } from '../server/saves.js';

const LIBRARY = fs.readFileSync(new URL('../public/studio-lib/saves/saves.js', import.meta.url), 'utf8');

// A studio and its games origin, with Tank made from a real template so it
// holds the real core libraries and a page that loads them.
async function origins(t, opts = {}) {
  const app = await setup({ publicDir: path.resolve(import.meta.dirname, '..', 'public') });
  t.after(() => app.close());
  await signIn(app);
  const games = await startGames(app, opts);
  t.after(() => games.close());
  const made = await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank', template: 'racing' } });
  assert.equal(made.status, 201);
  return { app, games };
}

const put = (app, p, body) => app.client.json('PUT', `/api/projects/tank/files/${p}`, { rawBody: body });
// What the page says about its save, read back out of it.
const toldIn = (page) => JSON.parse(page.match(/<script type="application\/json" id="studio-saves">([^<]*)<\/script>/)[1]);
const keep = (client, save) => client.json('PUT', '/_saves/tank', { body: { save } });

test('every game is born loading the library first, and a page from before has it put in', async (t) => {
  const { app, games } = await origins(t);
  const born = await (await games.client.request('GET', '/tank/')).text();
  assert.equal(born.split('studio/saves.js').length, 2, 'the template loads it, so it is not put in again');
  assert.ok(born.indexOf('studio/saves.js') < born.indexOf('studio/state.js'), 'ahead of every other library');

  await put(app, 'index.html', '<!doctype html><html><head><title>Old</title></head><body><script src="js/game.js"></script></body></html>');
  const old = await (await games.client.request('GET', '/tank/')).text();
  assert.match(old, /^<!doctype html><html><head>\n<script type="application\/json" id="studio-saves">[^<]*<\/script>\n<script src="studio\/saves.js"><\/script>\n<title>/,
    'first in its head, ahead of the game\'s own scripts');
  assert.deepEqual(toldIn(old), { mode: 'local', key: `saves:${app.db.prepare("SELECT id FROM projects WHERE slug = 'tank'").get().id}` });

  // A game the sweep has not reached has no copy, and is not sent asking for one.
  fs.rmSync(`${app.gamesDir}/tank/studio/saves.js`);
  const unswept = await (await games.client.request('GET', '/tank/')).text();
  assert.doesNotMatch(unswept, /studio\/saves\.js/);
  assert.match(unswept, /id="studio-saves"/);
});

test('a signed-in player\'s save is kept by the studio, theirs alone, and comes back in the page', async (t) => {
  const { app, games } = await origins(t);
  assert.equal((await keep(games.client, { level: 3 })).status, 401, 'signed out, nothing is kept');

  await playerSignIn(app, games, { alias: 'Ace' });
  assert.equal(toldIn(await (await games.client.request('GET', '/tank/')).text()).save, null);
  assert.equal((await keep(games.client, { level: 3, name: 'Ace' })).status, 204);
  const told = toldIn(await (await games.client.request('GET', '/tank/')).text());
  assert.deepEqual(told, {
    mode: 'player', key: told.key, url: '/_saves/tank', save: { level: 3, name: 'Ace' },
  });

  const sam = await playerSignIn(app, games, {
    email: 'sam@example.com', displayName: 'Sam', alias: 'Rocket', client: games.newClient(),
  });
  assert.equal(toldIn(await (await sam.request('GET', '/tank/')).text()).save, null, 'Sam has none of Ace\'s');

  assert.equal((await keep(games.client, null)).status, 204);
  assert.equal(toldIn(await (await games.client.request('GET', '/tank/')).text()).save, null, 'null forgets it');
});

test('a save is the player\'s own text, and never ends the element it rides in', async (t) => {
  const { app, games } = await origins(t);
  await playerSignIn(app, games, { alias: 'Ace' });
  const sly = '</script><script>alert(1)</script>';
  await keep(games.client, { name: sly });
  const page = await (await games.client.request('GET', '/tank/')).text();
  assert.doesNotMatch(page, /alert\(1\)<\/script>/);
  assert.equal(toldIn(page).save.name, sly);
});

test('a save is bounded: its shape, its size, its rate, and only a game has one', async (t) => {
  const { app, games } = await origins(t, { saveRate: { max: 3, what: 'saves' } });
  await playerSignIn(app, games, { alias: 'Ace' });
  const plain = await games.client.request('PUT', '/_saves/tank', { rawBody: '{"save":1}', headers: { 'content-type': 'text/plain' } });
  assert.equal(plain.status, 415);
  assert.equal((await games.client.json('PUT', '/_saves/tank', { body: { level: 1 } })).status, 400, '{save}, always');
  assert.equal((await games.client.json('PUT', '/_saves/nope', { body: { save: 1 } })).status, 404);
  const big = 'x'.repeat(MAX_SAVE_BYTES);
  assert.equal((await keep(games.client, big)).status, 413);
  assert.equal((await keep(games.client, 1)).status, 429, 'three a minute here');
});

test('the preview keeps a save of its own, apart from every player\'s', async (t) => {
  const { app, games } = await origins(t);
  await playerSignIn(app, games, { alias: 'Ace' });
  await keep(games.client, { level: 9 });
  const page = await (await games.client.request('GET', `/tank/${WRAPPER_PATH}`)).text();
  const id = app.db.prepare("SELECT id FROM projects WHERE slug = 'tank'").get().id;
  assert.deepEqual(toldIn(page), { mode: 'local', key: `saves:preview:${id}` });
  assert.ok(page.indexOf('studio-tweaks:') < page.indexOf('id="studio-saves"'),
    'the preview player first, so its tweaks keep the browser\'s own storage');
});

/* The library, in a page of its own ------------------------------------------- */

// One browser: a storage every page on the origin shares, as the games origin
// did, and a page per game run over it.
function browser() {
  const items = new Map();
  const storage = {
    getItem: (k) => (items.has(k) ? items.get(k) : null),
    setItem: (k, v) => { items.set(k, String(v)); },
    removeItem: (k) => { items.delete(k); },
  };
  const sent = [];
  function page(told) {
    const listeners = {};
    const timers = [];
    const window = {
      localStorage: storage,
      addEventListener: (name, fn) => { listeners[name] = fn; },
    };
    const ctx = vm.createContext({
      window,
      console,
      location: { pathname: '/tank/' },
      document: {
        getElementById: (id) => (id === 'studio-saves' && told ? { textContent: JSON.stringify(told) } : null),
        addEventListener: () => {},
        visibilityState: 'visible',
      },
      addEventListener: (name, fn) => { listeners[name] = fn; },
      setTimeout: (fn) => { timers.push(fn); return timers.length; },
      clearTimeout: () => {},
      fetch: (url, opts) => { sent.push({ url, body: JSON.parse(opts.body) }); return Promise.resolve({ ok: true, status: 204 }); },
      JSON,
      Proxy,
      Reflect,
      Object,
    });
    vm.runInContext(`${LIBRARY}\nthis.Saves = Saves;`, ctx);
    // The game's own localStorage, as its code sees it.
    const own = Object.getOwnPropertyDescriptor(window, 'localStorage').get();
    return {
      Saves: ctx.Saves, own, timers, leave: () => listeners.pagehide?.(),
    };
  }
  return { items, page, sent };
}

test('signed out, a save is this browser\'s, under the game\'s own name', () => {
  const b = browser();
  const { Saves } = b.page({ mode: 'local', key: 'saves:7' });
  assert.equal(Saves.load(), null);
  const save = { level: 2, owned: ['ship'] };
  assert.equal(Saves.store(save), true);
  save.level = 99;
  assert.deepEqual(Saves.load(), { level: 2, owned: ['ship'] }, 'kept as it was stored');
  const copy = Saves.load();
  copy.level = 5;
  assert.equal(Saves.load().level, 2, 'and what load hands out is a copy');
  assert.deepEqual(JSON.parse(b.items.get('saves:7')), { level: 2, owned: ['ship'] });
  assert.equal(b.page({ mode: 'local', key: 'saves:7' }).Saves.load().level, 2, 'the next page has it');
  Saves.clear();
  assert.equal(b.items.has('saves:7'), false);
  assert.equal(Saves.store({ f() {}, big: 'x'.repeat(300 * 1024) }), false, 'past 256 KB, nothing is kept');
});

test('signed in, a save goes to the studio, and a signed-out one in this browser comes along', async () => {
  const b = browser();
  b.items.set('saves:7', JSON.stringify({ level: 4 }));
  const { Saves, timers, leave } = b.page({
    mode: 'player', key: 'saves:7', url: '/_saves/tank', save: null,
  });
  assert.deepEqual(Saves.load(), { level: 4 }, 'brought along');
  Saves.store({ level: 5 });
  assert.equal(b.sent.length, 0, 'a moment after the last change, not on every one');
  timers.shift()();
  assert.deepEqual(b.sent.pop(), { url: '/_saves/tank', body: { save: { level: 5 } } });
  Saves.store({ level: 6 });
  leave();
  assert.deepEqual(b.sent.pop().body, { save: { level: 6 } }, 'and at once when the page is put away');
  assert.equal(JSON.parse(b.items.get('saves:7')).level, 4, 'the browser\'s own is left as it was');

  const theirs = b.page({ mode: 'player', key: 'saves:7', url: '/_saves/tank', save: { level: 8 } });
  assert.deepEqual(theirs.Saves.load(), { level: 8 }, 'the studio\'s, when it has one');
});

// ⚠️ The bug this was built for: vroom-vroom, vroooooooom and asterogueoids
// all kept "vroom_save", in one storage, and each wiped the others'.
test('two games keeping the same name in localStorage keep two saves', () => {
  const b = browser();
  b.items.set('vroom_save', '{"bucks":40}');
  const vroom = b.page({ mode: 'local', key: 'saves:1' });
  const rogue = b.page({ mode: 'local', key: 'saves:2' });
  assert.equal(vroom.own.getItem('vroom_save'), '{"bucks":40}', 'what the browser kept before comes over');
  assert.equal(rogue.own.getItem('vroom_save'), '{"bucks":40}', 'to each of them');
  vroom.own.setItem('vroom_save', '{"bucks":1000}');
  rogue.own.setItem('vroom_save', '{"bucks":0}');
  assert.equal(b.page({ mode: 'local', key: 'saves:1' }).own.getItem('vroom_save'), '{"bucks":1000}');
  assert.equal(b.page({ mode: 'local', key: 'saves:2' }).own.getItem('vroom_save'), '{"bucks":0}');
  assert.equal(b.items.get('vroom_save'), '{"bucks":40}', 'and the old shared one is never written again');

  rogue.own.removeItem('vroom_save');
  assert.equal(rogue.own.getItem('vroom_save'), null, 'a name removed stays removed, rather than coming over again');
  rogue.own.highscore = 12;
  assert.equal(rogue.own.highscore, '12', 'a property is a name too');
  assert.equal(rogue.own.length, 1);
  assert.equal(rogue.own.key(0), 'highscore');
  assert.equal(rogue.Saves.old('vroom_save'), '{"bucks":40}', 'Saves.old reads what the browser kept before');
});
