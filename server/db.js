import { DatabaseSync } from 'node:sqlite';
import { nextUtcMidnight } from './util/time.js';
import { intoBuilderRooms } from './builder.js';
import { pauseRunningPlans } from './plans.js';

export const PROJECT_KINDS = ['game', 'chat', 'gallery'];

// Schema as an ordered list of idempotent statements, the same pattern new-y
// uses. Columns added after the initial release go through
// addColumnIfMissing rather than being edited into a CREATE TABLE string, so
// an existing database upgrades cleanly.

// Gear: the pieces an avatar is made of — hair, a head, a body, legs — drawn
// by the people here inside each slot's shape (public/gear-shapes.js) and
// bought for joy (server/gear.js). Like the studio collection, the PNG's
// bytes are in the row, so `npm run backup` covers them. The row is the
// piece as it is now, its `version`; every one before is a row of
// gear_versions, so a picture at a version never changes and is cached for
// good. ⚠️ A new slot means a new CHECK, which SQLite cannot change in place —
// gearTakesHair, below, is how hair got in.
const GEAR_TABLE = `CREATE TABLE IF NOT EXISTS gear (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot TEXT NOT NULL CHECK (slot IN ('hair', 'head', 'body', 'legs')),
    name TEXT NOT NULL,
    bytes BLOB NOT NULL,
    made_by INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL
  )`;

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)`,

  // Agents are studio-global: no owner column, because any account may edit
  // any agent (spec.md §3). created_by is provenance for the UI only.
  `CREATE TABLE IF NOT EXISTS agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    thinking TEXT NOT NULL DEFAULT 'low',
    created_by INTEGER NOT NULL REFERENCES users,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  // Unique among the living only, so a name frees up on soft delete and an
  // @mention always resolves to exactly one agent.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_name
     ON agents (name) WHERE deleted = 0`,

  `CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL
  )`,

  // Who may change a game. Presence in `users` is still what gets you into
  // the studio; this is what gets you into somebody else's game. The person
  // who made it is its first author, and an author is the only one who can add
  // another — see server/authors.js.
  `CREATE TABLE IF NOT EXISTS project_authors (
    project_id INTEGER NOT NULL REFERENCES projects,
    user_id INTEGER NOT NULL REFERENCES users,
    added_by INTEGER NOT NULL REFERENCES users,
    added_at TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
  )`,

  // A conversation inside a project. Every project has at least one, made
  // with it: the human-only chat, which is what "no bots allowed" means as a
  // row rather than as an absence — `bots = 0` is refused at attach time, not
  // only when somebody would have answered.
  `CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects,
    name TEXT NOT NULL,
    bots INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chats_project ON chats (project_id, id)`,

  // Hard delete on detach is safe here: nothing references these rows, and
  // the cooldown state they carry is disposable. Per chat rather than per
  // project: a helper is in a conversation, so its cooldown and its dirty bit
  // belong to that conversation too.
  `CREATE TABLE IF NOT EXISTS chat_agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL REFERENCES chats,
    agent_id INTEGER NOT NULL REFERENCES agents,
    chatty INTEGER NOT NULL DEFAULT 0,
    cooldown_until TEXT,
    response_pending INTEGER NOT NULL DEFAULT 0,
    attached_by INTEGER NOT NULL REFERENCES users,
    attached_at TEXT NOT NULL,
    UNIQUE (chat_id, agent_id)
  )`,

  // No participant indirection: humans are implicit members of every
  // project, so a message points straight at a user or an agent. A 'system'
  // banner has neither, or an agent_id naming the agent it concerns.
  // `chat_id` is which conversation in the project this belongs to. Nullable
  // in the column definition only so a database written before chats existed
  // can be upgraded in place; every row written since has one.
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects,
    chat_id INTEGER REFERENCES chats,
    user_id INTEGER REFERENCES users,
    agent_id INTEGER REFERENCES agents,
    kind TEXT,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    CHECK (NOT (user_id IS NOT NULL AND agent_id IS NOT NULL))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_project ON messages (project_id, id)`,

  `CREATE TABLE IF NOT EXISTS message_context (
    message_id INTEGER NOT NULL REFERENCES messages,
    path TEXT NOT NULL,
    PRIMARY KEY (message_id, path)
  )`,

  `CREATE TABLE IF NOT EXISTS message_writes (
    message_id INTEGER NOT NULL REFERENCES messages,
    path TEXT NOT NULL,
    action TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    commit_sha TEXT NOT NULL,
    PRIMARY KEY (message_id, path)
  )`,

  // What one reply was given and what it cost, captured when it fired —
  // none of it can be reconstructed later, files change and trim boundaries
  // move. The breakdown is small and kept on every reply; the prompt is a
  // debugging aid held only for the newest reply in each project, taken with
  // it by the next fire (spec.md §8).
  `CREATE TABLE IF NOT EXISTS message_receipts (
    message_id INTEGER PRIMARY KEY REFERENCES messages,
    project_id INTEGER NOT NULL REFERENCES projects,
    breakdown TEXT NOT NULL,
    prompt TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_receipts_project
     ON message_receipts (project_id)`,

  // What the game said while it was running, posted back by the reporter
  // inside it. Keyed to the commit it happened on, so a fix retires it
  // without anything having to clear the table (spec.md §8).
  `CREATE TABLE IF NOT EXISTS runtime_errors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects,
    commit_sha TEXT NOT NULL,
    message TEXT NOT NULL,
    location TEXT NOT NULL,
    times INTEGER NOT NULL DEFAULT 1,
    at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_runtime_errors_project
     ON runtime_errors (project_id, commit_sha)`,

  // The last frame of the game somebody was looking at, one per project,
  // replaced rather than kept: what `look_at_game` shows a helper (spec.md
  // §8). A row and not a file, for the same reason a score is one — a shot
  // commits nothing, restarts no preview and enters no history.
  `CREATE TABLE IF NOT EXISTS project_shots (
    project_id INTEGER PRIMARY KEY REFERENCES projects,
    mime TEXT NOT NULL,
    bytes BLOB NOT NULL,
    version TEXT NOT NULL,
    at TEXT NOT NULL
  )`,

  // What the public posted from inside a running game — the games origin's
  // one write (spec.md §6). Pruned to the best rows per project on every
  // insert, so the table is bounded by construction.
  `CREATE TABLE IF NOT EXISTS scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects,
    name TEXT NOT NULL,
    score INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_scores_project
     ON scores (project_id, score DESC, id)`,

  // What one person's helpers spent on one day, so an allowance can be
  // checked without a rollover column per user: a day that is not today is
  // simply a row nothing reads. Also the only record of who spent what, which
  // the admin panel shows.
  `CREATE TABLE IF NOT EXISTS user_tokens (
    user_id INTEGER NOT NULL REFERENCES users,
    day TEXT NOT NULL,
    tokens INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
  )`,

  // One row per person a message called by name, unseen until they open the
  // chat it was said in. A row rather than an event because the mark has to
  // outlive the tab that was open when it landed, and per chat because reading
  // one conversation says nothing about what was said in another.
  `CREATE TABLE IF NOT EXISTS mentions (
    message_id INTEGER NOT NULL REFERENCES messages,
    user_id INTEGER NOT NULL REFERENCES users,
    chat_id INTEGER NOT NULL REFERENCES chats,
    project_id INTEGER NOT NULL REFERENCES projects,
    seen INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mentions_waiting
     ON mentions (user_id, seen, project_id)`,

  // The newest message id one person has read in one chat — the generic
  // "something is unread here" flag, independent of `mentions`, which is
  // only "you were named". A row per (user, chat) for the same reason a
  // mention is: the mark has to outlive the tab that was open when it
  // landed, and per chat because reading one conversation says nothing
  // about another. Absent is nothing read yet.
  `CREATE TABLE IF NOT EXISTS chat_reads (
    user_id INTEGER NOT NULL REFERENCES users,
    chat_id INTEGER NOT NULL REFERENCES chats,
    last_read_message_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, chat_id)
  )`,

  // Single row: the studio-wide budget, which is the outer wall around every
  // person's own allowance.
  `CREATE TABLE IF NOT EXISTS studio_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    tokens_used_today INTEGER NOT NULL DEFAULT 0,
    budget_reset_at TEXT NOT NULL,
    daily_token_budget INTEGER
  )`,

  // An emoji a person put on a message. The composite key is the whole
  // toggle: adding the same one twice is a conflict, so taking one back is a
  // DELETE and nothing ever counts double — the pattern proved in new-y.
  // People only; an agent never reacts, so there is no agent column.
  `CREATE TABLE IF NOT EXISTS message_reactions (
    message_id INTEGER NOT NULL REFERENCES messages,
    user_id INTEGER NOT NULL REFERENCES users,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id, emoji)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reactions_message
     ON message_reactions (message_id)`,

  // The waiting list: what the games origin's public sign-up form writes.
  // Never an account by itself — an admin approves a row into `users` (with
  // game access only) or refuses it. Decided rows are kept for the audit
  // trail, which is also what UNIQUE buys: one story per address, however it
  // ended. The password arrives hashed and rides along so approval does not
  // need the person present.
  `CREATE TABLE IF NOT EXISTS signups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    approved_by INTEGER REFERENCES users,
    approved_at TEXT,
    approved_user_id INTEGER REFERENCES users,
    refused_by INTEGER REFERENCES users,
    refused_at TEXT
  )`,

  // A signed-in player on the games origin: same accounts, separate sessions.
  // ⚠️ Never the `sessions` table — a games-origin token must not open the
  // studio, and in development the two listeners share a hostname, so the
  // separation has to live in the token itself (spec.md §7). These expire
  // (PLAYER_SESSION_DAYS in players.js) where studio sessions do not: the
  // public is not the account list.
  `CREATE TABLE IF NOT EXISTS player_sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_player_sessions_user
     ON player_sessions (user_id)`,

  // One row per person per game: their best score ever, kept even after the
  // top-100 board has pruned the run that set it. Written beside `scores` on
  // every signed-in post; nothing displays it yet (TODO.md).
  `CREATE TABLE IF NOT EXISTS personal_bests (
    project_id INTEGER NOT NULL REFERENCES projects,
    user_id INTEGER NOT NULL REFERENCES users,
    score INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
  )`,

  // What a player earned in a game, keyed by the id the game's own
  // config/achievements.js gives it — the definitions live in that file, never
  // here. INSERT OR IGNORE, so earning one twice is a no-op. ⚠️ Permanent: no
  // route deletes a row, and a definition taken out of the file only hides its
  // rows until the id comes back (spec.md §3).
  `CREATE TABLE IF NOT EXISTS achievements (
    project_id INTEGER NOT NULL REFERENCES projects,
    user_id INTEGER NOT NULL REFERENCES users,
    achievement TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id, achievement)
  )`,

  // Art people here have added to the studio's collection, offered on the
  // same shelf as the shipped standard set (spec.md §6).
  //
  // ⚠️ The bytes are in the row rather than in a directory, and that is the
  // whole point: a game's tree recovers itself from git and the shipped set
  // is in this repo, but a picture somebody drew here exists nowhere else.
  // `npm run backup` is a VACUUM INTO of this database and nothing else, so
  // in a row it is already protected and on disk it would not be.
  //
  // ⚠️ No licence column, on purpose (ideas/studio-collection.md): whoever
  // drew it keeps their copyright, and the studio neither asks for nor
  // records a grant. `by_name` is copied rather than resolved through
  // users — unlike a message's author, a credit on a picture is a statement
  // about who drew it, not about what that person is called today.
  `CREATE TABLE IF NOT EXISTS collection_art (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    who TEXT NOT NULL DEFAULT '',
    mood TEXT NOT NULL DEFAULT '',
    bytes BLOB NOT NULL,
    mime TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    added_by INTEGER NOT NULL REFERENCES users,
    by_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_collection_kind ON collection_art (kind, id)`,

  // One row per file in the media store (server/media.js): its bytes are on
  // disk under MEDIA_DIR, named by `hash`, and never change. The row is what
  // says which kind it is without opening it. `clean` is added below.
  `CREATE TABLE IF NOT EXISTS media (
    hash TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,

  // A gallery is a project of kind 'gallery' (server/galleries.js): its
  // authors, open flag, archiving and room are a project's, and this row is
  // what it has instead of a tree — the words and colours it wears. `look` is
  // the four colours a game's config/look.js names, as JSON; empty wears the
  // studio's own.
  `CREATE TABLE IF NOT EXISTS galleries (
    project_id INTEGER PRIMARY KEY REFERENCES projects,
    blurb TEXT NOT NULL DEFAULT '',
    look TEXT NOT NULL DEFAULT '{}',
    hero_item INTEGER
  )`,
  // A gallery's use of one media, in the order it shows them. Taking one out
  // deletes the row and leaves the media (server/media.js never deletes).
  `CREATE TABLE IF NOT EXISTS gallery_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects,
    hash TEXT NOT NULL REFERENCES media,
    name TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL,
    added_by INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL
  )`,
  // A media's **compressed** copy (server/compress.js), made by ffmpeg when
  // there is one: another media in the store, smaller, shown in its place.
  // A row with no `compressed_hash` was tried and not worth keeping, or is a
  // kind nothing is made for; no row is not tried yet. Keyed on the bytes,
  // so the same file is compressed once wherever it is shown.
  `CREATE TABLE IF NOT EXISTS compressed (
    hash TEXT PRIMARY KEY REFERENCES media,
    compressed_hash TEXT REFERENCES media,
    made_at TEXT NOT NULL
  )`,
  // A movie's **poster** (server/compress.js): one frame of it as a picture,
  // another media in the store, which is what a gallery's card shows of it —
  // a phone's browser draws nothing of a movie it has not been told to play.
  // As `compressed` is: a row with no `poster_hash` was tried and nothing
  // came of it; no row is not tried yet.
  `CREATE TABLE IF NOT EXISTS posters (
    hash TEXT PRIMARY KEY REFERENCES media,
    poster_hash TEXT REFERENCES media,
    made_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_gallery_items ON gallery_items (project_id, position)`,
  `CREATE INDEX IF NOT EXISTS idx_gallery_items_by ON gallery_items (added_by)`,
  // An emoji a person put on a thing in a gallery: message_reactions' shape
  // and its toggle, on a gallery_items row, and found by its key's first
  // column. Taken out with its thing (galleries.js, removeItem) — the one
  // row here a real delete reaches.
  `CREATE TABLE IF NOT EXISTS item_reactions (
    item_id INTEGER NOT NULL REFERENCES gallery_items,
    user_id INTEGER NOT NULL REFERENCES users,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (item_id, user_id, emoji)
  )`,

  // What the builder's sizing call split a big request into, and how far it
  // has got: one row per plan card, the `messages` row of kind 'plan' the chat
  // shows as a checklist (server/plans.js, spec.md §8). The pieces are JSON
  // because a piece is read and written whole and nothing queries inside one.
  `CREATE TABLE IF NOT EXISTS plans (
    message_id INTEGER PRIMARY KEY REFERENCES messages,
    project_id INTEGER NOT NULL REFERENCES projects,
    chat_id INTEGER NOT NULL REFERENCES chats,
    request TEXT NOT NULL,
    pieces TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_plans_chat ON plans (chat_id, status)`,

  // One row per browser that has said yes to being told things while the
  // studio is closed (spec/ §6, server/push.js). `endpoint` is the address
  // the push service gave that browser; `p256dh` and `auth` are its own keys,
  // which is what makes a message unreadable to everything between here and
  // it.
  //
  // ⚠️ `endpoint` is UNIQUE and not `(user_id, endpoint)`: a browser has one
  // subscription, so a second person signing in on the same one takes the row
  // over. That is right — the first can no longer be reached there, and two
  // rows would send them somebody else's messages.
  //
  // ⚠️ Deliberately not ON DELETE CASCADE-shaped, because nothing here ever
  // deletes a user (`users.deleted` is the door): a removed account's rows go
  // when `bin/deluser.js` takes their sessions.
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions (user_id)`,

  // Chips and joy, the studio's own currency (server/joy.js, spec.md §3): one
  // row per change, and every balance a sum over them — a person's stash of
  // chips, their joy, the joy an achievement gives — so an undo is one more
  // row rather than an edit. `why` is what made the row: `week` (an author's
  // weekly chips), `put` (chips put on an achievement) or `earned` (joy for
  // earning one). `project_id` and `achievement` say which, for the last two.
  // ⚠️ Rows only: no file anywhere holds chips or joy, so no helper's
  // write_file can make either.
  `CREATE TABLE IF NOT EXISTS ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users,
    currency TEXT NOT NULL CHECK (currency IN ('chips', 'joy')),
    delta INTEGER NOT NULL,
    why TEXT NOT NULL,
    project_id INTEGER REFERENCES projects,
    achievement TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger (user_id, currency)`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_achievement ON ledger (project_id, achievement)`,

  // A step of a quest somebody has done (server/quests.js): which quest, the
  // number it asked for, and what it paid — kept as paid, so retuning a quest
  // later rewrites nobody's past. The chips are a `ledger` row of their own,
  // written in the same transaction; a person's experience is this table's
  // sum, and nothing spends it. Never deleted: done is done.
  `CREATE TABLE IF NOT EXISTS quests (
    user_id INTEGER NOT NULL REFERENCES users,
    quest TEXT NOT NULL,
    step INTEGER NOT NULL,
    chips INTEGER NOT NULL,
    experience INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, quest, step)
  )`,
  // Something a person did with one of the studio's own tools, for the quests
  // that count it and nothing else: the first time in each game, once. What a
  // row or a file already proves is never written here.
  `CREATE TABLE IF NOT EXISTS doings (
    user_id INTEGER NOT NULL REFERENCES users,
    what TEXT NOT NULL,
    project_id INTEGER NOT NULL REFERENCES projects,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, what, project_id)
  )`,

  GEAR_TABLE,
  `CREATE INDEX IF NOT EXISTS idx_gear_maker ON gear (made_by, created_at)`,
  // Who owns which: the maker from the moment it is made, a buyer from the
  // moment they pay. Owned is for good.
  `CREATE TABLE IF NOT EXISTS gear_owned (
    user_id INTEGER NOT NULL REFERENCES users,
    gear_id INTEGER NOT NULL REFERENCES gear,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, gear_id)
  )`,
  // A game's save for one player (server/saves.js): whatever the game kept
  // with the saves library, as JSON, one row a player a game. A row, never a
  // file, like a score: a save commits nothing and no helper ever reads it.
  `CREATE TABLE IF NOT EXISTS saves (
    user_id INTEGER NOT NULL REFERENCES users,
    project_id INTEGER NOT NULL REFERENCES projects,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, project_id)
  )`,
  // A piece as it was before each change its maker made: never changed or
  // removed, because an owner may have pinned it. The piece as it is now is
  // the gear row itself.
  `CREATE TABLE IF NOT EXISTS gear_versions (
    gear_id INTEGER NOT NULL REFERENCES gear,
    version INTEGER NOT NULL,
    name TEXT NOT NULL,
    bytes BLOB NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (gear_id, version)
  )`,
  // The decoration challenge (server/decorations.js): one picture a row, its
  // bytes in it like gear's, and `season` the year its December is in. Never
  // changed or deleted.
  `CREATE TABLE IF NOT EXISTS decorations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season INTEGER NOT NULL,
    shape TEXT NOT NULL CHECK (shape IN ('bauble', 'star', 'bell')),
    name TEXT NOT NULL,
    bytes BLOB NOT NULL,
    made_by INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_decorations_season ON decorations (season, made_by)`,
  // A playtime: a time a multiplayer game will be played together
  // (server/playtimes.js). `at` is UTC; `reminded` is how far its reminders
  // have got — 0 none, 1 the one ten minutes ahead, 2 the one when it starts.
  `CREATE TABLE IF NOT EXISTS playtimes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects,
    at TEXT NOT NULL,
    made_by INTEGER NOT NULL REFERENCES users,
    reminded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_playtimes_at ON playtimes (at)`,
  // Who has said they are in for a playtime. Nobody is kept out by it —
  // everybody is still asked, and reminded — it is only who said yes.
  `CREATE TABLE IF NOT EXISTS playtime_goers (
    playtime_id INTEGER NOT NULL REFERENCES playtimes ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL,
    PRIMARY KEY (playtime_id, user_id)
  )`,
  // Which tweaks somebody chose to see beside a game under Test
  // (server/routes/tweaks.js): a list of {path, at}, as JSON.
  `CREATE TABLE IF NOT EXISTS tweaks_chosen (
    user_id INTEGER NOT NULL REFERENCES users,
    project_id INTEGER NOT NULL REFERENCES projects,
    chosen TEXT NOT NULL,
    PRIMARY KEY (user_id, project_id)
  )`,
  // What a project with no tree wears in the studio (server/dressing.js): a
  // PNG a slot. A game's are files in its tree and have no rows here. Bytes
  // in the row, so the backup covers them and taking one off removes it.
  `CREATE TABLE IF NOT EXISTS dressing (
    project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
    slot TEXT NOT NULL,
    bytes BLOB NOT NULL,
    set_by INTEGER REFERENCES users,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, slot)
  )`,
];

export function openDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  // WAL only makes sense for a file-backed database.
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  gearTakesHair(db);
  for (const sql of MIGRATIONS) db.exec(sql);
  // A chat is a project with no working tree: same thread, same agents, no
  // files and nothing on disk (spec.md §3).
  addColumnIfMissing(db, 'projects', 'kind', "TEXT NOT NULL DEFAULT 'game'");
  // Off by default: a game becomes publicly listed only when someone says so.
  // It was always publicly *playable* — this is about the index, not access.
  addColumnIfMissing(db, 'projects', 'published', 'INTEGER NOT NULL DEFAULT 0');
  // On by default: the per-game switch for the public scoreboard. Off, both
  // /_scores routes answer 404 and helpers are not told the board exists;
  // the rows are kept, so turning it back on brings the board back (§6).
  addColumnIfMissing(db, 'projects', 'scores_on', 'INTEGER NOT NULL DEFAULT 1');
  // What one agent turn cost, charged the same way the daily budget is. Null
  // on a human or system row, which cost nothing.
  addColumnIfMissing(db, 'messages', 'tokens', 'INTEGER');
  // How many earlier messages the history budget kept out of this reply's
  // context. Null on anything but an agent reply, and on a reply that saw the
  // whole conversation (spec.md §8).
  addColumnIfMissing(db, 'messages', 'trimmed', 'INTEGER');
  // What a helper said on the way to its reply — every turn's words but the
  // last — kept beside the body and never in it, so the thread shows the
  // reply and a later fire replays only that (spec.md §3, §8). Added with the
  // walls already in the database split the same way, once (splitLongReplies).
  addColumnIfMissing(db, 'messages', 'working', 'TEXT', splitLongReplies);
  // Who may run the studio: add an account, rename one, set what it may
  // spend, take it away. Exactly one bit, and the first account gets it —
  // somebody has to be able to make the second one.
  addColumnIfMissing(db, 'users', 'admin', 'INTEGER NOT NULL DEFAULT 0', (d) => {
    d.prepare(
      'UPDATE users SET admin = 1 WHERE id = (SELECT MIN(id) FROM users)',
    ).run();
  });
  // How hard a helper thinks: 'full', 'low' or 'none', where the old boolean
  // had only the two ends. A helper that already exists keeps what it had —
  // on became 'full', off became 'none' — because that is the behaviour
  // somebody chose. New ones start on 'low', which is the column default and
  // the measurement's answer (spec.md §14).
  //
  addColumnIfMissing(db, 'agents', 'thinking', "TEXT NOT NULL DEFAULT 'low'", (d) => {
    d.prepare("UPDATE agents SET thinking = CASE reasoning WHEN 1 THEN 'full' ELSE 'none' END")
      .run();
  });
  // The boolean `thinking` replaced, gone now that three levels have stuck.
  // It was kept written-but-never-read so a rollback would find something
  // true in it, and that never quite worked: one bit cannot hold three
  // states, so 'low' — the default every new helper gets, and the level that
  // writes files where full effort writes nothing (spec.md §14) — came back
  // as 'full'. The net caught 'none' and inverted the case worth catching.
  //
  // ⚠️ After the backfill above, never before it: an old database is still
  // reading this column to learn what its helpers were set to.
  dropColumnIfPresent(db, 'agents', 'reasoning');
  // There is one model now (llm/deepseek.js) and nobody chooses it. The column
  // was kept written-and-unread for three days so a rollback would find
  // something true in it; production has run past that, so it goes.
  dropColumnIfPresent(db, 'agents', 'model');
  // Whether a helper could write files. Since 2026-09-15 the only helper in
  // a game is the builder and a chat project has no tree, so the bit decided
  // nothing anywhere; the tools are the builder's by construction.
  dropColumnIfPresent(db, 'agents', 'file_tools');
  // What one person's helpers may spend in a day. Null is no allowance of
  // their own — only the studio-wide budget, which is the outer wall either
  // way.
  addColumnIfMissing(db, 'users', 'daily_tokens', 'INTEGER');
  // ⚠️ Taking somebody out of the studio is this bit, never a DELETE. Their
  // messages, their games, their editor rows and their spending are all live
  // foreign keys, and a studio that loses a person should not lose the record
  // of what they made. Set, it closes every door — login, the crew list,
  // mentions, being added to a game — and nothing else moves, which is what
  // makes `npm run restoreuser` a one-word undo. `email` stays UNIQUE across
  // removed rows too (SQLite cannot narrow a table constraint to a partial
  // index afterwards), so the address stays theirs and adding it again is
  // refused with a pointer at the restore.
  addColumnIfMissing(db, 'users', 'deleted', 'INTEGER NOT NULL DEFAULT 0');
  // Off, an account is a player only: the games origin signs them in and the
  // scoreboard knows their name, and every studio door — login, the crew
  // list, mentions, authorship — is shut. The default is 1 because every
  // account that existed before the bit was a studio account; what the
  // waiting list approves states 0 at the INSERT (players.js), the same
  // pattern as projects.open_edit.
  addColumnIfMissing(db, 'users', 'studio_access', 'INTEGER NOT NULL DEFAULT 1');
  // Who posted a score, now that posting takes being signed in. Null on every
  // row from before, and those rows went when aliases came (below).
  addColumnIfMissing(db, 'scores', 'user_id', 'INTEGER REFERENCES users');
  // The name every scoreboard shows, and the only one the games origin ever
  // says (server/alias.js, spec/ §3). Arriving, it takes account names off
  // every board: a signed-in player's rows carry a copy of the name, which
  // becomes the alias, and the rows from before the sign-in — names typed by
  // whoever played, with no account to give an alias — are deleted.
  addColumnIfMissing(db, 'users', 'alias', 'TEXT', (d) => tx(d, () => {
    fillDefaultAliases(d);
    d.prepare(
      `UPDATE scores SET name = (SELECT alias FROM users u WHERE u.id = scores.user_id)
        WHERE user_id IS NOT NULL`,
    ).run();
    d.prepare('DELETE FROM scores WHERE user_id IS NULL').run();
  }));
  // On every boot as well as the first: an account made by a path that forgot
  // still comes up with an alias rather than a hole on a board.
  fillDefaultAliases(db);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_alias ON users (alias COLLATE NOCASE)');
  // The Monday (UTC, YYYY-MM-DD) of the last week whose chips this person has
  // been given, so the weeks since are added the next time anything asks —
  // the budget's lazy rollover (server/joy.js). Null until the first time.
  addColumnIfMissing(db, 'users', 'chips_week', 'TEXT');
  // What this person's avatar is wearing, a piece of gear a slot, or nothing
  // there (server/gear.js).
  addColumnIfMissing(db, 'users', 'wear_head', 'INTEGER REFERENCES gear');
  addColumnIfMissing(db, 'users', 'wear_body', 'INTEGER REFERENCES gear');
  addColumnIfMissing(db, 'users', 'wear_legs', 'INTEGER REFERENCES gear');
  addColumnIfMissing(db, 'users', 'wear_hair', 'INTEGER REFERENCES gear');
  // What a person says about themselves at the top of their page, and the
  // four colours it wears — a gallery's two, for a person (server/people.js).
  addColumnIfMissing(db, 'users', 'about', "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'users', 'look', "TEXT NOT NULL DEFAULT '{}'");
  // A gallery picture's bytes before its first edit — cropped, turned, made
  // brighter — so *Put the original back* has somewhere to go back to. Null
  // until it is edited, and again once it is put back (server/galleries.js).
  addColumnIfMissing(db, 'gallery_items', 'original_hash', 'TEXT REFERENCES media');
  // A gallery's share link (server/galleries.js): 128 random bits, base64url,
  // or null while it is shared with nobody outside the studio. Replaced whole
  // by *Make a new link*, so the old one is a 404 from that moment.
  addColumnIfMissing(db, 'galleries', 'share_token', 'TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_galleries_share ON galleries (share_token)');
  // A media known to carry no metadata (server/clean.js): only a clean
  // original is offered behind a share link. Everything stored before is
  // not known to be, and is cleaned at boot (galleries.js, cleanGalleries).
  addColumnIfMissing(db, 'media', 'clean', 'INTEGER NOT NULL DEFAULT 0');
  // Which piece of gear joy was spent on, for a `bought` row.
  addColumnIfMissing(db, 'ledger', 'gear_id', 'INTEGER REFERENCES gear');
  // Which decoration joy was given for: a `decoration` row, for making it,
  // and an `award` row, an admin's (server/decorations.js).
  addColumnIfMissing(db, 'ledger', 'decoration_id', 'INTEGER REFERENCES decorations');
  db.exec('CREATE INDEX IF NOT EXISTS idx_ledger_decoration ON ledger (decoration_id)');
  // A piece's version, from 1, and when it became this one — null until its
  // maker first changes it; and the version an owner keeps whatever its maker
  // does next, or null for always the newest (server/gear.js).
  addColumnIfMissing(db, 'gear', 'version', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'gear', 'changed_at', 'TEXT');
  addColumnIfMissing(db, 'gear_owned', 'pinned', 'INTEGER');
  // The minutes its owner has played together wearing it, which is its level
  // (levelOf, server/gear.js).
  addColumnIfMissing(db, 'gear_owned', 'xp', 'INTEGER NOT NULL DEFAULT 0');
  // On, any account in the studio may change this project; off, only its
  // authors. The column's default is the safe one, and every game a person
  // makes overrides it to open at the INSERT — a database written before this
  // already has the column, and SQLite cannot change a default afterwards, so
  // the value has to be stated where the row is made (see projects.js).
  addColumnIfMissing(db, 'projects', 'open_edit', 'INTEGER NOT NULL DEFAULT 0');
  // What kind of game this is — a template's key, 'visual-novel' or 'quiz' —
  // which decides the editors the centre pane offers and how helpers are
  // briefed (spec.md §3). Null is a free-form game, and stays the default.
  // Set at creation from the template and copied by a fork; a column rather
  // than a file in the tree, so no write_file can change which editors
  // somebody sees. ⚠️ Every game from before the column is marked '' — not yet
  // looked at — and projectPublic answers that once from the game's own tree
  // and writes the answer back, null included.
  addColumnIfMissing(db, 'projects', 'type', 'TEXT', (d) => {
    d.prepare("UPDATE projects SET type = '' WHERE kind = 'game'").run();
  });
  // The studio-wide budget, editable in the admin panel rather than a
  // constant in the source. Null means the built-in default still applies.
  addColumnIfMissing(db, 'studio_state', 'daily_token_budget', 'INTEGER');
  // The starter helper that used to join every new game's Building chat.
  // Written and read by nothing since the builder took that room; kept so a
  // rollback lands on its feet, like agents.reasoning was.
  addColumnIfMissing(db, 'studio_state', 'default_agent_id', 'INTEGER REFERENCES agents');
  // The builder (server/builder.js): the one `agents` row the studio owns —
  // never listed for editing, deleting or putting in a chat.
  addColumnIfMissing(db, 'agents', 'builtin', 'INTEGER NOT NULL DEFAULT 0');
  // A builder room — every room in a game but `Humans only`: `bots = 1` and
  // this, and the door refuses every other helper (chats.js, assertBotsAllowed).
  addColumnIfMissing(db, 'chats', 'builder', 'INTEGER NOT NULL DEFAULT 0');
  // Which conversation a message is in. A database from before chats existed
  // has one thread per project; the upgrade gives that thread a home rather
  // than leaving it stranded (see intoChats).
  addColumnIfMissing(db, 'messages', 'chat_id', 'INTEGER REFERENCES chats');
  // After the column, not with the other CREATEs: on a database written before
  // chats there is nothing to index until the line above has run.
  db.exec('CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages (chat_id, id)');
  // ⚠️ No rename here any more. The human-only chat was called "Just us"
  // until 2026-08-30, and a statement at this spot moved rows still carrying
  // that name — at every boot, since it could not tell the old default from a
  // name somebody chose: a room a person called "Just us" was renamed under
  // them each restart. Every database from before then has long been through.
  // The studio's announcements: the one chat project with this set (spec/ §3,
  // server/announcements.js), made once there is an admin to have made it.
  // Before intoChats, which has to know which project it is.
  addColumnIfMissing(db, 'projects', 'announce', 'INTEGER NOT NULL DEFAULT 0');
  intoChats(db);
  // After intoChats, never before: that one hands every project both chats,
  // and this takes the second one back off the projects that are only a room.
  intoOneRoom(db);
  // And after both: every game's Building becomes the builder's, or gets a
  // fresh one beside it when people's helpers were already in it.
  intoBuilderRooms(db);
  // ⚠️ The announcements' one room takes no helper. Until 2026-10-05 the first
  // boot after it was made opened it — intoChats gave it a Building, and
  // intoOneRoom folded that back in with helpers allowed — so this shuts it
  // again, and lets go of any helper an admin's @ called in meanwhile.
  db.prepare('UPDATE chats SET bots = 0 WHERE project_id IN (SELECT id FROM projects WHERE announce = 1)').run();
  db.prepare(
    `DELETE FROM chat_agents WHERE chat_id IN
       (SELECT c.id FROM chats c JOIN projects p ON p.id = c.project_id WHERE p.announce = 1)`,
  ).run();
  // ⚠️ The same for a gallery. Until 2026-12-29 intoChats read one as a
  // project still owed its `Building` and gave it one at its first restart —
  // a room no button reached, that took helpers all the same. intoOneRoom
  // has folded that room back by now; this is what holds the one that is
  // left shut, whatever else ever opens it.
  db.prepare("UPDATE chats SET bots = 0 WHERE bots = 1 AND project_id IN (SELECT id FROM projects WHERE kind = 'gallery')").run();
  db.prepare(
    `DELETE FROM chat_agents WHERE chat_id IN
       (SELECT c.id FROM chats c JOIN projects p ON p.id = c.project_id WHERE p.kind = 'gallery')`,
  ).run();
  // A plan the last process was mid-way through is nobody's now; the next
  // message in its chat picks up the rest.
  pauseRunningPlans(db);
  // Every project that predates authorship gets the person who made it, which
  // is the only honest answer available: nothing else in the row says who
  // worked on it.
  db.prepare(
    `INSERT OR IGNORE INTO project_authors (project_id, user_id, added_by, added_at)
     SELECT id, created_by, created_by, created_at FROM projects`,
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO studio_state (id, tokens_used_today, budget_reset_at)
     VALUES (1, 0, ?)`,
  ).run(nextUtcMidnight());
  // How many times a game's entry file has been served on the games origin —
  // a running counter, not a log, so it stays bounded without pruning. Used
  // only to order the catalog; never shown as a number (server/catalog.js).
  addColumnIfMissing(db, 'projects', 'play_count', 'INTEGER NOT NULL DEFAULT 0');
  // How many stamps the game holds on its arc (spec/ §6, public/arc.js): a
  // person's judgement, moved one at a time from the Overview's Next step
  // card. A column and never a file, so no write_file can move it. Every
  // game starts at the first stamp — an old game with everything in it
  // collects them in a minute, which is its own small pleasure.
  addColumnIfMissing(db, 'projects', 'stage', 'INTEGER NOT NULL DEFAULT 0');
  // When the game last changed — a write to its tree or to its row, never a
  // message (spec/ §3): what the sidebar sorts on. Stamped from a hook on the
  // broker (app.js), so every route that tells the tabs a game changed counts
  // it. A game from before the column is dated from its newest message, else
  // its making: a migration cannot ask git, and the next change corrects it.
  addColumnIfMissing(db, 'projects', 'updated_at', 'TEXT', (d) => {
    d.prepare(
      `UPDATE projects SET updated_at = COALESCE(
         (SELECT MAX(m.created_at) FROM messages m WHERE m.project_id = projects.id),
         created_at)`,
    ).run();
  });
  // A piece's row lives behind its plan card rather than in the thread (spec/
  // §3, §8): the column names the card. Rows from before it are filed under
  // theirs from the plan, which already knew them.
  addColumnIfMissing(db, 'messages', 'plan_message_id', 'INTEGER', filePieceRows);
  // The plan's words beyond its pieces (spec/ §3, §8): the summary and the
  // assumptions a person reads and changes on a draft; `begun` for the head
  // of a plan for the rest of something; `edited` so Build knows to size the
  // person's words again; `built_by`, whose day the build is charged to.
  addColumnIfMissing(db, 'plans', 'summary', 'TEXT');
  addColumnIfMissing(db, 'plans', 'assumptions', 'TEXT');
  addColumnIfMissing(db, 'plans', 'begun', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'plans', 'edited', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'plans', 'built_by', 'INTEGER');
  // A browser whose bell is off still hears the announcements, so its
  // subscription is kept and marked rather than dropped (spec/ §6).
  addColumnIfMissing(db, 'push_subscriptions', 'announcements_only', 'INTEGER NOT NULL DEFAULT 0');
  // And one whose bell is on mentions hears only a message that names its
  // person, and the announcements.
  addColumnIfMissing(db, 'push_subscriptions', 'mentions_only', 'INTEGER NOT NULL DEFAULT 0');
  return db;
}

