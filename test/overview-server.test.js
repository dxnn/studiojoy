// What the server adds to an open game for its Overview (spec/ §6): the last
// thing said in each chat, and the plan the game is in the middle of.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn } from './helpers.js';
import { createPlan, setPlanStatus, planGlance } from '../server/plans.js';

// The studio is one page, whatever is on it: a place's address typed or
// reloaded has to answer with it, or a bookmark is a 404 (public/places.js).
test('every place has an address, and each answers with the studio’s one page', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const home = await (await app.client.get('/')).text();
  for (const at of ['/games', '/chats', '/galleries', '/crew', '/wardrobe']) {
    const res = await app.client.get(at);
    assert.equal(res.status, 200, at);
    assert.equal(await res.text(), home, at);
  }
  assert.equal((await app.client.get('/nowhere')).status, 404);
});

test('each chat of an open game says the last thing said in it, and who said it', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const dann = await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  const before = (await app.client.json('GET', '/api/projects/tank')).body;
  const humans = before.chats.find((c) => !c.bots);
  assert.equal(humans.preview, '');
  assert.equal(humans.preview_from, null);

  await app.client.json('POST', '/api/projects/tank/messages', { body: { body: 'shall we add a boss?', chat_id: humans.id } });
  const after = (await app.client.json('GET', '/api/projects/tank')).body;
  const said = after.chats.find((c) => c.id === humans.id);
  assert.equal(said.preview, 'shall we add a boss?');
  assert.deepEqual(said.preview_from, {
    kind: null, user_id: dann.id, user_name: 'Dann', agent_id: null,
  });
  assert.equal(after.chats.find((c) => c.id !== humans.id).preview, '', 'one chat\'s words are not another\'s');
  assert.equal(after.preview, 'shall we add a boss?', 'and the game\'s own line is still its last, wherever');
});

test('each chat says the last three things said in it, oldest first, for its card', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  const dann = await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  const { chats } = (await app.client.json('GET', '/api/projects/tank')).body;
  const humans = chats.find((c) => !c.bots);
  assert.deepEqual(humans.recent, []);
  for (const body of ['one', 'two', 'three', `four ${'x'.repeat(200)}`]) {
    await app.client.json('POST', '/api/projects/tank/messages', { body: { body, chat_id: humans.id } });
  }
  const after = (await app.client.json('GET', '/api/projects/tank')).body.chats;
  const { recent } = after.find((c) => c.id === humans.id);
  assert.deepEqual(recent.map((m) => m.body.slice(0, 5)), ['two', 'three', 'four '], 'the last three, the oldest first');
  assert.equal(recent[2].body.length, 160, 'cut short');
  assert.equal(recent[0].user_id, dann.id);
  assert.equal(recent[0].user_name, 'Dann');
  assert.equal(recent[0].agent_id, null);
  assert.deepEqual(after.find((c) => c.id !== humans.id).recent, [], 'one chat\'s are not another\'s');
});

// The line under its title on its first screen (Dann, 2027-01-01): its
// SPEC.md's first paragraph until then, which nobody knew was being read.
test('a game says what it is by the tagline of its own words, and nothing when it has none', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank', type: null } });
  const put = (file, text) => app.client.json('PUT', `/api/projects/tank/files/${file}`, { rawBody: text });
  const words = (text) => put('config/words.js', text);
  const about = async () => (await app.client.json('GET', '/api/projects/tank')).body.about;

  assert.equal(await about(), null, 'no file is no sentence');
  await put('SPEC.md', '# Tank\n\nA tank drives round a maze.\n');
  assert.equal(await about(), null, '⚠️ not its SPEC.md any more');
  await words('// words\nconst WORDS = {\n  title: "Tank",\n  // under it\n  tagline: "Drive the tank\\n  to the flag.",\n};\n');
  assert.equal(await about(), 'Drive the tank to the flag.', 'the tagline, on one line');
  await words('const WORDS = { title: "Tank" };\n');
  assert.equal(await about(), null, 'no tagline, and nothing is made up');
  await words('const WORDS = { tagline: "   " };\n');
  assert.equal(await about(), null);
  await words('const WORDS = { tagline: 7 };\n');
  assert.equal(await about(), null, 'a sentence is words');
  await words('const WORDS = { tagline: pick() };\n');
  assert.equal(await about(), null, 'a file that is not read as config says nothing');
  await words(`const WORDS = { tagline: "${'word '.repeat(100)}" };\n`);
  assert.equal((await about()).length, 240, 'and a long one is cut');
});

