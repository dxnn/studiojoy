// Gear and avatars (server/gear.js, public/gear-shapes.js, ideas/dreams.md §6):
// a head, a body and legs, each drawn inside its shape, and hair behind them
// all, drawn anywhere in the figure's box; five new pieces a
// person a week, theirs for nothing; everybody else's for 20 joy, which goes
// to nobody; and what is worn shows in the crew, in your settings and beside
// the games a person made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import {
  scratchDir, setup, signIn, startGames,
} from './helpers.js';
import { openDb } from '../server/db.js';
import { createUser } from '../server/auth.js';
import {
  SIZES, SLOTS, hasShape, insideShape, maskFor, outlineFor, placeStyle, shapeSvg,
} from '../public/gear-shapes.js';
import { GEAR_PRICE, MAKES_A_WEEK } from '../server/gear.js';
import { joyOf } from '../server/joy.js';

// A real PNG of a size, every pixel one colour: what the pixel editor saves.
function png(width, height) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Buffer.alloc((width * 4 + 1) * height);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('three shapes, stacked into one figure 32 wide, with hair behind them all', () => {
  assert.deepEqual(SLOTS, ['hair', 'head', 'body', 'legs'], 'back to front');
  for (const slot of SLOTS) {
    assert.equal(maskFor(slot).length, SIZES[slot].width * SIZES[slot].height);
    assert.match(shapeSvg(slot, '#123'), /^data:image\/svg\+xml,/);
  }
  for (const slot of ['head', 'body', 'legs']) assert.equal(SIZES[slot].width, 32);
  assert.equal(insideShape('head', 16, 16), true, 'the middle of the circle');
  assert.equal(insideShape('head', 0, 0), false, 'a corner is outside it');
  assert.equal(insideShape('legs', 15, 12), false, 'between the legs');
  assert.equal(insideShape('body', 0, 27), false, 'below an arm');

  // Hair is the figure's whole box, 8 to spare beside and over the rest, and
  // has no shape: every tool reaches every pixel, and nothing is bare.
  assert.deepEqual(SIZES.hair, { width: 48, height: 32 + 28 + 24 + 8 });
  assert.equal(maskFor('hair').every((m) => m === 1), true);
  assert.equal(hasShape('hair'), false);
  assert.equal(placeStyle('hair'), 'position:absolute;left:0%;top:0%;width:100%;height:100%');
  assert.equal(
    placeStyle('head', { width: 48, height: 48 }),
    'position:absolute;left:16.6667%;top:16.6667%;width:66.6667%;height:66.6667%',
    'the head alone is the square at the top of the figure',
  );
  assert.match(placeStyle('legs'), /top:73\.913%;.*height:26\.087%$/, 'the legs end where the figure does');

  // Drawing hair, the figure in front of it is a faint outline: the edge of
  // each piece, in its place, and nothing inside or around it.
  assert.equal(outlineFor('head'), null, 'a shaped piece has its shade instead');
  const outline = outlineFor('hair');
  const at = (x, y) => outline[y * SIZES.hair.width + x];
  assert.equal(outline.length, SIZES.hair.width * SIZES.hair.height);
  assert.equal(at(23, 8), 1, 'the top of the head');
  assert.equal(at(24, 24), 0, 'the middle of the face');
  assert.equal(at(14, 67), 1, 'the hem of the body');
  assert.equal(at(13, 91), 1, 'the sole of a foot');
  assert.equal(at(0, 0), 0, 'the room for hair');
});

async function studio(t) {
  const app = await setup();
  t.after(() => app.close());
  const dann = await signIn(app);
  const sam = app.newClient();
  const samUser = await signIn(app, { email: 'sam@example.com', displayName: 'Sam', client: sam });
  return { app, dann, sam, samUser };
}

const make = (client, slot, name, bytes = png(SIZES[slot]?.width ?? 32, SIZES[slot]?.height ?? 32)) =>
  client.json('POST', `/api/gear?slot=${slot}&name=${encodeURIComponent(name)}`, {
    rawBody: bytes, headers: { 'content-type': 'image/png' },
  });

