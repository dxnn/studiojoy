// Gear: the pieces an avatar is made of (ideas/dreams.md §6, spec.md §3).
//
// An avatar is hair, a head, a body and legs, one piece of gear each — or the
// bare shape where nothing is worn, and nothing for hair. Everybody with studio access draws gear: up to
// MAKES_A_WEEK new pieces a week, each inside its slot's shape
// (public/gear-shapes.js), and owns what they make for nothing. Everything
// anybody has made is in the wardrobe for everybody else at one price, paid in
// joy, which is simply spent — it goes to nobody (Dann, 2026-10-04). No
// approval: a piece is in the wardrobe the moment it is made.
//
// Its maker may change it — redraw it, rename it — as often as they like, for
// nothing and outside the week's count, since a change adds nothing to the
// wardrobe (2026-11-20). Each change is a new **version** in place: everybody
// who owns it sees the newest, except an owner who has **pinned** one — the
// newest as it is now, or one before — which they keep whatever comes next.
// A buyer may pin as they buy. Every version is kept, so a pin always has a
// picture to show.
//
// The shape is the drawing tool's to keep: the server checks a piece is a PNG
// of its slot's size, and trusts the pixels, as it trusts every other picture
// a person here draws.

import { HttpError } from './http/respond.js';
import { tx } from './db.js';
import { pngSize } from './collection.js';
import { forbiddenCharKind } from './util/text.js';
import { SIZES, SLOTS, isSlot } from '../public/gear-shapes.js';
import { joyOf, weekOf } from './joy.js';

export const MAKES_A_WEEK = 5;
export const GEAR_PRICE = 20;
export const NAME_CHARS = 40;
// A 32-pixel picture is a few hundred bytes; anything near this is not one.
export const MAX_GEAR_BYTES = 64 * 1024;

const WEAR = {
  hair: 'wear_hair', head: 'wear_head', body: 'wear_body', legs: 'wear_legs',
};

const studioPerson = (db, userId) => {
  const user = db.prepare('SELECT studio_access, deleted FROM users WHERE id = ?').get(userId);
  return Boolean(user && user.studio_access === 1 && user.deleted === 0);
};

// How many pieces this person has made since Monday (UTC).
export function madeThisWeek(db, userId, now = new Date()) {
  return Number(db
    .prepare('SELECT COUNT(*) AS n FROM gear WHERE made_by = ? AND created_at >= ?')
    .get(userId, `${weekOf(now)}T00:00:00.000Z`).n);
}

// What one person is wearing: a gear id a slot, or null — and, in
// `versions`, the version of each they see, which is what its picture's
// address names.
export function avatarOf(db, userId) {
  const row = db.prepare('SELECT wear_hair, wear_head, wear_body, wear_legs FROM users WHERE id = ?').get(userId);
  const versions = {};
  for (const g of db.prepare(
    `SELECT g.slot, COALESCE(o.pinned, g.version) AS v
       FROM gear g LEFT JOIN gear_owned o ON o.gear_id = g.id AND o.user_id = ?
      WHERE g.id IN (?, ?, ?, ?)`,
  ).all(userId, row?.wear_hair ?? null, row?.wear_head ?? null, row?.wear_body ?? null, row?.wear_legs ?? null)) {
    versions[g.slot] = g.v;
  }
  return {
    hair: row?.wear_hair ?? null,
    head: row?.wear_head ?? null,
    body: row?.wear_body ?? null,
    legs: row?.wear_legs ?? null,
    versions,
  };
}

// A piece's **level**, for its owner: it goes up with the minutes they have
// played a multiplayer game with somebody while wearing it (server/rooms.js)
// — 5 minutes for level 2, 20 for 3, 45 for 4, each further apart. Theirs
// alone: a piece somebody else owns too is level 1 for them until they play
// in it. ⚠️ Not joy and not for sale: nothing is bought with a level, so a
// tab left open in a room buys nothing either.
export const levelOf = (xp) => 1 + Math.floor(Math.sqrt((xp ?? 0) / 5));

const WORN = `SELECT w.gear_id FROM gear_owned w JOIN users u ON u.id = w.user_id
               WHERE w.user_id = ? AND w.gear_id IN (u.wear_hair, u.wear_head, u.wear_body, u.wear_legs)`;

// The level of each piece somebody is wearing, by slot.
export function gearLevels(db, userId) {
  const levels = {};
  for (const g of db.prepare(
    `SELECT g.slot, o.xp FROM gear g JOIN gear_owned o ON o.gear_id = g.id AND o.user_id = ?
      WHERE g.id IN (${WORN})`,
  ).all(userId, userId)) levels[g.slot] = levelOf(g.xp);
  return levels;
}

