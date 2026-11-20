// A game's save (studio/saves.js, spec/ §3): what a game keeps between plays,
// one JSON value a player a game. A player signed in on the games site has it
// kept here, in the `saves` table, so it follows them to every device; the
// library keeps anybody else's in their browser, under a name of this game's
// own; the preview keeps another, so trying a game never touches a player's.
//
// Before 2026-11-20 games kept saves in localStorage themselves — one for the
// whole games origin, so two games that copied the same code wiped each
// other's progress (vroom-vroom, vroooooooom and asterogueoids all wrote
// "vroom_save"). So every game page is served with the library loaded first,
// whether the page asks for it or not: a game written before it has its
// localStorage handed to it inside its own save.

import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './http/respond.js';
import { intoHead } from './reporter.js';

export const MAX_SAVE_BYTES = 256 * 1024;
// Generous for a page that keeps a moment after every change and flushes when
// it is put away; a flood is never a player.
export const SAVES_PER_MINUTE = 60;
const LIBRARY = 'studio/saves.js';

export function saveOf(db, userId, projectId) {
  const row = db.prepare('SELECT data FROM saves WHERE user_id = ? AND project_id = ?').get(userId, projectId);
  return row ? JSON.parse(row.data) : null;
}

// The whole save, replaced; null forgets it.
export function writeSave(db, userId, projectId, body, now = new Date()) {
  if (!body || typeof body !== 'object' || !('save' in body)) throw new HttpError(400, 'expected {save}');
  if (body.save === null) {
    db.prepare('DELETE FROM saves WHERE user_id = ? AND project_id = ?').run(userId, projectId);
    return;
  }
  const data = JSON.stringify(body.save);
  if (data.length > MAX_SAVE_BYTES) throw new HttpError(413, 'a save is at most 256 KB');
  db.prepare(
    `INSERT INTO saves (user_id, project_id, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, project_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).run(userId, projectId, data, now.toISOString());
}

// Where a page's save is kept, as the library reads it: a player's, sent to
// the games origin; or this browser's, under a name of this game's own — the
// preview's apart from everybody's. A player's names the browser's too, so a
// save made signed out is brought along the first time they play signed in.
export function savesFor(db, project, { player = null, preview = false } = {}) {
  const key = `saves:${project.id}`;
  if (preview) return { mode: 'local', key: `saves:preview:${project.id}` };
  if (!player) return { mode: 'local', key };
  return {
    mode: 'player', key, url: `/_saves/${project.slug}`, save: saveOf(db, player.id, project.id),
  };
}

// The page with where its save is kept put first in its head, and the
// library after it when the page does not load it itself — and only when the
// game holds it, since a game the sweep has not reached yet would ask for a
// file it does not have. ⚠️ The JSON is in a script element, so every `<` is
// escaped: a save is the player's own text, and `</script>` in it would end
// the element. Nothing runs it as code — the library reads it with
// JSON.parse — so nothing else needs escaping.
export async function withSaves(html, told, dir) {
  const json = JSON.stringify(told).replace(/</g, '\\u003c');
  const held = !html.includes(LIBRARY) && await fs.promises.stat(path.join(dir, LIBRARY))
    .then((s) => s.isFile(), () => false);
  const library = held ? `<script src="${LIBRARY}"></script>\n` : '';
  return intoHead(html, `\n<script type="application/json" id="studio-saves">${json}</script>\n${library}`);
}
