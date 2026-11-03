// A gallery file's **compressed** copy (spec/ §4): ffmpeg, on the server, in
// the background, after the upload has already answered. The **original** is
// always kept and always reachable; the compressed copy is another media in
// the store, shown in its place wherever one exists.
//
// Optional: with no ffmpeg (`FFMPEG`, else `ffmpeg` on the PATH) nothing is
// compressed and everything else works as before. Uploads are rare and the
// server is mostly idle, so a file is done whole, one at a time, at the
// lowest priority the system gives.
//
// Only the common, easy kinds: a photo, a PNG, a movie, a WAV, an animated
// GIF (which becomes a looping movie). Kept only at half the original's size
// or less — except a movie the original of which is HEVC, kept whatever its
// size, because Chrome plays an iPhone's HEVC movie badly or not at all.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { putMedia, mediaPath, kindOf } from './media.js';

export const KEEP = 0.5;
const PICTURE_SIDE = 2048;
const MOVIE_SIDE = 1920;
// A movie of a few hundred megabytes takes minutes; this is for one that has
// hung, not one that is slow.
const TIMEOUT_MS = 60 * 60 * 1000;

// One run of a program, its output collected. Never a shell: the arguments
// are an array, and the only path in them is the store's own.
export function run(bin, args, { timeout = TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: err.message });
      return;
    }
    try { os.setPriority(child.pid, 19); } catch {}
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: err.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, stdout, stderr }); });
  });
}

// ffmpeg and ffprobe, or null when ffmpeg does not answer. ffprobe is the one
// beside it, unless FFPROBE says otherwise.
export async function findTools(env = process.env) {
  const ffmpeg = env.FFMPEG || 'ffmpeg';
  const ffprobe = env.FFPROBE || (ffmpeg.includes('/') ? path.join(path.dirname(ffmpeg), 'ffprobe') : 'ffprobe');
  const [a, b] = await Promise.all([run(ffmpeg, ['-version']), run(ffprobe, ['-version'])]);
  return a.code === 0 && b.code === 0 ? { ffmpeg, ffprobe, run } : null;
}

// A JPEG's EXIF Orientation, 1 to 8, or 1. Read here rather than left to
// ffmpeg, which turns a photo by it in some versions and not in others.
export function exifOrientation(buf) {
  let at = 2;
  while (at + 4 <= buf.length && buf[at] === 0xff) {
    const marker = buf[at + 1];
    const len = buf.readUInt16BE(at + 2);
    if (marker === 0xe1 && buf.toString('latin1', at + 4, at + 10) === 'Exif\0\0') {
      const t = at + 10;
      const le = buf.toString('latin1', t, t + 2) === 'II';
      const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      const ifd = t + u32(t + 4);
      if (ifd + 2 > buf.length) return 1;
      for (let n = 0, count = u16(ifd); n < count; n += 1) {
        const entry = ifd + 2 + n * 12;
        if (entry + 12 > buf.length) return 1;
        if (u16(entry) === 0x0112) {
          const value = u16(entry + 8);
          return value >= 1 && value <= 8 ? value : 1;
        }
      }
      return 1;
    }
    if (marker === 0xda) return 1;
    at += 2 + len;
  }
  return 1;
}

// What turns a photo upright for each Orientation.
const TURN = {
  2: 'hflip', 3: 'hflip,vflip', 4: 'vflip', 5: 'transpose=0', 6: 'transpose=1', 7: 'transpose=3', 8: 'transpose=2',
};
const fit = (side) => `scale='min(${side},iw)':'min(${side},ih)':force_original_aspect_ratio=decrease`;
const STILL = ['-map_metadata', '-1', '-frames:v', '1', '-update', '1', '-f', 'image2'];
const MOVIE = [
  '-map_metadata', '-1', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
  // x264 wants even sides.
  '-vf', `${fit(MOVIE_SIDE)},scale=trunc(iw/2)*2:trunc(ih/2)*2`, '-movflags', '+faststart', '-f', 'mp4',
];
// A palette may have a see-through colour in it, so it counts as one.
const hasAlpha = (pixFmt = '') => /^(rgba|bgra|argb|abgr|ya|pal8)/.test(pixFmt);