// The name of the chat every project is born with, and the one no helper can
// be put into. Exported because creation writes it and the client shows it.
export const HOME_CHAT = 'Humans only';
// Where a project that predates chats has its conversation put: helpers were
// in it, so it is the chat that allows them.
const CARRIED_CHAT = 'Building';

// Every project has two chats: the human-only one it opens on, and one where
// helpers can be put. A database written before chats existed has one thread
// per project and its helpers attached to the project; this gives both a chat
// to live in without changing what anybody said or who was talking.
//
// ⚠️ Both, unconditionally. The first version of this made `Building` only for
// a project that had something to carry into it, which left a game nobody had
// talked in yet with nowhere a helper could ever be put — the two conditions
// below are about what moves, never about whether the chat exists.
function intoChats(db) {
  // ⚠️ Not a game in Game Design: it has its human-only room and no other
  // until Make it (server/design.js), and this runs on every boot. Nor the
  // announcements, whose one room takes no helper (server/announcements.js).
  const projects = db.prepare(
    `SELECT p.id, p.kind, p.created_at,
            (SELECT COUNT(*) FROM chats c WHERE c.project_id = p.id) AS chats,
            (SELECT COUNT(*) FROM chats c WHERE c.project_id = p.id AND c.bots = 1) AS bot_chats
       FROM projects p WHERE p.type IS NOT 'design' AND p.announce = 0`,
  ).all();
  const old = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_agents'").all();
  const hasOld = old.length > 0;

  for (const project of projects) {
    if (project.chats === 0) {
      db.prepare(
        'INSERT INTO chats (project_id, name, bots, created_at) VALUES (?, ?, 0, ?)',
      ).run(project.id, HOME_CHAT, project.created_at);
    }
    // ⚠️ A gallery has the one room and no helper in it, ever (spec/ §12):
    // the room behind the front door is a game's, and a chat project's until
    // intoOneRoom folds it back.
    if (project.kind === 'gallery') continue;
    // A chat that allows helpers already exists — under whatever name it has
    // since been given, which is why this counts the flag and not the name.
    if (project.bot_chats > 0) continue;

    const building = db.prepare(
      'INSERT INTO chats (project_id, name, bots, created_at) VALUES (?, ?, 1, ?)',
    ).run(project.id, CARRIED_CHAT, project.created_at);
    // Both no-ops for a project that has nothing from before chats: a thread
    // already in a chat is not stranded, and the old table may not exist.
    db.prepare('UPDATE messages SET chat_id = ? WHERE project_id = ? AND chat_id IS NULL')
      .run(building.lastInsertRowid, project.id);
    if (hasOld) {
      db.prepare(
        `INSERT INTO chat_agents
           (chat_id, agent_id, chatty, cooldown_until, response_pending, attached_by, attached_at)
         SELECT ?, agent_id, chatty, cooldown_until, 0, attached_by, attached_at
           FROM project_agents WHERE project_id = ?`,
      ).run(building.lastInsertRowid, project.id);
    }
  }

  // Dropped rather than left behind: two tables that disagree about who is in
  // a conversation is the kind of thing that reads as a bug for a year.
  if (hasOld) db.exec('DROP TABLE project_agents');
}

