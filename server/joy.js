// Chips and joy: the studio's own currency (ideas/dreams.md §5, spec.md §3).
//
// Everybody with studio access — the people who author games — is given
// CHIPS_A_WEEK chips every week, into a stash that holds STASH_MOST: a week
// that would overfill it adds only what fits, and the weeks nobody looked are
// added the next time anything asks, like the daily budget's rollover. Chips
// are put on an achievement of a published game the person authors, and stay
// there for good. An achievement gives as much joy as it has chips, to
// everybody who earns it — a bounty, so the joy in the studio grows with play,
// which is the point (Dann, 2026-10-04). Joy is a person's to keep, and to
// spend once avatars come.
//
// Everybody who holds an achievement of a published game ends up paid what
// it gives now, its editors included (Dann, 2026-10-05): at the earn, and
// again whenever it gives more — chips put on one already held pay its
// holders the difference, and so does publishing a game that was earned in
// while it was not. Owed is always what it gives less what was paid for it,
// so nothing is paid twice.
//
// ⚠️ One other thing makes joy: the decoration challenge
// (server/decorations.js), which writes its own rows — ten for a decoration,
// five a person a season, and whatever an admin gives one on top.
//
// ⚠️ And one other thing makes chips, since 2026-12-28: a quest
// (server/quests.js), paid once when it is done. So the week is no longer
// the only tap (Dann's decision), and a quest's chips land whatever the stash
// holds — the week alone stops at STASH_MOST.
//
// An achievement gives at most JOY_MOST joy (Dann, 2026-12-28). With that
// many chips on it, it is a **trophy** — bronze — and chips past there make
// nobody any more joy: fifty more make it silver, a hundred more gold, and a
// gold one takes no more.
//
// ⚠️ An unlock is the browser's word, as a score is, so a forged one now makes
// joy. Accountable rather than prevented: every earn is a ledger row with a
// name on it. Undoing one takes two steps, the hold first: while the
// `achievements` row stands, every settle pays it again, a row taking the joy
// back included. Then one more row takes back what it paid.

import { HttpError } from './http/respond.js';
import { tx } from './db.js';
import { isAuthor } from './authors.js';

export const CHIPS_A_WEEK = 10;
export const STASH_MOST = 50;
// The most joy one achievement gives, and the chips on it that make it each
// trophy, best first.
export const JOY_MOST = 50;
export const TROPHIES = [['gold', 200], ['silver', 100], ['bronze', JOY_MOST]];
export const CHIPS_MOST = TROPHIES[0][1];
// Which trophy an achievement with that many chips on it is, or null.
export const trophyOf = (chips) => TROPHIES.find(([, need]) => chips >= need)?.[0] ?? null;

const DAY_MS = 24 * 60 * 60 * 1000;

// The Monday (UTC) a moment falls in, as YYYY-MM-DD: which week it is.
export function weekOf(now) {
  const day = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7;
  return new Date(day - sinceMonday * DAY_MS).toISOString().slice(0, 10);
}

const weeksBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / (7 * DAY_MS));

const balance = (db, userId, currency) => Number(db
  .prepare('SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE user_id = ? AND currency = ?')
  .get(userId, currency).n);

