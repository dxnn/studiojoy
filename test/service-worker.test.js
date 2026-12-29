// The studio's service worker (public/sw.js): what a push becomes, and where
// a press on it lands. No push service is ever run from a test or from an
// agent's sandbox, so this is the worker's own file, run against a stand-in
// for the three things it touches — its registration, its clients, itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

function worker(windows = []) {
  const handlers = {};
  const shown = [];
  const opened = [];
  const self = {
    location: { origin: 'https://studio.test' },
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting() {},
    registration: { showNotification: async (title, options) => { shown.push({ title, options }); } },
    clients: {
      claim: async () => {},
      matchAll: async () => windows,
      openWindow: async (at) => { opened.push(at); },
    },
  };
  new Function('self', SOURCE)(self);
  const run = async (name, event) => {
    let done;
    handlers[name]({ ...event, waitUntil: (p) => { done = p; } });
    await done;
  };
  return {
    shown,
    opened,
    push: (said) => run('push', { data: { json: () => said } }),
    press: (data) => run('notificationclick', { notification: { data, close() {} } }),
  };
}

test('a message is its conversation: one tag a chat, and a press goes back to it', async () => {
  const w = worker();
  await w.push({ title: 'Tank', body: 'Robin: hello', slug: 'tank', chat: 3 });
  assert.equal(w.shown[0].title, 'Tank');
  assert.equal(w.shown[0].options.tag, 'tank:3');
  assert.deepEqual(w.shown[0].options.data, { slug: 'tank', chat: 3, mode: null, place: null });

  await w.press(w.shown[0].options.data);
  assert.deepEqual(w.opened, ['/p/tank?chat=3']);
  // A playtime's lands on the game's Overview.
  await w.press({ slug: 'tank', chat: null, mode: 'overview' });
  assert.equal(w.opened[1], '/p/tank?mode=overview');
});

// Somebody asked to join (server/notify.js): no conversation, so its own tag,
// and a place rather than a project to open.
test('somebody waiting to join opens the Crew, in a new window or the one that is open', async () => {
  const w = worker();
  await w.push({ title: 'The studio', body: 'Sam asked to join', place: 'crew', tag: 'waiting' });
  assert.equal(w.shown[0].options.tag, 'waiting');
  assert.equal(w.shown[0].options.body, 'Sam asked to join');
  assert.equal(w.shown[0].options.data.place, 'crew');
  await w.press(w.shown[0].options.data);
  assert.deepEqual(w.opened, ['/crew']);

  // A studio already open is brought forward and told where to go; another
  // origin's window is not the studio.
  const told = [];
  const window = (url) => ({ url, focus: async () => { told.push(`focus ${url}`); }, postMessage: (m) => told.push(m) });
  const open = worker([window('https://games.test/tag/'), window('https://studio.test/p/tank')]);
  await open.press({ slug: null, chat: null, mode: null, place: 'crew' });
  assert.deepEqual(told, [
    'focus https://studio.test/p/tank',
    { type: 'notification', slug: null, chat: null, mode: null, place: 'crew' },
  ]);
  assert.deepEqual(open.opened, []);
});

test('a push with nothing readable in it still shows something, and opens the studio', async () => {
  const w = worker();
  await w.push(undefined);
  assert.equal(w.shown[0].title, 'The studio');
  await w.press(w.shown[0].options.data);
  assert.deepEqual(w.opened, ['/']);
});
