// Dressing (server/dressing.js, public/dressing.js, spec/ §3, §6): the
// pictures a project wears in the studio — a game, a chat or a gallery
// alike. One list of what there is to wear on each side, one read of the
// bytes wherever they are kept, and one place on the client that holds them.
// ⚠️ What makes it a primitive is the first test: the two lists are the same
// list, so a slot added to one and not the other fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setup, signIn, openStream } from './helpers.js';
import {
  SLOTS, fileOf, wears, isDressed, MAX_DRESSING_BYTES,
} from '../server/dressing.js';
import { install } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in — and the real
// `fetch` put back after it: the stand-in's refuses the network, and the
// server half of this file is asked over it. The client half answers its own.
const network = globalThis.fetch;
install();
globalThis.fetch = network;
const { S } = await import('../public/main.js');
const client = await import('../public/dressing.js');

// The smallest PNG there is.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const BARE = { chat: false, hero: false, icon: false };

async function studio(t) {
  const app = await setup();
  t.after(() => app.close());
  const dann = await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  await app.client.json('POST', '/api/projects', { body: { name: 'Room', slug: 'room', kind: 'chat' } });
  await app.client.json('POST', '/api/projects', { body: { name: 'Pics', slug: 'pics', kind: 'gallery' } });
  return { app, dann };
}
const put = (who, slug, slot, rawBody = PNG, type = 'image/png') => who.json('PUT', `/api/projects/${slug}/dressing/${slot}`, {
  rawBody, headers: { 'content-type': type },
});
const picture = (who, slug, slot) => who.get(`/api/projects/${slug}/dressing/${slot}`);
const listed = async (who, slug) => (await who.json('GET', '/api/projects')).body.find((p) => p.slug === slug).dressing;

test('one list of what there is to wear, the same on both sides', () => {
  assert.deepEqual(client.SLOTS, SLOTS);
  for (const slot of SLOTS) {
    assert.equal(client.fileOf(slot), fileOf(slot));
    assert.equal(client.slotOf(fileOf(slot)), slot);
    // Each said in words, with a blank to draw and a size to fit to.
    const info = client.DRESSING[slot];
    assert.ok(info.name && info.what && info.hint, `${slot} is explained`);
    assert.equal(info.draw.length, 2);
    assert.equal(info.fit.length, 2);
  }
  assert.deepEqual(Object.keys(client.DRESSING), SLOTS, 'and nothing explained that cannot be worn');
  assert.equal(client.slotOf('assets/sprites/icon.png'), null, 'root only: a sprite called icon.png dresses nothing');
});

test('a chat and a gallery are dressed as a game is, and read the same way', async (t) => {
  const { app } = await studio(t);
  for (const slug of ['tank', 'room', 'pics']) assert.deepEqual(await listed(app.client, slug), BARE, slug);

  const stream = await openStream(app.client);
  t.after(() => stream.close());
  for (const slug of ['room', 'pics']) {
    assert.equal((await picture(app.client, slug, 'hero')).status, 404, 'nothing worn yet');
    const worn = await put(app.client, slug, 'hero');
    assert.equal(worn.status, 200);
    assert.deepEqual(worn.body.dressing, { ...BARE, hero: true });
    assert.deepEqual(await listed(app.client, slug), { ...BARE, hero: true });
    const told = await stream.waitFor((e) => e.event === 'dressing.changed' && e.data.project_slug === slug);
    assert.deepEqual(told.data, { project_slug: slug, slot: 'hero', dressing: { ...BARE, hero: true } });

    const got = await picture(app.client, slug, 'hero');
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal(got.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG);
  }

  // A game's is a file of its tree, and the same address reads it.
  fs.writeFileSync(path.join(app.gamesDir, 'tank', 'icon.png'), PNG);
  assert.deepEqual(await listed(app.client, 'tank'), { ...BARE, icon: true });
  const got = await picture(app.client, 'tank', 'icon');
  assert.equal(got.status, 200);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG);
  assert.equal((await picture(app.client, 'tank', 'hero')).status, 404);

  // Replaced, it is still one; taken off, it is gone.
  assert.equal((await put(app.client, 'room', 'hero')).status, 200);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM dressing').get().c, 2);
  const off = await app.client.json('DELETE', '/api/projects/room/dressing/hero');
  assert.deepEqual(off.body.dressing, BARE);
  assert.equal((await picture(app.client, 'room', 'hero')).status, 404);
  assert.equal((await app.client.json('DELETE', '/api/projects/room/dressing/hero')).status, 404);
});

