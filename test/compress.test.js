// A gallery file's compressed copy (server/compress.js): made by ffmpeg in the
// background, kept at half the original's size or less — an HEVC movie's
// whatever its size — and shown in the original's place, which stays one
// link away. ffmpeg itself is stood in for everywhere but the last test, which
// runs only where there is one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { openDb } from '../server/db.js';
import { putMedia } from '../server/media.js';
import {
  exifOrientation, plan, compressOne, posterOne, startCompressing, findTools, run,
} from '../server/compress.js';
import { setup, signIn, startGames, scratchDir } from './helpers.js';

// Shaped enough for clean.js to follow: a JFIF, one scan of `n` bytes, the end.
const JPEG = (n) => Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 7]), Buffer.from('JFIF\0', 'latin1'),
  Buffer.from([0xff, 0xda, 0, 2]), Buffer.alloc(n, 7), Buffer.from([0xff, 0xd9]),
]);
const MP4 = (n) => Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(n, 3)]);

// A JPEG's EXIF block with one tag, Orientation, in either byte order.
function withOrientation(value, order = 'MM') {
  const le = order === 'II';
  const u16 = (n) => (le ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const tiff = Buffer.from([
    ...Buffer.from(order, 'latin1'), ...u16(42), ...(le ? [8, 0, 0, 0] : [0, 0, 0, 8]),
    ...u16(1), ...u16(0x0112), ...u16(3), ...(le ? [1, 0, 0, 0] : [0, 0, 0, 1]), ...u16(value), 0, 0, 0, 0, 0, 0,
  ]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const len = Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 0xff]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, body, Buffer.from([0xff, 0xda, 0, 2])]);
}

// ffmpeg's stand-in: ffprobe answers `streams`, and ffmpeg writes `out` — or,
// asked for a movie's poster (the one run that seeks), `poster`: a function
// of where it was asked to look, answering bytes or nothing at all.
function fakeTools({
  streams = [{ codec_type: 'video', codec_name: 'mjpeg', pix_fmt: 'yuvj420p' }], out, poster = null, cleaned = null,
}) {
  const calls = [];
  return {
    ffmpeg: 'ffmpeg',
    ffprobe: 'ffprobe',
    calls,
    run: async (bin, args) => {
      calls.push([bin, args]);
      if (bin === 'ffprobe') return { code: 0, stdout: JSON.stringify({ streams }), stderr: '' };
      const at = args.indexOf('-ss');
      if (at !== -1) {
        const bytes = poster?.(args[at + 1]);
        if (bytes) fs.writeFileSync(args.at(-1), bytes);
        return { code: 0, stdout: '', stderr: '' };
      }
      // Cleaning a movie is ffmpeg too (server/clean.js), copying its
      // streams: `cleaned`, where a test wants the two told apart.
      fs.writeFileSync(args.at(-1), (args.includes('copy') && cleaned) || out);
      return { code: 0, stdout: '', stderr: '' };
    },
  };
}

const upload = (client, slug, bytes, name) => client.json(
  'POST', `/api/projects/${slug}/items?name=${encodeURIComponent(name)}`,
  { rawBody: bytes, headers: { 'content-type': 'application/octet-stream' } },
);

async function gallery(app) {
  await signIn(app);
  const res = await app.client.json('POST', '/api/projects', { body: { name: 'Pics', slug: 'pics', kind: 'gallery' } });
  assert.equal(res.status, 201);
}

const items = async (app) => (await app.client.json('GET', '/api/projects/pics')).body.gallery.items;

test('a phone turned sideways says so in its EXIF, in either byte order', () => {
  assert.equal(exifOrientation(withOrientation(6)), 6);
  assert.equal(exifOrientation(withOrientation(8, 'II')), 8);
  assert.equal(exifOrientation(JPEG(100)), 1, 'no EXIF is upright');
  assert.equal(exifOrientation(withOrientation(42)), 1, 'nonsense is upright');
});

