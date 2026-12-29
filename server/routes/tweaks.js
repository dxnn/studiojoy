// Which tweaks somebody has chosen to see beside a game under Test
// (public/tweaks.js, spec/ §6): theirs, for that game, on whatever device
// they open it. One row a person a game, holding where each value is — its
// file, then the path to it. What is being *tried* stays in the browser.
//
// ⚠️ Nothing here opens a file: a path is checked as a path and kept as
// words. A choice whose value has left the file is kept too — the client
// skips it, and it may come back.
import { HttpError, json } from '../http/respond.js';
import { readJson } from '../http/body.js';
import { requireAuth } from '../auth.js';
import { requireProject } from './helpers.js';
import { checkProjectPath, MAX_SEGMENTS } from '../files/paths.js';

export const MAX_CHOSEN = 200;
const MAX_KEY_CHARS = 80;

// What somebody chose for a game, or null when they never have — which is
// not the same as having chosen none.
export function chosenTweaks(db, userId, projectId) {
  const row = db.prepare('SELECT chosen FROM tweaks_chosen WHERE user_id = ? AND project_id = ?')
    .get(userId, projectId);
  return row ? JSON.parse(row.chosen) : null;
}

const step = (x) => (typeof x === 'string' && x !== '' && x.length <= MAX_KEY_CHARS)
  || (Number.isInteger(x) && x >= 0);

function checked(chosen) {
  if (!Array.isArray(chosen) || chosen.length > MAX_CHOSEN) {
    throw new HttpError(400, `chosen must be a list of at most ${MAX_CHOSEN}`);
  }
  return chosen.map((c) => {
    const path = checkProjectPath(c?.path);
    if (!path.ok) throw new HttpError(400, path.reason);
    if (!Array.isArray(c.at) || c.at.length === 0 || c.at.length > MAX_SEGMENTS || !c.at.every(step)) {
      throw new HttpError(400, 'each choice needs where its value is');
    }
    return { path: path.path, at: c.at };
  });
}

export function tweakRoutes(r) {
  // Anybody who can open the game: it is their own list, and changes
  // nothing of the game.
  r.put('/api/projects/:slug/tweaks/chosen', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { files: true });
    const chosen = checked((await readJson(ctx.req)).chosen);
    ctx.db
      .prepare(
        `INSERT INTO tweaks_chosen (user_id, project_id, chosen) VALUES (?, ?, ?)
         ON CONFLICT (user_id, project_id) DO UPDATE SET chosen = excluded.chosen`,
      )
      .run(user.id, project.id, JSON.stringify(chosen));
    json(ctx.res, 200, { chosen });
  });
}
