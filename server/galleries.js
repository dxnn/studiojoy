// A gallery (ideas/galleries.md, spec/ §3): a project of kind 'gallery'. Its
// authors, open flag, archiving and one humans-only room are a project's;
// what it has instead of a tree is a list of media from the media store, in
// the order it shows them, and its own words and colours to wear.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { HttpError } from './http/respond.js';
import { HOME_CHAT, tx } from './db.js';
import { createChat } from './chats.js';
import { kindOf, putMedia, mediaPath } from './media.js';
import { forbiddenCharKind } from './util/text.js';

export const MAX_ITEMS = 500;
export const MAX_ITEM_NAME = 60;
export const MAX_CAPTION = 500;
export const MAX_BLURB = 2000;
// What one person may have put into galleries, counted on the items they
// added: the same bytes added twice count twice, because that is what a
// person can see. Stored assets will count here too (ideas/galleries.md).
export const QUOTA_BYTES = 1024 ** 3;
// The four colours a game's config/look.js names, so one picker serves both.
export const LOOK_KEYS = ['primary', 'accent', 'highlight', 'deep'];
const COLOUR = /^#[0-9a-f]{6}$/i;

// Called once, when a gallery is made: its row, and the one room it has, for
// the people making it — a helper is never let in (ideas/galleries.md).
export function startGallery(db, projectId, now = new Date().toISOString()) {
  db.prepare('INSERT INTO galleries (project_id) VALUES (?)').run(projectId);
  return createChat(db, projectId, { name: HOME_CHAT, bots: 0, now });
}

// With its compressed copy (server/compress.js), when ffmpeg made one, and
// its original: the bytes it was added with, which an edit never replaces.
const ITEMS = `SELECT i.*, m.mime, m.size, u.display_name AS by_name,
    cm.hash AS c_hash, cm.mime AS c_mime, cm.size AS c_size, om.hash AS o_hash, om.size AS o_size,
    om.clean AS o_clean, p.poster_hash AS p_hash
  FROM gallery_items i
  JOIN media m ON m.hash = i.hash
  JOIN users u ON u.id = i.added_by
  JOIN media om ON om.hash = COALESCE(i.original_hash, i.hash)
  LEFT JOIN compressed c ON c.hash = i.hash
  LEFT JOIN media cm ON cm.hash = c.compressed_hash
  LEFT JOIN posters p ON p.hash = i.hash
  WHERE i.project_id = ?`;

// Every emoji on a gallery's things — or on one of them — grouped by thing
// the way a message's are (routes/helpers.js): ids for "is this yours",
// names for the chip's tooltip, each group where its first one landed.
// ⚠️ Names, so the studio's alone: the share link's page is handed a thing's
// picture and words and nothing else (games.js).
function reactionsOn(db, project, itemId = null) {
  const rows = db.prepare(
    `SELECT r.item_id, r.emoji, r.user_id, u.display_name AS name
       FROM item_reactions r
       JOIN gallery_items i ON i.id = r.item_id
       JOIN users u ON u.id = r.user_id
      WHERE i.project_id = ? AND (? IS NULL OR i.id = ?)
      ORDER BY r.created_at, r.user_id`,
  ).all(project.id, itemId, itemId);
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.item_id)) by.set(r.item_id, []);
    const list = by.get(r.item_id);
    const entry = list.find((e) => e.emoji === r.emoji);
    if (entry) entry.users.push({ id: r.user_id, name: r.name });
    else list.push({ emoji: r.emoji, users: [{ id: r.user_id, name: r.name }] });
  }
  return by;
}

const itemPublic = (slug, row, reactions = []) => {
  const url = (hash) => `/api/projects/${slug}/media/${hash}`;
  // What every view shows: the compressed copy if there is one, else itself.
  // An animated GIF's is a movie, so `shown.mime` is what picks the tag.
  const shown = row.c_hash
    ? { hash: row.c_hash, mime: row.c_mime, size: row.c_size }
    : { hash: row.hash, mime: row.mime, size: row.size };
  return {
    id: row.id,
    hash: row.hash,
    mime: row.mime,
    kind: kindOf(row.mime),
    size: row.size,
    name: row.name,
    caption: row.caption,
    added_by: row.added_by,
    // Resolved rather than copied, as a message's author is: the item says who
    // put it here, not who made it, so it follows what they are called today.
    by: row.by_name,
    created_at: row.created_at,
    src: url(shown.hash),
    shown,
    // A movie's poster, when ffmpeg made one: the picture its card shows.
    poster: row.p_hash ? { hash: row.p_hash, src: url(row.p_hash) } : null,
    compressed: row.c_hash !== null,
    // A link to it whenever it is not what is shown. Only a clean one is
    // offered behind the share link (server/clean.js).
    original: row.o_hash === shown.hash ? null : {
      hash: row.o_hash, size: row.o_size, src: url(row.o_hash), clean: row.o_clean === 1,
    },
    edited: row.original_hash !== null,
    reactions,
  };
};

