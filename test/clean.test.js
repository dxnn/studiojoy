// A file made clean before the store names it (server/clean.js): a camera's
// EXIF, GPS, XMP, comments and tags gone, which way up and its colours kept,
// and nothing it looks like touched. Behind the share link, only a clean
// original is offered; the boot cleans what was stored before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { openDb } from '../server/db.js';
import { putMedia, mediaPath } from '../server/media.js';
import { cleanPicture, exifOrientation } from '../server/clean.js';
import { cleanGalleries } from '../server/galleries.js';
import { findTools, run } from '../server/compress.js';
import { setup, signIn, startGames, scratchDir } from './helpers.js';

const seg = (marker, body) => {
  const b = Buffer.from(body, 'latin1');
  return Buffer.concat([Buffer.from([0xff, marker, (b.length + 2) >> 8, (b.length + 2) & 0xff]), b]);
};
// An EXIF saying Orientation 6, with a location tucked in after it.
const exif = () => {
  const tiff = Buffer.from([
    0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
  ]);
  return seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from('GPS 37.7749 -122.4194', 'latin1')]).toString('latin1'));
};

const JFIF = seg(0xe0, 'JFIF\0\x01\x02');
const ICC = seg(0xe2, 'ICC_PROFILE\0\x01\x01Display P3');
const DQT = seg(0xdb, '\0tables');
// Two scans with a table between them, as a progressive JPEG has, the coded
// data carrying a stuffed 0xff, a restart and a fill byte.
const SCANS = Buffer.concat([
  seg(0xda, 'scan 1'), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
  seg(0xc4, 'huff'), seg(0xda, 'scan 2'), Buffer.from([0x78, 0xff]), Buffer.from([0xff, 0xd9]),
]);
const PHOTO = Buffer.concat([
  Buffer.from([0xff, 0xd8]), JFIF, exif(), ICC, seg(0xe2, 'MPF\0 second picture'),
  seg(0xed, 'Photoshop 3.0\0 caption: our street'), seg(0xfe, 'taken at home'), DQT, SCANS,
  // A phone's second picture after the end, with an EXIF of its own.
  Buffer.from([0xff, 0xd8]), exif(), Buffer.from([0xff, 0xd9]),
]);

test('a photo loses its EXIF, its comments and what follows it, and keeps its turn and its colours', () => {
  const clean = cleanPicture('image/jpeg', PHOTO);
  assert.doesNotMatch(clean.toString('latin1'), /GPS|street|home|MPF/);
  assert.equal(exifOrientation(clean), 6, 'still knows which way up');
  assert.ok(clean.includes(ICC), 'the colour profile stays');
  assert.ok(clean.subarray(-SCANS.length).equals(SCANS), 'every scan as it was, and nothing after the end');
  assert.ok(cleanPicture('image/jpeg', clean).equals(clean), 'clean twice is clean once');
  assert.equal(cleanPicture('image/jpeg', Buffer.from([0xff, 0xd8, 1, 2, 3])), null, 'not a JPEG it can follow');
});

const chunk = (type, body) => {
  const b = Buffer.from(body, 'latin1');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(b.length);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), b, Buffer.alloc(4, 9)]);
};

test('a PNG keeps the chunks that draw it and nothing else', () => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const keep = [chunk('IHDR', 'header'), chunk('iCCP', 'colours'), chunk('IDAT', 'pixels'), chunk('IEND', '')];
  const png = Buffer.concat([sig, keep[0], chunk('tEXt', 'Location\0our street'), keep[1],
    chunk('eXIf', 'GPS'), keep[2], chunk('tIME', 'when'), keep[3]]);
  assert.ok(cleanPicture('image/png', png).equals(Buffer.concat([sig, ...keep])));
});

test('a WebP loses its EXIF and XMP, and says so in its header', () => {
  const riffChunk = (type, body) => {
    const b = Buffer.from(body, 'latin1');
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32LE(b.length, 4);
    return Buffer.concat([head, b, b.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const vp8x = riffChunk('VP8X', '\x1c\0\0\0\0\0\0\0\0\0');
  const body = Buffer.concat([vp8x, riffChunk('VP8L', 'pixels!'), riffChunk('EXIF', 'GPS'), riffChunk('XMP ', 'street')]);
  const riff = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  riff.writeUInt32LE(body.length + 4, 4);
  const clean = cleanPicture('image/webp', Buffer.concat([riff, body]));
  assert.doesNotMatch(clean.toString('latin1'), /GPS|street/);
  assert.equal(clean[20], 0x10, 'only the alpha flag left');
  assert.equal(clean.readUInt32LE(4), clean.length - 8);
});

test('the store names a photo by its clean bytes', async () => {
  const db = openDb(':memory:');
  const dir = scratchDir('media');
  const row = await putMedia(db, dir, Readable.from([PHOTO]));
  const stored = fs.readFileSync(mediaPath(dir, row));
  assert.doesNotMatch(stored.toString('latin1'), /GPS/);
  assert.equal(row.hash, crypto.createHash('sha256').update(stored).digest('hex'));
  assert.equal(row.size, stored.length);
  assert.equal(db.prepare('SELECT clean FROM media WHERE hash = ?').get(row.hash).clean, 1);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'tmp')), []);
});

