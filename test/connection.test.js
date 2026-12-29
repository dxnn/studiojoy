// What a failed request says (public/main.js, `send` and `problem`). During a
// restart the proxy in front of the studio answers for it with a page of its
// own, and every message read as the file's fault — "Could not open
// config/questions.js." — when it was the connection's. Those answers count
// as the studio not being there; the studio's own 502s keep their words.
//
// And whether the studio can be reached at all, and when it says so
// (setConnected and send; public/stream.js, connectStream). The stream is the
// one thing that holds a connection open, so it is the one thing that says:
// a request that never arrived only asks it, and *Not connected* comes up
// once being down has lasted, never for a blip. Each of those was the note
// on screen over a studio that was plainly there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, all, withClass } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

// A stream that can be driven: every one made is kept, the newest last.
const made = [];
globalThis.EventSource = class {
  static OPEN = 1;

  static CLOSED = 2;

  constructor() {
    this.readyState = 0;
    this.heard = new Map();
    this.shut = false;
    made.push(this);
  }

  addEventListener(name, fn) { this.heard.set(name, fn); }

  close() { this.shut = true; this.readyState = 2; }

  opens() { this.readyState = 1; this.heard.get('open')(); }

  drops() { this.readyState = 0; this.heard.get('error')(); }

  // Answered by something that is not the studio: the browser gives up.
  refused() { this.readyState = 2; this.heard.get('error')(); }
};

const {
  S, send, api, problem, setConnected, DOWN_MS,
} = await import('../public/main.js');
const { connectStream, AGAIN_MS, DOUBT_MS } = await import('../public/stream.js');

const answer = (status, type, body) => async () => new Response(body, {
  status, headers: { 'content-type': type },
});

test('a proxy standing in for the studio is no connection, the studio\'s own refusal is not', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });

  for (const status of [502, 503, 504]) {
    globalThis.fetch = answer(status, 'text/html', '<h1>Bad Gateway</h1>');
    assert.equal((await send('/api/x')).status, 0, `a ${status} page`);
  }
  globalThis.fetch = answer(502, 'application/json', '{"error":"nothing usable came back"}');
  const own = await api('GET', '/api/x');
  assert.equal(own.status, 502);
  assert.equal(problem(own, 'Could not fill it in.'), 'nothing usable came back');
});

test('no connection says so first, and what was being tried in brackets', () => {
  assert.equal(
    problem({ status: 0, body: null }, 'Could not open config/questions.js.'),
    'Check your network connection or try again soon (could not open config/questions.js)',
  );
  assert.equal(problem({ status: 404, body: { error: 'no such file' } }, 'Could not open x.'), 'no such file');
  assert.equal(problem({ status: 500, body: null }, 'Could not open x.'), 'Could not open x.');
});

S.me = { id: 1, display_name: 'Dann', alias: 'Dann' };
S.loading = false;
S.projects = [];

const noted = () => withClass(all(document.querySelector('#app') ?? { children: [] }), 'offline').length;
const clocks = (t) => t.mock.timers.enable({ apis: ['setTimeout'] });

// What the catch-up asks for is nothing this file is about.
const quiet = (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
};

test('a stream that drops and is back before it has lasted says nothing', (t) => {
  clocks(t);
  quiet(t);
  connectStream();
  const stream = made.at(-1);
  stream.opens();
  stream.drops();
  t.mock.timers.tick(DOWN_MS - 1);
  assert.equal(S.connected, true, 'not said yet');
  stream.opens();
  t.mock.timers.tick(DOWN_MS * 2);
  assert.equal(S.connected, true, 'and never said');
});

test('one that stays down is said once it has lasted, however often it retries', (t) => {
  clocks(t);
  quiet(t);
  connectStream();
  const stream = made.at(-1);
  stream.opens();
  // A browser's retry fails every three seconds: each is another error, and
  // none of them may start the wait again.
  stream.drops();
  t.mock.timers.tick(3000);
  stream.drops();
  t.mock.timers.tick(DOWN_MS - 3000);
  assert.equal(S.connected, false);
  stream.opens();
  assert.equal(S.connected, true, 'back the moment it opens');
});

test('a stream the browser gave up on is asked for again by the studio', (t) => {
  clocks(t);
  quiet(t);
  connectStream();
  const stream = made.at(-1);
  stream.opens();
  stream.refused();
  t.mock.timers.tick(AGAIN_MS - 1);
  assert.equal(made.at(-1), stream, 'not before its time');
  t.mock.timers.tick(1);
  assert.notEqual(made.at(-1), stream, 'a new one');
  made.at(-1).opens();
  assert.equal(S.connected, true);
});

test('a request that never arrived raises nothing itself: it asks the stream', async (t) => {
  clocks(t);
  connectStream();
  const stream = made.at(-1);
  stream.opens();
  // Past the quiet after any earlier doubt in this file.
  const real = performance.now;
  let now = real.call(performance) + DOUBT_MS * 2;
  performance.now = () => now;
  t.after(() => { performance.now = real; });
  const fetched = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetched; });
  globalThis.fetch = () => Promise.reject(new TypeError('The network connection was lost.'));

  const res = await send('/api/anything');
  assert.equal(res.status, 0, 'the request says it did not arrive');
  assert.equal(S.connected, true, 'and the note does not');
  assert.equal(stream.shut, true, 'the stream standing is let go');
  const next = made.at(-1);
  assert.notEqual(next, stream, 'and asked for afresh');

  // A second lost request in the same breath is the same question.
  await send('/api/anything');
  assert.equal(made.at(-1), next, 'asked once');

  // There: back at once, and nothing was ever said.
  globalThis.fetch = async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  next.opens();
  t.mock.timers.tick(DOWN_MS * 2);
  assert.equal(S.connected, true);

  // Not there: the new stream says so, and then it has lasted.
  now += DOUBT_MS * 2;
  globalThis.fetch = () => Promise.reject(new TypeError('offline'));
  await send('/api/anything');
  const last = made.at(-1);
  assert.notEqual(last, next);
  last.drops();
  t.mock.timers.tick(DOWN_MS);
  assert.equal(S.connected, false);
  setConnected(true);
});

test('an old stream let go says nothing about the new one', (t) => {
  clocks(t);
  quiet(t);
  connectStream();
  const old = made.at(-1);
  connectStream();
  made.at(-1).opens();
  old.heard.get('error')();
  t.mock.timers.tick(DOWN_MS * 2);
  assert.equal(S.connected, true);
  assert.equal(noted(), 0);
});