// A reply from before `working` existed is every turn's words joined into one
// body — up to 160 KB of it, replayed into every later fire in that chat. The
// loop splits at the last turn; here there is no turn boundary left, so a long
// reply keeps its last paragraph and moves the rest into `working`. A turn's
// closing note is a paragraph, so that is the nearest cut to the loop's own,
// and nothing is lost: the words move, they do not go. Short replies are left
// whole — a two-paragraph answer said in one breath is not a wall — and a long
// one with no paragraph break has nowhere to cut and stays as it is.
const LONG_REPLY_CHARS = 4096;
function splitLongReplies(db) {
  const rows = db.prepare(
    `SELECT id, body FROM messages
      WHERE agent_id IS NOT NULL AND kind IS NULL AND length(body) > ?`,
  ).all(LONG_REPLY_CHARS);
  const update = db.prepare('UPDATE messages SET body = ?, working = ? WHERE id = ?');
  for (const row of rows) {
    const text = row.body.trim();
    const cut = text.lastIndexOf('\n\n');
    if (cut <= 0) continue;
    update.run(text.slice(cut + 2).trim(), text.slice(0, cut).trim(), row.id);
  }
}

// Every piece row a plan already names is filed under that plan's card.
function filePieceRows(db) {
  const file = db.prepare('UPDATE messages SET plan_message_id = ? WHERE id = ?');
  for (const plan of db.prepare('SELECT message_id, pieces FROM plans').all()) {
    for (const piece of JSON.parse(plan.pieces)) {
      if (piece.message_id) file.run(plan.message_id, piece.message_id);
    }
  }
}

