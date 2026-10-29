// A person's page (spec/ §6): somebody in the studio as the rest of it sees
// them — their avatar, what they say about themselves, the colours their page
// wears, their joy and chips, and the gear they made and the gear they own.
// Their published games are read from the project list the studio already
// holds, so they are not here.

import { HttpError } from './http/respond.js';
import { words, readLook } from './galleries.js';
import { joyOf, stashOf } from './joy.js';
import { avatarOf, listGear } from './gear.js';

export const MAX_ABOUT = 500;

export function personPage(db, id) {
  const row = db.prepare(
    'SELECT id, display_name, about, look FROM users WHERE id = ? AND deleted = 0 AND studio_access = 1',
  ).get(id);
  if (!row) throw new HttpError(404, 'nobody here by that name');
  const gear = listGear(db, row.id);
  return {
    id: row.id,
    display_name: row.display_name,
    about: row.about,
    look: JSON.parse(row.look),
    avatar: avatarOf(db, row.id),
    joy: joyOf(db, row.id),
    stash: stashOf(db, row.id),
    made: gear.filter((g) => g.mine),
    owned: gear.filter((g) => g.owned && !g.mine),
  };
}

// Your own words and colours, each changed only when sent; `look` replaced
// whole, as a gallery's is, so a colour left out goes back to the studio's.
// Read before anything is written, so a refusal changes nothing — the alias
// beside them included, which is why the write is a second step.
export function readYourPage(body) {
  return {
    about: body.about === undefined ? null : words(body.about, 'about', MAX_ABOUT, { lines: true }),
    look: body.look === undefined ? null : JSON.stringify(readLook(body.look)),
  };
}

export function writeYourPage(db, userId, { about, look }) {
  if (about !== null) db.prepare('UPDATE users SET about = ? WHERE id = ?').run(about, userId);
  if (look !== null) db.prepare('UPDATE users SET look = ? WHERE id = ?').run(look, userId);
  return yourPage(db, userId);
}

export function yourPage(db, id) {
  const row = db.prepare('SELECT about, look FROM users WHERE id = ?').get(id);
  return { about: row.about, look: JSON.parse(row.look) };
}
