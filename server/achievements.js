import path from 'node:path';
import { HttpError } from './http/respond.js';
import { readFileAt, listTree } from './files/tree.js';
// ⚠️ The first server imports from public/. parseConfigFile is the client's
// own reader — pure, no eval, no new Function — and the shape module beside
// it is what the achievements editor reads with too, so the server and the
// form cannot disagree about which entries exist (spec.md §16).
import { parseConfigFile } from '../public/config-file.js';
import { readAchievements } from '../public/achievement-shape.js';
import { tx } from './db.js';
import {
  joyOn, chipsOn, payJoy, trophyOf, JOY_MOST,
} from './joy.js';

// Achievements: the games origin's third write (spec.md §3, §6). The
// definitions are the game's own file, config/achievements.js, read from the
// working tree on every request rather than kept in a table — versioned,
// forked with the game, in front of every helper, and live the moment a
// helper or the editor changes it. What the studio keeps is who earned which:
// one row per (game, player, id), INSERT OR IGNORE, never lowered, never
// deleted by any route.
//
// ⚠️ Forgeable exactly as a score is: the rule was met in the browser, and the
// browser is the only witness. The server never sees a moment — only the
// unlock a rule produced — and accepts it for the same reason it accepts a
// score (ideas/achievements.md).
export const ACHIEVEMENTS_FILE = 'config/achievements.js';
export const UNLOCKS_PER_MINUTE = 20;
export const MAX_UNLOCK_BODY_BYTES = 1024;
// Fifty entries at a few hundred bytes each is well under this; a file past
// it is not a list of achievements, and is not parsed on a public route.
export const MAX_ACHIEVEMENTS_FILE_BYTES = 64 * 1024;

// The definitions a text of the file says, in file order: [{id, name, how,
// icon}], and with `tagged` each one's `tags` too. Missing, unreadable, too
// big or misshapen is an empty list — the same answer the library gives
// itself in the browser.
function definedIn(buffer, { tagged = false } = {}) {
  if (buffer === null || buffer.length > MAX_ACHIEVEMENTS_FILE_BYTES) return [];
  const parsed = parseConfigFile(buffer.toString('utf8'));
  if (!parsed.ok) return [];
  const decl = parsed.decls.find((d) => d.name === 'ACHIEVEMENTS');
  if (!decl) return [];
  return readAchievements(decl.node.value).ok.map(({
    id, name, how, icon, tags,
  }) => (tagged ? {
    id, name, how, icon, tags,
  } : {
    id, name, how, icon,
  }));
}

// The definitions as the game's file says them right now. ⚠️ Without their
// tags: these are the rows of both lists a game and the editor read, and a
// tag is told only with a trophy (`trophiesOf`).
export const definedAchievements = async (dir) => definedIn(await readFileAt(path.join(dir, ACHIEVEMENTS_FILE)));
const taggedAchievements = async (dir) => definedIn(await readFileAt(path.join(dir, ACHIEVEMENTS_FILE)), { tagged: true });