// A chat project is one room. It used to be born with two — the human-only
// front door every project got, and `Building` behind it — which was a game's
// shape put on a thing that is only a conversation: the studio opened it on an
// empty room and everything anybody had said was one click further in.
//
// The oldest chat is the survivor, because it is the one every remembered
// `?chat=` and every prefs entry already points at. Everything said in the
// others moves into it, in the order it was said — message ids are global and
// climb with time, so one chat's worth of rows reads back chronologically
// whatever chat it came from. ⚠️ Nothing is deleted but empty rooms: the
// messages, the marks and the helpers all move first.
//
// A gallery is one room too, and the same is done for it (Dann, 2026-12-29:
// *fold*): the `Building` a restart gave it until that day goes back into its
// people's room with whatever was said there. ⚠️ Its room stays as it was —
// its own name, and no helper in it, ever (spec/ §12) — so a helper that was
// in the other one is let go rather than moved.
function intoOneRoom(db) {
  const projects = db.prepare(
    `SELECT p.id, p.name, p.kind FROM projects p
      WHERE p.kind IN ('chat', 'gallery')
        AND (SELECT COUNT(*) FROM chats c WHERE c.project_id = p.id) > 1`,
  ).all();

  for (const project of projects) {
    const [keep, ...rest] = db
      .prepare('SELECT id FROM chats WHERE project_id = ? ORDER BY id')
      .all(project.id);
    const chat = project.kind === 'chat';
    // A chat's front door never allowed helpers, and the room that is the
    // whole project has to.
    if (chat) db.prepare('UPDATE chats SET bots = 1, name = ? WHERE id = ?').run(project.name, keep.id);
    for (const room of rest) {
      for (const table of ['messages', 'mentions', 'plans']) {
        db.prepare(`UPDATE ${table} SET chat_id = ? WHERE chat_id = ?`).run(keep.id, room.id);
      }
      // OR IGNORE for the one collision there is: a helper in both rooms.
      // The surviving row is the one already in the room being kept, which is
      // the honest answer — it is where they were listening.
      if (chat) {
        db.prepare('UPDATE OR IGNORE chat_agents SET chat_id = ? WHERE chat_id = ?')
          .run(keep.id, room.id);
      }
      db.prepare('DELETE FROM chat_agents WHERE chat_id = ?').run(room.id);
      // Where somebody had read to in a room that is gone. What moved reads
      // as new once, in the room it moved to, which is no lie.
      db.prepare('DELETE FROM chat_reads WHERE chat_id = ?').run(room.id);
      db.prepare('DELETE FROM chats WHERE id = ?').run(room.id);
    }
  }
}

