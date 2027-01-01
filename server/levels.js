// Who made each level of a game, and when (spec/ §6) — for the level
// editor's list and the Overview's Levels card. Nothing records it: a level
// is rows in a list, in a file with a locked shape and no room for a person
// (level-editor.js), and one a helper can write besides. So it is read from
// the file's own history: the version in which a level first appears is the
// one that made it, and that version's author made it.
//
// A level is followed from version to version by what it is: the very same
// rows first — which is a level moved — then the same name, then the same
// place in the list, which is a level changed where it stood. One that is
// none of those is new. A guess, and a good one while a save does one thing.
//
// ⚠️ A read of history, so it is asked for on its own and never waited for:
// one `git show` a version of the file, at most LOOK_BACK of them, and kept
// per game until its newest version changes.

import path from 'node:path';
import {
  logCommits, showFile, currentSha,
} from './files/git.js';
import { readFileAt } from './files/tree.js';
import { parseConfigFile } from '../public/config-file.js';

// The files a game keeps its levels in (server/quests.js counts the same
// two): the grid library's, and Knock it down's.
export const LEVEL_FILES = ['config/level.js', 'config/bodies.js'];
const LOOK_BACK = 40;
const MAX_BYTES = 256 * 1024;

// The levels a version of the file holds, each as what it is and what it is
// called — `NAMES`, the list beside them, when the file has one. Null for a
// file that is not read as config, which says nothing either way.
export function levelsIn(buffer) {
  if (!buffer || buffer.length > MAX_BYTES) return null;
  const text = buffer.toString('utf8');
  const parsed = parseConfigFile(text);
  const list = parsed.ok ? parsed.decls.find((d) => d.name === 'LEVELS')?.node : null;
  if (list?.kind !== 'array') return null;
  const names = parsed.decls.find((d) => d.name === 'NAMES')?.node;
  const named = names?.kind === 'array' ? names.items : [];
  return list.items.map((node, i) => ({
    key: text.slice(node.start, node.end),
    name: named[i]?.kind === 'string' ? named[i].value.trim() : '',
  }));
}

// `now`, each with the maker of whichever level of `before` it is.
function follow(before, now, maker) {
  const left = new Set(before.keys());
  const match = (same) => now.forEach((level, i) => {
    if (level.made) return;
    const j = [...left].find((k) => same(level, before[k], i, k));
    if (j === undefined) return;
    left.delete(j);
    level.made = before[j].made;
  });
  match((a, b) => a.key === b.key);
  match((a, b) => a.name !== '' && a.name === b.name);
  match((a, b, i, k) => i === k);
  for (const level of now) level.made ??= maker;
  return now;
}

const kept = new Map(); // dir -> { sha, file, made }

async function madeIn(dir) {
  const sha = await currentSha(dir).catch(() => null);
  const have = kept.get(dir);
  if (sha && have?.sha === sha) return have;
  let found = { sha, file: null, made: [] };
  for (const file of LEVEL_FILES) {
    const commits = await logCommits(dir, { path: file, limit: LOOK_BACK });
    if (commits.length === 0) continue;
    let made = [];
    for (const c of commits.toReversed()) {
      let levels;
      try {
        levels = levelsIn(await showFile(dir, c.sha, file));
      } catch {
        // The version that deleted the file: no levels.
        levels = [];
      }
      if (levels === null) continue;
      made = follow(made, levels, { by: c.author, email: c.email, at: c.at });
    }
    found = { sha, file, made };
    break;
  }
  if (sha) kept.set(dir, found);
  return found;
}

// Every level, first to last: `{ n, name, by, by_id, alias, at }` — `by`
// the name on the version, a person's or a helper's; `by_id` and `alias` the
// account's, when it is one still here. Further back than LOOK_BACK versions
// the oldest one read stands in for whoever really did. ⚠️ The studio's
// route only: `by` is a name (alias.js).
//
// `saving` is whose saves are on disk and not yet a version (files/
// pending.js): the file as it stands is followed once more under their name,
// so a level saved a second ago is theirs now, and the list is in the order
// the file is in — which is what the level editor lays it over.
export async function levelsMade(db, dir, { saving = null, now = new Date() } = {}) {
  const found = await madeIn(dir);
  let { made } = found;
  if (saving) {
    const file = found.file ?? LEVEL_FILES[0];
    const onDisk = levelsIn(await readFileAt(path.join(dir, file)));
    if (onDisk) made = follow(made, onDisk, { by: saving.name, email: saving.email, at: now.toISOString() });
  }
  const account = db.prepare('SELECT id, alias FROM users WHERE email = ? AND deleted = 0');
  return made.map((level, i) => {
    const who = account.get(level.made.email);
    return {
      n: i + 1, name: level.name, by: level.made.by, by_id: who?.id ?? null, alias: who?.alias ?? null, at: level.made.at,
    };
  });
}
