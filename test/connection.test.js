// What a failed request says (public/main.js, `send` and `problem`). During a
// restart the proxy in front of the studio answers for it with a page of its
// own, and every message read as the file's fault — "Could not open
// config/questions.js." — when it was the connection's. Those answers count
// as the studio not being there; the studio's own 502s keep their words.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { send, api, problem } = await import('../public/main.js');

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