// How one file is compressed, from its sniffed kind and what ffprobe saw in
// it, or null for a kind nothing is made for. `pre` goes before the input,
// `out` after it; `always` keeps the result whatever its size.
export function plan(mime, streams, orientation = 1) {
  const video = streams.find((s) => s.codec_type === 'video');
  if (mime === 'image/jpeg' || (mime === 'image/png' && !hasAlpha(video?.pix_fmt))) {
    const vf = [TURN[orientation], fit(PICTURE_SIDE)].filter(Boolean).join(',');
    return { pre: ['-noautorotate'], out: ['-vf', vf, '-c:v', 'mjpeg', '-q:v', '3', ...STILL], always: false };
  }
  if (mime === 'image/png') {
    return { pre: [], out: ['-vf', fit(PICTURE_SIDE), '-c:v', 'png', ...STILL], always: false };
  }
  if (mime === 'image/gif') {
    // A still GIF is left alone: a GIF that small is not worth a picture's
    // second copy, and one with see-through parts would lose them.
    if (Number(video?.nb_read_frames ?? 1) < 2) return null;
    return { pre: [], out: ['-an', ...MOVIE], always: false };
  }
  if (kindOf(mime) === 'video' && video) {
    return {
      pre: [], out: ['-map', '0:v:0', '-map', '0:a:0?', '-c:a', 'aac', '-b:a', '128k', ...MOVIE], always: video.codec_name === 'hevc',
    };
  }
  if (mime === 'audio/wav') {
    return { pre: [], out: ['-map', '0:a:0', '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '160k', '-f', 'ipod'], always: false };
  }
  return null;
}

async function probe(tools, file, mime) {
  const res = await tools.run(tools.ffprobe, [
    '-v', 'error', ...(mime === 'image/gif' ? ['-count_frames'] : []),
    '-show_entries', 'stream=codec_type,codec_name,pix_fmt,nb_read_frames', '-of', 'json', file,
  ]);
  if (res.code !== 0) return null;
  try {
    return JSON.parse(res.stdout).streams ?? [];
  } catch {
    return null;
  }
}

function readHead(file, bytes = 128 * 1024) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    return buf.subarray(0, fs.readSync(fd, buf, 0, bytes, 0));
  } finally {
    fs.closeSync(fd);
  }
}

// One media, compressed or found not worth it, and the row that says which.
// Returns the compressed media's row, or null.
export async function compressOne(db, mediaDir, tools, hash, now = () => new Date().toISOString()) {
  if (db.prepare('SELECT 1 FROM compressed WHERE hash = ?').get(hash)) return null;
  const media = db.prepare('SELECT * FROM media WHERE hash = ?').get(hash);
  if (!media) return null;
  const src = mediaPath(mediaDir, media);
  const streams = await probe(tools, src, media.mime);
  const how = streams && plan(media.mime, streams, media.mime === 'image/jpeg' ? exifOrientation(readHead(src)) : 1);
  let made = null;
  if (how) {
    fs.mkdirSync(path.join(mediaDir, 'tmp'), { recursive: true });
    const tmp = path.join(mediaDir, 'tmp', `c-${crypto.randomBytes(8).toString('hex')}`);
    try {
      const res = await tools.run(tools.ffmpeg, ['-v', 'error', '-y', ...how.pre, '-i', src, ...how.out, tmp]);
      if (res.code !== 0) {
        console.error(`compress ${hash.slice(0, 12)}: ffmpeg said ${res.stderr.trim().split('\n').at(-1)}`);
      } else if (how.always || fs.statSync(tmp).size <= media.size * KEEP) {
        // Through the store's own door, so what ffmpeg wrote is sniffed like
        // any upload before it is given a name.
        made = await putMedia(db, mediaDir, fs.createReadStream(tmp));
      }
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  db.prepare('INSERT OR REPLACE INTO compressed (hash, compressed_hash, made_at) VALUES (?, ?, ?)')
    .run(hash, made?.hash ?? null, now());
  return made;
}

// The one queue: every gallery file not tried yet, from the boot onwards, and
// each new one as it is added. A file done is announced to every gallery
// showing it, which reads itself again. With no tools, it does nothing.
export function startCompressing({ db, mediaDir, broker, tools }) {
  let chain = Promise.resolve();
  const waiting = new Set();
  const announce = (hash) => {
    const slugs = db.prepare(
      `SELECT DISTINCT p.slug FROM gallery_items i JOIN projects p ON p.id = i.project_id WHERE i.hash = ?`,
    ).all(hash);
    for (const { slug } of slugs) broker?.broadcast('gallery.changed', { project_slug: slug });
  };
  const queue = (hash) => {
    if (!tools || waiting.has(hash)) return chain;
    waiting.add(hash);
    chain = chain
      .then(() => compressOne(db, mediaDir, tools, hash))
      .then((made) => { if (made) announce(hash); })
      .catch((err) => console.error(`compress ${hash.slice(0, 12)}: ${err.message}`))
      .finally(() => waiting.delete(hash));
    return chain;
  };
  if (tools) {
    const untried = db.prepare(
      `SELECT DISTINCT i.hash FROM gallery_items i LEFT JOIN compressed c ON c.hash = i.hash WHERE c.hash IS NULL`,
    ).all();
    for (const { hash } of untried) queue(hash);
  }
  return { queue, idle: () => chain };
}
