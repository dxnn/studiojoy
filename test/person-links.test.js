// Somebody, as the way to their page (public/person.js, toPerson; Dann,
// 2027-01-01): wherever the studio shows a face, an alias or a name, it is a
// link to that person's page — your own being your wardrobe — and what was
// handed in, unchanged, when there is nobody to go to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, textOf,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.requestAnimationFrame = () => 0;
globalThis.fetch = async () => new Response('{}', { headers: { 'content-type': 'application/json' } });

const { S } = await import('../public/main.js');
const { h } = await import('../public/dom.js');
const { toPerson } = await import('../public/person.js');
const { renderScoreList } = await import('../public/scoreboard.js');
const { renderChat } = await import('../public/chat.js');

const links = (tree) => all(tree).filter((n) => n.tag === 'a' && /person-link/.test(n.className ?? ''));

test('a person is a link to their page, you to your wardrobe, and nobody is no link at all', async () => {
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  const name = h('span', { text: 'Sparrow' });
  const theirs = toPerson(2, name);
  assert.equal(theirs.tag, 'a');
  assert.equal(theirs.attrs.href, '/people/2');
  assert.deepEqual(theirs.children, [name], 'what it was handed, inside');
  assert.equal(toPerson(1, name).attrs.href, '/wardrobe');
  // A helper, or an account that has left: what was handed in, as it was.
  assert.deepEqual(toPerson(null, name), [name]);
  assert.deepEqual(toPerson(undefined, name), [name]);

  // ⚠️ The press goes no further — the row it is in may open something of
  // its own — and is the browser's to follow nowhere; a dialog or a menu it
  // was pressed in is put away; and the promise comes back.
  S.dialog = { kind: 'gear', id: 4 };
  S.menu = 'thing';
  const said = [];
  const going = theirs.handlers.get('click')({
    preventDefault: () => said.push('prevented'), stopPropagation: () => said.push('stopped'),
  });
  assert.deepEqual(said, ['prevented', 'stopped']);
  assert.deepEqual([S.dialog, S.menu], [null, null]);
  assert.equal(typeof going?.then, 'function');
  await going;
  assert.equal(S.person?.id, 2, 'their page is what is on screen');
  S.person = null;
});

test('a score says whose it is by a link; one with nobody behind it is a name', () => {
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  S.realNames = false;
  S.scores = [
    {
      name: 'Sparrow', real: 'Robin', score: 90, by: 2, created_at: new Date().toISOString(),
    },
    {
      name: 'Ghost', real: null, score: 40, by: null, created_at: new Date().toISOString(),
    },
  ];
  let rows = withClass(renderScoreList(), 'score-row');
  assert.deepEqual(rows.map((r) => links(r).map((a) => [a.attrs.href, textOf(a)])), [[['/people/2', 'Sparrow']], []]);
  assert.equal(textOf(withClass(rows[1], 'sname')[0]), 'Ghost');
  // Real names is the same link around the other name.
  S.realNames = true;
  rows = withClass(renderScoreList(), 'score-row');
  assert.equal(textOf(links(rows[0])[0]), 'Robin');
  S.realNames = false;
  S.scores = null;
});

test('who said a thing, over it, is the way to their page: a person’s head and name, never a helper’s', () => {
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  S.people = [{ id: 2, display_name: 'Robin', avatar: {} }];
  S.agents = [{ id: 7, name: 'Steve' }];
  S.slug = 'talk';
  S.mode = 'chat';
  S.room = true;
  S.chat = { id: 3, name: 'Lunch', bots: false };
  S.chats = [S.chat];
  S.files = [];
  S.worn = new Map();
  S.live = new Map();
  S.pending = new Map();
  S.project = {
    slug: 'talk', name: 'Lunch', kind: 'chat', can_edit: true, archived: false, agents: [], authors: [],
    messages: [
      {
        id: 1, kind: null, user_id: 2, user_name: 'Robin', agent_id: null, body: 'hi', created_at: new Date().toISOString(), reactions: [],
      },
      {
        id: 2, kind: null, user_id: null, user_name: null, agent_id: 7, agent_name: 'Steve', body: 'hello', created_at: new Date().toISOString(), reactions: [],
      },
    ],
  };
  const heads = withClass(renderChat(), 'from');
  assert.equal(heads.length, 2);
  assert.deepEqual(links(heads[0]).map((a) => [a.attrs.href, textOf(a)]), [['/people/2', 'Robin']]);
  assert.equal(links(heads[1]).length, 0, 'a helper has no page');
  S.project = null;
  S.slug = null;
});
