// Dressing (spec/ §3, §6): the pictures a project wears in the studio — a
// game, a chat or a gallery alike. One list of what there is to wear
// (SLOTS), one answer to what a project has on (wears), one read of the
// bytes (dressingBytes). ⚠️ Anything new a project could wear is a slot added
// here and in public/dressing.js, and every kind of project has it: no
// surface that shows a project names the three.
//
// Where the bytes are kept is the one thing that differs, and it stays in
// this file. A game's are the *reserved images* at the root of its tree —
// `hero.png` and the rest — because the tree is what is versioned, forked and
// served by the games origin, whose catalog wears two of them. A chat and a
// gallery have no tree (routes/helpers.js, hasTree), so theirs are rows:
// bytes in the database, like the studio collection's, so that `npm run
// backup` covers them and taking one off really removes it.

import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './http/respond.js';
import { pngSize } from './collection.js';

// `chat` tiles behind the conversation, `hero` backs the bar over it and the
// project's card, `icon` sits beside its name in a list.
export const SLOTS = ['chat', 'hero', 'icon'];
export const isSlot = (slot) => SLOTS.includes(slot);

// The reserved image a slot is, in a game's tree: root, not assets/.
export const fileOf = (slot) => `${slot}.png`;

// The most a worn picture may be, in bytes and a side. The client fits a
// picture to far under both before it sends one (public/dressing.js, `fit`).
export const MAX_DRESSING_BYTES = 2 * 1024 * 1024;
export const MAX_DRESSING_SIDE = 2048;

const inTree = (project) => project.kind === 'game';

// What a project has on: a flag a slot. `dir` is a game's working tree.
export function wears(db, dir, project) {
  if (inTree(project)) {
    return Object.fromEntries(SLOTS.map((slot) => [slot, fs.existsSync(path.join(dir, fileOf(slot)))]));
  }
  const have = new Set(db.prepare('SELECT slot FROM dressing WHERE project_id = ?').all(project.id).map((r) => r.slot));
  return Object.fromEntries(SLOTS.map((slot) => [slot, have.has(slot)]));
}

// A game is dressed when it wears the two the catalog shows (quests.js).
export const isDressed = (worn) => Boolean(worn.hero && worn.icon);

// One slot's picture, or null: a PNG's bytes, wherever they are kept.
export function dressingBytes(db, dir, project, slot) {
  if (inTree(project)) {
    try {
      return fs.readFileSync(path.join(dir, fileOf(slot)));
    } catch {
      return null;
    }
  }
  const row = db.prepare('SELECT bytes FROM dressing WHERE project_id = ? AND slot = ?').get(project.id, slot);
  return row ? Buffer.from(row.bytes) : null;
}

// ⚠️ Not for a game: its dressing is a file, written through the one door
// every file goes through (routes/files.js), so that it is a version, lands
// with the pending commit, and is refused where a file would be.
const notATree = (project) => {
  if (inTree(project)) {
    throw new HttpError(409, 'a game wears a file from its own tree: save the picture there under its name');
  }
};

export function putDressing(db, project, slot, bytes, userId, now = new Date()) {
  notATree(project);
  if (bytes.length > MAX_DRESSING_BYTES) {
    throw new HttpError(413, `that picture is over ${MAX_DRESSING_BYTES / 1024 / 1024} MB`);
  }
  const size = pngSize(bytes);
  if (!size) throw new HttpError(400, 'that is not a PNG');
  if (size.width > MAX_DRESSING_SIDE || size.height > MAX_DRESSING_SIDE) {
    throw new HttpError(400, `a worn picture is at most ${MAX_DRESSING_SIDE} pixels a side`);
  }
  db.prepare(
    `INSERT INTO dressing (project_id, slot, bytes, set_by, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (project_id, slot) DO UPDATE SET bytes = excluded.bytes, set_by = excluded.set_by, updated_at = excluded.updated_at`,
  ).run(project.id, slot, bytes, userId, now.toISOString());
}

// Returns whether there was one to take off.
export function dropDressing(db, project, slot) {
  notATree(project);
  return db.prepare('DELETE FROM dressing WHERE project_id = ? AND slot = ?').run(project.id, slot).changes > 0;
}
