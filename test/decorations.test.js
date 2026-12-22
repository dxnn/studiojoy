// The decoration challenge (server/decorations.js, public/decoration-shapes.js):
// in December everybody draws up to five decorations, each inside its shape
// and each 10 joy the moment it is hung on the tree; an admin gives any but
// their own more; and outside the season nothing is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { setup, signIn } from './helpers.js';
import {
  SHAPES, SIZE, insideDecoration, maskFor,
} from '../public/decoration-shapes.js';
import {
  AWARD_MOST, DECORATION_JOY, DECORATIONS_A_SEASON, makeDecoration, seasonOf,
} from '../server/decorations.js';
import { joyOf } from '../server/joy.js';

// A real PNG of a size, every pixel clear — what the pixel editor saves.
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
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.alloc((width * 4 + 1) * height))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const DECEMBER = new Date(Date.UTC(2026, 11, 21, 12));

test('three shapes, each a mask the pixel editor keeps every tool inside', () => {
  assert.deepEqual(SHAPES, ['bauble', 'star', 'bell']);
  for (const shape of SHAPES) {
    const mask = maskFor(shape);
    assert.equal(mask.length, SIZE * SIZE);
    const inside = mask.reduce((n, m) => n + m, 0);
    assert.ok(inside > 200 && inside < SIZE * SIZE - 100, `${shape} is a shape, not the whole square: ${inside}`);
    assert.equal(insideDecoration(shape, 0, 0), false, `${shape}: a corner is outside it`);
    assert.equal(insideDecoration(shape, 16, 18), true, `${shape}: the middle is inside it`);
    // Every one is the same on both sides, so it hangs straight.
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE / 2; x += 1) {
        assert.equal(mask[y * SIZE + x], mask[y * SIZE + SIZE - 1 - x], `${shape} at ${x},${y}`);
      }
    }
  }
  assert.equal(insideDecoration('bauble', 16, 2), true, 'the cap it hangs by');
  assert.equal(insideDecoration('star', 16, 5), true, 'the top point');
  assert.equal(insideDecoration('star', 4, 4), false, 'between two points');
  assert.equal(insideDecoration('bell', 16, 30), true, 'the clapper');
});

test('the tree is up from the first of December to Twelfth Night', () => {
  const at = (y, m, d) => seasonOf(new Date(Date.UTC(y, m - 1, d, 12)));
  assert.equal(at(2026, 11, 30), null);
  assert.equal(at(2026, 12, 1), 2026);
  assert.equal(at(2026, 12, 31), 2026);
  assert.equal(at(2027, 1, 6), 2026, 'January belongs to the December before it');
  assert.equal(at(2027, 1, 7), null);
  assert.equal(at(2027, 7, 1), null);
  // To the second, in UTC, whatever the clock on the wall says.
  const edge = (iso) => seasonOf(new Date(iso));
  assert.equal(edge('2026-11-30T23:59:59Z'), null);
  assert.equal(edge('2026-12-01T00:00:00Z'), 2026);
  assert.equal(edge('2027-01-06T23:59:59Z'), 2026);
  assert.equal(edge('2027-01-07T00:00:00Z'), null);
});

async function studio(t) {
  // ⚠️ Only the date is the test's: the tree is up, whenever this is run.
  t.mock.timers.enable({ apis: ['Date'], now: DECEMBER });
  const app = await setup();
  t.after(() => app.close());
  const dann = await signIn(app);
  app.db.prepare('UPDATE users SET admin = 1 WHERE id = ?').run(dann.id);
  const sam = app.newClient();
  const samUser = await signIn(app, { email: 'sam@example.com', displayName: 'Sam', client: sam });
  app.db.prepare('UPDATE users SET admin = 0 WHERE id = ?').run(samUser.id);
  return { app, dann, sam, samUser };
}