const upload = (client, slug, bytes, name) => client.json(
  'POST', `/api/projects/${slug}/items?name=${encodeURIComponent(name)}`,
  { rawBody: bytes, headers: { 'content-type': 'application/octet-stream' } },
);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(64, 3)]);

test('behind the share link, an original that is not clean is not offered and not reachable', async () => {
  const app = await setup();
  const games = await startGames(app);
  try {
    await signIn(app);
    await app.client.json('POST', '/api/projects', { body: { name: 'Pics', slug: 'pics', kind: 'gallery' } });
    // A movie added with no ffmpeg keeps its metadata; say it was compressed.
    const movie = await upload(app.client, 'pics', MP4, 'phone.mov');
    const still = await putMedia(app.db, app.mediaDir, Readable.from([PHOTO]));
    app.db.prepare("INSERT INTO compressed (hash, compressed_hash, made_at) VALUES (?, ?, '')").run(movie.body.hash, still.hash);

    const [item] = (await app.client.json('GET', '/api/projects/pics')).body.gallery.items;
    assert.equal(item.original.clean, false);
    assert.equal((await app.client.get(item.original.src)).status, 200, 'the studio still has it');

    const token = (await app.client.json('POST', '/api/projects/pics/gallery/link')).body.share_token;
    const html = await (await games.client.get(`/_g/${token}`)).text();
    assert.doesNotMatch(html, /data-original/);
    assert.equal((await games.client.get(`/_g/${token}/${still.hash}`)).status, 200, 'what is shown');
    assert.equal((await games.client.get(`/_g/${token}/${movie.body.hash}`)).status, 404, 'not the original');
  } finally {
    await games.close();
    await app.close();
  }
});

test('the boot cleans what was stored before, and moves its items and their copies across', async () => {
  const app = await setup();
  try {
    await signIn(app);
    await app.client.json('POST', '/api/projects', { body: { name: 'Pics', slug: 'pics', kind: 'gallery' } });
    const up = await upload(app.client, 'pics', MP4, 'placeholder.mp4');
    // A photo stored the way the studio stored them until now, GPS and all.
    const dirty = crypto.createHash('sha256').update(PHOTO).digest('hex');
    const file = mediaPath(app.mediaDir, { hash: dirty, mime: 'image/jpeg' });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, PHOTO);
    app.db.prepare("INSERT INTO media (hash, mime, size, created_at) VALUES (?, 'image/jpeg', ?, '')").run(dirty, PHOTO.length);
    app.db.prepare('UPDATE gallery_items SET hash = ? WHERE hash = ?').run(dirty, up.body.hash);
    app.db.prepare("INSERT INTO compressed (hash, compressed_hash, made_at) VALUES (?, NULL, 'then')").run(dirty);

    await cleanGalleries(app.db, app.mediaDir, null);
    const [item] = (await app.client.json('GET', '/api/projects/pics')).body.gallery.items;
    assert.notEqual(item.hash, dirty);
    assert.doesNotMatch(Buffer.from(await (await app.client.get(item.src)).arrayBuffer()).toString('latin1'), /GPS/);
    assert.equal(app.db.prepare('SELECT made_at FROM compressed WHERE hash = ?').get(item.hash)?.made_at, 'then',
      'its compressed row comes along, so nothing is made again');
    assert.ok(fs.existsSync(file), 'the old bytes stay: the store never deletes');
  } finally {
    await app.close();
  }
});

const real = await findTools();
test('ffmpeg takes a movie\'s location and keeps its turn', { skip: !real && 'no ffmpeg here' }, async () => {
  const dir = scratchDir('clean');
  const db = openDb(':memory:');
  const plain = path.join(dir, 'plain.mov');
  const src = path.join(dir, 'phone.mov');
  const ok = async (args) => assert.equal((await run(real.ffmpeg, ['-v', 'error', '-y', ...args])).code, 0);
  await ok(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-t', '1', '-c:v', 'libx264', plain]);
  // Where it was filmed, and held on its side, as a phone writes them.
  await ok(['-display_rotation', '90', '-i', plain, '-c', 'copy',
    '-metadata', 'com.apple.quicktime.location.ISO6709=+37.7749-122.4194/', '-movflags', 'use_metadata_tags', src]);
  assert.match(fs.readFileSync(src).toString('latin1'), /37\.7749/);

  const row = await putMedia(db, dir, fs.createReadStream(src), { tools: real });
  assert.equal(row.clean, 1);
  const stored = mediaPath(dir, row);
  assert.doesNotMatch(fs.readFileSync(stored).toString('latin1'), /37\.7749/);
  const probe = await run(real.ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', stored]);
  const [video] = JSON.parse(probe.stdout).streams;
  assert.equal(video.codec_name, 'h264', 'copied, not made again');
  assert.equal(Math.abs(video.side_data_list?.find((d) => 'rotation' in d)?.rotation ?? 0), 90, 'still on its side');
});
