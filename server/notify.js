// Who hears about a message, and telling them (spec/ §6,
// ideas/notifications.md). The crypto is server/push.js; this is the part
// that decides.
//
// Every studio account can see every project (§3), which is what the broker
// says too — "there is no membership to filter on". So the audience is the
// studio minus the person who spoke, narrowed to whoever has actually asked
// to be told, which is what having a row here means.
//
// ⚠️ Nothing here asks whether somebody is *looking*. The service worker
// does, because only it can: a connected stream is a tab that exists, not a
// tab anybody is reading, and the two are different rooms of the house. A
// notification the worker suppresses costs one push; one wrongly suppressed
// here is a message nobody hears about.

import { sendOne } from './push.js';

const MAX_BODY = 120;

// The row a browser gets to keep. Nothing else about it is stored, and the
// keys are the browser's own — the studio cannot read its own pushes back.
// `announcementsOnly` is a bell that is off: the browser is kept, and told
// only what is said in the announcements. `mentionsOnly` is a bell on
// mentions: told those, and a message that names its person.
export function subscribe(db, userId, {
  endpoint, p256dh, auth, announcementsOnly = false, mentionsOnly = false,
}, now = new Date()) {
  db.prepare(
    `INSERT INTO push_subscriptions
       (user_id, endpoint, p256dh, auth, created_at, announcements_only, mentions_only)
       VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       created_at = excluded.created_at,
       announcements_only = excluded.announcements_only,
       mentions_only = excluded.mentions_only`,
  ).run(userId, endpoint, p256dh, auth, now.toISOString(), announcementsOnly ? 1 : 0, mentionsOnly ? 1 : 0);
}

// ⚠️ Scoped to the caller, so knowing somebody else's endpoint is not a way
// to switch their notifications off.
export function unsubscribe(db, userId, endpoint) {
  return db
    .prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
    .run(userId, endpoint).changes;
}

// Everybody still in the studio who has asked, except whoever spoke — or,
// with `only`, that one person alone. A player has no studio doors
// (`studio_access`), and a removed account has none at all — belt as well as
// braces, since removal drops these rows outright. A browser whose bell is off
// hears the announcements and nothing else; one whose bell is on mentions
// hears those and a message that names its person — `named`, the ids a
// person's message carries as `mentions`. ⚠️ So not a helper's answer and not
// a playtime: neither names anybody.
export function audience(db, exceptUserId, { announcement = false, only = null, named = [] } = {}) {
  return db.prepare(
    `SELECT s.id, s.endpoint, s.p256dh, s.auth, s.user_id, s.mentions_only
       FROM push_subscriptions s JOIN users u ON u.id = s.user_id
      WHERE u.deleted = 0 AND u.studio_access = 1 AND s.user_id IS NOT ?
        AND (? = 1 OR s.announcements_only = 0)
        AND (? IS NULL OR s.user_id = ?)`,
  ).all(exceptUserId ?? null, announcement ? 1 : 0, only, only)
    .filter((row) => announcement || !row.mentions_only || named.includes(row.user_id));
}

// What the browser is told. The same words rung 1 puts together in the
// client, because it is the same notification — and it is the whole message
// this studio will ever send through a push service, which is why it is
// worth encrypting: a game's name and who said what is nobody else's.
export function messageText(db, message) {
  const who = message.user_name
    ?? (message.agent_id === null ? null : db
      .prepare('SELECT name FROM agents WHERE id = ?').get(message.agent_id)?.name)
    ?? 'Somebody';
  const said = (message.body ?? '').trim().replace(/\s+/g, ' ');
  const project = db
    .prepare('SELECT name FROM projects WHERE slug = ?').get(message.project_slug);
  return {
    title: project?.name ?? 'The studio',
    body: `${who}: ${said.length > MAX_BODY ? `${said.slice(0, MAX_BODY - 1)}…` : said}`,
    slug: message.project_slug,
    chat: message.chat_id ?? null,
  };
}

// Tell everybody who asked. Never awaited by a route or a turn: a push
// service being slow must not hold up a reply landing in the thread, and a
// message that is in the thread is the thing that actually matters.
//
// ⚠️ 404 and 410 mean the browser threw the subscription away on its side;
// the row goes with it, or the table grows for ever and every send after
// that is a request nobody will ever read.
//
// ⚠️ A person's message is told to everybody else; a helper's, the studio's
// and every piece of a plan only to the person it answers (`answers`,
// routes/helpers.js), every one of them, and to nobody when nobody asked
// (2026-11-21). Five pieces of somebody else's plan were five notifications.
export async function tell(db, config, message, fetcher = fetch) {
  if (!config) return 0;
  const person = message.user_id !== null && message.user_id !== undefined;
  if (!person && !message.answers) return 0;
  const announcement = db
    .prepare('SELECT announce FROM projects WHERE slug = ?').get(message.project_slug)?.announce === 1;
  const rows = audience(db, message.user_id, {
    announcement, only: person ? null : message.answers, named: message.mentions ?? [],
  });
  if (rows.length === 0) return 0;
  const payload = JSON.stringify(messageText(db, message));
  let sent = 0;
  await Promise.all(rows.map(async (row) => {
    const status = await sendOne(row, payload, config, fetcher);
    if (status === 404 || status === 410) {
      try {
        db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
      } catch { /* the database may have closed while this was in flight */ }
      return;
    }
    if (status >= 200 && status < 300) sent += 1;
  }));
  return sent;
}