test('⚠️ what is worn is a small PNG, put on by somebody who may change the project', async (t) => {
  const { app } = await studio(t);
  assert.equal((await put(app.client, 'room', 'banner')).status, 404, 'a slot, or nothing');
  assert.equal((await put(app.client, 'room', 'hero', PNG, 'application/octet-stream')).status, 415, 'declared as a PNG');
  assert.equal((await put(app.client, 'room', 'hero', Buffer.from('<svg/>'))).status, 400, 'and is one');
  assert.equal((await put(app.client, 'room', 'hero', Buffer.alloc(MAX_DRESSING_BYTES + 1))).status, 413);
  // A PNG that says it is enormous.
  const huge = Buffer.from(PNG);
  huge.writeUInt32BE(4096, 16);
  assert.equal((await put(app.client, 'room', 'hero', huge)).status, 400);

  // ⚠️ A game's dressing is a file: it goes in through the door every file
  // goes through, so it is a version and is refused where a file would be.
  assert.equal((await put(app.client, 'tank', 'hero')).status, 409);
  assert.equal((await app.client.json('DELETE', '/api/projects/tank/dressing/hero')).status, 409);

  // Signed out: nothing, not even the picture.
  const nobody = app.newClient();
  assert.equal((await put(nobody, 'room', 'hero')).status, 401);
  assert.equal((await picture(nobody, 'room', 'hero')).status, 401);

  // Somebody else: a chat is everybody's, a gallery is its editors'.
  const robin = app.newClient();
  await signIn(app, { email: 'robin@example.com', displayName: 'Robin', client: robin });
  assert.equal((await put(robin, 'room', 'icon')).status, 200);
  assert.equal((await put(robin, 'pics', 'icon')).status, 403);
  assert.equal((await put(app.client, 'pics', 'icon')).status, 200);
  assert.equal((await picture(robin, 'pics', 'icon')).status, 200, 'worn in front of everybody');
});

test('a game is dressed when it wears the two the games page shows', () => {
  assert.equal(isDressed({ chat: true, hero: true, icon: false }), false);
  assert.equal(isDressed({ chat: false, hero: true, icon: true }), true);
  assert.deepEqual(wears(null, '/nowhere/at/all', { kind: 'game' }), BARE);
});

/* The client ------------------------------------------------------------- */

const row = (slug, kind, dressing, extra = {}) => ({
  slug, name: slug, kind, archived: false, dressing: { ...BARE, ...dressing }, ...extra,
});