const hang = (client, shape, name, bytes = png(SIZE, SIZE), type = 'image/png') =>
  client.json('POST', `/api/decorations?shape=${shape}&name=${encodeURIComponent(name)}`, {
    rawBody: bytes, headers: { 'content-type': type },
  });

test('five decorations a person, 10 joy each, all on one tree', async (t) => {
  const { app, dann, sam, samUser } = await studio(t);
  assert.equal(DECORATIONS_A_SEASON, 5);
  assert.equal(DECORATION_JOY, 10);
  assert.equal((await app.client.json('GET', '/api/me')).body.decorating, true);

  assert.equal((await hang(sam, 'bauble', 'Wrong', png(32, 30))).status, 400, 'a decoration is 32 by 32');
  assert.equal((await hang(sam, 'sock', 'Wrong')).status, 400);
  assert.equal((await hang(sam, 'bauble', '  ')).status, 400, 'it needs a name');
  assert.equal((await hang(sam, 'bauble', 'Wrong', Buffer.from('not a png'))).status, 400);
  assert.equal((await hang(sam, 'bauble', 'Wrong', png(SIZE, SIZE), 'text/plain')).status, 415,
    'a PNG says it is one, so no page sends one without asking');
  assert.equal((await hang(sam, 'bauble', 'Wrong', Buffer.concat([png(SIZE, SIZE), Buffer.alloc(70 * 1024)]))).status, 413,
    'far too big for 32 by 32');
  assert.equal((await hang(sam, 'bauble', 'Bad\u0000name')).status, 400);
  assert.equal(joyOf(app.db, samUser.id), 0, 'nothing refused made any joy');

  const first = await hang(sam, 'bauble', 'Red one');
  assert.equal(first.status, 201);
  assert.deepEqual(first.body, { id: first.body.id, shape: 'bauble', name: 'Red one', joy: 10 });
  for (const [shape, name] of [['star', 'Top'], ['bell', 'Ding'], ['bell', 'Dong'], ['star', 'Twinkle']]) {
    assert.equal((await hang(sam, shape, name)).status, 201);
  }
  const sixth = await hang(sam, 'star', 'One more');
  assert.equal(sixth.status, 409);
  assert.match(sixth.body.error, /made 5 decorations/);
  assert.equal(joyOf(app.db, samUser.id), 50, 'up to five, and no more');

  await hang(app.client, 'star', 'Dann’s');
  const tree = (await app.client.json('GET', '/api/decorations')).body;
  assert.equal(tree.season, 2026);
  assert.equal(tree.open, true);
  assert.deepEqual([tree.made, tree.most, tree.joy_each, tree.joy], [1, 5, 10, 10]);
  assert.deepEqual(tree.decorations.map((d) => [d.name, d.maker, d.mine, d.joy]), [
    ['Red one', 'Sam', false, 10], ['Top', 'Sam', false, 10], ['Ding', 'Sam', false, 10],
    ['Dong', 'Sam', false, 10], ['Twinkle', 'Sam', false, 10], ['Dann’s', 'Dann', true, 10],
  ], 'oldest first, so where one hangs never moves');
  assert.equal(tree.decorations[0].bytes, undefined, 'the picture has its own address');

  const picture = await app.client.request('GET', `/api/decorations/${first.body.id}/picture`);
  assert.equal(picture.headers.get('content-type'), 'image/png');
  assert.match(picture.headers.get('cache-control'), /immutable/, 'a decoration never changes');
  assert.equal((await app.client.request('GET', '/api/decorations/999/picture')).status, 404);
  assert.equal(joyOf(app.db, dann.id), 10);
});