test('what is made of each kind, and what is left alone', () => {
  const v = (extra) => [{ codec_type: 'video', ...extra }];
  const photo = plan('image/jpeg', v({ pix_fmt: 'yuvj420p' }), 6);
  assert.deepEqual(photo.pre, ['-noautorotate'], 'turned by the EXIF read here, never by ffmpeg');
  assert.match(photo.out.join(' '), /transpose=1,scale='min\(2048,iw\)'/);
  assert.ok(photo.out.includes('mjpeg'));
  assert.ok(plan('image/png', v({ pix_fmt: 'rgb24' })).out.includes('mjpeg'), 'an opaque PNG becomes a JPEG');
  assert.ok(plan('image/png', v({ pix_fmt: 'rgba' })).out.includes('png'), 'see-through stays a PNG');
  assert.equal(plan('image/gif', v({ nb_read_frames: '1' })), null, 'a still GIF is left alone');
  const gif = plan('image/gif', v({ nb_read_frames: '30' }));
  assert.ok(gif.out.includes('libx264') && gif.out.includes('-an'), 'an animated one becomes a silent movie');
  assert.equal(plan('video/quicktime', v({ codec_name: 'hevc' })).always, true, 'HEVC is kept whatever its size');
  assert.equal(plan('video/mp4', v({ codec_name: 'h264' })).always, false);
  assert.ok(plan('audio/wav', [{ codec_type: 'audio' }]).out.includes('ipod'), 'a WAV becomes an M4A');
  assert.equal(plan('audio/mpeg', [{ codec_type: 'audio' }]), null, 'an MP3 is left alone');
  assert.equal(plan('image/webp', v({})), null);
});

test('a big photo is shown compressed, its original a link away, here and behind the share link', async () => {
  const app = await setup({ ffmpegTools: fakeTools({ out: JPEG(1000) }) });
  const games = await startGames(app);
  try {
    await gallery(app);
    const up = await upload(app.client, 'pics', JPEG(10000), 'beach.jpg');
    assert.equal(up.status, 201);
    assert.equal(up.body.compressed, false, 'the answer never waits for ffmpeg');
    await app.compressor.idle();

    const [item] = await items(app);
    assert.equal(item.compressed, true);
    assert.equal(item.shown.size, JPEG(1000).length);
    assert.equal(item.src, `/api/projects/pics/media/${item.shown.hash}`);
    assert.deepEqual(item.original, {
      hash: up.body.hash, size: JPEG(10000).length, src: `/api/projects/pics/media/${up.body.hash}`, clean: true,
    });
    assert.equal((await app.client.get(item.src)).status, 200);
    assert.equal((await app.client.get(item.original.src)).status, 200);

    const token = (await app.client.json('POST', '/api/projects/pics/gallery/link')).body.share_token;
    const html = await (await games.client.get(`/_g/${token}`)).text();
    assert.match(html, new RegExp(`data-src="/_g/${token}/${item.shown.hash}" data-original="/_g/${token}/${up.body.hash}"`));
    assert.equal((await games.client.get(`/_g/${token}/${item.shown.hash}`)).status, 200);
    assert.equal((await games.client.get(`/_g/${token}/${up.body.hash}`)).status, 200);
  } finally {
    await games.close();
    await app.close();
  }
});

test('a copy more than half the size is not kept, and is not tried again', async () => {
  const tools = fakeTools({ out: JPEG(6000) });
  const app = await setup({ ffmpegTools: tools });
  try {
    await gallery(app);
    const up = await upload(app.client, 'pics', JPEG(10000), 'beach.jpg');
    await app.compressor.idle();
    const [item] = await items(app);
    assert.equal(item.compressed, false);
    assert.equal(item.original, null, 'no link to what is already shown');
    assert.equal(app.db.prepare('SELECT compressed_hash FROM compressed WHERE hash = ?').get(up.body.hash).compressed_hash, null);
    const runs = tools.calls.length;
    await upload(app.client, 'pics', JPEG(10000), 'again.jpg');
    await app.compressor.idle();
    assert.equal(tools.calls.length, runs, 'the same bytes are tried once');
  } finally {
    await app.close();
  }
});

test('an HEVC movie is kept compressed even when it comes out bigger', async () => {
  const app = await setup({
    ffmpegTools: fakeTools({ streams: [{ codec_type: 'video', codec_name: 'hevc' }], out: MP4(20000) }),
  });
  try {
    await gallery(app);
    await upload(app.client, 'pics', MP4(10000), 'phone.mov');
    await app.compressor.idle();
    const [item] = await items(app);
    assert.equal(item.compressed, true);
    assert.equal(item.shown.mime, 'video/mp4');
  } finally {
    await app.close();
  }
});