// A minute played with somebody: one more for everything worn.
export function playedTogether(db, userId) {
  db.prepare(`UPDATE gear_owned SET xp = xp + 1 WHERE user_id = ? AND gear_id IN (${WORN})`).run(userId, userId);
}

// The wardrobe: every piece, newest first, with who made it and whether this
// person owns it — and, as this person sees it, `shows`, the version they
// pinned or else the newest, and its name. Everything but the bytes, which
// each version's own address serves.
export function listGear(db, userId) {
  return db
    .prepare(
      `SELECT g.id, g.slot, COALESCE(pv.name, g.name) AS name, g.made_by, u.display_name AS maker,
              g.created_at, g.version, o.user_id IS NOT NULL AS owned, o.pinned, COALESCE(o.xp, 0) AS xp,
              COALESCE(o.pinned, g.version) AS shows
         FROM gear g JOIN users u ON u.id = g.made_by
         LEFT JOIN gear_owned o ON o.gear_id = g.id AND o.user_id = ?
         LEFT JOIN gear_versions pv ON pv.gear_id = g.id AND pv.version = o.pinned
        ORDER BY g.id DESC`,
    )
    .all(userId)
    .map(({ xp, ...g }) => ({
      ...g, owned: Boolean(g.owned), pinned: g.pinned ?? null, mine: g.made_by === userId, level: levelOf(xp),
    }));
}

// One piece as this person sees it, with every version it has had, newest
// first: what its page in the wardrobe shows.
export function gearPiece(db, userId, gearId) {
  const piece = listGear(db, userId).find((g) => g.id === gearId);
  if (!piece) throw new HttpError(404, 'no such gear');
  const now = db.prepare('SELECT version, name, COALESCE(changed_at, created_at) AS at FROM gear WHERE id = ?').get(gearId);
  const before = db
    .prepare('SELECT version, name, created_at AS at FROM gear_versions WHERE gear_id = ? ORDER BY version DESC')
    .all(gearId);
  return { ...piece, versions: [now, ...before] };
}

// A piece's picture: the version named, or the newest.
export function gearBytes(db, id, version = null) {
  const g = db.prepare('SELECT bytes, version FROM gear WHERE id = ?').get(id);
  if (!g) return null;
  if (version === null || version === g.version) return g.bytes;
  return db.prepare('SELECT bytes FROM gear_versions WHERE gear_id = ? AND version = ?').get(id, version)?.bytes ?? null;
}

// A name and a PNG for a slot, as a piece of gear takes them: the name
// trimmed and answered, or a refusal.
function checkPiece(slot, name, bytes) {
  const label = typeof name === 'string' ? name.trim().slice(0, NAME_CHARS) : '';
  if (!label) throw new HttpError(400, 'give it a name');
  if (forbiddenCharKind(label)) throw new HttpError(400, 'that name has a character the studio does not take');
  if (!bytes?.length) throw new HttpError(400, 'there is nothing to make');
  if (bytes.length > MAX_GEAR_BYTES) throw new HttpError(413, 'that picture is far too big for gear');
  const size = pngSize(bytes);
  const want = SIZES[slot];
  if (!size || size.width !== want.width || size.height !== want.height) {
    throw new HttpError(400, `${slot} gear is a ${want.width} by ${want.height} picture`);
  }
  return label;
}

