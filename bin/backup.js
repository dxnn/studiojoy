// One consistent copy of the database, made while the studio runs, and then
// the media store brought up to date beside it. The game trees are git
// repositories and recover themselves; the chats, accounts and token counts
// live only in the database, and what people uploaded to galleries only in
// the media store, so these are the two backups that matter.
//
// `VACUUM INTO` reads a stable snapshot even mid-write (it is safe against a
// live WAL), and the connection is read-only so a backup can never touch the
// source — not even to run a migration.
//
//   npm run backup -- [dest] [mediaDest]
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { existingDb, studioPaths } from './env.js';
import { copyNewMedia } from '../server/media.js';

const dbPath = existingDb();

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const [dest = `${dbPath}.backup-${stamp}`, mediaDest] = process.argv.slice(2);

// VACUUM INTO refuses an existing file too; checking first gives the reason
// in words rather than as an SQLite error code.
if (fs.existsSync(dest)) {
  console.error(`${dest} already exists — a backup never overwrites`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
try {
  db.prepare('VACUUM INTO ?').run(dest);
  const { size } = fs.statSync(dest);
  console.log(`backed up ${dbPath} to ${dest} (${size} bytes)`);
} finally {
  db.close();
}

// After the snapshot, never before: a media's file is written before its row,
// so everything the snapshot names is on disk by now. One folder for every
// backup, only ever added to — a stored file never changes, so its name is
// enough to know it has been copied.
const mediaDir = path.resolve(studioPaths().mediaDir);
if (mediaDest) {
  const n = copyNewMedia(mediaDir, mediaDest);
  console.log(`copied ${n} new media from ${mediaDir} to ${mediaDest}`);
} else if (fs.existsSync(mediaDir)) {
  console.log(`⚠️  ${mediaDir} not backed up — name a folder for it after the database's copy`);
}
