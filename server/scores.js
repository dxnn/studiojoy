import { HttpError } from './http/respond.js';
import { tx } from './db.js';

// The scoreboard: the games origin's one write (spec.md §6). Posting takes
// being signed in now, and the name on the row is the account's — but every
// dimension stays capped and the route keeps its own rate limit, per player,
// because a signed-in flood is still a flood.
//
// ⚠️ The *score* is still forgeable by whoever opens devtools: the client is
// the only witness to the run, and signing it would need a secret inside
// LLM-written game code, which is no secret. What signing in ends is the
// name being anybody's — a forged score is an accepted cost, a forged
// person is not (ideas/next-five.md).
export const MAX_SCORE_ROWS = 100; // rows kept per game, best first
const DEFAULT_TOP = 10;
export const SCORE_POSTS_PER_MINUTE = 10;
export const MAX_SCORE_BODY_BYTES = 1024;

export function topScores(db, projectId, rawLimit) {
  // Forgiving on purpose: this is called by kid-written game code, and a bad
  // ?limit= that answered 400 would just be a scoreboard that never appears.
  const n = rawLimit ? Number(rawLimit) : NaN;
  const limit = Number.isFinite(n)
    ? Math.min(Math.max(Math.trunc(n), 1), MAX_SCORE_ROWS)
    : DEFAULT_TOP;
  return db
    .prepare(
      `SELECT name, score FROM scores WHERE project_id = ?
        ORDER BY score DESC, id LIMIT ?`,
    )
    .all(projectId, limit);
}

// Returns the entry's rank, or null when it did not make the board. Bigger
// is always better; a game that counts time down posts the negative.
//
// The name on the row is the player's alias and nothing in the body can
// change it — a body that still carries one (every game from before) has it
// ignored, which is kinder than failing the games that already work. The
// alias was checked at its one door (alias.js): the board's width, and none
// of the characters that read as another name. The row keeps a copy so a
// board is one read, and setAlias moves the copies with it.
export function submitScore(db, projectId, player, body, now = new Date()) {
  const name = player.alias;
  const { score } = body;
  if (!Number.isSafeInteger(score)) {
    throw new HttpError(400, 'score must be a whole number');
  }

  return tx(db, () => {
    // The personal best first: it survives the pruning below, which is its
    // whole point — the board keeps the best 100 runs, this keeps *your*
    // best whether or not it is one of them. Nothing displays it yet.
    db.prepare(
      `INSERT INTO personal_bests (project_id, user_id, score, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (project_id, user_id) DO UPDATE
         SET score = excluded.score, created_at = excluded.created_at
       WHERE excluded.score > personal_bests.score`,
    ).run(projectId, player.id, score, now.toISOString());
    // A full board the post does not beat is a miss before it is a row: the
    // hundredth score is the floor, and a tie misses too because the earlier
    // post wins it. Same answer the prune below used to give, without the
    // insert and the prune a flood of losing scores would otherwise cost.
    const floor = db
      .prepare(
        `SELECT score FROM scores WHERE project_id = ?
          ORDER BY score DESC, id LIMIT 1 OFFSET ?`,
      )
      .get(projectId, MAX_SCORE_ROWS - 1);
    if (floor && score <= floor.score) return null;
    const { lastInsertRowid: id } = db
      .prepare(
        `INSERT INTO scores (project_id, user_id, name, score, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(projectId, player.id, name, score, now.toISOString());
    // Ties go to the earlier post. The floor check above is what keeps this
    // on the board; the prune only ever drops the row it pushed off.
    const { ahead } = db
      .prepare(
        `SELECT COUNT(*) AS ahead FROM scores
          WHERE project_id = ? AND (score > ? OR (score = ? AND id < ?))`,
      )
      .get(projectId, score, score, id);
    db.prepare(
      `DELETE FROM scores WHERE project_id = ? AND id NOT IN (
         SELECT id FROM scores WHERE project_id = ?
          ORDER BY score DESC, id LIMIT ?)`,
    ).run(projectId, projectId, MAX_SCORE_ROWS);
    return Number(ahead) + 1;
  });
}

// What `npm run deluser -- <email> --scores` takes with the account (spec.md
// §3): every board row they posted, their personal bests, what they earned
// and their games' saves (server/saves.js). ⚠️ A real DELETE, where the
// removal itself is not: restoreuser
// brings the person back and none of these, and a backup is the only way to
// them. Rows from before posting took signing in carry no user — only the
// name somebody typed — and stay.
export function removePlayerScores(db, userId) {
  return tx(db, () => ({
    scores: db.prepare('DELETE FROM scores WHERE user_id = ?').run(userId).changes,
    bests: db.prepare('DELETE FROM personal_bests WHERE user_id = ?').run(userId).changes,
    achievements: db.prepare('DELETE FROM achievements WHERE user_id = ?').run(userId).changes,
    saves: db.prepare('DELETE FROM saves WHERE user_id = ?').run(userId).changes,
  }));
}

// Sliding window per key — a player's id for scores, an address for
// sign-ups — counting every post rather than failures, which is why it is
// not createLockout from auth.js. In-memory like the login lockouts
// (spec.md §11): a restart clears it. The sweep keeps a stranger with many
// addresses from growing the map without bound. `what` names the posts in
// the 429, because the sign-up form borrows this for its own limit.
export function createScoreLimiter({
  max = SCORE_POSTS_PER_MINUTE,
  windowMs = 60 * 1000,
  what = 'scores',
} = {}) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    if (hits.size >= 10_000) {
      for (const [k, times] of hits) {
        if (now - times[times.length - 1] >= windowMs) hits.delete(k);
      }
    }
    const times = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (times.length >= max) {
      hits.set(key, times);
      const seconds = Math.ceil((times[0] + windowMs - now) / 1000);
      throw new HttpError(429, `too many ${what}; try again in ${seconds}s`, {
        retry_after: seconds,
      });
    }
    times.push(now);
    hits.set(key, times);
  };
}