export function galleryPublic(db, project) {
  const g = db.prepare('SELECT * FROM galleries WHERE project_id = ?').get(project.id);
  const reactions = reactionsOn(db, project);
  return {
    blurb: g.blurb,
    look: JSON.parse(g.look),
    hero_item: g.hero_item,
    // Everybody in the studio may read it, as they may read the gallery; only
    // its editors make, replace or stop one.
    share_token: g.share_token,
    items: db.prepare(`${ITEMS} ORDER BY i.position, i.id`).all(project.id)
      .map((row) => itemPublic(project.slug, row, reactions.get(row.id))),
  };
}

const oneItem = (db, project, id) => {
  const row = db.prepare(`${ITEMS} AND i.id = ?`).get(project.id, id);
  return row ? itemPublic(project.slug, row, reactionsOn(db, project, id).get(id)) : null;
};

// An emoji put on a thing, or taken back off it: the same toggle a message
// has (routes/messages.js), and everybody's — a reaction is talk about the
// thing, not a change to it. Answers which of the two happened.
export function toggleItemReaction(db, item, user, emoji, now = new Date().toISOString()) {
  return tx(db, () => {
    const gone = db.prepare('DELETE FROM item_reactions WHERE item_id = ? AND user_id = ? AND emoji = ?')
      .run(item.id, user.id, emoji);
    if (gone.changes > 0) return 'remove';
    db.prepare('INSERT INTO item_reactions (item_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)')
      .run(item.id, user.id, emoji, now);
    return 'add';
  });
}

export function requireItem(db, project, raw) {
  const id = Number(raw);
  const item = Number.isInteger(id) && id > 0 ? oneItem(db, project, id) : null;
  if (!item) throw new HttpError(404, 'no such thing in this gallery');
  return item;
}

export const usedBy = (db, userId) => db.prepare(
  `SELECT COALESCE(SUM(m.size), 0) AS n
     FROM gallery_items i JOIN media m ON m.hash = i.hash
    WHERE i.added_by = ?`,
).get(userId).n;

export const FULL = 'that would be more than the 1 GB you can put into galleries — take something out first';

// What is left of somebody's 1 GB: an upload is stopped mid-stream past it
// (putMedia's `room`), since no file has a size cap of its own.
export const roomFor = (db, user) => QUOTA_BYTES - usedBy(db, user.id);

// Asked before an upload is read: a full gallery costs nobody a long wait.
export function assertRoom(db, project, user) {
  const n = db.prepare('SELECT COUNT(*) AS n FROM gallery_items WHERE project_id = ?').get(project.id).n;
  if (n >= MAX_ITEMS) throw new HttpError(409, `a gallery holds at most ${MAX_ITEMS} things`);
  if (roomFor(db, user) <= 0) throw new HttpError(409, FULL);
}

// What a file was called, as the thing's name: no extension, and something
// to call it when the name was nothing but one.
export function nameFrom(fileName, mime) {
  const name = String(fileName ?? '').replace(/\.[^.]*$/, '').trim().slice(0, MAX_ITEM_NAME).trim();
  if (name && !forbiddenCharKind(name)) return name;
  return { image: 'A picture', audio: 'A sound', video: 'A movie' }[kindOf(mime)];
}

export function addItem(db, project, user, media, name, now = new Date().toISOString()) {
  const { next } = db.prepare(
    'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM gallery_items WHERE project_id = ?',
  ).get(project.id);
  const info = db.prepare(
    `INSERT INTO gallery_items (project_id, hash, name, position, added_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(project.id, media.hash, name, next, user.id, now);
  return oneItem(db, project, Number(info.lastInsertRowid));
}

// A line of text a person typed: trimmed, capped, and free of the characters
// that make words read as something else. Newlines only where `lines` says.
export function words(value, field, max, { lines = false, empty = true } = {}) {
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`);
  const text = value.trim();
  if (!empty && !text) throw new HttpError(400, `${field} must not be empty`);
  if (text.length > max) throw new HttpError(400, `${field} must be at most ${max} characters`);
  const bad = forbiddenCharKind(lines ? text.replace(/\r?\n/g, ' ') : text);
  if (bad) throw new HttpError(400, `${field} has ${bad} in it`);
  return text;
}

