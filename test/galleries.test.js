import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setup, signIn, startGames } from './helpers.js';
import { QUOTA_BYTES } from '../server/galleries.js';
import { galleryPage } from '../server/catalog.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(29, 2)]);

const upload = (client, slug, bytes, name = 'drawing.png', type = 'application/octet-stream') => client.json(
  'POST', `/api/projects/${slug}/items?name=${encodeURIComponent(name)}`,
  { rawBody: bytes, headers: { 'content-type': type } },
);

async function gallery(app, slug = 'pics', client = app.client) {
  const res = await client.json('POST', '/api/projects', { body: { name: 'My pics', slug, kind: 'gallery' } });
  assert.equal(res.status, 201);
  return res.body;
}

test('a gallery is a project with no tree and one room for its people', async () => {
  const app = await setup();
  try {
    await signIn(app);
    const made = await gallery(app);
    assert.equal(made.kind, 'gallery');
    // Somebody's pictures are theirs until they open them up.
    assert.equal(made.open_edit, false);
    assert.equal(made.chats.length, 1);
    assert.equal(made.chats[0].bots, false);

    const res = await app.client.json('GET', '/api/projects/pics');
    assert.deepEqual(res.body.gallery, {
      blurb: '', look: {}, hero_item: null, share_token: null, items: [],
    });
    assert.deepEqual(res.body.files, []);
    assert.equal(res.body.play_url, null);
    assert.equal(fs.existsSync(path.join(app.gamesDir, 'pics')), false);

    const put = await app.client.json('PUT', '/api/projects/pics/files/a.txt', { rawBody: 'x' });
    assert.equal(put.status, 409);
    assert.match(put.body.error, /gallery/);
    const room = await app.client.json('POST', '/api/projects/pics/chats', { body: { name: 'Two' } });
    assert.equal(room.status, 409);
    // What only a game does is refused by its own name: it was "a chat".
    const fork = await app.client.json('POST', '/api/projects/pics/fork', { body: { name: 'More' } });
    assert.equal(fork.status, 400);
    assert.equal(fork.body.error, 'a gallery has no files to fork');

    const games = await startGames(app);
    try {
      assert.equal((await games.client.get('/pics/')).status, 404);
    } finally {
      await games.close();
    }
  } finally {
    await app.close();
  }
});

test('a thing goes in, is shown to the studio, and nowhere else', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await gallery(app);
    await gallery(app, 'other');

    const up = await upload(app.client, 'pics', PNG, 'My Cat.png');
    assert.equal(up.status, 201);
    assert.equal(up.body.name, 'My Cat');
    assert.equal(up.body.kind, 'image');
    assert.equal(up.body.by, 'Dann');
    assert.equal(up.body.src, `/api/projects/pics/media/${up.body.hash}`);

    const res = await app.client.get(up.body.src);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('content-security-policy'), 'sandbox');
    assert.match(res.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);

    // The same hash through a gallery that does not show it reaches nothing.
    assert.equal((await app.client.get(`/api/projects/other/media/${up.body.hash}`)).status, 404);
    // Nor does anybody signed out.
    const stranger = app.newClient();
    assert.equal((await stranger.get(up.body.src)).status, 401);

    const listed = await app.client.json('GET', '/api/projects/pics');
    assert.deepEqual(listed.body.gallery.items.map((i) => i.id), [up.body.id]);
  } finally {
    await app.close();
  }
});

test('only what a browser can show gets in, and a refusal says why', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await gallery(app);
    // A same-site game could send these without a preflight.
    const form = await upload(app.client, 'pics', PNG, 'a.png', 'text/plain');
    assert.equal(form.status, 415);
    const svg = await upload(app.client, 'pics', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'));
    assert.equal(svg.status, 415);
    assert.match(svg.body.error, /not a picture, a movie or a song/);
    assert.deepEqual(fs.readdirSync(path.join(app.mediaDir, 'tmp')), []);
    assert.equal((await app.client.json('GET', '/api/projects/pics')).body.gallery.items.length, 0);
  } finally {
    await app.close();
  }
});

