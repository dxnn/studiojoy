// What a tab picks up when the stream comes back (public/stream.js, catchUp).
// A deploy restarts the studio and nothing replays the events of the gap, so
// rooms came back without the messages said in it until somebody reopened
// them, and a reply that landed meanwhile stayed a live row for good.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S } = await import('../public/main.js');
const { catchUp, liveMapFor } = await import('../public/stream.js');

const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

test('a tab back from a drop reads the room on screen and the sidebar again', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(url);
    if (url === '/api/projects') return json([{ slug: 'frog', kind: 'chat', unread: true, mentions: 0 }]);
    if (url === '/api/projects/frog?chat=7') {
      return json({
        messages: [{ id: 1, body: 'before' }, { id: 2, body: 'said while you were away' }],
        agents: [{ agent_id: 3, responding: false }, { agent_id: 4, responding: true }],
        chats: [{ id: 7, unread: true, mentions: 0 }],
        playtimes: [{ id: 3, at: '2026-12-24T10:00:00.000Z', room: 'play-3' }],
        plan: null,
      });
    }
    return json({});
  };

  Object.assign(S, {
    slug: 'frog', mode: 'chat', chat: { id: 7 }, chats: [{ id: 7 }],
    project: {
      kind: 'chat', messages: [{ id: 1, body: 'before' }], agents: [], playtimes: [], plan: { status: 'running', pieces: [] },
    },
  });
  const live = liveMapFor('frog', 7);
  live.set(3, { reply: 'half a reply', error: false });
  live.set(4, { reply: 'still going', error: false });
  live.set(5, { reply: '', error: true });

  await catchUp();

  assert.ok(asked.includes('/api/projects'), 'the sidebar\'s marks');
  assert.deepEqual(S.project.messages.map((m) => m.id), [1, 2]);
  assert.deepEqual([...live.keys()], [4, 5], 'a finished fire\'s row goes; a running one and a wall stay');
  assert.equal(S.chats[0].unread, false, 'the room on screen is read');
  // What the Overview shows and only events kept current: a playtime set in
  // the gap, which its own reminder then brings somebody here to find.
  assert.deepEqual(S.project.playtimes.map((p) => p.id), [3]);
  assert.equal(S.project.plan, null, 'and a plan that finished meanwhile');
});
