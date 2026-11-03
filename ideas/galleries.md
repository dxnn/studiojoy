# Galleries

Decided 2026-10-27. A person's pictures, movies and music, made with others
the way a game is, shared behind a link nobody can guess — and the studio
collection folded into one, so the "global" shelf becomes something you can
see into and organise.

## The pieces

- **gallery** — a project with `kind = 'gallery'`: no git tree (every file
  route answers 409, as for a chat), its own humans-only chat, and the same
  authors, `open_edit`, originator and archiving as a game. No helpers, ever.
  Studio access only. A fourth sidebar tab: Games · Chats · Galleries · Crew.
- **media store** — every gallery's bytes, once each, on disk under
  `MEDIA_DIR`, named by sha256; a `media` row per file (hash, mime, size,
  created — no dimensions: the browser measures what it shows). Built
  2026-10-27 (spec/ §4). Never in git. A file is never changed,
  so backing it up is copying any name not yet copied. Nothing deletes one
  automatically: a script lists the unreferenced and the operator prunes,
  as with `~/backups`.
- **media** — one file in the store.
- **gallery item** — `gallery_items`: a gallery's use of one media — name,
  caption, position, who added it. Taking one out is a real delete (no
  Versions), confirmed first; the media stays.
- **gallery design** — columns on the gallery: the four colours a game has
  (`primary`, `accent`, `highlight`, `deep`, same picker), a title, a short
  plain-text blurb, a hero picked from its own items. Layouts later.
- **share link** — a 128-bit base64url token on the gallery, as `auth.js`
  makes a session's. *Share* makes one; *Make a new link* replaces it and the
  old one is a 404. Served on the games origin: `/_g/<token>` the page,
  `/_g/<token>/<hash>` a file — reachable only through a live token, so
  knowing a hash reaches nothing. `noindex`, `nosniff`,
  `Referrer-Policy: no-referrer`. Only aliases, never names (spec/ §7).
- **linked gallery** — `project_galleries(project_id, gallery_id)`: a gallery
  offered as a source under *Add from…* in a game's Pics and Hear. Linking
  copies nothing. The helper is not told about it (not yet).
- **stored asset** — a game file over `MAX_FILE_BYTES` (env, default 10 MB):
  its bytes in the media store, its path in the game's `assets/stored.json`
  (path → hash). The games origin, preview included, serves a path missing
  from disk out of that game's own manifest. Replacing one is a one-line
  commit, so Versions, Cancel and restore still go through git. A fork
  copies the manifest, not the bytes. ⚠️ The manifest is studio-written only,
  held like `studio/` in `paths.js`, or a helper could name any hash and
  reach a private gallery's file.

## Rules

- A game holds its own copy of everything up to `MAX_FILE_BYTES`; above it,
  a stored asset. So a game's repo is complete up to that size and its
  manifest names what is not. Picking a gallery item into a game copies it
  (or, if big, adds a manifest line).
- `Duplicate…` on a game asset offers a gallery; hashing it first means a
  file already stored costs nothing.
- Accepted kinds, checked from the bytes, not the name: PNG, JPEG, GIF, WebP;
  MP4, WebM; MP3, M4A, OGG, WAV. Never SVG (it carries script). No
  transcoding unless ffmpeg is there: since 2026-11-03 it is optional, and
  with it a file is shown as its compressed copy (spec/ §4) — an iPhone's
  HEVC `.mov` as H.264, which Chrome plays.
- No cap on a file — 10 MB is git's, and the store is not git (2026-11-03).
  1 GB of media per person, counted on the uploader, stored assets included,
  and found out mid-stream. Uploads stream to disk, never buffered.
- `serveFile` answers Range with 206, or iOS Safari plays no `<video>`.
- The standard set and big set show on the shelf as two read-only galleries,
  never in the Galleries tab. The shelf becomes: pick a gallery, then a
  picture, with one search across all.
- ⚠️ `collection_art` moves into one open gallery, *The studio's collection*,
  `by_name` kept on each item. Its bytes leave SQLite, so the media store's
  backup must exist and have run before that migration ships.
- Existing big binaries in games stay where they are: their history holds
  them anyway.

## Order

1. Range in `serveFile`, and `.mp4`/`.m4v`/`.mov` in its types.
2. The media store and its backup (`npm run backup` copies new media).
3. The gallery kind: tab, uploads, items, design, authors, chat. Built
   2026-10-27 (spec/ §3, §6). A gallery starts closed and wears no lock.
4. The share page on the games origin. Built 2026-10-29 (spec/ §7): the
   gallery's Share pill. It names nobody, not even by alias.
5. `collection_art` into *The studio's collection*; the shelf reads galleries.
6. Linked galleries, `Duplicate…` to a gallery, stored assets and
   `MAX_FILE_BYTES` as config (the client learns it from the server).
