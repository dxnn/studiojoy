// A person's page (server/people.js): what everybody in the studio can read
// about somebody — their words, colours, avatar, joy, chips and gear — and
// the words and colours being theirs alone to change, through /api/me.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUser } from '../server/auth.js';
import { setup, signIn } from './helpers.js';

test('somebody\'s page says their words, colours, joy, chips and gear', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  const robin = createUser(app.db, { email: 'robin@example.com', password: 'hunter2', displayName: 'Robin' });
  app.db.prepare("UPDATE users SET about = 'I like frogs', look = '{\"deep\":\"#112233\"}' WHERE id = ?").run(robin.id);

  const page = await app.client.json('GET', `/api/users/${robin.id}`);
  assert.equal(page.status, 200);
  assert.equal(page.body.display_name, 'Robin');
  assert.equal(page.body.about, 'I like frogs');
  assert.deepEqual(page.body.look, { deep: '#112233' });
  assert.equal(typeof page.body.joy, 'number');
  assert.equal(typeof page.body.stash, 'number');
  assert.deepEqual(page.body.made, []);
  assert.deepEqual(page.body.owned, []);
  assert.equal(page.body.email, undefined, 'never an address');

  assert.equal((await app.client.json('GET', '/api/users/9999')).status, 404);
  app.db.prepare('UPDATE users SET deleted = 1 WHERE id = ?').run(robin.id);
  assert.equal((await app.client.json('GET', `/api/users/${robin.id}`)).status, 404, 'nobody who has left');
});

test('your words and colours are changed through /api/me, all or nothing', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  createUser(app.db, { email: 'sam@example.com', password: 'hunter2', displayName: 'Sam' });
  app.db.prepare("UPDATE users SET alias = 'Rocket' WHERE email = 'sam@example.com'").run();

  const set = await app.client.json('PATCH', '/api/me', {
    body: { about: '  Making a frog game  ', look: { primary: '#AA0000' } },
  });
  assert.equal(set.status, 200);
  assert.equal(set.body.about, 'Making a frog game');
  assert.deepEqual(set.body.look, { primary: '#aa0000' });
  const me = (await app.client.json('GET', '/api/me')).body;
  assert.equal(me.about, 'Making a frog game');
  assert.deepEqual(me.look, { primary: '#aa0000' });

  const badColour = await app.client.json('PATCH', '/api/me', { body: { look: { primary: 'red' } } });
  assert.equal(badColour.status, 400);
  assert.equal((await app.client.json('PATCH', '/api/me', { body: { about: 'x'.repeat(501) } })).status, 400);

  // An alias somebody else holds refuses the words beside it too.
  const taken = await app.client.json('PATCH', '/api/me', { body: { alias: 'Rocket', about: 'changed' } });
  assert.equal(taken.status, 400);
  assert.equal((await app.client.json('GET', '/api/me')).body.about, 'Making a frog game');
});