function write(db, { userId, currency, delta, why, projectId = null, achievement = null, now }) {
  db.prepare(
    `INSERT INTO ledger (user_id, currency, delta, why, project_id, achievement, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(userId, currency, delta, why, projectId, achievement, now.toISOString());
}

// The weeks this person is owed, added; their stash after. Inside a
// transaction the caller holds.
function grant(db, userId, now) {
  const have = balance(db, userId, 'chips');
  const user = db
    .prepare('SELECT studio_access, deleted, chips_week FROM users WHERE id = ?')
    .get(userId);
  if (!user || user.studio_access !== 1 || user.deleted === 1) return have;
  const week = weekOf(now);
  const owed = user.chips_week === null ? 1 : weeksBetween(user.chips_week, week);
  if (owed <= 0) return have;
  db.prepare('UPDATE users SET chips_week = ? WHERE id = ?').run(week, userId);
  const add = Math.min(owed * CHIPS_A_WEEK, Math.max(0, STASH_MOST - have));
  if (add > 0) write(db, { userId, currency: 'chips', delta: add, why: 'week', now });
  return have + add;
}

// A person's chips, with any weeks they are owed added first.
export const stashOf = (db, userId, now = new Date()) => tx(db, () => grant(db, userId, now));

export const joyOf = (db, userId) => balance(db, userId, 'joy');

// The chips put on each achievement of a game, by id. Ids with none are not
// in the map.
export function chipsOn(db, projectId) {
  const rows = db
    .prepare(
      `SELECT achievement, -SUM(delta) AS chips FROM ledger
        WHERE project_id = ? AND currency = 'chips' AND why = 'put'
        GROUP BY achievement`,
    )
    .all(projectId);
  return new Map(rows.map((r) => [r.achievement, Number(r.chips)]));
}

// How much joy each achievement of a game gives, by id: the chips on it, and
// never more than JOY_MOST.
export function joyOn(db, projectId) {
  return new Map([...chipsOn(db, projectId)].map(([id, chips]) => [id, Math.min(chips, JOY_MOST)]));
}

// A person's chips from a quest (server/quests.js), inside a transaction the
// caller holds. ⚠️ Past STASH_MOST if that is where it lands: a quest done
// with a full stash is still paid.
export function payQuest(db, userId, chips, now) {
  if (chips > 0) write(db, { userId, currency: 'chips', delta: chips, why: 'quest', now });
}

// Chips from somebody's stash onto one achievement of a game they author, for
// good. The caller has checked the achievement is one the game defines.
export function putChips(db, project, user, achievement, chips, now = new Date()) {
  if (!Number.isInteger(chips) || chips < 1) {
    throw new HttpError(400, 'chips must be a whole number, at least 1');
  }
  if (!isAuthor(db, project.id, user.id)) {
    throw new HttpError(403, `only ${project.name}'s editors can put chips on its achievements`);
  }
  if (project.published !== 1) {
    throw new HttpError(409, 'chips go on a published game — publish it first');
  }
  return tx(db, () => {
    const have = grant(db, user.id, now);
    if (chips > have) {
      throw new HttpError(409, `there ${have === 1 ? 'is 1 chip' : `are ${have} chips`} in your stash`);
    }
    // A gold trophy is as far as chips go: one more would be a chip spent
    // on nothing.
    const room = CHIPS_MOST - (chipsOn(db, project.id).get(achievement) ?? 0);
    if (chips > room) {
      throw new HttpError(409, room <= 0
        ? 'it is a gold trophy already, and takes no more chips'
        : `it takes ${room} more ${room === 1 ? 'chip' : 'chips'} at most: that makes it a gold trophy`);
    }
    write(db, {
      userId: user.id, currency: 'chips', delta: -chips, why: 'put',
      projectId: project.id, achievement, now,
    });
    settleJoy(db, project, now, achievement);
    const on = chipsOn(db, project.id).get(achievement);
    return {
      joy: Math.min(on, JOY_MOST), chips: on, trophy: trophyOf(on), stash: have - chips,
    };
  });
}

// What one person is owed for an achievement they hold — what it gives now,
// less what they have been paid for it — paid, inside a transaction the
// caller holds; how much. Nothing while the game is unpublished. `gives` is
// for a caller that has just read it, settling holder after holder.
export function payJoy(db, project, userId, achievement, now, gives = null) {
  if (project.published !== 1) return 0;
  gives ??= joyOn(db, project.id).get(achievement) ?? 0;
  const paid = Number(db
    .prepare(
      `SELECT COALESCE(SUM(delta), 0) AS n FROM ledger
        WHERE user_id = ? AND currency = 'joy' AND why = 'earned' AND project_id = ? AND achievement = ?`,
    )
    .get(userId, project.id, achievement).n);
  const owed = gives - paid;
  if (owed <= 0) return 0;
  write(db, {
    userId, currency: 'joy', delta: owed, why: 'earned', projectId: project.id, achievement, now,
  });
  return owed;
}

// Every published game settled, once as the studio starts: what a holder was
// owed before payJoy knew to pay it — an earn before the chips, an editor's —
// lands with the deploy that taught it, and after that it finds nothing.
export function settleAllJoy(db, now = new Date()) {
  tx(db, () => {
    for (const project of db.prepare('SELECT id, published FROM projects WHERE published = 1').all()) {
      settleJoy(db, project, now);
    }
  });
}

// Every holder of every achievement a game gives joy for, paid up to what it
// gives now: when the game is published, and — for `only` the achievement
// they went on — when chips go on. What each gives is read once, not once a
// holder.
export function settleJoy(db, project, now = new Date(), only = null) {
  if (project.published !== 1) return;
  const holders = db.prepare('SELECT user_id FROM achievements WHERE project_id = ? AND achievement = ?');
  for (const [achievement, gives] of joyOn(db, project.id)) {
    if (only !== null && achievement !== only) continue;
    for (const { user_id: userId } of holders.all(project.id, achievement)) {
      payJoy(db, project, userId, achievement, now, gives);
    }
  }
}