// A movie's poster (Dann, 2027-01-01): a card showed a hole where a phone
// drew nothing of a movie. One frame as a picture, in the store, reachable
// through this gallery and through its share link, and nowhere else.
test('a movie gets a poster: the picture its card shows, here and behind the share link', async () => {
  const asked = [];
  const tools = fakeTools({
    streams: [{ codec_type: 'video', codec_name: 'h264' }],
    cleaned: MP4(20000),
    out: MP4(2000),
    // Shorter than a second: nothing written there, so its first frame.
    poster: (at) => { asked.push(at); return at === '0' ? JPEG(500) : null; },
  });
  const app = await setup({ ffmpegTools: tools });
  const games = await startGames(app);
  try {
    await gallery(app);
    const up = await upload(app.client, 'pics', MP4(20000), 'swim.mp4');
    assert.equal(up.body.poster, null, 'the answer never waits for ffmpeg');
    await upload(app.client, 'pics', JPEG(300), 'beach.jpg');
    await app.compressor.idle();
    assert.deepEqual(asked, ['1', '0'], 'a second in, then the start — and a picture is never asked for one');

    const [movie, photo] = await items(app);
    assert.equal(movie.compressed, true);
    assert.equal(photo.poster, null);
    assert.equal(movie.poster.src, `/api/projects/pics/media/${movie.poster.hash}`);
    const got = await app.client.get(movie.poster.src);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/jpeg');
    // ⚠️ From the compressed copy, which is the one a browser can read.
    const from = tools.calls.find(([, args]) => args.includes('-ss'))[1];
    assert.ok(from[from.indexOf('-i') + 1].includes(movie.shown.hash));

    // Tried once: the same bytes added again are cleaned, as every upload
    // is, and ask ffmpeg for nothing else.
    const runs = tools.calls.length;
    await upload(app.client, 'pics', MP4(20000), 'again.mp4');
    await app.compressor.idle();
    assert.equal(tools.calls.length, runs + 1);
    assert.ok(tools.calls.at(-1)[1].includes('copy'));

    // Behind the share link: the card is the poster under a play mark, the
    // opened movie wears it until it plays, and a picture's card has no mark.
    const token = (await app.client.json('POST', '/api/projects/pics/gallery/link')).body.share_token;
    const html = await (await games.client.get(`/_g/${token}`)).text();
    const cards = html.split('class="thing"').slice(1);
    assert.match(cards[0], new RegExp(`data-kind="video"[^>]* data-poster="/_g/${token}/${movie.poster.hash}"`));
    assert.match(cards[0], new RegExp(`<img src="/_g/${token}/${movie.poster.hash}"[^>]*><span class="play"`));
    assert.ok(!cards[1].includes('class="play"') && !cards[1].includes('data-poster'));
    assert.equal((await games.client.get(`/_g/${token}/${movie.poster.hash}`)).status, 200);
    // Another gallery's link, or the studio signed out, reaches nothing.
    await app.client.json('POST', '/api/projects', { body: { name: 'Other', slug: 'other', kind: 'gallery' } });
    const other = (await app.client.json('POST', '/api/projects/other/gallery/link')).body.share_token;
    assert.equal((await games.client.get(`/_g/${other}/${movie.poster.hash}`)).status, 404);
    assert.equal((await app.client.get(`/api/projects/other/media/${movie.poster.hash}`)).status, 404);
  } finally {
    await games.close();
    await app.close();
  }
});

test('a movie nothing could be read of has no poster, is not tried again, and still has its play mark', async () => {
  const tools = fakeTools({ streams: [{ codec_type: 'video', codec_name: 'h264' }], out: MP4(2000) });
  const app = await setup({ ffmpegTools: tools });
  const games = await startGames(app);
  try {
    await gallery(app);
    const up = await upload(app.client, 'pics', MP4(20000), 'swim.mp4');
    await app.compressor.idle();
    assert.equal((await items(app))[0].poster, null);
    assert.equal(app.db.prepare('SELECT poster_hash FROM posters WHERE hash = ?').get(up.body.hash).poster_hash, null);
    const runs = tools.calls.length;
    await startCompressing({ db: app.db, mediaDir: app.mediaDir, tools }).idle();
    assert.equal(tools.calls.length, runs, 'the next boot leaves it alone');
    const token = (await app.client.json('POST', '/api/projects/pics/gallery/link')).body.share_token;
    const html = await (await games.client.get(`/_g/${token}`)).text();
    assert.match(html, /<video src="[^"]+#t=0\.1"[^>]*><\/video><span class="play"/);
  } finally {
    await games.close();
    await app.close();
  }
});