test('a person makes five pieces a week, each the right size, and owns them', async (t) => {
  const { app } = await studio(t);
  assert.equal(MAKES_A_WEEK, 5);

  assert.equal((await make(app.client, 'head', 'Crown', png(32, 30))).status, 400, 'a head is 32 by 32');
  const small = await make(app.client, 'hair', 'Afro', png(32, 32));
  assert.equal(small.status, 400);
  assert.match(small.body.error, /hair gear is a 48 by 92 picture/);
  assert.equal((await make(app.client, 'hat', 'Crown')).status, 400);
  assert.equal((await make(app.client, 'head', '  ')).status, 400, 'it needs a name');
  assert.equal((await make(app.client, 'head', 'Crown', Buffer.from('not a png'))).status, 400);

  const crown = await make(app.client, 'head', 'Crown');
  assert.equal(crown.status, 201);
  assert.deepEqual(Object.keys(crown.body).sort(), ['id', 'name', 'slot']);
  await make(app.client, 'body', 'Cape');
  await make(app.client, 'legs', 'Boots');
  await make(app.client, 'hair', 'Afro');
  await make(app.client, 'head', 'Helmet');
  const sixth = await make(app.client, 'head', 'Hat');
  assert.equal(sixth.status, 409);
  assert.match(sixth.body.error, /5 pieces this week/);

  const wardrobe = await app.client.json('GET', '/api/gear');
  assert.equal(wardrobe.body.made_this_week, 5);
  assert.equal(wardrobe.body.price, GEAR_PRICE);
  assert.deepEqual(wardrobe.body.gear.map((g) => [g.name, g.owned, g.mine]), [
    ['Helmet', true, true], ['Afro', true, true], ['Boots', true, true], ['Cape', true, true], ['Crown', true, true],
  ], 'newest first, and the maker owns each for nothing');

  const picture = await app.client.request('GET', `/api/gear/${crown.body.id}/picture`);
  assert.equal(picture.headers.get('content-type'), 'image/png');
  assert.match(picture.headers.get('cache-control'), /immutable/);
});

test('everybody else buys it for 20 joy, which goes to nobody', async (t) => {
  const { app, dann, sam, samUser } = await studio(t);
  const crown = (await make(app.client, 'head', 'Crown')).body;

  const broke = await sam.json('POST', `/api/gear/${crown.id}/buy`);
  assert.equal(broke.status, 409);
  assert.match(broke.body.error, /20 joy, and you have 0/);

  app.db.prepare(
    "INSERT INTO ledger (user_id, currency, delta, why, created_at) VALUES (?, 'joy', 25, 'earned', ?)",
  ).run(samUser.id, new Date().toISOString());
  const bought = await sam.json('POST', `/api/gear/${crown.id}/buy`);
  assert.equal(bought.status, 201);
  assert.deepEqual(bought.body, { joy: 5 });
  assert.equal(joyOf(app.db, samUser.id), 5);
  assert.equal(joyOf(app.db, dann.id), 0, 'the maker gets none of it');
  assert.equal((await sam.json('POST', `/api/gear/${crown.id}/buy`)).status, 409, 'yours already');
  assert.equal((await sam.json('POST', '/api/gear/999/buy')).status, 404);
});

test('you wear what you own, in its own slot, and everybody sees it', async (t) => {
  const { app, sam } = await studio(t);
  const crown = (await make(app.client, 'head', 'Crown')).body;
  const cape = (await make(app.client, 'body', 'Cape')).body;
  const afro = (await make(app.client, 'hair', 'Afro')).body;

  assert.equal((await sam.json('PUT', '/api/me/avatar', { body: { head: crown.id } })).status, 404,
    'not Sam\'s to wear');
  assert.equal((await app.client.json('PUT', '/api/me/avatar', { body: { head: cape.id } })).status, 400,
    'a body on a head');
  assert.equal((await app.client.json('PUT', '/api/me/avatar', { body: { head: afro.id } })).status, 400,
    'hair on a head is still not a head');
  const worn = await app.client.json('PUT', '/api/me/avatar', { body: { head: crown.id, body: cape.id, hair: afro.id } });
  assert.deepEqual(worn.body, {
    hair: afro.id, head: crown.id, body: cape.id, legs: null,
  });
  assert.deepEqual(
    (await app.client.json('PUT', '/api/me/avatar', { body: { body: null } })).body,
    {
      hair: afro.id, head: crown.id, body: null, legs: null,
    },
    'taking one off leaves the others',
  );

  const dann = {
    hair: afro.id, head: crown.id, body: null, legs: null,
  };
  assert.deepEqual((await app.client.json('GET', '/api/me')).body.avatar, dann);
  const crew = (await sam.json('GET', '/api/users')).body;
  assert.deepEqual(crew.find((p) => p.display_name === 'Dann').avatar, dann);
  assert.deepEqual(crew.find((p) => p.display_name === 'Sam').avatar, {
    hair: null, head: null, body: null, legs: null,
  });
});