// node:sqlite has no transaction() helper and rejects a nested BEGIN, so the
// depth guard turns what would be an opaque SQLite error into a clear one.
const inTx = new WeakSet();

export function tx(db, fn) {
  if (inTx.has(db)) {
    throw new Error('tx() cannot be nested; pass the open transaction down instead');
  }
  inTx.add(db);
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // A failed rollback means the transaction was already gone; the
      // original error is the one worth propagating.
    }
    throw err;
  } finally {
    inTx.delete(db);
  }
}

// Every account without an alias gets its starting one, `Alias <id>` — the
// words alias.js keeps for that account alone. Called wherever a `users` row
// is made, and on every boot.
export function fillDefaultAliases(db) {
  db.prepare("UPDATE users SET alias = 'Alias ' || id WHERE alias IS NULL").run();
}

export function addColumnIfMissing(db, table, column, spec, onAdded) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (cols.some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${spec}`);
  onAdded?.(db);
}

// Hair (2026-10-13) is a fourth slot, and a `gear` table from before it has
// a CHECK naming three, which SQLite cannot change in place. So it is rebuilt,
// once, the way sqlite.org/lang_altertable.html says: a new table, every row
// copied, the old one dropped, the new one renamed. ⚠️ Ids are kept exactly,
// and so is the counter that hands them out — a piece's picture is cached
// forever by its id, so an id handed out twice would show somebody the old
// picture. Foreign keys are off around it, because gear_owned, the ledger and
// users.wear_* point at gear and the drop would refuse. Runs ahead of
// MIGRATIONS, whose CREATE INDEX puts the index back.
function gearTakesHair(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'gear'").get();
  if (!table || table.sql.includes("'hair'")) return;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    tx(db, () => {
      const count = () => db.prepare('SELECT COUNT(*) AS n FROM gear').get().n;
      const before = count();
      const seq = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'gear'").get()?.seq ?? 0;
      db.exec(GEAR_TABLE.replace('IF NOT EXISTS gear', 'gear_next'));
      db.exec(`INSERT INTO gear_next (id, slot, name, bytes, made_by, created_at)
               SELECT id, slot, name, bytes, made_by, created_at FROM gear`);
      db.exec('DROP TABLE gear');
      db.exec('ALTER TABLE gear_next RENAME TO gear');
      db.prepare("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = 'gear'").run(seq);
      if (count() !== before) throw new Error('rebuilding gear for hair lost a piece');
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// The other direction, for a column whose replacement has settled. Only safe
// for one nothing reads: SQLite rewrites the table, so an index or a
// constraint naming the column would go with it.
export function dropColumnIfPresent(db, table, column) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
}
