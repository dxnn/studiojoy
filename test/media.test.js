import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { openDb } from '../server/db.js';
import { sniff, putMedia, mediaPath, copyNewMedia, CAPS } from '../server/media.js';
import { mimeForPath } from '../server/http/static.js';
import { scratchDir } from './helpers.js';

const bytes = (...parts) => Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const pad = (b) => Buffer.concat([b, Buffer.alloc(16)]);

const PNG = pad(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const MP4 = pad(bytes([0, 0, 0, 0x20], 'ftypisom'));

test('the kind comes from the first bytes', () => {
  assert.equal(sniff(PNG), 'image/png');
  assert.equal(sniff(pad(bytes([0xff, 0xd8, 0xff, 0xe0]))), 'image/jpeg');
  assert.equal(sniff(pad(bytes('GIF89a'))), 'image/gif');
  assert.equal(sniff(pad(bytes('RIFF', [0, 0, 0, 0], 'WEBP'))), 'image/webp');
  assert.equal(sniff(pad(bytes('RIFF', [0, 0, 0, 0], 'WAVE'))), 'audio/wav');
  assert.equal(sniff(MP4), 'video/mp4');
  assert.equal(sniff(pad(bytes([0, 0, 0, 0x14], 'ftypqt  '))), 'video/quicktime');
  assert.equal(sniff(pad(bytes([0, 0, 0, 0x20], 'ftypM4A '))), 'audio/mp4');
  assert.equal(sniff(pad(bytes([0x1a, 0x45, 0xdf, 0xa3]))), 'video/webm');
  assert.equal(sniff(pad(bytes('OggS'))), 'audio/ogg');
  assert.equal(sniff(pad(bytes('ID3', [4, 0]))), 'audio/mpeg');
  assert.equal(sniff(pad(bytes([0xff, 0xfb, 0x90]))), 'audio/mpeg');
});

// What a browser would run, or show nothing for, never gets in.
test('anything else is not a kind at all', () => {
  assert.equal(sniff(pad(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))), null);
  assert.equal(sniff(pad(bytes('<!doctype html><script>'))), null);
  assert.equal(sniff(pad(bytes([0, 0, 0, 0x18], 'ftypheic'))), null);
  assert.equal(sniff(pad(bytes([0xff, 0xf1, 0x50]))), null); // AAC, not MP3
  assert.equal(sniff(bytes([0x89, 0x50, 0x4e, 0x47])), null); // too short to tell
});

test('a stored file is typed by serveFile the same as it was sniffed', () => {
  const hash = 'a'.repeat(64);
  for (const mime of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'audio/mpeg', 'audio/mp4',
    'audio/ogg', 'audio/wav', 'video/mp4', 'video/quicktime', 'video/webm']) {
    const p = mediaPath('/m', { hash, mime });
    assert.equal(mimeForPath(p), mime, mime);
    assert.equal(path.dirname(p), path.join('/m', 'aa'));
  }
  assert.throws(() => mediaPath('/m', { hash: '../x', mime: 'image/png' }));
  assert.throws(() => mediaPath('/m', { hash, mime: 'image/svg+xml' }));
});

test('the same bytes put twice are one file and one row', async () => {
  const db = openDb(':memory:');
  const dir = scratchDir('media');
  const one = await putMedia(db, dir, Readable.from([PNG.subarray(0, 5), PNG.subarray(5)]));
  const two = await putMedia(db, dir, Readable.from([PNG]));
  assert.deepEqual(one, two);
  assert.equal(one.hash, crypto.createHash('sha256').update(PNG).digest('hex'));
  assert.equal(one.mime, 'image/png');
  assert.equal(one.size, PNG.length);
  assert.deepEqual(fs.readFileSync(mediaPath(dir, one)), PNG);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM media').get().n, 1);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'tmp')), []);
});

test('a refused file leaves nothing behind', async () => {
  const db = openDb(':memory:');
  const dir = scratchDir('media');
  await assert.rejects(
    putMedia(db, dir, Readable.from([pad(bytes('<svg>'))])),
    (err) => err.status === 415,
  );
  // An image over its cap, found out mid-stream rather than after.
  async function* big() {
    yield PNG;
    for (let n = 0; n <= CAPS.image; n += 1024 * 1024) yield Buffer.alloc(1024 * 1024);
  }
  await assert.rejects(putMedia(db, dir, Readable.from(big())), (err) => err.status === 413 && /picture/.test(err.message));
  assert.deepEqual(fs.readdirSync(dir), ['tmp']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'tmp')), []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM media').get().n, 0);
});

test('a movie may be bigger than a picture', async () => {
  const db = openDb(':memory:');
  const dir = scratchDir('media');
  const movie = Buffer.concat([MP4, Buffer.alloc(CAPS.image)]);
  const row = await putMedia(db, dir, Readable.from([movie]));
  assert.equal(row.mime, 'video/mp4');
  assert.equal(fs.statSync(mediaPath(dir, row)).size, movie.length);
});

test('the backup copies what is new and never touches what it has', async () => {
  const db = openDb(':memory:');
  const dir = scratchDir('media');
  const dest = path.join(scratchDir('media-backup'), 'media');
  const png = await putMedia(db, dir, Readable.from([PNG]));
  fs.writeFileSync(path.join(dir, 'tmp', 'half-an-upload'), 'x');

  assert.equal(copyNewMedia(dir, dest), 1);
  assert.deepEqual(fs.readFileSync(mediaPath(dest, png)), PNG);
  assert.equal(fs.existsSync(path.join(dest, 'tmp')), false);

  // A name already there is taken as copied, whatever is in it.
  fs.writeFileSync(mediaPath(dest, png), 'kept');
  const mp4 = await putMedia(db, dir, Readable.from([MP4]));
  assert.equal(copyNewMedia(dir, dest), 1);
  assert.equal(fs.readFileSync(mediaPath(dest, png), 'utf8'), 'kept');
  assert.deepEqual(fs.readFileSync(mediaPath(dest, mp4)), MP4);
  assert.equal(copyNewMedia(dir, dest), 0);
  assert.equal(copyNewMedia(path.join(dir, 'nowhere'), dest), 0);
});