// No size cap: 10 MB is what a game's tree will hold in git, and a gallery
// is not in git.
test('a picture over a game file\'s 10 MB goes in a gallery whole', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await gallery(app);
    const big = Buffer.concat([PNG, Buffer.alloc(11 * 1024 * 1024)]);
    const res = await upload(app.client, 'pics', big);
    assert.equal(res.status, 201);
    assert.equal(res.body.size, big.length);
    assert.deepEqual(fs.readdirSync(path.join(app.mediaDir, 'tmp')), []);
  } finally {
    await app.close();
  }
});

test('a gallery is changed by its editors, as a game is', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await gallery(app);
    const other = app.newClient();
    const pat = await signIn(app, { email: 'pat@example.com', displayName: 'Pat', client: other });

    assert.equal((await upload(other, 'pics', PNG)).status, 403);
    const up = await upload(app.client, 'pics', PNG);
    // Not an editor, still somebody in the studio: they may look.
    assert.equal((await other.get(up.body.src)).status, 200);

    await app.client.json('POST', '/api/projects/pics/authors', { body: { user_id: pat.id } });
    const theirs = await upload(other, 'pics', MP3, 'song.mp3');
    assert.equal(theirs.status, 201);
    assert.equal(theirs.body.kind, 'audio');
    assert.equal(theirs.body.by, 'Pat');
  } finally {
    await app.close();
  }
});

test('things are named, captioned, ordered, put on top and taken out', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await gallery(app);
    const pic = (await upload(app.client, 'pics', PNG)).body;
    const song = (await upload(app.client, 'pics', MP3, 'song.mp3')).body;

    const named = await app.client.json('PATCH', `/api/projects/pics/items/${pic.id}`, {
      body: { name: 'Cat', caption: 'Drawn on Tuesday.\nIn pencil.' },
    });
    assert.equal(named.body.name, 'Cat');
    assert.equal(named.body.caption, 'Drawn on Tuesday.\nIn pencil.');
    const sneaky = await app.client.json('PATCH', `/api/projects/pics/items/${pic.id}`, { body: { name: 'C‮at' } });
    assert.equal(sneaky.status, 400);

    const change = (body) => app.client.json('PATCH', '/api/projects/pics/gallery', { body });
    assert.equal((await change({ order: [song.id, pic.id] })).status, 204);
    assert.equal((await change({ order: [song.id] })).status, 409);
    assert.equal((await change({ look: { primary: '#33CCFF', deep: '#101020' } })).status, 204);
    assert.equal((await change({ look: { primary: 'red' } })).status, 400);
    assert.equal((await change({ look: { shiny: '#ffffff' } })).status, 400);
    assert.equal((await change({ hero_item: song.id })).status, 400);
    assert.equal((await change({ hero_item: pic.id, blurb: 'All my things.' })).status, 204);

    let g = (await app.client.json('GET', '/api/projects/pics')).body.gallery;
    assert.deepEqual(g.items.map((i) => i.id), [song.id, pic.id]);
    assert.deepEqual(g.look, { primary: '#33ccff', deep: '#101020' });
    assert.equal(g.hero_item, pic.id);
    assert.equal(g.blurb, 'All my things.');

    assert.equal((await app.client.del(`/api/projects/pics/items/${pic.id}`)).status, 204);
    g = (await app.client.json('GET', '/api/projects/pics')).body.gallery;
    assert.deepEqual(g.items.map((i) => i.id), [song.id]);
    assert.equal(g.hero_item, null);
    // The media stays: the store never deletes (spec/ §4).
    assert.ok(app.db.prepare('SELECT 1 FROM media WHERE hash = ?').get(pic.hash));
  } finally {
    await app.close();
  }
});

test('a change is told to every tab and dates the gallery', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await gallery(app);
    const seen = [];
    app.broker.subscribe(0, (frame) => seen.push(frame));
    app.db.prepare("UPDATE projects SET updated_at = '2000-01-01T00:00:00.000Z' WHERE slug = 'pics'").run();
    await upload(app.client, 'pics', PNG);
    assert.ok(seen.some((f) => f.startsWith('event: gallery.changed') && f.includes('"project_slug":"pics"')));
    const { updated_at: when } = app.db.prepare("SELECT updated_at FROM projects WHERE slug = 'pics'").get();
    assert.notEqual(when, '2000-01-01T00:00:00.000Z');
  } finally {
    await app.close();
  }
});