// The moments a game's own code says by name — Moments.say("pop", …) — read
// off its files, so the achievements editor can offer them before anybody
// has played (Dann, 2026-12-28). Its pages and scripts only, never a studio
// library's. ⚠️ A name the code builds as it runs is not here: the preview
// still hears those, and the editor adds them to these.
const SAYS = /\bMoments\s*\.\s*say\(\s*(["'`])([a-z0-9-]{1,40})\1/g;
// ⚠️ Not what a comment says: every game's config/achievements.js explains
// itself with `Moments.say("name", value)`, and *name* was offered as a
// moment. A `//` after a space or at the start of a line, so a URL stays.
const COMMENTS = /\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm;
const MAX_SAID_BYTES = 512 * 1024;
const MAX_SAID_FILES = 80;
export async function saidMoments(dir) {
  const { files } = await listTree(dir);
  const own = files.filter((f) => f.text && !f.library && !f.unreachable
    && /\.(m?js|html)$/.test(f.path) && f.size <= MAX_SAID_BYTES).slice(0, MAX_SAID_FILES);
  const names = new Set();
  for (const f of own) {
    const text = (await readFileAt(path.join(dir, f.path)))?.toString('utf8') ?? '';
    for (const [, , name] of text.replace(COMMENTS, '$1').matchAll(SAYS)) names.add(name);
  }
  return [...names].sort();
}

// ⚠️ An achievement with joy on it stays (Dann, 2026-10-05): the chips went on
// it for good and somebody may be playing for it, so a write that would take
// it out of the file — a person's save, a helper's write, a delete, a move, a
// version brought back — is refused, and this says why; null when it may go
// ahead. `before` and `after` are the file's bytes, null where there is none.
// Only what the file defines now can be lost, so a file already past reading
// stays writable, to be mended. The editor hides Delete on these as well; this
// is the rule, that is the courtesy.
export function joyRefusal(db, projectId, rel, before, after) {
  if (rel !== ACHIEVEMENTS_FILE || before === null) return null;
  const joy = joyOn(db, projectId);
  if (joy.size === 0) return null;
  const kept = new Set(definedIn(after).map((a) => a.id));
  const lost = definedIn(before).filter((a) => joy.has(a.id) && !kept.has(a.id));
  if (lost.length === 0) return null;
  const names = lost.map((a) => `“${a.name}”`).join(', ');
  return lost.length === 1
    ? `${names} gives joy, so it stays in ${ACHIEVEMENTS_FILE}`
    : `${names} give joy, so they stay in ${ACHIEVEMENTS_FILE}`;
}

// What this player holds in this game: id -> when they earned it.
function heldBy(db, projectId, userId) {
  if (!userId) return new Map();
  const rows = db
    .prepare(
      `SELECT achievement, created_at FROM achievements
        WHERE project_id = ? AND user_id = ?`,
    )
    .all(projectId, userId);
  return new Map(rows.map((r) => [r.achievement, r.created_at]));
}

// The list for a game page: every definition with `got` — when the signed-in
// player earned it, or null; null throughout when nobody is signed in — and
// the `joy` it gives whoever earns it (server/joy.js).
export async function listAchievements(db, project, dir, userId) {
  const defined = await definedAchievements(dir);
  const held = heldBy(db, project.id, userId);
  const joy = joyOn(db, project.id);
  return defined.map((a) => ({ ...a, got: held.get(a.id) ?? null, joy: joy.get(a.id) ?? 0 }));
}

// One unlock. 404 for an id the file does not define — the file is the truth,
// so a rule a helper removed is refused from then on, and the rows it left
// are simply shown nowhere. `new` says whether this was the first time, and
// `joy` what it paid — only ever on the first time, in the same transaction;
// later chips reach a holder through settleJoy (server/joy.js).
export async function unlockAchievement(db, project, dir, userId, body, now = new Date()) {
  const id = body?.id;
  if (typeof id !== 'string') throw new HttpError(400, 'id must be text');
  const defined = await definedAchievements(dir);
  if (!defined.some((a) => a.id === id)) throw new HttpError(404, 'no such achievement');
  return tx(db, () => {
    const { changes } = db
      .prepare(
        `INSERT OR IGNORE INTO achievements (project_id, user_id, achievement, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(project.id, userId, id, now.toISOString());
    const first = Number(changes) === 1;
    return { new: first, joy: first ? payJoy(db, project, userId, id, now) : 0 };
  });
}

// The studio side: each definition with who holds it, how many that is and
// the joy it gives, in file order — the editor's structural read. Rows whose
// id the file no longer defines are not counted anywhere until the id comes
// back. ⚠️ `holders` is for this origin alone: `name` is the alias every
// board shows and `real` the account's name, for the studio's own toggle, as
// the scoreboard's rows are (routes/projects.js) — in the order they earned
// it, a removed account included, as it is on the studio's board.
export async function achievementCounts(db, project, dir) {
  const defined = await definedAchievements(dir);
  const holders = new Map();
  for (const r of db
    .prepare(
      `SELECT a.achievement, u.alias AS name, u.display_name AS real,
              CASE WHEN u.deleted = 0 THEN u.id END AS id
         FROM achievements a JOIN users u ON u.id = a.user_id
        WHERE a.project_id = ? ORDER BY a.created_at, a.user_id`,
    )
    .all(project.id)) {
    if (!holders.has(r.achievement)) holders.set(r.achievement, []);
    // `id` is whose page their name leads to, in the studio: nobody's, for
    // an account that has left. ⚠️ The studio's route only (alias.js).
    holders.get(r.achievement).push({ name: r.name, real: r.real, id: r.id });
  }
  // The chips on it, the joy that is — never past JOY_MOST — and the trophy
  // it has become, or null.
  const chips = chipsOn(db, project.id);
  return defined.map((a) => {
    const who = holders.get(a.id) ?? [];
    const on = chips.get(a.id) ?? 0;
    return {
      ...a, players: who.length, joy: Math.min(on, JOY_MOST), chips: on, trophy: trophyOf(on), holders: who,
    };
  });
}

// The trophies somebody holds, for their **case** (spec/ §3): every
// achievement they have earned, in a published game, with the chips on it to
// be one — its name, icon and tags as the game's file says them now, its
// `rank` (bronze, silver, gold), and when they `got` it, oldest first. An
// unpublished game's are not here, as its joy is not paid; one the file no
// longer defines cannot happen (`joyRefusal`), and is left out if it does.
// ⚠️ The same list a game is given for its own player (`/_trophies`,
// server/games.js): nothing in it is anybody's name.
export async function trophiesOf(db, gamesDir, userId) {
  const rows = db
    .prepare(
      `SELECT a.project_id, a.achievement, a.created_at, p.slug, p.name
         FROM achievements a JOIN projects p ON p.id = a.project_id
        WHERE a.user_id = ? AND p.published = 1 ORDER BY a.created_at, a.project_id, a.achievement`,
    )
    .all(userId);
  const chips = new Map();
  const defined = new Map();
  const out = [];
  for (const r of rows) {
    if (!chips.has(r.project_id)) chips.set(r.project_id, chipsOn(db, r.project_id));
    const rank = trophyOf(chips.get(r.project_id).get(r.achievement) ?? 0);
    if (!rank) continue;
    if (!defined.has(r.project_id)) {
      defined.set(r.project_id, await taggedAchievements(path.join(path.resolve(gamesDir), r.slug)));
    }
    const a = defined.get(r.project_id).find((d) => d.id === r.achievement);
    if (a) {
      out.push({
        slug: r.slug, game: r.name, id: a.id, name: a.name, icon: a.icon, rank, tags: a.tags, got: r.created_at,
      });
    }
  }
  return out;
}