// A new piece, made by somebody in the studio: theirs at once, and in the
// wardrobe for everybody else.
export function makeGear(db, userId, { slot, name, bytes }, now = new Date()) {
  if (!studioPerson(db, userId)) throw new HttpError(403, 'gear is made in the studio');
  if (!isSlot(slot)) throw new HttpError(400, `slot must be one of ${SLOTS.join(', ')}`);
  const label = checkPiece(slot, name, bytes);
  return tx(db, () => {
    if (madeThisWeek(db, userId, now) >= MAKES_A_WEEK) {
      throw new HttpError(409, `you have made ${MAKES_A_WEEK} pieces this week — more on Monday`);
    }
    const at = now.toISOString();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO gear (slot, name, bytes, made_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(slot, label, bytes, userId, at);
    const id = Number(lastInsertRowid);
    db.prepare('INSERT INTO gear_owned (user_id, gear_id, created_at) VALUES (?, ?, ?)').run(userId, id, at);
    return { id, slot, name: label };
  });
}

// A piece changed by its maker: the newest version so far kept as it was,
// and this one the newest. Nothing is made when nothing changed.
export function changeGear(db, userId, gearId, { name, bytes }, now = new Date()) {
  const g = db.prepare('SELECT id, slot, name, bytes, made_by, version, created_at, changed_at FROM gear WHERE id = ?').get(gearId);
  if (!g) throw new HttpError(404, 'no such gear');
  if (g.made_by !== userId || !studioPerson(db, userId)) throw new HttpError(403, 'only whoever made it can change it');
  const label = checkPiece(g.slot, name, bytes);
  if (label === g.name && Buffer.from(bytes).equals(Buffer.from(g.bytes))) {
    return { id: g.id, slot: g.slot, name: g.name, version: g.version };
  }
  return tx(db, () => {
    db.prepare('INSERT INTO gear_versions (gear_id, version, name, bytes, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(g.id, g.version, g.name, g.bytes, g.changed_at ?? g.created_at);
    db.prepare('UPDATE gear SET name = ?, bytes = ?, version = ?, changed_at = ? WHERE id = ?')
      .run(label, bytes, g.version + 1, now.toISOString(), g.id);
    return { id: g.id, slot: g.slot, name: label, version: g.version + 1 };
  });
}

// A version of a piece, as a pin takes it: null for always the newest, or one
// it has had.
function versionOf(db, gearId, version) {
  if (version === null || version === undefined) return null;
  const newest = db.prepare('SELECT version FROM gear WHERE id = ?').get(gearId)?.version;
  if (!Number.isInteger(version) || version < 1 || version > newest) {
    throw new HttpError(400, 'that piece has no such version');
  }
  return version;
}

// Which version of a piece you own you keep: one it has had, or null for
// always the newest.
export function pinGear(db, userId, gearId, version) {
  const owned = db.prepare('SELECT 1 FROM gear_owned WHERE user_id = ? AND gear_id = ?').get(userId, gearId);
  if (!owned) throw new HttpError(404, 'you do not have that piece');
  const pinned = versionOf(db, gearId, version);
  db.prepare('UPDATE gear_owned SET pinned = ? WHERE user_id = ? AND gear_id = ?').run(pinned, userId, gearId);
  return { pinned, avatar: avatarOf(db, userId) };
}

// A piece bought, for good: the joy is spent, and goes to nobody. `version`
// pins it as it is bought; without one, it is always the newest.
export function buyGear(db, userId, gearId, now = new Date(), version = null) {
  const gear = db.prepare('SELECT id FROM gear WHERE id = ?').get(gearId);
  if (!gear) throw new HttpError(404, 'no such gear');
  const pinned = versionOf(db, gearId, version);
  return tx(db, () => {
    const owned = db.prepare('SELECT 1 FROM gear_owned WHERE user_id = ? AND gear_id = ?').get(userId, gearId);
    if (owned) throw new HttpError(409, 'that is yours already');
    const joy = joyOf(db, userId);
    if (joy < GEAR_PRICE) throw new HttpError(409, `it is ${GEAR_PRICE} joy, and you have ${joy}`);
    const at = now.toISOString();
    db.prepare(
      `INSERT INTO ledger (user_id, currency, delta, why, gear_id, created_at)
       VALUES (?, 'joy', ?, 'bought', ?, ?)`,
    ).run(userId, -GEAR_PRICE, gearId, at);
    db.prepare('INSERT INTO gear_owned (user_id, gear_id, created_at, pinned) VALUES (?, ?, ?, ?)')
      .run(userId, gearId, at, pinned);
    return { joy: joy - GEAR_PRICE };
  });
}

// What to wear: a piece of gear a slot that this person owns and that is
// that slot's, or null for the bare shape. Only the slots named change.
export function wearGear(db, userId, wanted) {
  for (const slot of SLOTS) {
    if (!(slot in (wanted ?? {}))) continue;
    const id = wanted[slot];
    if (id === null) {
      db.prepare(`UPDATE users SET ${WEAR[slot]} = NULL WHERE id = ?`).run(userId);
      continue;
    }
    if (!Number.isInteger(id)) throw new HttpError(400, `${slot} must be a piece of gear or null`);
    const piece = db
      .prepare(
        `SELECT g.slot FROM gear g JOIN gear_owned o ON o.gear_id = g.id
          WHERE g.id = ? AND o.user_id = ?`,
      )
      .get(id, userId);
    if (!piece) throw new HttpError(404, 'you do not have that piece');
    if (piece.slot !== slot) throw new HttpError(400, `that piece is ${piece.slot} gear`);
    db.prepare(`UPDATE users SET ${WEAR[slot]} = ? WHERE id = ?`).run(id, userId);
  }
  return avatarOf(db, userId);
}