test('a person past their share of the store is told so', async () => {
  const app = await setup();
  try {
    const me = await signIn(app);
    const made = await gallery(app);
    const project = app.db.prepare('SELECT id FROM projects WHERE slug = ?').get(made.slug);
    app.db.prepare("INSERT INTO media (hash, mime, size, created_at) VALUES (?, 'video/mp4', ?, '')")
      .run('f'.repeat(64), QUOTA_BYTES);
    app.db.prepare(
      `INSERT INTO gallery_items (project_id, hash, name, position, added_by, created_at)
       VALUES (?, ?, 'Big', 0, ?, '')`,
    ).run(project.id, 'f'.repeat(64), me.id);
    const res = await upload(app.client, 'pics', PNG);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /1 GB/);

    // A megabyte short of full, a 2 MB file is stopped where it passes the
    // 1 GB — mid-stream, leaving nothing — and the person is told why.
    app.db.prepare('UPDATE media SET size = ? WHERE hash = ?').run(QUOTA_BYTES - 1024 * 1024, 'f'.repeat(64));
    const over = await upload(app.client, 'pics', Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]));
    assert.equal(over.status, 409);
    assert.match(over.body.error, /1 GB/);
    assert.deepEqual(fs.readdirSync(path.join(app.mediaDir, 'tmp')), []);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM media').get().n, 1, 'nothing stored');
  } finally {
    await app.close();
  }
});

