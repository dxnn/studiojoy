// What the server adds to an open game for its Overview (spec/ §6): the last
// thing said in each chat, and the plan the game is in the middle of.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn } from './helpers.js';
import { createPlan, setPlanStatus, planGlance } from '../server/plans.js';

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
