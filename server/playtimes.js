// Playtimes (spec/ §3, §6): a time somebody said a multiplayer game will be
// played together, and the reminders that get people there. A row a
// playtime; each has a room of its own (`play-<id>`, server/rooms.js), so
// everybody who follows its link lands in the same one.
//
// Everybody in the studio is asked: there is no guest list, as there is no
// membership of a game (spec/ §3). ⚠️ Reminders reach studio accounts only —
// a player with no studio access has no bell to ring — and only while this
// process is up: one that was down across a playtime says nothing late.

import { HttpError } from './http/respond.js';
import { audience } from './notify.js';
import { sendOne } from './push.js';

export const PLAYTIMES_A_GAME = 10;
export const DAYS_AHEAD = 60;
// The first reminder; the second is when it starts.
export const EARLY_MS = 10 * 60 * 1000;
// A playtime is listed, and joined from its row, until this long after it began.
export const LISTED_AFTER_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const roomOf = (id) => `play-${id}`;

// What is coming for one game, soonest first, each with who has said they
// are in (`going`), in the order they said it. Studio names: this is asked
// by the studio and never by the games origin.
export function upcomingPlaytimes(db, projectId, now = new Date()) {
  const going = db.prepare(
    `SELECT u.id, u.display_name AS name
       FROM playtime_goers g JOIN users u ON u.id = g.user_id
      WHERE g.playtime_id = ? AND u.deleted = 0 ORDER BY g.created_at, u.id`,
  );
  return db.prepare(
    `SELECT s.id, s.at, s.made_by, u.display_name AS maker
       FROM playtimes s JOIN users u ON u.id = s.made_by
      WHERE s.project_id = ? AND s.at > ? ORDER BY s.at`,
  ).all(projectId, new Date(now.getTime() - LISTED_AFTER_MS).toISOString())
    .map((p) => ({ ...p, room: roomOf(p.id), going: going.all(p.id) }));
}

// What is coming in the whole studio, soonest first: every game's, each with
// its game's slug and name — the sidebar's list, which is about you and not
// about the game that is open. Never an archived game's.
export function comingPlaytimes(db, now = new Date()) {
  return db.prepare('SELECT id, slug, name FROM projects WHERE archived = 0 AND id IN (SELECT project_id FROM playtimes)')
    .all()
    .flatMap((p) => upcomingPlaytimes(db, p.id, now).map((x) => ({ ...x, slug: p.slug, name: p.name })))
    .sort((a, b) => a.at.localeCompare(b.at));
}

// Somebody says they are in, or that they cannot make it after all. Said
// twice it is still said once. Returns whether there is such a playtime.
export function goToPlaytime(db, userId, projectId, id, going, now = new Date()) {
  const playtime = db.prepare('SELECT id FROM playtimes WHERE id = ? AND project_id = ?').get(id, projectId);
  if (!playtime) return false;
  if (going) {
    db.prepare('INSERT OR IGNORE INTO playtime_goers (playtime_id, user_id, created_at) VALUES (?, ?, ?)')
      .run(id, userId, now.toISOString());
  } else {
    db.prepare('DELETE FROM playtime_goers WHERE playtime_id = ? AND user_id = ?').run(id, userId);
  }
  return true;
}

export function setPlaytime(db, userId, projectId, at, now = new Date()) {
  const when = typeof at === 'string' ? Date.parse(at) : NaN;
  if (!Number.isFinite(when)) throw new HttpError(400, 'at must be a time');
  if (when <= now.getTime()) throw new HttpError(400, 'that time has gone already');
  if (when > now.getTime() + DAYS_AHEAD * DAY_MS) {
    throw new HttpError(400, `a playtime is at most ${DAYS_AHEAD} days ahead`);
  }
  if (upcomingPlaytimes(db, projectId, now).length >= PLAYTIMES_A_GAME) {
    throw new HttpError(409, `a game has at most ${PLAYTIMES_A_GAME} playtimes coming`);
  }
  const { lastInsertRowid } = db.prepare(
    'INSERT INTO playtimes (project_id, at, made_by, created_at) VALUES (?, ?, ?, ?)',
  ).run(projectId, new Date(when).toISOString(), userId, now.toISOString());
  // Whoever names a time is in for it.
  goToPlaytime(db, userId, projectId, Number(lastInsertRowid), true, now);
  return Number(lastInsertRowid);
}

export function cancelPlaytime(db, projectId, id) {
  return db.prepare('DELETE FROM playtimes WHERE id = ? AND project_id = ?').run(id, projectId).changes;
}

// The reminders owed now, each marked as it is handed over so it is said
// once: `soon` ten minutes ahead, `now` when it starts. One that was missed
// by more than the ten minutes is not said late.
export function dueReminders(db, now = new Date()) {
  const due = db.prepare(
    `SELECT s.id, s.at, s.reminded, p.slug, p.name
       FROM playtimes s JOIN projects p ON p.id = s.project_id
      WHERE s.reminded < 2 AND s.at <= ? AND s.at > ? AND p.archived = 0`,
  ).all(new Date(now.getTime() + EARLY_MS).toISOString(), new Date(now.getTime() - EARLY_MS).toISOString());
  const out = [];
  for (const playtime of due) {
    const started = Date.parse(playtime.at) <= now.getTime();
    if (!started && playtime.reminded >= 1) continue;
    db.prepare('UPDATE playtimes SET reminded = ? WHERE id = ?').run(started ? 2 : 1, playtime.id);
    // One made for five minutes from now is not in ten.
    const minutes = Math.ceil((Date.parse(playtime.at) - now.getTime()) / 60000);
    out.push({
      slug: playtime.slug,
      title: playtime.name,
      body: started ? 'Playtime now — come and join'
        : `Playtime in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}`,
      mode: 'overview',
      chat: null,
    });
  }
  return out;
}

// Say each one: to every open studio, which shows its own, and through web
// push to every browser whose bell is on. Returns how many reminders.
export async function remind(db, broker, push, now = new Date(), fetcher = fetch) {
  const due = dueReminders(db, now);
  // Every open studio first: nothing a push service does holds that up.
  for (const reminder of due) {
    broker.broadcast('playtime.soon', { project_slug: reminder.slug, title: reminder.title, body: reminder.body });
  }
  if (!push || !due.length) return due.length;
  const browsers = audience(db, null);
  // All at once, each on its own: one slow push service, or one browser's
  // bad keys, is not everybody else's missed reminder. ⚠️ And kept only as
  // long as it is true — "Playtime now" on a phone switched on that evening
  // is worse than nothing.
  await Promise.all(due.flatMap((reminder) => {
    const payload = JSON.stringify(reminder);
    return browsers.map(async (row) => {
      const status = await sendOne(row, payload, push, fetcher, EARLY_MS / 1000).catch(() => 0);
      if (status === 404 || status === 410) {
        try { db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id); } catch { /* closed */ }
      }
    });
  }));
  return due.length;
}

// Looked at three times a minute, for as long as the studio runs.
export function startReminders({ db, broker, push = null, everyMs = 20 * 1000 }) {
  const timer = setInterval(() => {
    remind(db, broker, push).catch((err) => console.error(`playtime reminders: ${err.message}`));
  }, everyMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