export function changeItem(db, project, item, body) {
  const name = body.name === undefined ? item.name : words(body.name, 'name', MAX_ITEM_NAME, { empty: false });
  const caption = body.caption === undefined
    ? item.caption
    : words(body.caption, 'caption', MAX_CAPTION, { lines: true });
  db.prepare('UPDATE gallery_items SET name = ?, caption = ? WHERE id = ?').run(name, caption, item.id);
  return oneItem(db, project, item.id);
}

// A picture edited in the studio (public/photo-editor.js): the thing shows
// the new bytes, and the first bytes it ever showed are kept beside it. Only
// a picture, and only for a picture — a movie or a song is not edited here.
// Counted against the quota as what it shows now, the way every thing is:
// the route gives putMedia the room this one's old bytes leave.
export function editItem(db, project, item, media) {
  if (item.kind !== 'image') throw new HttpError(409, 'only a picture can be edited');
  if (kindOf(media.mime) !== 'image') throw new HttpError(415, 'an edited picture has to be a picture');
  db.prepare('UPDATE gallery_items SET original_hash = COALESCE(original_hash, hash), hash = ? WHERE id = ?')
    .run(media.hash, item.id);
  return oneItem(db, project, item.id);
}

// Every edit undone at once: the bytes it was added with, which the store
// never let go of (server/media.js).
export function restoreItem(db, project, item) {
  if (!item.edited) throw new HttpError(409, 'that has not been edited');
  db.prepare('UPDATE gallery_items SET hash = original_hash, original_hash = NULL WHERE id = ?').run(item.id);
  return oneItem(db, project, item.id);
}

// ⚠️ A real delete — a gallery has no Versions — so the client confirms
// first. The media stays in the store: another gallery may show it, and the
// store never deletes (server/media.js).
export function removeItem(db, project, item) {
  // What people put on it goes first: the rows point at this one.
  db.prepare('DELETE FROM item_reactions WHERE item_id = ?').run(item.id);
  db.prepare('DELETE FROM gallery_items WHERE id = ?').run(item.id);
  db.prepare('UPDATE galleries SET hero_item = NULL WHERE project_id = ? AND hero_item = ?')
    .run(project.id, item.id);
}

// The whole gallery's order at once, as the ids in it: a permutation or
// nothing, so two people moving things at once cannot lose one between them.
function setOrder(db, project, order) {
  const ids = db.prepare('SELECT id FROM gallery_items WHERE project_id = ?').all(project.id)
    .map((r) => r.id);
  const same = Array.isArray(order) && order.length === ids.length
    && new Set(order).size === order.length && order.every((id) => ids.includes(id));
  if (!same) throw new HttpError(409, 'the gallery changed while you were moving things — try again');
  const move = db.prepare('UPDATE gallery_items SET position = ? WHERE id = ?');
  order.forEach((id, position) => move.run(position, id));
}

export function readLook(look) {
  if (look === null || typeof look !== 'object' || Array.isArray(look)) {
    throw new HttpError(400, 'look must be an object');
  }
  const out = {};
  for (const [key, value] of Object.entries(look)) {
    if (!LOOK_KEYS.includes(key)) throw new HttpError(400, `look has no colour called ${key}`);
    if (typeof value !== 'string' || !COLOUR.test(value)) {
      throw new HttpError(400, `${key} must be a colour like #33ccff`);
    }
    out[key] = value.toLowerCase();
  }
  return out;
}

// What the gallery wears and the order it shows things in. Each field is
// changed only when sent; `look` is replaced whole, so a colour left out goes
// back to the studio's.
export function changeGallery(db, project, body) {
  const g = db.prepare('SELECT * FROM galleries WHERE project_id = ?').get(project.id);
  const blurb = body.blurb === undefined ? g.blurb : words(body.blurb, 'blurb', MAX_BLURB, { lines: true });
  const look = body.look === undefined ? g.look : JSON.stringify(readLook(body.look));
  let hero = g.hero_item;
  if (body.hero_item !== undefined) {
    hero = body.hero_item === null ? null : requireItem(db, project, body.hero_item);
    if (hero && hero.kind !== 'image') throw new HttpError(400, 'the picture at the top has to be a picture');
    hero = hero?.id ?? null;
  }
  if (body.order !== undefined) setOrder(db, project, body.order);
  db.prepare('UPDATE galleries SET blurb = ?, look = ?, hero_item = ? WHERE project_id = ?')
    .run(blurb, look, hero, project.id);
}