test('the catalog shows whoever made each game as their avatar, never their name', async (t) => {
  const { app } = await studio(t);
  const games = await startGames(app);
  t.after(() => games.close());
  const crown = (await make(app.client, 'head', 'Crown')).body;
  await app.client.json('PUT', '/api/me/avatar', { body: { head: crown.id } });
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  await app.client.json('POST', '/api/projects/tank/publish', { body: { published: true } });

  const page = await (await games.client.request('GET', '/')).text();
  const maker = page.match(/<span class="maker"[^>]*>.*?<\/span>/s)?.[0] ?? '';
  assert.match(maker, /title="made by Alias \d+"/);
  assert.match(maker, new RegExp(`<img class="head" src="/_gear/${crown.id}" style="position:absolute;[^"]*" alt="">`),
    'a worn piece alone, in its place, with no bare shape behind it');
  assert.match(maker, /<img class="body" src="data:image\/svg\+xml,/, 'the bare shape where nothing is worn');
  assert.doesNotMatch(maker, /class="hair"/, 'and no hair where none is');
  assert.doesNotMatch(page, /Dann/);

  const picture = await games.client.request('GET', `/_gear/${crown.id}`);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get('content-type'), 'image/png');
  assert.equal((await games.client.request('GET', '/_gear/999')).status, 404);
});

// The upgrade the real database takes: a gear table whose CHECK names three
// slots, built by hand in a file, then opened for real. Every piece comes
// through with its id and its picture, and so does the counter, because a
// picture is cached forever by its id.
test('a gear table from before hair is rebuilt to take it, every piece kept', (t) => {
  const dir = scratchDir('old-gear');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'db');
  const fresh = openDb(file);
  const dann = createUser(fresh, { email: 'dann@example.com', password: 'hunter2', displayName: 'Dann' }).id;
  fresh.close();

  const old = new DatabaseSync(file);
  old.exec(`
    DROP TABLE gear;
    CREATE TABLE gear (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot TEXT NOT NULL CHECK (slot IN ('head', 'body', 'legs')),
      name TEXT NOT NULL,
      bytes BLOB NOT NULL,
      made_by INTEGER NOT NULL REFERENCES users,
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_gear_maker ON gear (made_by, created_at);
  `);
  const at = '2026-10-05T00:00:00.000Z';
  const put = old.prepare('INSERT INTO gear (id, slot, name, bytes, made_by, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  put.run(1, 'head', 'Crown', png(32, 32), dann, at);
  put.run(4, 'body', 'Cape', png(32, 28), dann, at);
  assert.throws(() => put.run(5, 'hair', 'Afro', png(48, 92), dann, at), /CHECK constraint/, 'the old table refuses hair');
  old.prepare("UPDATE sqlite_sequence SET seq = 9 WHERE name = 'gear'").run();
  old.prepare('INSERT INTO gear_owned (user_id, gear_id, created_at) VALUES (?, 1, ?), (?, 4, ?)').run(dann, at, dann, at);
  old.prepare('UPDATE users SET wear_head = 1, wear_body = 4 WHERE id = ?').run(dann);
  old.close();

  const db = openDb(file);
  try {
    assert.deepEqual(
      db.prepare('SELECT id, slot, name, bytes FROM gear ORDER BY id').all()
        .map((g) => [g.id, g.slot, g.name, Buffer.from(g.bytes).equals(png(32, g.slot === 'head' ? 32 : 28))]),
      [[1, 'head', 'Crown', true], [4, 'body', 'Cape', true]],
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gear_owned').get().n, 2);
    const worn = db.prepare('SELECT wear_head, wear_body, wear_hair FROM users WHERE id = ?').get(dann);
    assert.deepEqual([worn.wear_head, worn.wear_body, worn.wear_hair], [1, 4, null]);
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_gear_maker'").get());
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);

    const afro = db.prepare('INSERT INTO gear (slot, name, bytes, made_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('hair', 'Afro', png(48, 92), dann, at);
    assert.equal(Number(afro.lastInsertRowid), 10, 'no id handed out twice');
    assert.throws(
      () => db.prepare('INSERT INTO gear_owned (user_id, gear_id, created_at) VALUES (?, 99, ?)').run(dann, at),
      /FOREIGN KEY/,
      'what pointed at gear still points at gear',
    );
  } finally {
    db.close();
  }
  openDb(file).close(); // and a table that takes hair is left alone
});
