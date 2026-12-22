// The decoration challenge (spec/ §3, §6): every December, everybody with
// studio access draws decorations — a bauble, a star or a bell, each inside
// its shape (public/decoration-shapes.js), the way gear is drawn — and they
// all hang on one tree. Each of a person's first DECORATIONS_A_SEASON is
// worth DECORATION_JOY to them, and an admin may give any of them more.
//
// ⚠️ This is joy made by something other than an achievement (server/joy.js):
// asked for by Dann, 2026-12-21. It is bounded — five a person a season, and
// an admin's award at most AWARD_MOST at a time — and every one of them is a
// ledger row naming the decoration.
//
// No approval and no way to take one down, as with gear: a decoration is on
// the tree the moment it is made, and the joy for it is paid in the same
// transaction.

import { HttpError } from './http/respond.js';
import { tx } from './db.js';
import { pngSize } from './collection.js';
import { forbiddenCharKind } from './util/text.js';
import { SHAPES, SIZE, isShape } from '../public/decoration-shapes.js';
import { joyOf } from './joy.js';

export const DECORATIONS_A_SEASON = 5;
export const DECORATION_JOY = 10;
export const AWARD_MOST = 100;
export const NAME_CHARS = 40;
// A 32-pixel picture is a few hundred bytes; anything near this is not one.
export const MAX_DECORATION_BYTES = 64 * 1024;

// Which season a moment is in — the year its December is in — or null when
// the tree is not up: the first of December to Twelfth Night, UTC.
export function seasonOf(now) {
  const month = now.getUTCMonth();
  if (month === 11) return now.getUTCFullYear();
  if (month === 0 && now.getUTCDate() <= 6) return now.getUTCFullYear() - 1;
  return null;
}

const madeIn = (db, userId, season) => Number(db
  .prepare('SELECT COUNT(*) AS n FROM decorations WHERE made_by = ? AND season = ?')
  .get(userId, season).n);

// The tree: the season that is on, or else the last one that was, oldest
// decoration first — where each hangs never moves — with who made each and
// the joy it has brought them.
export function listDecorations(db, userId, now = new Date()) {
  const open = seasonOf(now);
  const season = open
    ?? db.prepare('SELECT MAX(season) AS s FROM decorations').get().s
    ?? null;
  const decorations = season === null ? [] : db
    .prepare(
      `SELECT d.id, d.shape, d.name, d.made_by, u.display_name AS maker,
              (u.deleted = 1 OR u.studio_access = 0) AS gone,
              (SELECT COALESCE(SUM(delta), 0) FROM ledger WHERE decoration_id = d.id) AS joy
         FROM decorations d JOIN users u ON u.id = d.made_by
        WHERE d.season = ? ORDER BY d.id`,
    )
    .all(season)
    // `gone`: its maker has left the studio. It stays where it hangs — the
    // tree is everybody's — and is given no more joy.
    .map((d) => ({
      ...d, joy: Number(d.joy), mine: d.made_by === userId, gone: d.gone === 1,
    }));
  return {
    season,
    open: open !== null,
    decorations,
    made: open === null ? 0 : madeIn(db, userId, open),
    most: DECORATIONS_A_SEASON,
    joy_each: DECORATION_JOY,
    joy: joyOf(db, userId),
  };
}

export const decorationBytes = (db, id) => db
  .prepare('SELECT bytes FROM decorations WHERE id = ?').get(id)?.bytes ?? null;

function pay(db, userId, joy, why, decorationId, now) {
  db.prepare(
    `INSERT INTO ledger (user_id, currency, delta, why, decoration_id, created_at)
     VALUES (?, 'joy', ?, ?, ?, ?)`,
  ).run(userId, joy, why, decorationId, now.toISOString());
}

// A new decoration, hung at once, and its maker paid for it.
export function makeDecoration(db, userId, { shape, name, bytes }, now = new Date()) {
  const user = db.prepare('SELECT studio_access, deleted FROM users WHERE id = ?').get(userId);
  if (!user || user.studio_access !== 1 || user.deleted === 1) {
    throw new HttpError(403, 'decorations are made in the studio');
  }
  const season = seasonOf(now);
  if (season === null) throw new HttpError(409, 'the tree is not up — decorations are made in December');
  if (!isShape(shape)) throw new HttpError(400, `shape must be one of ${SHAPES.join(', ')}`);
  const label = typeof name === 'string' ? name.trim().slice(0, NAME_CHARS) : '';
  if (!label) throw new HttpError(400, 'give it a name');
  if (forbiddenCharKind(label)) throw new HttpError(400, 'that name has a character the studio does not take');
  if (!bytes?.length) throw new HttpError(400, 'there is nothing to make');
  if (bytes.length > MAX_DECORATION_BYTES) throw new HttpError(413, 'that picture is far too big for a decoration');
  const size = pngSize(bytes);
  if (!size || size.width !== SIZE || size.height !== SIZE) {
    throw new HttpError(400, `a decoration is a ${SIZE} by ${SIZE} picture`);
  }
  return tx(db, () => {
    if (madeIn(db, userId, season) >= DECORATIONS_A_SEASON) {
      throw new HttpError(409, `you have made ${DECORATIONS_A_SEASON} decorations — that is all of them for this year`);
    }
    const { lastInsertRowid } = db
      .prepare('INSERT INTO decorations (season, shape, name, bytes, made_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(season, shape, label, bytes, userId, now.toISOString());
    const id = Number(lastInsertRowid);
    pay(db, userId, DECORATION_JOY, 'decoration', id, now);
    return { id, shape, name: label, joy: joyOf(db, userId) };
  });
}

// More joy for a decoration's maker, from an admin: as often as they like,
// to anybody's but their own. The caller has checked they are an admin.
export function awardDecoration(db, admin, id, joy, now = new Date()) {
  if (!Number.isInteger(joy) || joy < 1 || joy > AWARD_MOST) {
    throw new HttpError(400, `joy must be a whole number from 1 to ${AWARD_MOST}`);
  }
  const d = db.prepare(
    `SELECT d.id, d.made_by, u.deleted, u.studio_access
       FROM decorations d JOIN users u ON u.id = d.made_by WHERE d.id = ?`,
  ).get(id);
  if (!d) throw new HttpError(404, 'no such decoration');
  if (d.made_by === admin.id) throw new HttpError(409, 'that one is yours — somebody else gives joy for it');
  // As the weekly grant: joy is for somebody who is in the studio.
  if (d.deleted === 1 || d.studio_access !== 1) throw new HttpError(409, 'whoever made that has left the studio');
  return tx(db, () => {
    pay(db, d.made_by, joy, 'award', id, now);
    return {
      id,
      joy: Number(db.prepare('SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE decoration_id = ?').get(id).n),
    };
  });
}