// ⚠️ The shared page's words are light and stay light: a Background picked
// white put them on white, and a name written in a colour picked dark could
// not be read either. The page wears its four as the studio does
// (public/look.js), and the Bright one only once any is picked — unpicked it
// is the studio's gold, which is a number's.
test('a shared gallery wears all four of its colours, and its words stay read', () => {
  const page = (look) => galleryPage({ token: 't', name: 'Pics', blurb: 'Ours', look });
  const plain = page({});
  assert.match(plain, /<body>/, 'nobody picked a colour: the studio\'s own, and no dress');
  const worn = page({ deep: '#ffffff', highlight: '#000000', primary: '#00ff88', shiny: '#123456', accent: 'red' });
  assert.match(worn, /<body class="own-look">/);
  assert.match(worn, /--g-primary: #00ff88;/, 'a colour nothing is written on or in is worn as picked');
  assert.match(worn, /--g-deep: #303030;/, 'white, worn dark');
  assert.match(worn, /--g-highlight: #aaaaaa;/, 'black, worn pale');
  assert.doesNotMatch(worn, /shiny|#123456|: red;/, 'and nothing that is not one of the four, or not a colour');
  const css = /<style>([\s\S]*?)<\/style>/.exec(plain)[1].replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);
  const bright = rules.filter(([selector, body]) => body.includes('var(--g-highlight)') && selector !== ':root');
  assert.ok(bright.length >= 3, 'the Bright colour has work to do: the stripe, the names, the ring');
  assert.deepEqual(bright.filter(([selector]) => !selector.split(',').every((s) => s.includes('.own-look'))), []);
  // Names are written in the Bright colour, which is kept pale — never in
  // the Main, which is worn as picked and may be navy.
  const named = rules.filter(([selector]) => /\.own-look (h2\.gallery|\.tname|\.view h3)/.test(selector));
  assert.ok(named.some(([, body]) => /color: var\(--g-highlight\)/.test(body)));
});

test('a shared gallery opens behind its link on the games origin, and nowhere else', async () => {
  const app = await setup();
  const games = await startGames(app);
  try {
    await signIn(app);
    await gallery(app);
    await gallery(app, 'other');
    const up = await upload(app.client, 'pics', PNG, 'Sandcastle.png');
    await app.client.json('PATCH', '/api/projects/pics/items/' + up.body.id, { body: { caption: 'Mine <b>is</b> big' } });
    await app.client.json('PATCH', '/api/projects/pics/gallery', { body: { look: { deep: '#102030' } } });
    const other = await upload(app.client, 'other', MP3, 'secret.mp3');

    const made = await app.client.json('POST', '/api/projects/pics/gallery/link');
    assert.equal(made.status, 201);
    const token = made.body.share_token;
    assert.match(token, /^[A-Za-z0-9_-]{22}$/);
    assert.equal((await app.client.json('GET', '/api/projects/pics')).body.gallery.share_token, token);

    const page = await games.client.get(`/_g/${token}`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const html = await page.text();
    assert.match(html, /Sandcastle/);
    assert.match(html, /Mine &lt;b&gt;is&lt;\/b&gt; big/, 'a caption is text, never markup');
    assert.match(html, /--g-deep: #102030/);
    assert.doesNotMatch(html, /Dann/, 'nobody\'s name');
    // Each card is the button that opens its thing, through the same token.
    assert.match(html, new RegExp(`<button type="button" class="thing" data-kind="image" data-src="/_g/${token}/${up.body.hash}">`));
    assert.match(html, /<dialog class="view"/);

    const file = await games.client.get(`/_g/${token}/${up.body.hash}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-security-policy'), 'sandbox');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG);
    // Another gallery's file through this link reaches nothing.
    assert.equal((await games.client.get(`/_g/${token}/${other.body.hash}`)).status, 404);
    assert.equal((await games.client.get('/_g/not-a-real-token-at-all')).status, 404);

    // A new link: the old one is gone, page and files alike.
    const again = await app.client.json('POST', '/api/projects/pics/gallery/link');
    assert.notEqual(again.body.share_token, token);
    assert.equal((await games.client.get(`/_g/${token}`)).status, 404);
    assert.equal((await games.client.get(`/_g/${token}/${up.body.hash}`)).status, 404);
    assert.equal((await games.client.get(`/_g/${again.body.share_token}`)).status, 200);

    // Stopped: nothing at all.
    assert.equal((await app.client.json('DELETE', '/api/projects/pics/gallery/link')).status, 204);
    assert.equal((await games.client.get(`/_g/${again.body.share_token}`)).status, 404);

    // Only an editor makes one.
    const robin = app.newClient();
    await signIn(app, { client: robin, email: 'robin@example.com', displayName: 'Robin' });
    assert.equal((await robin.json('POST', '/api/projects/pics/gallery/link')).status, 403);
  } finally {
    await games.close();
    await app.close();
  }
});

test('a picture is edited into new bytes and its original can be put back', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await gallery(app);
    const up = await upload(app.client, 'pics', PNG, 'Cat.png');
    assert.equal(up.body.edited, false);
    const put = (bytes, id = up.body.id, type = 'application/octet-stream') => app.client.json(
      'PUT', `/api/projects/pics/items/${id}/media`, { rawBody: bytes, headers: { 'content-type': type } },
    );
    const edited = Buffer.concat([PNG, Buffer.alloc(8, 9)]);

    assert.equal((await put(edited, up.body.id, 'image/png')).status, 415, 'the upload\'s content-type lock');
    const first = await put(edited);
    assert.equal(first.status, 200);
    assert.notEqual(first.body.hash, up.body.hash);
    assert.equal(first.body.edited, true);
    assert.equal(first.body.name, 'Cat');
    // A second edit keeps the first bytes as the original, not the first edit.
    assert.equal((await put(Buffer.concat([PNG, Buffer.alloc(8, 7)]))).status, 200);
    assert.equal((await put(MP3)).status, 415, 'an edit stays a picture');

    const back = await app.client.json('POST', `/api/projects/pics/items/${up.body.id}/original`);
    assert.equal(back.status, 200);
    assert.equal(back.body.hash, up.body.hash);
    assert.equal(back.body.edited, false);
    assert.equal((await app.client.json('POST', `/api/projects/pics/items/${up.body.id}/original`)).status, 409);

    const song = await upload(app.client, 'pics', MP3, 'song.mp3');
    assert.equal((await put(PNG, song.body.id)).status, 409, 'only a picture is edited');
  } finally {
    await app.close();
  }
});
