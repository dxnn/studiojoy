import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  mimeForPath, isTextPath, serveFile, parseRange, OCTET_STREAM,
} from '../server/http/static.js';
import { createRouter } from '../server/http/router.js';
import { withServer, scratchDir } from './helpers.js';

test('mime comes from the extension, case-insensitively', () => {
  assert.equal(mimeForPath('game.html'), 'text/html; charset=utf-8');
  assert.equal(mimeForPath('GAME.HTML'), 'text/html; charset=utf-8');
  assert.equal(mimeForPath('a/b/sprite.PNG'), 'image/png');
  assert.equal(mimeForPath('mod.mjs'), 'text/javascript; charset=utf-8');
  assert.equal(mimeForPath('assets/models/ship.GLB'), 'model/gltf-binary');
  assert.equal(mimeForPath('assets/models/ship.gltf'), 'model/gltf+json');
  assert.equal(mimeForPath('assets/video/intro.MP4'), 'video/mp4');
  assert.equal(mimeForPath('assets/video/clip.mov'), 'video/quicktime');
  assert.equal(mimeForPath('save.dat'), null);
  assert.equal(mimeForPath('noextension'), null);
});

test('isTextPath tracks what an agent can read as text', () => {
  for (const p of ['a.html', 'a.css', 'a.js', 'a.json', 'a.md', 'a.txt', 'a.csv', 'a.svg']) {
    assert.equal(isTextPath(p), true, p);
  }
  for (const p of ['a.png', 'a.mp3', 'a.woff2', 'a.dat', 'noext']) {
    assert.equal(isTextPath(p), false, p);
  }
});

function fileServer(root) {
  const r = createRouter();
  r.get('/*path', async (ctx) => {
    await serveFile(ctx.req, ctx.res, path.join(root, ctx.params.path));
  });
  return (req, res) => r.handle(req, res);
}

test('serveFile sends bytes, type, and length', async () => {
  const dir = scratchDir('static-ok');
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>Hi</h1>');
  await withServer(fileServer(dir), async (base) => {
    const res = await fetch(`${base}/index.html`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(res.headers.get('content-length'), '11');
    assert.equal(await res.text(), '<h1>Hi</h1>');
  });
});

test('serveFile answers HEAD with headers and no body', async () => {
  const dir = scratchDir('static-head');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'abcdef');
  await withServer(fileServer(dir), async (base) => {
    const res = await fetch(`${base}/a.txt`, { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-length'), '6');
    assert.equal(await res.text(), '');
  });
});

test('an unknown extension downloads instead of rendering', async () => {
  const dir = scratchDir('static-unknown');
  fs.writeFileSync(path.join(dir, 'save.dat'), 'binary-ish');
  await withServer(fileServer(dir), async (base) => {
    const res = await fetch(`${base}/save.dat`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), OCTET_STREAM);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="save\.dat"$/);
  });
});

test('a missing file is 404', async () => {
  const dir = scratchDir('static-missing');
  await withServer(fileServer(dir), async (base) => {
    assert.equal((await fetch(`${base}/nope.txt`)).status, 404);
  });
});

test('a directory is 404, not a listing', async () => {
  const dir = scratchDir('static-dir');
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'a.txt'), 'x');
  await withServer(fileServer(dir), async (base) => {
    assert.equal((await fetch(`${base}/assets`)).status, 404);
    assert.equal((await fetch(`${base}/assets/`)).status, 404);
  });
});

// The app never creates a symlink, so one present in a working tree was put
// there by hand and could point anywhere. lstat refuses to follow it.
test('a symlink is 404 even when its target is readable', async () => {
  const dir = scratchDir('static-symlink');
  const secret = path.join(dir, 'real.txt');
  fs.writeFileSync(secret, 'target contents');
  fs.symlinkSync(secret, path.join(dir, 'link.txt'));
  await withServer(fileServer(dir), async (base) => {
    assert.equal((await fetch(`${base}/real.txt`)).status, 200);
    const res = await fetch(`${base}/link.txt`);
    assert.equal(res.status, 404);
    assert.ok(!(await res.text()).includes('target contents'));
  });
});

test('parseRange reads one range and refuses what lies outside the file', () => {
  assert.deepEqual(parseRange('bytes=0-1', 10), { start: 0, end: 1 });
  assert.deepEqual(parseRange('bytes=4-', 10), { start: 4, end: 9 });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=-30', 10), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=8-99', 10), { start: 8, end: 9 });
  assert.equal(parseRange(undefined, 10), null);
  assert.equal(parseRange('bytes=0-1,4-5', 10), null);
  assert.equal(parseRange('items=0-1', 10), null);
  assert.equal(parseRange('bytes=-', 10), null);
  assert.equal(parseRange('bytes=10-', 10), false);
  assert.equal(parseRange('bytes=5-3', 10), false);
  assert.equal(parseRange('bytes=-0', 10), false);
  assert.equal(parseRange('bytes=0-', 0), false);
});

// iOS Safari plays no <video> from a server that will not answer a Range.
test('serveFile answers a range with 206 and just those bytes', async () => {
  const dir = scratchDir('static-range');
  fs.writeFileSync(path.join(dir, 'a.mp4'), 'abcdefghij');
  await withServer(fileServer(dir), async (base) => {
    const whole = await fetch(`${base}/a.mp4`);
    assert.equal(whole.headers.get('accept-ranges'), 'bytes');
    await whole.text();

    const res = await fetch(`${base}/a.mp4`, { headers: { Range: 'bytes=2-4' } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), 'bytes 2-4/10');
    assert.equal(res.headers.get('content-length'), '3');
    assert.equal(res.headers.get('content-type'), 'video/mp4');
    assert.equal(await res.text(), 'cde');

    const tail = await fetch(`${base}/a.mp4`, { headers: { Range: 'bytes=-2' } });
    assert.equal(await tail.text(), 'ij');

    const out = await fetch(`${base}/a.mp4`, { headers: { Range: 'bytes=10-' } });
    assert.equal(out.status, 416);
    assert.equal(out.headers.get('content-range'), 'bytes */10');
    await out.text();

    const ifRange = await fetch(`${base}/a.mp4`, { headers: { Range: 'bytes=2-4', 'If-Range': '"x"' } });
    assert.equal(ifRange.status, 200);
    assert.equal(await ifRange.text(), 'abcdefghij');
  });
});

test('a filename with a quote cannot break out of the disposition header', async () => {
  const dir = scratchDir('static-quote');
  const nasty = 'we"ird.dat';
  fs.writeFileSync(path.join(dir, nasty), 'x');
  await withServer(fileServer(dir), async (base) => {
    const res = await fetch(`${base}/${encodeURIComponent(nasty)}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="weird.dat"');
  });
});