test('a movie from before there were posters gets one at the next boot, and its gallery is told', async () => {
  const movie = { streams: [{ codec_type: 'video', codec_name: 'h264' }], out: MP4(2000) };
  const app = await setup({ ffmpegTools: fakeTools(movie) });
  try {
    await gallery(app);
    const up = await upload(app.client, 'pics', MP4(20000), 'swim.mp4');
    await app.compressor.idle();
    // As a studio from before has it: compressed, and never asked for a poster.
    app.db.prepare('DELETE FROM posters WHERE hash = ?').run(up.body.hash);
    const told = [];
    const broker = { broadcast: (event, data) => told.push([event, data]) };
    await startCompressing({
      db: app.db, mediaDir: app.mediaDir, broker, tools: fakeTools({ ...movie, poster: () => JPEG(500) }),
    }).idle();
    assert.ok((await items(app))[0].poster);
    assert.deepEqual(told, [['gallery.changed', { project_slug: 'pics' }]]);
  } finally {
    await app.close();
  }
});

test('files added before ffmpeg was there are done at the next boot, and their galleries told', async () => {
  const app = await setup();
  try {
    await gallery(app);
    await upload(app.client, 'pics', JPEG(10000), 'beach.jpg');
    assert.equal((await items(app))[0].compressed, false);
    const told = [];
    const broker = { broadcast: (event, data) => told.push([event, data]) };
    await startCompressing({
      db: app.db, mediaDir: app.mediaDir, broker, tools: fakeTools({ out: JPEG(1000) }),
    }).idle();
    assert.equal((await items(app))[0].compressed, true);
    assert.deepEqual(told, [['gallery.changed', { project_slug: 'pics' }]]);
  } finally {
    await app.close();
  }
});

// The real thing, where there is one: a sideways phone photo comes out
// upright and 2048 on its long side; an animated GIF comes out a movie.
const real = await findTools();
test('ffmpeg makes them for real', { skip: !real && 'no ffmpeg here' }, async () => {
  const dir = scratchDir('compress');
  const db = openDb(':memory:');
  const make = async (name, args) => {
    const file = path.join(dir, name);
    const res = await run(real.ffmpeg, ['-v', 'error', '-y', ...args, file]);
    assert.equal(res.code, 0, res.stderr);
    return fs.readFileSync(file);
  };
  const size = async (file) => {
    const res = await run(real.ffprobe, ['-v', 'error', '-show_entries', 'stream=width,height,codec_name', '-of', 'json', file]);
    return JSON.parse(res.stdout).streams[0];
  };

  const noisy = await make('photo.jpg', [
    '-f', 'lavfi', '-i', "nullsrc=s=3000x2400,geq=lum='random(1)*255':cb=128:cr=128", '-frames:v', '1', '-q:v', '2',
  ]);
  // Its EXIF in front, saying the phone was held on its side.
  const turned = Buffer.concat([withOrientation(6).subarray(0, -4), noisy.subarray(2)]);
  const photo = await putMedia(db, dir, Readable.from([turned]));
  const small = await compressOne(db, dir, real, photo.hash);
  assert.ok(small, 'a noisy photo halves');
  assert.equal(small.mime, 'image/jpeg');
  const shown = await size(path.join(dir, small.hash.slice(0, 2), `${small.hash}.jpg`));
  assert.deepEqual([shown.width, shown.height], [1638, 2048], 'upright, and 2048 on its long side');

  const gif = await putMedia(db, dir, Readable.from([await make('spin.gif', [
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-t', '3',
  ])]));
  const movie = await compressOne(db, dir, real, gif.hash);
  assert.equal(movie?.mime, 'video/mp4');
  assert.equal((await size(path.join(dir, movie.hash.slice(0, 2), `${movie.hash}.mp4`))).codec_name, 'h264');
  assert.equal(await posterOne(db, dir, real, gif.hash), null, 'a GIF plays itself on its card: no poster');

  // A movie's poster: a JPEG, 960 on its long side, of a frame a second in —
  // and of the first frame when the movie is shorter than that.
  const film = async (name, seconds) => putMedia(db, dir, Readable.from([await make(name, [
    '-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=30', '-t', seconds, '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
  ])]));
  for (const [name, seconds] of [['long.mp4', '3'], ['short.mp4', '0.4']]) {
    const clip = await film(name, seconds);
    await compressOne(db, dir, real, clip.hash);
    const poster = await posterOne(db, dir, real, clip.hash);
    assert.equal(poster?.mime, 'image/jpeg', name);
    const still = await size(path.join(dir, poster.hash.slice(0, 2), `${poster.hash}.jpg`));
    assert.deepEqual([still.width, still.height], [960, 540], name);
    assert.equal(await posterOne(db, dir, real, clip.hash), null, 'made once');
  }
});
