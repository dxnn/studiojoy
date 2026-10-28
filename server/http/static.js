import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './respond.js';

// Content types come from the extension and nothing else — never from a
// client-supplied header (spec.md §4). An extension we don't know is still
// served, but as an opaque download rather than something a browser will try
// to interpret.
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  // What a phone or a tablet exports music as. Without these an uploaded
  // track is served as an opaque download, and a game asking an <audio> to
  // play it gets silence with nothing said about why.
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.webm': 'video/webm',
  // What a phone films. A .mov from an iPhone is usually HEVC, which Safari
  // plays and Chrome often will not; the type is still the true one.
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  // A 3D model, for a game holding a renderer (ideas/modularity.md). A
  // loader's fetch reads any type; these are so a visit shows it rather than
  // downloading it, and so the studio can tell what it is.
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

export const OCTET_STREAM = 'application/octet-stream';

// Extensions whose bytes an agent can usefully read as text (spec.md §8).
// Everything else is described by name and size only.
const TEXT_EXTS = new Set([
  '.html', '.css', '.js', '.mjs', '.json', '.txt', '.md', '.csv', '.svg',
]);

export function mimeForPath(p) {
  return MIME[path.extname(p).toLowerCase()] ?? null;
}

export function isTextPath(p) {
  return TEXT_EXTS.has(path.extname(p).toLowerCase());
}

// One range, the only kind a <video> or <audio> asks for — and iOS Safari
// plays no <video> at all from a server that will not answer one. Several in
// one request get the whole file, which the RFC allows. Null is "send it
// all"; false is "none of it lies inside the file", a 416.
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') {
    // A suffix: the last n bytes.
    if (Number(m[2]) === 0) return false;
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return false;
  return { start, end };
}

export async function serveFile(req, res, absPath, extraHeaders = {}) {
  let st;
  try {
    // lstat, not stat: a symlink must not be followed. The app never creates
    // one, so its presence means someone edited the tree by hand, and
    // following it would be a way out of the project directory.
    st = await fs.promises.lstat(absPath);
  } catch {
    throw new HttpError(404, 'not found');
  }
  if (!st.isFile()) throw new HttpError(404, 'not found');

  // No validators are sent, so an If-Range can never match: the whole file.
  const range = req.headers['if-range'] ? null : parseRange(req.headers.range, st.size);
  if (range === false) {
    res.writeHead(416, { 'Content-Range': `bytes */${st.size}`, ...extraHeaders });
    return res.end();
  }

  const mime = mimeForPath(absPath);
  const headers = {
    'Content-Type': mime ?? OCTET_STREAM,
    'Content-Length': String(range ? range.end - range.start + 1 : st.size),
    'Accept-Ranges': 'bytes',
    ...extraHeaders,
  };
  if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${st.size}`;
  if (!mime) {
    const safeName = path.basename(absPath).replace(/["\\\r\n]/g, '');
    headers['Content-Disposition'] = `attachment; filename="${safeName}"`;
  }

  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();

  await new Promise((resolve) => {
    const stream = fs.createReadStream(absPath, range ?? {});
    // Headers are already out, so a mid-stream read failure can only be
    // signalled by hanging up. Nothing useful to say at this point.
    stream.on('error', () => {
      res.destroy();
      resolve();
    });
    res.on('close', resolve);
    stream.pipe(res);
    res.on('finish', resolve);
  });
}