test('an admin gives a decoration more joy — anybody\'s but their own', async (t) => {
  const { app, dann, sam, samUser } = await studio(t);
  const sams = (await hang(sam, 'bell', 'Ding')).body;
  const danns = (await hang(app.client, 'star', 'Top')).body;
  const award = (client, id, body) => client.json('POST', `/api/decorations/${id}/award`, { body });

  assert.equal((await award(sam, danns.id, { joy: 5 })).status, 403, 'only an admin');
  assert.equal((await award(app.client, danns.id, { joy: 5 })).status, 409, 'not their own');
  assert.equal((await award(app.client, 999, { joy: 5 })).status, 404);
  for (const joy of [0, -5, 1.5, AWARD_MOST + 1, '5', undefined]) {
    assert.equal((await award(app.client, sams.id, { joy })).status, 400, `joy: ${joy}`);
  }
  // ⚠️ No JSON, no joy: a body any page on the same site could send without
  // a preflight gives nobody anything.
  const plain = await app.client.request('POST', `/api/decorations/${sams.id}/award`, {
    rawBody: '', headers: { 'content-type': 'text/plain' },
  });
  assert.equal(plain.status, 415);
  assert.equal(joyOf(app.db, samUser.id), 10);

  const given = await award(app.client, sams.id, { joy: 20 });
  assert.equal(given.status, 201);
  assert.deepEqual(given.body, { id: sams.id, joy: 30 }, 'what it has brought its maker, all told');
  assert.equal((await award(app.client, sams.id, { joy: 5 })).body.joy, 35, 'as often as they like');
  assert.equal(joyOf(app.db, samUser.id), 35);
  assert.equal(joyOf(app.db, dann.id), 10, 'it costs the admin nothing');

  const rows = app.db.prepare('SELECT why, delta FROM ledger WHERE decoration_id = ? ORDER BY id').all(sams.id);
  assert.deepEqual(rows.map((r) => [r.why, r.delta]), [['decoration', 10], ['award', 20], ['award', 5]],
    'every one of them a row naming the decoration');

  // Somebody who has left the studio: what they made stays on the tree, and
  // is given no more joy — nor do they make another.
  app.db.prepare('UPDATE users SET deleted = 1 WHERE id = ?').run(samUser.id);
  const gone = await award(app.client, sams.id, { joy: 5 });
  assert.equal(gone.status, 409);
  assert.match(gone.body.error, /left the studio/);
  assert.equal(joyOf(app.db, samUser.id), 35);
  const tree = (await app.client.json('GET', '/api/decorations')).body.decorations;
  assert.deepEqual(tree.map((d) => [d.name, d.gone]), [['Ding', true], ['Top', false]]);
  assert.equal((await hang(sam, 'star', 'After')).status, 401);
  assert.throws(() => makeDecoration(app.db, samUser.id, { shape: 'star', name: 'After', bytes: png(SIZE, SIZE) }),
    /made in the studio/);
});

test('outside the season nothing is made, and the last tree is still there to look at', async (t) => {
  const { app, sam, samUser } = await studio(t);
  await hang(sam, 'bell', 'Ding');
  t.mock.timers.setTime(Date.UTC(2027, 1, 14));

  const late = await hang(sam, 'star', 'Late');
  assert.equal(late.status, 409);
  assert.match(late.body.error, /December/);
  assert.equal(joyOf(app.db, samUser.id), 10);
  assert.equal((await sam.json('GET', '/api/me')).body.decorating, false);
  const tree = (await sam.json('GET', '/api/decorations')).body;
  assert.deepEqual([tree.season, tree.open, tree.made], [2026, false, 0]);
  assert.deepEqual(tree.decorations.map((d) => d.name), ['Ding']);

  // The next December is a new tree, and five more.
  const next = new Date(Date.UTC(2027, 11, 2));
  for (let i = 0; i < DECORATIONS_A_SEASON; i += 1) {
    makeDecoration(app.db, samUser.id, { shape: 'star', name: `Star ${i}`, bytes: png(SIZE, SIZE) }, next);
  }
  assert.throws(() => makeDecoration(app.db, samUser.id, { shape: 'star', name: 'Six', bytes: png(SIZE, SIZE) }, next), /made 5/);
  t.mock.timers.setTime(next.getTime());
  assert.equal((await sam.json('GET', '/api/decorations')).body.decorations.length, 5, 'this year\'s only');
});
