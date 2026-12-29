// Where a maintenance script finds the studio's database and games. An
// explicit DB_PATH or GAMES_DIR wins; then the env file a deployed studio runs
// on (deploy/env-file.cjs); then the defaults a laptop uses, beside the code.
// Without the middle step, a script run on a server made an empty
// gamestudio.db in the work tree and acted on that — an `adduser` into a
// database the studio never reads. Only the paths come from the file,
// never the key.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { envFilePath, readEnv } = createRequire(import.meta.url)('../deploy/env-file.cjs');

export { envFilePath };

const DEFAULTS = { DB_PATH: 'gamestudio.db', GAMES_DIR: 'games', MEDIA_DIR: 'media' };

// `from` is the env file when it supplied either path, so a script can say
// which studio it is about to touch.
export function studioPaths(env = process.env, file = envFilePath(env)) {
  const inFile = fs.existsSync(file) ? readEnv(file) : {};
  const pick = (name) => env[name] ?? inFile[name] ?? DEFAULTS[name];
  const fromFile = Object.keys(DEFAULTS).some((name) => env[name] === undefined && inFile[name] !== undefined);
  return {
    dbPath: pick('DB_PATH'), gamesDir: pick('GAMES_DIR'), mediaDir: pick('MEDIA_DIR'),
    from: fromFile ? file : null,
  };
}

// What a script is about to touch, said before it touches anything, whichever
// of the three places answered — so a script run in the wrong place says so
// first. On the laptop the defaults find a retired database that still lists
// games, and ./games holds the production mirrors: a sweep run there by
// mistake (2026-10-04) committed into them without a word.
export function saying({ dbPath, gamesDir, from }) {
  const where = from ? `from ${from}` : 'no env file';
  return `using ${path.resolve(dbPath)} and ${path.resolve(gamesDir)} (${where})`;
}

export function paths() {
  const found = studioPaths();
  console.error(saying(found));
  return found;
}

// Where the database path came from, for when it is wrong. A server whose env
// file has no DB_PATH still runs — pm2 keeps a value it was once given, since
// --update-env adds and overrides and never drops — so a script falling back
// to the default has to say which file it read and what was missing from it.
export function whereDbPath(env = process.env, file = envFilePath(env)) {
  if (env.DB_PATH !== undefined) return 'DB_PATH in the environment';
  if (!fs.existsSync(file)) return `the default: there is no ${file}`;
  if (readEnv(file).DB_PATH === undefined) return `the default: ${file} has no DB_PATH line`;
  return file;
}

// The account a script was asked about, removed or not — or the script ends
// here, saying there is none. The address is normalized by the caller.
export function accountOf(db, email) {
  const user = db
    .prepare('SELECT id, display_name, deleted FROM users WHERE email = ?')
    .get(email);
  if (!user) {
    console.error(`no account for ${email}`);
    process.exit(1);
  }
  return user;
}

// For the scripts that only ever change an existing studio: an empty database
// made by mistake is worse than an error.
export function existingDb() {
  const { dbPath } = paths();
  if (!fs.existsSync(dbPath)) {
    console.error(`no database at ${dbPath} (${whereDbPath()})`);
    process.exit(1);
  }
  return dbPath;
}