test('the tweaks somebody chose for a game are theirs, on whatever device', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  const open = (client = app.client) => client.json('GET', '/api/projects/tank').then((r) => r.body.tweaks_chosen);
  assert.equal(await open(), null, 'never chosen is not the same as chosen none');

  const chosen = [{ path: 'config/play.js', at: ['PLAY', 'GRAVITY'] }, { path: 'config/play.js', at: ['SPEEDS', 0] }];
  const put = await app.client.json('PUT', '/api/projects/tank/tweaks/chosen', { body: { chosen } });
  assert.equal(put.status, 200);
  assert.deepEqual(await open(), chosen);

  const robin = app.newClient();
  await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  assert.equal(await open(robin), null, 'and nobody else\'s');
  await robin.json('PUT', '/api/projects/tank/tweaks/chosen', { body: { chosen: [] } });
  assert.deepEqual(await open(robin), [], 'somebody who does not edit the game chooses too');
  assert.deepEqual(await open(), chosen);

  for (const bad of [
    'config/play.js', [{ path: '../x', at: ['A'] }], [{ path: 'config/play.js', at: [] }],
    [{ path: 'config/play.js', at: [{}] }], [{ path: 'config/play.js' }], [null],
    Array.from({ length: 201 }, () => ({ path: 'a.js', at: ['A'] })),
  ]) {
    const res = await app.client.json('PUT', '/api/projects/tank/tweaks/chosen', { body: { chosen: bad } });
    assert.equal(res.status, 400, JSON.stringify(bad).slice(0, 60));
  }
  assert.deepEqual(await open(), chosen, 'a refused list changes nothing');
});

test('the plan a game is in the middle of, until it is done or dropped', async (t) => {
  const app = await setup();
  t.after(() => app.close());
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  const open = (await app.client.json('GET', '/api/projects/tank')).body;
  assert.equal(open.plan, null);

  const project = app.db.prepare("SELECT id FROM projects WHERE slug = 'tank'").get();
  const chat = open.chats.find((c) => c.builder);
  const { lastInsertRowid } = app.db.prepare(
    `INSERT INTO messages (project_id, chat_id, kind, body, created_at) VALUES (?, ?, 'plan', '', ?)`,
  ).run(project.id, chat.id, new Date().toISOString());
  createPlan(app.db, {
    messageId: Number(lastInsertRowid), projectId: project.id, chatId: chat.id, request: 'a tank game',
    pieces: [{ title: 'The tank', files: [], what: '' }, { title: 'The shells', files: [], what: '' }],
    summary: 'A tank game', status: 'draft',
  });

  const { plan } = (await app.client.json('GET', '/api/projects/tank')).body;
  assert.deepEqual(plan, {
    chat_id: chat.id, message_id: Number(lastInsertRowid), status: 'draft', summary: 'A tank game',
    pieces: [{ title: 'The tank', status: 'todo' }, { title: 'The shells', status: 'todo' }],
  });
  setPlanStatus(app.db, Number(lastInsertRowid), 'paused');
  assert.equal(planGlance(app.db, project.id).status, 'paused');
  for (const over of ['done', 'dropped']) {
    setPlanStatus(app.db, Number(lastInsertRowid), over);
    assert.equal(planGlance(app.db, project.id), null, over);
  }
});
