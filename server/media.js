// The media store (ideas/galleries.md): pictures, movies and music, each once,
// on disk under MEDIA_DIR and named by their sha256 — `ab/<hash>.<ext>`. Never
// in git and never changed once written, so the same bytes put in twice are
// one file, and backing the store up is copying any name not yet copied.
//
// ⚠️ The kind comes from the first bytes, never from a name or a header, and
// a file that is none of the kinds below is refused. That is what keeps an
// SVG or a page — something a browser would run — out of it. The extension is
// then the sniffed kind's, so serveFile's own table types it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { HttpError } from './http/respond.js';
import { cleanFile } from './clean.js';

// No size cap of its own: the store is not git, so a file is as big as it is
// (MAX_FILE_BYTES is a cap on what goes in a game's tree, never here).
const EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
};

// The ISO-media brands a browser's <video> or <audio> takes. Anything else
// with an `ftyp` — an iPhone's HEIC photo is one — is refused rather than
// stored as a movie nothing will play.
const MP4_VIDEO = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash']);
const MP4_AUDIO = new Set(['M4A ', 'M4B ']);

const HEAD = 12;

export function sniff(head) {
  if (head.length < HEAD) return null;
  const ascii = (from, to) => head.subarray(from, to).toString('latin1');
  if (head.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'audio/wav';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'qt  ') return 'video/quicktime';
    if (MP4_AUDIO.has(brand)) return 'audio/mp4';
    return MP4_VIDEO.has(brand) ? 'video/mp4' : null;
  }
  if (head.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';
  // A tagged MP3, or a bare frame: eleven sync bits and a layer that is not
  // 00, which is AAC's (ADTS) rather than MPEG audio's.
  if (ascii(0, 3) === 'ID3') return 'audio/mpeg';
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0) return 'audio/mpeg';
  return null;
}

export const kindOf = (mime) => mime.split('/')[0];

export function mediaPath(mediaDir, { hash, mime }) {
  if (!/^[0-9a-f]{64}$/.test(hash) || !EXT[mime]) throw new Error(`not a media: ${hash} ${mime}`);
  return path.join(mediaDir, hash.slice(0, 2), `${hash}.${EXT[mime]}`);
}

// Streams `source` (a request, or any readable) into the store. The bytes go
// to a file under `tmp/` while they are hashed and counted, and only a whole,
// recognised file is given its name: a dropped upload or a refused one leaves
// nothing behind. Past `room` bytes it is refused with `full`, as soon as it
// gets there — the uploader's quota, not a cap on the file. ⚠️ Made clean
// before it is named (server/clean.js), so a photo's GPS never lands in the
// store: a picture always, a movie or a song with `tools` (ffmpeg). `clean`
// says the bytes are clean already — ffmpeg's own copies. Returns the
// media's row.
export async function putMedia(db, mediaDir, source, {
  room = Infinity, full, tools = null, clean = false,
} = {}) {
  const tmpDir = path.join(mediaDir, 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const tmp = path.join(tmpDir, crypto.randomBytes(8).toString('hex'));
  // Opened here rather than by the stream, which opens it later: a refusal
  // in the first chunk would otherwise clean up before the file existed.
  const out = fs.createWriteStream(null, { fd: fs.openSync(tmp, 'wx') });
  const hash = crypto.createHash('sha256');
  let head = Buffer.alloc(0);
  let mime = null;
  let size = 0;
  try {
    for await (const chunk of source) {
      if (!mime) {
        head = Buffer.concat([head, chunk]);
        if (head.length >= HEAD) mime = sniffOrRefuse(head);
      }
      size += chunk.length;
      if (size > room) throw new HttpError(409, full);
      hash.update(chunk);
      if (!out.write(chunk)) await once(out, 'drain');
    }
    mime ??= sniffOrRefuse(head);
    out.end();
    await finished(out);
  } catch (err) {
    out.destroy();
    fs.rmSync(tmp, { force: true });
    throw err;
  }

  let digest = hash.digest('hex');
  let isClean = clean;
  if (!isClean) {
    try {
      isClean = await cleanFile(tmp, mime, tools);
    } catch (err) {
      fs.rmSync(tmp, { force: true });
      throw err;
    }
    // Cleaning may have changed the bytes, and with them their name.
    if (isClean) {
      size = fs.statSync(tmp).size;
      digest = await hashFile(tmp);
    }
  }

  const row = { hash: digest, mime, size, clean: isClean ? 1 : 0 };
  const final = mediaPath(mediaDir, row);
  fs.mkdirSync(path.dirname(final), { recursive: true });
  // Already stored is the whole point: the same bytes are kept once.
  if (fs.existsSync(final)) fs.rmSync(tmp);
  else fs.renameSync(tmp, final);
  // The same bytes found clean later are clean from then on.
  db.prepare(
    `INSERT INTO media (hash, mime, size, created_at, clean) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (hash) DO UPDATE SET clean = MAX(clean, excluded.clean)`,
  ).run(row.hash, row.mime, row.size, new Date().toISOString(), row.clean);
  return row;
}

async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function sniffOrRefuse(head) {
  const mime = sniff(head);
  if (!mime) throw new HttpError(415, 'that is not a picture, a movie or a song the studio can show');
  return mime;
}

// The backup's half (bin/backup.js): every stored file `dest` does not have
// yet, each copied beside its name and renamed into it, so an interrupted
// copy is never mistaken for one already made. Nothing in `dest` is changed
// or removed. Returns how many it copied.
export function copyNewMedia(mediaDir, dest) {
  if (!fs.existsSync(mediaDir)) return 0;
  let copied = 0;
  for (const dir of fs.readdirSync(mediaDir)) {
    if (!/^[0-9a-f]{2}$/.test(dir)) continue;
    fs.mkdirSync(path.join(dest, dir), { recursive: true });
    for (const name of fs.readdirSync(path.join(mediaDir, dir))) {
      const to = path.join(dest, dir, name);
      if (fs.existsSync(to)) continue;
      fs.copyFileSync(path.join(mediaDir, dir, name), `${to}.part`);
      fs.renameSync(`${to}.part`, to);
      copied++;
    }
  }
  return copied;
}
