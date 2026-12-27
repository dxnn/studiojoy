// An emoji on a thing in a gallery (server/galleries.js, spec/ §3, §6): a
// message's reaction on a gallery_items row — the same toggle, everybody's,
// its own event — and nothing of it behind the share link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  setup, signIn, openStream, startGames,
} from './helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);

const upload = (client, slug, name) => client.json(
  'POST', `/api/projects/${slug}/items?name=${encodeURIComponent(name)}`,
  { rawBody: PNG, headers: { 'content-type': 'application/octet-stream' } },
);
const toggle = (client, slug, id, emoji) => client.json(
  'POST', `/api/projects/${slug}/items/${id}/reactions/toggle`, { body: { emoji } },
);
const itemsOf = async (client, slug) => (await client.json('GET', `/api/projects/${slug}`)).body.gallery.items;

// Dann's gallery with one picture in it, and Robin, who may not change it.
async function withPicture(t) {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  const made = await app.client.json('POST', '/api/projects', { body: { name: 'My pics', slug: 'pics', kind: 'gallery' } });
  assert.equal(made.status, 201);
  const up = await upload(app.client, 'pics', 'Sandcastle.png');
  assert.equal(up.status, 201);
  assert.deepEqual(up.body.reactions, [], 'a new thing has none');
  const robin = app.newClient();
  await signIn(app, {
    email: 'kid@example.com', password: 'hunter2', displayName: 'Robin', client: robin,
  });
  return { app, robin, id: up.body.id };
}

test('a reaction toggles on and off a thing, and rides the gallery', async (t) => {
  const { app, robin, id } = await withPicture(t);

  assert.deepEqual((await toggle(app.client, 'pics', id, '👍')).body, { action: 'add' });
  assert.deepEqual((await toggle(robin, 'pics', id, '👍')).body, { action: 'add' });
  assert.deepEqual((await toggle(robin, 'pics', id, '🚀')).body, { action: 'add' });

  // Grouped by emoji, each where its first one landed, with who.
  let [item] = await itemsOf(app.client, 'pics');
  assert.deepEqual(item.reactions.map((r) => r.emoji), ['👍', '🚀']);
  assert.deepEqual(item.reactions[0].users.map((u) => u.name), ['Dann', 'Robin']);
  assert.deepEqual(item.reactions[1].users.map((u) => u.name), ['Robin']);
  // …and on the thing by itself, as a change to it answers.
  const renamed = await app.client.json('PATCH', `/api/projects/pics/items/${id}`, { body: { name: 'Castle' } });
  assert.deepEqual(renamed.body.reactions.map((r) => r.emoji), ['👍', '🚀']);

  // Taken back: yours alone, and an emoji nobody holds takes its chip along.
  assert.deepEqual((await toggle(app.client, 'pics', id, '👍')).body, { action: 'remove' });
  assert.deepEqual((await toggle(robin, 'pics', id, '🚀')).body, { action: 'remove' });
  [item] = await itemsOf(app.client, 'pics');
  assert.deepEqual(item.reactions, [{ emoji: '👍', users: [{ id: 2, name: 'Robin' }] }]);
});

test('a reaction is everybody’s — not an editor’s alone, and an archived gallery’s too', async (t) => {
  const { app, robin, id } = await withPicture(t);
  // Robin may not change this gallery…
  const rename = await robin.json('PATCH', `/api/projects/pics/items/${id}`, { body: { name: 'Mine now' } });
  assert.equal(rename.status, 403);
  // …and may say what they think of the picture in it.
  assert.equal((await toggle(robin, 'pics', id, '🎉')).status, 200);
  await app.client.json('POST', '/api/projects/pics/archive', { body: {} });
  assert.equal((await toggle(robin, 'pics', id, '🔥')).status, 200);

  // Signed out, nothing.
  const nobody = app.newClient();
  assert.equal((await toggle(nobody, 'pics', id, '👍')).status, 401);
});

test('a reaction is refused on what is not a thing in that gallery', async (t) => {
  const { app, id } = await withPicture(t);
  await app.client.json('POST', '/api/projects', { body: { name: 'Other', slug: 'other', kind: 'gallery' } });
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });

  assert.equal((await toggle(app.client, 'other', id, '👍')).status, 404, 'another gallery\'s thing');
  assert.equal((await toggle(app.client, 'pics', 9999, '👍')).status, 404);
  assert.equal((await toggle(app.client, 'tank', id, '👍')).status, 409, 'a game has no things');
  for (const body of [{}, { emoji: '' }, { emoji: 7 }, { emoji: '👍'.repeat(9) }]) {
    const res = await app.client.json('POST', `/api/projects/pics/items/${id}/reactions/toggle`, { body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.deepEqual((await itemsOf(app.client, 'pics'))[0].reactions, []);
});

test('a toggle broadcasts gallery.reaction with who and on what, and never gallery.changed', async (t) => {
  const { app, robin, id } = await withPicture(t);
  const stream = await openStream(app.client);
  t.after(() => stream.close());

  await toggle(robin, 'pics', id, '👋');
  const added = await stream.waitFor((e) => e.event === 'gallery.reaction' && e.data.action === 'add');
  assert.deepEqual(added.data, {
    project_slug: 'pics', item_id: id, user_id: 2, user_name: 'Robin', emoji: '👋', action: 'add',
  });
  await toggle(robin, 'pics', id, '👋');
  const removed = await stream.waitFor((e) => e.event === 'gallery.reaction' && e.data.action === 'remove');
  assert.equal(removed.data.emoji, '👋');
  // Nothing about the gallery moved: it is not read again, and its row keeps
  // its place in the sidebar.
  assert.ok(!stream.events.some((e) => e.event === 'gallery.changed'));
});

test('taking a thing out takes what people put on it', async (t) => {
  const { app, robin, id } = await withPicture(t);
  await toggle(app.client, 'pics', id, '👍');
  await toggle(robin, 'pics', id, '❤️');
  assert.equal((await app.client.json('DELETE', `/api/projects/pics/items/${id}`)).status, 204);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM item_reactions').get().n, 0);
  assert.deepEqual(await itemsOf(app.client, 'pics'), []);
});

// ⚠️ A link travels further than the people it was sent to: the page behind
// it has a thing's picture and words, and nobody's name (spec/ §7).
test('⚠️ nothing of a reaction is behind the share link', async (t) => {
  const { app, robin, id } = await withPicture(t);
  const games = await startGames(app);
  t.after(() => games.close());
  await toggle(robin, 'pics', id, '🦄');
  const { share_token: token } = (await app.client.json('POST', '/api/projects/pics/gallery/link')).body;
  const html = await (await games.client.get(`/_g/${token}`)).text();
  assert.match(html, /Sandcastle/);
  assert.doesNotMatch(html, /Robin|Dann/);
  assert.doesNotMatch(html, /🦄/);
});
