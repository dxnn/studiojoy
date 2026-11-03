// A file made **clean** before the store names it (spec/ §4): everything a
// camera or an app wrote about it taken off — EXIF, GPS, XMP, tags, comments
// — and nothing it looks or sounds like touched. A picture in plain JS here,
// with no ffmpeg; a movie or a song by ffmpeg copying its streams into a new
// file with nothing else, and left as it came when there is no ffmpeg.
//
// Two things on a photo are not about where it was taken, and stay: which
// way up it goes (Orientation, rewritten as an EXIF of that one tag), and its
// colour profile (ICC), without which a phone's photo comes out dull.

import fs from 'node:fs';
import path from 'node:path';

// A JPEG's EXIF Orientation, 1 to 8, or 1.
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

// An EXIF segment saying nothing but which way up.
function orientationSegment(value) {
  const tiff = Buffer.from([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, value, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

// Up to the first scan, every segment but the ones that are about the photo
// rather than of it: APP0 (JFIF), the ICC profile and Adobe's colour flag
// stay; every other APPn and every comment goes. From the first scan to the
// end of the image, everything, as it is — a progressive JPEG has tables
// between its scans. Whatever follows the end (a phone's second picture,
// with an EXIF of its own) goes. Null for a JPEG this cannot follow.
function cleanJpeg(buf) {
  const orientation = exifOrientation(buf);
  const head = [];
  let at = 2;
  for (;;) {
    if (at + 4 > buf.length || buf[at] !== 0xff) return null;
    const marker = buf[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xda) break;
    const end = at + 2 + buf.readUInt16BE(at + 2);
    if (end > buf.length) return null;
    const says = (id) => buf.toString('latin1', at + 4, at + 4 + id.length) === id;
    const keep = !(marker === 0xfe || (marker >= 0xe0 && marker <= 0xef))
      || (marker === 0xe0 && says('JFIF')) || (marker === 0xe2 && says('ICC_PROFILE\0'))
      || (marker === 0xee && says('Adobe'));
    if (keep) head.push(buf.subarray(at, end));
    at = end;
  }
  const scans = at;
  for (;;) {
    if (at + 2 > buf.length) return null;
    const marker = buf[at + 1];
    if (marker === 0xd9) { at += 2; break; }
    if (at + 4 > buf.length) return null;
    at += 2 + buf.readUInt16BE(at + 2);
    if (marker === 0xda) {
      // The coded data runs to the next marker: an 0xff that is not a
      // stuffed zero, a restart, or a fill byte before a marker.
      while (at + 1 < buf.length && !(buf[at] === 0xff && buf[at + 1] !== 0x00
        && !(buf[at + 1] >= 0xd0 && buf[at + 1] <= 0xd7) && buf[at + 1] !== 0xff)) at += 1;
    }
  }
  const jfif = head[0]?.[1] === 0xe0 ? 1 : 0;
  if (orientation !== 1) head.splice(jfif, 0, orientationSegment(orientation));
  return Buffer.concat([buf.subarray(0, 2), ...head, buf.subarray(scans, at)]);
}

// The chunks that draw a PNG, an APNG's included; every text, time and EXIF
// chunk, and any chunk this does not know, goes.
const PNG_KEEP = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs',
  'acTL', 'fcTL', 'fdAT', 'cICP', 'mDCV', 'cLLI',
]);
function cleanPng(buf) {
  const out = [buf.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= buf.length) {
    const type = buf.toString('latin1', at + 4, at + 8);
    const end = at + 12 + buf.readUInt32BE(at);
    if (end > buf.length) return null;
    if (PNG_KEEP.has(type)) out.push(buf.subarray(at, end));
    at = end;
    if (type === 'IEND') return Buffer.concat(out);
  }
  return null;
}

// A WebP without its EXIF and XMP chunks, the VP8X flags that announced them
// cleared and the RIFF's size made right.
function cleanWebp(buf) {
  const out = [];
  let at = 12;
  while (at + 8 <= buf.length) {
    const type = buf.toString('latin1', at, at + 4);
    const len = buf.readUInt32LE(at + 4);
    const end = Math.min(buf.length, at + 8 + len + (len & 1));
    if (at + 8 + len > buf.length) return null;
    if (type !== 'EXIF' && type !== 'XMP ') out.push(Buffer.from(buf.subarray(at, end)));
    at = end;
  }
  const vp8x = out.find((c) => c.toString('latin1', 0, 4) === 'VP8X');
  if (vp8x) vp8x[8] &= ~0x0c;
  const body = Buffer.concat(out);
  const riff = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  riff.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([riff, body]);
}

// A picture's bytes, clean, or null when they are not a picture this can
// follow. A GIF is clean as it comes: it has no EXIF to carry.
export function cleanPicture(mime, buf) {
  if (mime === 'image/gif') return buf;
  const clean = { 'image/jpeg': cleanJpeg, 'image/png': cleanPng, 'image/webp': cleanWebp }[mime];
  return clean ? clean(buf) : null;
}

// ffmpeg's arguments for a movie's or a song's streams in a file of the same
// kind with nothing else in it: the first picture and the first sound, which
// leaves out a phone's location and timecode tracks.
const COPY = ['-c', 'copy', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact'];
const REMUX = {
  'video/mp4': ['-map', '0:v:0', '-map', '0:a:0?', ...COPY, '-movflags', '+faststart', '-f', 'mp4'],
  'video/quicktime': ['-map', '0:v:0', '-map', '0:a:0?', ...COPY, '-movflags', '+faststart', '-f', 'mov'],
  'video/webm': ['-map', '0:v:0', '-map', '0:a:0?', ...COPY, '-f', 'webm'],
  'audio/mpeg': ['-map', '0:a:0', ...COPY, '-id3v2_version', '0', '-f', 'mp3'],
  'audio/mp4': ['-map', '0:a:0', ...COPY, '-f', 'ipod'],
  'audio/ogg': ['-map', '0:a:0', ...COPY, '-f', 'ogg'],
  'audio/wav': ['-map', '0:a:0', ...COPY, '-f', 'wav'],
};

// The file at `file`, made clean where it lies. True when it now is; false
// when it could not be — a movie with no ffmpeg, a picture this cannot read —
// and then it is exactly as it came.
export async function cleanFile(file, mime, tools) {
  if (mime.startsWith('image/')) {
    const buf = fs.readFileSync(file);
    const clean = cleanPicture(mime, buf);
    if (!clean) return false;
    if (!clean.equals(buf)) fs.writeFileSync(file, clean);
    return true;
  }
  if (!tools || !REMUX[mime]) return false;
  const out = `${file}.clean`;
  const res = await tools.run(tools.ffmpeg, ['-v', 'error', '-y', '-i', file, ...REMUX[mime], out]);
  if (res.code !== 0) {
    console.error(`clean ${path.basename(file)}: ffmpeg said ${res.stderr.trim().split('\n').at(-1)}`);
    fs.rmSync(out, { force: true });
    return false;
  }
  fs.renameSync(out, file);
  return true;
}