// A studio that answers each picture asked for, and says which were.
function answering(t, missing = new Set()) {
  const asked = [];
  const real = globalThis.fetch;
  const made = URL.createObjectURL;
  const revoked = [];
  const revoke = URL.revokeObjectURL;
  let n = 0;
  URL.createObjectURL = () => `blob:${n += 1}`;
  URL.revokeObjectURL = (url) => revoked.push(url);
  globalThis.fetch = async (url, opts = {}) => {
    asked.push(`${opts.method ?? 'GET'} ${url}`);
    if ((opts.method ?? 'GET') !== 'GET') {
      return new Response('{"dressing":{}}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return missing.has(url) ? new Response('', { status: 404 }) : new Response(PNG, { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = real;
    URL.createObjectURL = made;
    URL.revokeObjectURL = revoke;
    S.worn = new Map();
    S.projects = [];
    S.slug = null;
  });
  return { asked, revoked };
}
const settled = () => new Promise((resolve) => { setTimeout(resolve, 5); });

test('the studio holds what each project wears where it would be seen, and asks once', async (t) => {
  const { asked } = answering(t);
  S.me = { id: 1, display_name: 'Dann' };
  S.loading = false;
  S.worn = new Map();
  S.slug = null;
  S.projects = [
    row('tank', 'game', { hero: true, icon: true, chat: true }),
    row('room', 'chat', { hero: true, chat: true }),
    row('pics', 'gallery', { icon: true }),
    row('away', 'game', { hero: true, icon: true }, { archived: true }),
    row('bare', 'game', {}),
  ];
  client.syncDressing();
  // The list read again while they are on their way: nothing asked twice.
  client.syncDressing();
  await settled();
  assert.deepEqual(asked.sort(), [
    'GET /api/projects/away/dressing/icon',
    'GET /api/projects/pics/dressing/icon',
    'GET /api/projects/room/dressing/hero',
    'GET /api/projects/tank/dressing/hero',
    'GET /api/projects/tank/dressing/icon',
  ], 'a hero and an icon for a card or a row; no wallpaper unopened, no hero put away');
  assert.ok(client.worn('room', 'hero'), 'a chat wears its hero as a game does');
  assert.ok(client.worn('pics', 'icon'));
  assert.equal(client.worn('tank', 'chat'), null);
  assert.equal(client.worn('bare', 'hero'), null);

  // Opened: the picture behind its conversation is asked for; left: let go.
  asked.length = 0;
  S.slug = 'room';
  client.syncDressing();
  await settled();
  assert.deepEqual(asked, ['GET /api/projects/room/dressing/chat']);
  assert.ok(client.worn('room', 'chat'));
  S.slug = null;
  client.syncDressing();
  assert.equal(client.worn('room', 'chat'), null);
  assert.ok(client.worn('room', 'hero'), 'its card keeps its hero');
});

test('a picture that changed is asked for again, and one taken off is let go', async (t) => {
  const missing = new Set();
  const { asked, revoked } = answering(t, missing);
  S.worn = new Map();
  S.slug = null;
  S.projects = [row('tank', 'game', { hero: true })];
  client.syncDressing();
  await settled();
  const first = client.worn('tank', 'hero');
  assert.ok(first);

  // A file of the tree was written: which way it went is not said.
  asked.length = 0;
  client.dressingChanged('tank', 'hero');
  await settled();
  assert.deepEqual(asked, ['GET /api/projects/tank/dressing/hero']);
  assert.notEqual(client.worn('tank', 'hero'), first);
  assert.deepEqual(revoked, [first], 'the old one is not kept');

  // Deleted: the fetch is the check, and the list's flag follows it.
  missing.add('/api/projects/tank/dressing/hero');
  client.dressingChanged('tank', 'hero');
  await settled();
  assert.equal(client.worn('tank', 'hero'), null);
  assert.equal(S.projects[0].dressing.hero, false);
  assert.equal(client.wears(S.projects[0], 'hero'), false);

  // A wallpaper of a project nobody has open is not fetched at all.
  asked.length = 0;
  client.dressingChanged('tank', 'chat');
  await settled();
  assert.deepEqual(asked, []);
});

// The way in: a game's is under Pictures, where its three are files; a chat
// and a gallery have no files, so theirs is in their ··· — and the dialog
// behind either is the same one.
test('a chat and a gallery are dressed from their ···, by the dialog a game is', async (t) => {
  answering(t);
  const { gameChoices } = await import('../public/chat.js');
  const { dialogFor } = await import('../public/dialogs.js');
  const { withClass, textOf } = await import('./dom-stand-in.js');
  const open = (p) => {
    S.project = { can_edit: true, mine: true, originator: true, agents: [], ...p };
    S.projects = [S.project];
    S.slug = p.slug;
    S.files = [];
    return S.project;
  };
  const offered = (p) => gameChoices(open(p)).map((c) => c.kind);
  assert.ok(offered(row('room', 'chat', {})).includes('add-dressing'));
  assert.ok(offered(row('pics', 'gallery', {})).includes('add-dressing'));
  assert.ok(!offered(row('tank', 'game', {})).includes('add-dressing'), 'a game’s is under Pictures');
  assert.ok(!offered(row('pics', 'gallery', {}, { can_edit: false })).includes('add-dressing'), 'left out, not greyed');

  const names = (dialog) => withClass(dialog, 'cname').map(textOf);
  open(row('room', 'chat', { hero: true }));
  assert.deepEqual(names(dialogFor({ kind: 'add-dressing' })), SLOTS.map((slot) => client.DRESSING[slot].name));
  assert.deepEqual(
    names(dialogFor({ kind: 'dressing', slot: 'hero' })),
    ['+ Upload one', '+ Add from the studio', 'Take it off'],
    'no drawing without a tree; and what is worn can be taken off',
  );
  assert.deepEqual(names(dialogFor({ kind: 'dressing', slot: 'icon' })), ['+ Upload one', '+ Add from the studio']);
  open(row('tank', 'game', { hero: true }));
  assert.deepEqual(
    names(dialogFor({ kind: 'dressing', slot: 'hero' })),
    ['+ Draw it', '+ Upload one', '+ Add from the studio'],
    'a game’s is a file: drawn in the editor, deleted under Pictures',
  );
  S.project = null;
});

test('putting one on a chat sends the picture; a game\'s is saved as its file', async (t) => {
  const { asked } = answering(t);
  S.worn = new Map();
  const room = row('room', 'chat', {});
  S.projects = [room];
  S.slug = 'room';
  assert.equal(await client.wear(room, 'hero', new Blob([PNG])), null);
  assert.deepEqual(asked, ['PUT /api/projects/room/dressing/hero', 'GET /api/projects/room/dressing/hero']);
  assert.ok(client.worn('room', 'hero'), 'worn at once, from the answer');
  assert.equal(client.wears(room, 'hero'), true);

  // Taken off: let go of at once. Nothing is asked for a picture known to
  // have gone — here, or in a browser told of it by the studio.
  asked.length = 0;
  assert.equal(await client.takeOff(room, 'hero'), null);
  assert.deepEqual(asked, ['DELETE /api/projects/room/dressing/hero']);
  assert.equal(client.worn('room', 'hero'), null);
  assert.equal(client.wears(room, 'hero'), false);

  await client.wear(room, 'icon', new Blob([PNG]));
  asked.length = 0;
  client.dressingChanged('room', 'icon', false);
  assert.deepEqual(asked, []);
  assert.equal(client.worn('room', 'icon'), null);
  client.dressingChanged('room', 'icon', true);
  await settled();
  assert.deepEqual(asked, ['GET /api/projects/room/dressing/icon']);
});