// The share link (spec/ §7): a new token, replacing any there was, or none.
// 128 bits, as a session's — the link is the whole of the lock, so it has to
// be as hard to guess as one.
export function setShareLink(db, project, on) {
  const token = on ? crypto.randomBytes(16).toString('base64url') : null;
  db.prepare('UPDATE galleries SET share_token = ? WHERE project_id = ?').run(token, project.id);
  return token;
}

// The gallery a link opens, or null: a token of the right shape that some
// gallery holds now. A link replaced or stopped is nobody's.
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
export function galleryForToken(db, token) {
  if (!TOKEN.test(String(token ?? ''))) return null;
  return db.prepare(
    `SELECT p.id, p.slug, p.name FROM galleries g JOIN projects p ON p.id = g.project_id
      WHERE g.share_token = ? AND p.kind = 'gallery'`,
  ).get(token) ?? null;
}

// The media row behind one of this gallery's items, or null: a hash reaches
// a file only through a gallery that shows it — the item's own bytes, its
// compressed copy, or its original (which its Original link opens).
export const mediaIn = (db, project, hash) => db.prepare(
  `SELECT m.* FROM media m
    WHERE m.hash = ? AND EXISTS (
      SELECT 1 FROM gallery_items i LEFT JOIN compressed c ON c.hash = i.hash
        LEFT JOIN posters p ON p.hash = i.hash
       WHERE i.project_id = ? AND m.hash IN (i.hash, i.original_hash, c.compressed_hash, p.poster_hash))`,
).get(hash, project.id) ?? null;

// ⚠️ Behind the share link, less (spec/ §7): what the page shows, and the
// original only when it is clean — a movie added with no ffmpeg keeps where
// it was filmed, and the link travels further than the studio does.
export const sharedMediaIn = (db, project, hash) => db.prepare(
  `SELECT m.* FROM media m
    WHERE m.hash = ? AND EXISTS (
      SELECT 1 FROM gallery_items i LEFT JOIN compressed c ON c.hash = i.hash
        LEFT JOIN posters p ON p.hash = i.hash
       WHERE i.project_id = ? AND (m.hash = COALESCE(c.compressed_hash, i.hash)
          OR m.hash = p.poster_hash
          OR (m.clean = 1 AND m.hash = COALESCE(i.original_hash, i.hash))))`,
).get(hash, project.id) ?? null;

// Everything a gallery shows that is not known to be clean, made clean and
// its items moved onto the clean bytes — at boot, for files stored before
// cleaning was (spec/ §4). The old bytes stay where they are, since the store
// never deletes, but nothing reaches them any more. Their compressed copy
// comes along: the same picture, so nothing is made again. A movie or a song
// waits for ffmpeg.
export async function cleanGalleries(db, mediaDir, tools) {
  const dirty = db.prepare(
    `SELECT m.* FROM media m WHERE m.clean = 0
        AND EXISTS (SELECT 1 FROM gallery_items i WHERE m.hash IN (i.hash, i.original_hash))`,
  ).all();
  for (const media of dirty) {
    if (!media.mime.startsWith('image/') && !tools) continue;
    let fresh;
    try {
      fresh = await putMedia(db, mediaDir, fs.createReadStream(mediaPath(mediaDir, media)), { tools });
    } catch (err) {
      console.error(`clean ${media.hash.slice(0, 12)}: ${err.message}`);
      continue;
    }
    if (fresh.hash === media.hash || !fresh.clean) continue;
    tx(db, () => {
      db.prepare('UPDATE gallery_items SET hash = ? WHERE hash = ?').run(fresh.hash, media.hash);
      db.prepare('UPDATE gallery_items SET original_hash = ? WHERE original_hash = ?').run(fresh.hash, media.hash);
      db.prepare(
        `INSERT OR IGNORE INTO compressed (hash, compressed_hash, made_at)
         SELECT ?, compressed_hash, made_at FROM compressed WHERE hash = ?`,
      ).run(fresh.hash, media.hash);
    });
  }
}
