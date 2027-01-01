// Quests, experience and rank (server/quests.js), and trophies
// (server/joy.js, server/achievements.js) — Dann, 2026-12-28. A quest is a
// ladder proved by what the studio already holds, settled by being asked
// about, paid once in chips and experience; an achievement gives at most
// fifty joy, and with fifty chips on it is a trophy that more chips raise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn, playerSignIn, startGames } from './helpers.js';
import {
  QUESTS, QUEST_CHIPS, QUEST_EXPERIENCE, rankOf, rankStarts, tallyFor,
} from '../server/quests.js';
import {
  JOY_MOST, CHIPS_MOST, trophyOf, joyOf, stashOf,
} from '../server/joy.js';

// The smallest PNG there is: a picture, which is what dressing is made of.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const FILE = `
const ACHIEVEMENTS = [
  { id: "first-run", name: "First run", how: "Finish a run", icon: "🚀", when: { moment: "run-over" }, tags: ["boss", " first  go ", 7] },
  { id: "halfway", name: "Halfway there", how: "Reach level 5", when: { moment: "level", atLeast: 5 } },
  { id: "all", name: "All of it", how: "Reach level 9", when: { moment: "level", atLeast: 9 } },
];
`;

async function studio(t) {
  const app = await setup();
  t.after(() => app.close());
  const dann = await signIn(app);
  return { app, dann };
}
const game = (app, name, slug) => app.client.json('POST', '/api/projects', { body: { name, slug } });
const write = (app, slug, rel, rawBody, headers = {}) => app.client.json('PUT', `/api/projects/${slug}/files/${rel}`, {
  rawBody, headers: { 'content-type': 'application/octet-stream', ...headers },
});
const quests = async (app) => (await app.client.json('GET', '/api/quests')).body;
const quest = (body, id) => body.quests.find((q) => q.id === id);
// Chips nobody earned, for a test that needs more than a week gives.
const give = (app, userId, chips) => app.db.prepare(
  "INSERT INTO ledger (user_id, currency, delta, why, created_at) VALUES (?, 'chips', ?, 'test', ?)",
).run(userId, chips, new Date().toISOString());

test('a rank starts a little further on than the last', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(rankStarts), [0, 50, 150, 300, 500]);
  assert.deepEqual([0, 49, 50, 149, 150, 299, 300, 2855].map(rankOf), [1, 1, 2, 2, 3, 3, 4, 11]);
  // Every ladder has a payout for each of its steps, and an id of its own.
  assert.equal(new Set(QUESTS.map((q) => q.id)).size, QUESTS.length);
  for (const q of QUESTS) {
    assert.ok(q.steps.length >= 1 && q.steps.length <= QUEST_CHIPS.length, q.id);
    assert.deepEqual([...q.steps].sort((a, b) => a - b), q.steps, `${q.id} climbs`);
    for (const step of q.steps) assert.equal(typeof q.name(step), 'string');
  }
  assert.equal(QUEST_CHIPS.length, QUEST_EXPERIENCE.length);
});

test('somebody new has every quest ahead of them, and nothing paid', async (t) => {
  const { app } = await studio(t);
  const body = await quests(app);
  assert.equal(body.quests.length, QUESTS.length);
  assert.deepEqual(body.fresh, []);
  assert.deepEqual([body.rank, body.experience, body.from, body.next], [1, 0, 0, 50]);
  assert.equal(body.stash, 10, 'the week\'s chips and no more');
  const dressed = quest(body, 'dressed');
  assert.deepEqual(
    [dressed.name, dressed.have, dressed.need, dressed.chips, dressed.experience, dressed.steps, dressed.of, dressed.done],
    ['Dress a game: a hero and an icon', 0, 1, 2, 10, 0, 4, false],
  );
  assert.equal((await app.newClient().json('GET', '/api/quests')).status, 401, 'yours alone, and only signed in');
});

test('a quest is done by doing it, paid once, and then asks for more', async (t) => {
  const { app, dann } = await studio(t);
  await game(app, 'Tank', 'tank');
  let list = (await app.client.json('GET', '/api/projects')).body;
  assert.deepEqual([list[0].dressing.hero, list[0].dressing.icon], [false, false]);

  // One of the two pictures is not dressed.
  assert.equal((await write(app, 'tank', 'hero.png', PNG)).status, 201);
  assert.equal(quest(await quests(app), 'dressed').have, 0);
  assert.equal((await write(app, 'tank', 'icon.png', PNG)).status, 201);
  list = (await app.client.json('GET', '/api/projects')).body;
  assert.deepEqual([list[0].dressing.hero, list[0].dressing.icon], [true, true]);

  const body = await quests(app);
  assert.deepEqual(body.fresh, [{
    id: 'dressed', step: 1, name: 'Dress a game: a hero and an icon', chips: 2, experience: 10,
  }]);
  assert.equal(body.stash, 12);
  assert.equal(body.experience, 10);
  const dressed = quest(body, 'dressed');
  assert.deepEqual([dressed.name, dressed.have, dressed.need, dressed.chips, dressed.steps, dressed.done],
    ['Dress 5 games: a hero and an icon', 1, 5, 5, 1, false]);

  // Asked again: nothing new, nothing paid twice.
  const again = await quests(app);
  assert.deepEqual(again.fresh, []);
  assert.equal(again.stash, 12);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM ledger WHERE why = 'quest' AND user_id = ?").get(dann.id).n, 1);

  // Undressed again, the step stays done: done is done.
  await app.client.json('DELETE', '/api/projects/tank/files/icon.png');
  const after = await quests(app);
  assert.equal(quest(after, 'dressed').steps, 1);
  assert.equal(after.stash, 12);
});

test('a quest\'s chips land in a full stash, and the week still stops at fifty', async (t) => {
  const { app, dann } = await studio(t);
  give(app, dann.id, 40);
  assert.equal(stashOf(app.db, dann.id), 50);
  await game(app, 'Tank', 'tank');
  await write(app, 'tank', 'hero.png', PNG);
  await write(app, 'tank', 'icon.png', PNG);
  assert.equal((await quests(app)).stash, 52);
  const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  assert.equal(stashOf(app.db, dann.id, nextMonth), 52, 'weeks later, the week has added nothing');
});

test('everything done before the first ask is paid at once', async (t) => {
  const { app, dann } = await studio(t);
  for (const slug of ['one', 'two']) {
    await game(app, slug, slug);
    await write(app, slug, 'hero.png', PNG);
    await write(app, slug, 'icon.png', PNG);
    await write(app, slug, 'config/achievements.js', FILE);
  }
  await app.client.json('POST', '/api/projects/one/publish', { body: { published: true } });
  const tally = await tallyFor(app.db, app.gamesDir, dann.id);
  assert.deepEqual([tally.dressed, tally.published, tally.rules], [2, 1, 2]);
  const body = await quests(app);
  assert.deepEqual(body.fresh.map((f) => f.id).sort(), ['dressed', 'published', 'rules']);
  assert.equal(body.stash, 10 + 3 * 2);
  assert.equal(body.experience, 30);
});

// ⚠️ Making a trophy paid 2 chips until 2027-01-01 and 20 after: whoever made
// one before is paid the difference, once, and no experience twice.
test('a step done when it paid less is topped up to what it pays now, once', async (t) => {
  const { app, dann } = await studio(t);
  app.db.prepare(
    "INSERT INTO quests (user_id, quest, step, chips, experience, created_at) VALUES (?, 'trophies', 1, 2, 10, ?)",
  ).run(dann.id, new Date().toISOString());
  const body = await quests(app);
  assert.deepEqual(body.fresh, [{
    id: 'trophies', step: 1, name: 'Make a trophy', chips: 18, experience: 0, raised: true,
  }]);
  assert.equal(body.stash, 28);
  assert.equal(body.experience, 10);
  const again = await quests(app);
  assert.deepEqual([again.fresh, again.stash], [[], 28]);
  assert.equal(app.db.prepare("SELECT chips FROM quests WHERE user_id = ? AND quest = 'trophies'").get(dann.id).chips, 20);
});

test('a tweak saved under Play is counted once a game, on the studio\'s own word', async (t) => {
  const { app, dann } = await studio(t);
  await game(app, 'Tank', 'tank');
  const play = (text, doing) => write(app, 'tank', 'config/play.js', text, doing ? { 'x-studio-doing': doing } : {});
  await play('const SPEED = 1;\n');
  assert.equal(quest(await quests(app), 'tweaked').have, 0, 'a plain save is not a tweak');
  await play('const SPEED = 2;\n', 'dancing');
  assert.equal(quest(await quests(app), 'tweaked').have, 0, 'nor is a word the studio does not know');
  await play('const SPEED = 3;\n', 'tweak');
  await play('const SPEED = 4;\n', 'tweak');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM doings WHERE user_id = ?').get(dann.id).n, 1);
  const body = await quests(app);
  assert.ok(body.fresh.some((f) => f.id === 'tweaked'));
  assert.equal(quest(body, 'tweaked').have, 1);
  // The same bytes again change nothing, so they count for nothing either.
  await game(app, 'Other', 'other');
  await write(app, 'other', 'config/play.js', 'const SPEED = 1;\n');
  await write(app, 'other', 'config/play.js', 'const SPEED = 1;\n', { 'x-studio-doing': 'tweak' });
  assert.equal(quest(await quests(app), 'tweaked').have, 1);
});

test('an achievement gives fifty joy at most, and is a trophy that more chips raise', async (t) => {
  const { app, dann } = await studio(t);
  const games = await startGames(app, { unlockRate: { max: 1000 } });
  t.after(() => games.close());
  await game(app, 'Tank', 'tank');
  await write(app, 'tank', 'config/achievements.js', FILE);
  await app.client.json('POST', '/api/projects/tank/publish', { body: { published: true } });
  await playerSignIn(app, games);
  const pat = app.db.prepare("SELECT id FROM users WHERE email = 'pat@example.com'").get();
  const put = (id, chips) => app.client.json('POST', `/api/projects/tank/achievements/${id}/chips`, { body: { chips } });
  const row = async (id) => (await app.client.json('GET', '/api/projects/tank/achievements')).body.achievements.find((a) => a.id === id);

  assert.deepEqual([0, 49, 50, 99, 100, 199, 200, 999].map(trophyOf),
    [null, null, 'bronze', 'bronze', 'silver', 'silver', 'gold', 'gold']);
  assert.deepEqual([JOY_MOST, CHIPS_MOST], [50, 200]);

  await games.client.json('POST', '/_achievements/tank', { body: { id: 'first-run' } });
  give(app, dann.id, 400);
  let res = await put('first-run', 49);
  assert.deepEqual([res.body.joy, res.body.chips, res.body.trophy], [49, 49, null]);
  assert.equal(joyOf(app.db, pat.id), 49);
  assert.deepEqual((await app.client.json('GET', '/api/trophies')).body.trophies, []);

  // The fiftieth chip: a bronze trophy, and the last joy it will ever give.
  res = await put('first-run', 1);
  assert.deepEqual([res.body.joy, res.body.chips, res.body.trophy], [50, 50, 'bronze']);
  assert.equal(joyOf(app.db, pat.id), 50);
  res = await put('first-run', 50);
  assert.deepEqual([res.body.joy, res.body.chips, res.body.trophy], [50, 100, 'silver']);
  assert.equal(joyOf(app.db, pat.id), 50, 'more chips make nobody any more joy');
  assert.deepEqual([(await row('first-run')).joy, (await row('first-run')).chips, (await row('first-run')).trophy], [50, 100, 'silver']);

  // Gold is as far as chips go: one too many is refused whole, and says how
  // many it would take.
  res = await put('first-run', 101);
  assert.equal(res.status, 409);
  assert.match(res.body.error, /100 more chips at most/);
  res = await put('first-run', 100);
  assert.deepEqual([res.body.chips, res.body.trophy], [200, 'gold']);
  res = await put('first-run', 1);
  assert.equal(res.status, 409);
  assert.match(res.body.error, /gold trophy already/);

  // The case: whoever holds it has it — Pat, who earned it, and not Dann,
  // who only paid for it — with its name, its game and when they earned it.
  const page = (await app.client.json('GET', `/api/users/${pat.id}`)).body;
  assert.equal(page.trophies.length, 1);
  const [trophy] = page.trophies;
  assert.deepEqual([trophy.slug, trophy.game, trophy.id, trophy.name, trophy.icon, trophy.rank],
    ['tank', 'Tank', 'first-run', 'First run', '🚀', 'gold']);
  // Its tags as the game's file says them, read kindly: each as a tag is
  // kept, and what is not a tag left out.
  assert.deepEqual(trophy.tags, ['boss', 'first go']);
  assert.ok(Date.parse(trophy.got) > 0);
  assert.deepEqual([page.rank, page.experience], [1, 0], 'their rank is on their page; their quests are not');
  assert.equal('quests' in page, false);
  assert.deepEqual((await app.client.json('GET', '/api/trophies')).body.trophies, []);

  // A game is told its own player's, on the games origin (Dann, 2026-12-28):
  // the same list, and for nobody signed in an empty one, never an error.
  const told = await games.client.json('GET', '/_trophies');
  assert.equal(told.status, 200);
  assert.deepEqual(told.body.trophies, page.trophies);
  assert.deepEqual(Object.keys(told.body.trophies[0]).sort(),
    ['game', 'got', 'icon', 'id', 'name', 'rank', 'slug', 'tags'], 'and nothing in it is anybody’s name');
  const nobody = await games.newClient().json('GET', '/_trophies');
  assert.deepEqual([nobody.status, nobody.body], [200, { trophies: [] }]);

  // An unpublished game's trophies are in nobody's case, as its joy is unpaid.
  await app.client.json('POST', '/api/projects/tank/publish', { body: { published: false } });
  assert.deepEqual((await app.client.json('GET', `/api/users/${pat.id}`)).body.trophies, []);
  assert.deepEqual((await games.client.json('GET', '/_trophies')).body.trophies, []);

  // And making one is a quest of the game's own maker, which pays like the
  // hard thing it is (Dann, 2027-01-01): 20 for a trophy, 35 for a silver
  // one, 50 for a gold — more than the ladder's own 2.
  const body = await quests(app);
  const paid = (id) => body.fresh.find((f) => f.id === id);
  assert.deepEqual([paid('trophies').chips, paid('silver').chips, paid('gold').chips], [20, 35, 50]);
  assert.deepEqual([paid('silver').experience, paid('gold').experience], [50, 100]);
  assert.deepEqual([quest(body, 'silver').done, quest(body, 'gold').done], [true, true]);
  assert.equal(quest(body, 'trophies').chips, 20, 'and so does the next step of it');
  assert.equal(quest(body, 'trophies').steps, 1);
  assert.equal(quest(body, 'put').have, 200);
  assert.equal(quest(body, 'put').done, true);
  assert.equal(quest(body, 'players').steps, 1, 'Pat played Dann\'s game');
});

/* Levels, and who made them (server/levels.js; Dann, 2027-01-01) --------------- */

const level = (...levels) => [
  'const LEVELS = [', ...levels.flatMap((rows) => ['  [', ...rows.map((row) => `    ${JSON.stringify(row)},`), '  ],']), '];', '',
  'const SQUARES = {};', '',
].join('\n');
const A = ['#S.G#'];
const B = ['#S..G#'];
const C = ['#S...G#'];
const FILE_OF_LEVELS = 'config/level.js';

test('a level made in somebody else’s game is a quest, counted by the studio, once a game', async (t) => {
  const { app, dann } = await studio(t);
  await game(app, 'Tank', 'tank');
  await write(app, 'tank', FILE_OF_LEVELS, level(A));
  await write(app, 'tank', FILE_OF_LEVELS, level(A, B));
  assert.equal(quest(await quests(app), 'leveled').have, 0, 'a level in your own game is not this quest');
  assert.equal(quest(await quests(app), 'leveled').name, 'Make a level in somebody else’s game');

  // Robin, in a browser of their own, in Dann's open game.
  const robin = app.newClient();
  const who = await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  const put = (slug, text, headers = {}) => robin.json('PUT', `/api/projects/${slug}/files/${FILE_OF_LEVELS}`, {
    rawBody: text, headers: { 'content-type': 'application/octet-stream', ...headers },
  });
  const theirs = async () => quest((await robin.json('GET', '/api/quests')).body, 'leveled');
  const noted = () => app.db.prepare("SELECT COUNT(*) AS n FROM doings WHERE user_id = ? AND what = 'level'").get(who.id).n;

  // A level changed where it stood is not one made, and nor is one taken out.
  await put('tank', level(A, C));
  await put('tank', level(A));
  assert.equal(noted(), 0);
  // ⚠️ Nor is the studio told so by a client: the count is the file's.
  await put('tank', level(B), { 'x-studio-doing': 'level' });
  assert.equal(noted(), 0, 'a word in a header makes no level');
  assert.equal((await theirs()).have, 0);

  // One more level than the file had: made.
  assert.equal((await put('tank', level(B, C))).status < 300, true);
  assert.equal(noted(), 1);
  const after = await theirs();
  assert.equal(after.have, 1);
  assert.equal(after.steps, 1, 'the first step, done');
  assert.equal(after.name, 'Make a level in 3 other people’s games', 'and it asks for more');
  // A second level in the same game is the same game.
  await put('tank', level(B, C, A));
  assert.equal(noted(), 1);
  assert.equal((await theirs()).have, 1);
  // Another of Dann's games is another.
  await game(app, 'Boat', 'boat');
  await write(app, 'boat', FILE_OF_LEVELS, level(A));
  await put('boat', level(A, B));
  assert.equal((await theirs()).have, 2);
  // Robin's own game is not somebody else's.
  await robin.json('POST', '/api/projects', { body: { name: 'Mine', slug: 'mine' } });
  await put('mine', level(A));
  await put('mine', level(A, B));
  assert.equal((await theirs()).have, 2);
  assert.equal(quest(await quests(app), 'leveled').have, 0, 'and none of it is Dann’s');
  assert.ok(dann.id !== who.id);
});

test('an alias of your own is a quest, done by picking one', async (t) => {
  const { app } = await studio(t);
  const before = quest(await quests(app), 'alias');
  assert.deepEqual([before.name, before.have, before.need, before.done], ['Pick your alias', 0, 1, false]);
  const set = await app.client.json('PATCH', '/api/me', { body: { alias: 'Captain' } });
  assert.equal(set.status, 200);
  const body = await quests(app);
  assert.ok(body.fresh.some((f) => f.id === 'alias'), 'paid at the next ask');
  assert.equal(quest(body, 'alias').done, true);
});

test('who made a level is read from the versions of its file: the first to hold it, followed as it moves', async (t) => {
  const { app } = await studio(t);
  await game(app, 'Tank', 'tank');
  const made = async (client = app.client) => (await client.json('GET', '/api/projects/tank/levels')).body.levels;
  assert.deepEqual(await made(), [], 'a game with no levels has none made');

  await write(app, 'tank', FILE_OF_LEVELS, level(A));
  // ⚠️ Saved a moment ago and not yet a version: Dann's already.
  let levels = await made();
  assert.deepEqual(levels.map((l) => [l.n, l.name, l.by]), [[1, '', 'Dann']]);
  assert.equal(typeof levels[0].by_id, 'number');
  assert.ok(levels[0].alias, 'the alias its maker has, for the face beside it');
  await app.pending.settle('tank');

  // Robin adds one after it, and names it.
  const robin = app.newClient();
  await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  const put = (text) => robin.json('PUT', `/api/projects/tank/files/${FILE_OF_LEVELS}`, {
    rawBody: text, headers: { 'content-type': 'application/octet-stream' },
  });
  await put(`${level(A, B)}\nconst NAMES = [\n  "",\n  "The yard",\n];\n`);
  await app.pending.settle('tank');
  levels = await made();
  assert.deepEqual(levels.map((l) => [l.n, l.name, l.by]), [[1, '', 'Dann'], [2, 'The yard', 'Robin']]);

  // Moved to the front, it is still Robin's; changed where it stands, still
  // theirs — by its name — and Dann's first level, changed by Robin, is
  // still Dann's, by its place.
  await put(`${level(B, A)}\nconst NAMES = [\n  "The yard",\n  "",\n];\n`);
  await app.pending.settle('tank');
  assert.deepEqual((await made()).map((l) => l.by), ['Robin', 'Dann']);
  await put(`${level(C, ['#SoG#'])}\nconst NAMES = [\n  "The yard",\n  "",\n];\n`);
  await app.pending.settle('tank');
  assert.deepEqual((await made()).map((l) => l.by), ['Robin', 'Dann']);

  // Anybody signed in to the studio may ask; nobody signed out.
  assert.equal((await made(robin)).length, 2);
  assert.equal((await app.newClient().json('GET', '/api/projects/tank/levels')).status, 401);
});
