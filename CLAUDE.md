# Unbridled Joy

The studio's name, and the wordmark: UNBRIDLED, the little controller lying
between them, JOY. The directory and the npm package are still `gamestudio`
— they are paths, not names.

A private studio where a few trusted people and DeepSeek-backed agents build
browser games together. A **project** is a chat thread and, if it is a game, a versioned
working tree of files under `games/<slug>/`; a **gallery** holds media
instead, and a plain chat holds nothing. Agents
read the tree and edit it with tools; every edit is a git commit. Games are
publicly playable on a second origin; the studio needs a login.

## Source of truth

`spec/` is the design-of-record, one file per section: data model, routes,
files on disk, the studio library and templates, agent orchestration, SSE
events, limits, auth, accepted tradeoffs, invariants. Read it before any
non-trivial change.

- **§14** is DeepSeek's API behaviour as *measured*, not assumed. Don't
  re-guess it. ⚠️ But do check its dates: DeepSeek retired V4-Flash on
  2026-09-10 and the studio ran on its replacement for two days without
  noticing, because the old name still answers. Everything in §14 dated before
  then describes a model that no longer exists, and one of those findings —
  *images are not supported* — had already reversed. Two more were re-taken on
  2026-09-13: the **cliff**, which survives in a worse and different shape, and
  the **6 K prefix rule**, which is gone. On 2026-09-15 the **sizing** table,
  the **piece-shape** arms and the cliff's **rate** followed — `low` on a
  whole-game ask runs away 15 times in 16 — so every table on that page now
  has a V4.1 row under it.
- **§17** is the client: what a render destroys, the URL as the view, and the
  traps behind each.

`GLOSSARY.md` is the naming authority. `TODO.md` is the build order. `ideas/`
holds plans and sketches. Completed work is git history, not this file.

`probes/` holds the one-off scripts §14 is made of, tracked since 2026-09-13 —
they lived in gitignored `tmp/` before that, so the spec cited files nobody
else had. They are not in `npm test` and they cost money to run.
`probes/probe-prompt-eval.mjs` is how a change to the builder's prompt is
judged: the real orchestrator on ten fixed asks, a rule score, and pairs for
a blind judge, read against two runs of the old prompt (§14, about $0.50 a
run of thirty). ⚠️ It makes its games through Make it, as the studio does,
and has not been run since it began to; §14's runs made theirs with
`template` at creation, which can list the same files in another order in
the prompt (the block goes by when each was written) — so read a change
against old-prompt runs made the same way. ⚠️ Never a
key in there: `tmp/deepseek.key` or `$DEEPSEEK_API_KEY`, and `probes/*.key` is
ignored as a second lock.

## Commands

- `npm test` — the full suite. `node:test` against `:memory:` SQLite, a temp
  `GAMES_DIR`, and a scripted fake LLM. No network, no API key.
- `npm start` — needs `DEEPSEEK_API_KEY`; fails fast without it.
- `npm run smoke` — one live DeepSeek round trip; needs the key, not in `npm test`.
- `npm run ui` — the browser checks: real geometry, computed colour, a real
  pointer, at 390px and 1280px. Needs `npx playwright install chromium` once.
  Not in `npm test`. ⚠️ **A coding agent cannot run this** — Chrome's Mach
  port bootstrap is denied in the agent sandbox, with Playwright and with a
  hand-rolled driver alike. An agent writes these; a person runs them. What
  an agent *can* do is drive a throwaway studio through the Playwright MCP
  server, which is the operator's own process — see the last dev gotcha.
- The scripts below find the database through `DB_PATH`, then the studio's
  env file (`$STUDIO_ENV` or `~/apps/studio.env`), then `gamestudio.db` beside
  the code (`bin/env.js`), and print `using <file>` when the file answered.
  ⚠️ So on a machine that has that file, a script run without `DB_PATH` acts
  on the real studio. This laptop has none (checked 2026-10-01) — ⚠️ but it
  has the retired `gamestudio.db`, which still lists 12 games, and `./games`
  holds the production mirrors, so a script run here acts on those mirrors
  without saying so: `npm run sweep` did, 2026-10-04.
- `npm run adduser -- <email> "<Name>"` — makes an account without a studio
  running; the admin panel does the same from a browser.
- `npm run deluser -- <email>` — ⚠️ the *only* way somebody leaves the studio:
  no route, no button. A soft delete: `users.deleted = 1` and their sessions,
  never a DELETE. `npm run restoreuser -- <email>` is the undo; with no email
  it lists who is out. ⚠️ Add `--scores` and their board rows, bests and
  achievements really are deleted, which no restore gives back.
- `npm run unarchive -- <slug>` — brings an archived game back from a
  terminal. The studio does it too now: Archive and Unarchive are both in the
  game's `···`, both the originator's alone, and archiving is never a
  published game's nor a chat's — a chat with the bit from before is read as
  not archived (spec/ §11). The script is for the game the studio cannot
  reach — one whose originator has been removed. With no slug it lists what is
  archived.
- `npm run backup -- [dest] [mediaDest]` — one consistent copy of the
  database (`VACUUM INTO`), safe while the studio runs, then every file of
  the **media store** (`MEDIA_DIR`) that `mediaDest` lacks. The game trees
  recover themselves from git; the chats and accounts only live in the
  database, uploads only in the store. Every deploy makes one first
  (`deploy/post-receive`), stops if it cannot, and reports the size of
  `~/backups` — ⚠️ and never deletes one: the operator prunes, but never
  `~/backups/media`, which is the store's one backup, only ever added to.
- `npm run pushkeys -- mailto:you@example.com` — the VAPID pair for **web
  push**, printed as the three lines `studio.env` wants. ⚠️ Run it **once**
  for a studio: the public half is what every browser subscribed with, so a
  new pair silently stops every one of them hearing anything — the push
  service keeps taking the message and nothing anywhere says so.
- `npm run pullart` — write the **big set** (`public/big-set/`): CC0 pictures
  from Kenney, PhyloPic and svgsilh, committed to this repo so a kid types a
  word and gets a picture offline. `--dry` fetches everything and writes
  nothing; `--list` fetches nothing at all; naming a source pulls only that
  one. ⚠️ Run it from a **laptop**: svgsilh sits behind Cloudflare, which
  refuses a datacenter address on every path. Not in `npm test`, which has no
  network. ⚠️ Art belongs to whatever fetched it and only a successful fetch
  replaces it — Kenney per *pack* — so a source or a pack that fails leaves
  its pictures exactly where they are and the rest of the pull still lands.
- `npm run sweep` — bring every game's studio library up to date: missing
  libraries added, held ones raised, the game's own files never touched.
  One studio-authored commit per game, archived games included (they stay
  playable). Run it on the machine holding the games, ideally while the
  studio is quiet — every `bin/` script now says which database and games
  folder it is about to touch, first.

Ports default to 8100 (studio) and 8101 (games). 

Running locally in this sandbox, both gotchas below apply at once:

```sh
export GS=$TMPDIR/gamestudio-dev
echo hunter2 | DB_PATH=$GS/db node bin/adduser.js you@example.com "You"
NODE_OPTIONS=--use-env-proxy DEEPSEEK_API_KEY=$(cat tmp/deepseek.key) \
  DB_PATH=$GS/db GAMES_DIR=$GS/games npm start
```

No build step, no linter, and **no runtime dependency**: `npm ci --omit=dev`
is all the studio needs to run. One devDependency, Playwright, and only
`npm run ui` touches it. Node ≥ 24, ESM.

`README.md` is the walkthrough for somebody running their own studio, and
`deploy/` the runbook behind it: pm2 definition, env template, push-to-deploy
hook. One process serves both hostnames, so it is one repo and one pm2 app —
the thing every generic guide gets wrong here.

⚠️ The repository is public on GitHub under MIT (decided 2026-10-01). No
production hostname, address or key goes in it: the operator's studio is
theirs alone, and the repo is for people running their own.

## Invariants worth keeping

spec/ §12 is the tested list. These are the ones a change is most likely to
walk into, each paid for once already.

- `server/files/paths.js` is the security boundary. Everything touching a file
  goes through it. It returns a reason for tools, throws a 400 for routes. It
  also owns `isLibraryPath`: `studio/` is readable by agents and never writable
  by them.
- Every git command except `init` is pinned with `--git-dir`/`--work-tree` and
  carries `-c core.quotePath=false`. Unpinned, git walks upward and finds
  whatever repo encloses `GAMES_DIR` — in development that's this checkout.
  Unquoted, a path with an accent comes back escaped and matches nothing.
- The games listener never reads the `session` cookie and serves nothing but
  static files — ⚠️ a game's `index.html` with where its save is kept put
  first in its head, `no-store`, and its config files with `let` for
  `const` — the catalog and its *Playing now* list (`/_playing`), the wrapper, a live listing of
  each game's `assets/`, the scoreboard, achievement and save routes, a player's own
  trophies (`/_trophies`, a read), gear's pictures
  (`/_gear/:id`, for the makers' avatars on the catalog), and ⚠️ a gallery
  shared behind its link (`/_g/<token>`, the token looked up on every
  request, so a replaced link is a 404 for every file at once). It exists to
  be a separate origin (spec/ §7). ⚠️ One thing on it is not a route: a
  **room**'s WebSocket, taken on the listener's `upgrade`
  (`server/rooms.js`, `server/ws.js`). Three doors, each tested — the
  `player` cookie or the room's own **invite**, the page's own `Origin` (a
  WebSocket is held to no same-origin rule, and the cookie rides it), and a
  game that holds `studio/multiplayer.js`. ⚠️ The invite lets in a
  **guest**, who is less than an account in everything but talking (spec/
  §7): no room of their own making, nothing earned, out a minute after
  the last account — anything new a seat can do has to say what a guest's
  does. ⚠️ A guest has voice (the operator's choice, 2026-12-31), so
  whoever hands on a link lets its holder and the room's talkers learn each
  other's addresses. ⚠️ Who is **away** — a host's place for the asking at
  two minutes, a seat let go at ten — goes by what the library says its
  player did (`here`), never by what a game sends, which goes on with
  nobody at the screen; and whose the room is travels as a leave of nobody,
  the one message every version of the library reads the host from. ⚠️ An upgrade's socket arrives with nobody
  listening for its errors and half open, and its handlers are event
  handlers: anything new there listens first, destroys what it ends, and
  catches what it throws, or one reset connection ends the studio. ⚠️ A
  seat is limited in bytes as well as messages: everything it sends goes to
  every other seat, and a reader a megabyte behind is dropped, so anything
  new a room relays has to come out of that budget. ⚠️ The library keeps
  its own budget *under* the room's (24 KB a second against 32, in both
  files) and holds state back to fit: lower the room's past the library's
  and state is dropped, which is never said twice.
- ⚠️ The catalog says who is playing, and when a game is next played, only
  to a signed-in player. It is a public page and the people here are kids:
  nothing on it, nor `/_playing` behind it, may say when they are online to
  somebody signed out. ⚠️ A guest sees the aliases in the one room whose
  link they were handed, while it lasts, and nothing more; a room's invite
  goes to the accounts in it and to the studio, never to the catalog.
- ⚠️ Two headers on the catalog are load-bearing — `frame-ancestors 'none'`
  and `COOP: same-origin` — because a password form now shares an origin with
  LLM-written game code.
- ⚠️ The studio answers a write — anything but a GET or a HEAD — only from
  its own page, on the browser's word: `Sec-Fetch-Site` must be
  `same-origin` or `none` (`forgedWrite`, `server/http/origin.js`, spec/ §7).
  A game's code runs with its player's studio cookie attached, and eleven
  POSTs read no body. Asked before any route, so a new route is covered.
  ⚠️ So nothing may ever write to the studio from another origin — the
  preview talks to it by `postMessage`. A browser that sends no such header
  (Safari before 16.4) is held to the older rule: the games origin and an
  origin of `null` refused, another hostname of the same site not.
- ⚠️ An editor of a whole game holds its file through `holdFile`
  (`public/editor-file.js`), never a copy of it: parked work outlives a
  failed read, an edit made during a save stays unsaved, saves go one at a
  time, and none goes while the conflict dialog is asking (spec/ §6, §12).
- ⚠️ A studio surface that shows what a project wears asks `worn`/`wears`
  and the two slot lists (`server/dressing.js`, `public/dressing.js`), which
  a test holds equal — never a file name, or a new slot reaches a game and
  not a chat. `hero.png` and the rest are still said where a *game's files*
  are the subject: the arc's checks, the catalog, the preamble.
- ⚠️ The games origin never says an account's name, only its **alias**
  (`server/alias.js`, spec/ §7): a player there is an id and an alias and
  nothing more, and no route there changes either, since any game's code
  could drive it with its player's cookie. The wire key is still `name`.
- ⚠️ Only a game has a tree. Ask `hasTree` (server `routes/helpers.js`,
  client `main.js`), never `kind !== 'chat'`: there are three kinds now, and
  that test read a gallery as a game in some 50 places (spec/ §12).
- Write-and-commit is serialised per project through `files/mutex.js`.
- ⚠️ A save is written at once and committed later, as the project's **pending
  commit** (`files/pending.js`, spec/ §5). Anything that commits directly, or
  reads the tree into history — a helper's write, a move, a restore, a fork —
  lands it first, inside the mutex, or a commit carries somebody else's
  uncommitted work under the wrong name. The preview follows `files.changed`
  (the write); Versions follows `version.new` (the commit).
- ⚠️ **Cancel** (`toolset.putBack`, spec/ §8) undoes a fire by writing HEAD
  back over what it touched, and commits nothing. That is right only while a
  fire commits at its end and never before, and every write tool settles the
  pending commit first. A tool that commits mid-fire breaks Cancel silently.
- A score, a personal best, an achievement and a player's save are rows in SQLite, never files:
  a run commits nothing, restarts no preview, and never enters an agent's
  context or thrashes its prompt cache. ⚠️ So are **chips** and **joy**
  (`ledger`, `server/joy.js`): joy is made by holding an achievement
  of a published game — paid up to what it gives, never twice, editors
  included — and, since 2026-12-21, by a **decoration** (10 each, five a
  person a season, plus an admin's award, `server/decorations.js`); chips
  by the weekly grant and, since 2026-12-28, by a step of a **quest**
  (`server/quests.js`) — counted from rows and the editors' files when its
  owner asks, paid once — and no `write_file` can make either. ⚠️ An
  achievement gives 50 joy at most: past that its chips raise a **trophy**
  and pay nobody. ⚠️ Nor take away an achievement with joy on it: every write door
  asks `joyRefusal` (server/achievements.js), so a new door that writes
  `config/achievements.js` must ask it too.
- ⚠️ The preview is the **preview player** (`server/preview-player.js`,
  spec/ §6): always debugging, never on a board. It owns the game's clock,
  its timers (`setTimeout`, `setInterval`, `Date.now()`, `new Date()`, an
  event's `timeStamp`) and its random numbers, and answers `/_scores`,
  `/_achievements` and `/_me` inside the page — `fetch` and `sendBeacon`
  only. Its savepoint is `State.save()`, the random stream and the robot's;
  Back never moves the clock backwards, because every template's loop takes
  `dt` from it and only caps it from above. ⚠️ Time goes in whole 1/60 s
  frames at **every** speed (since 2026-10-05): slow motion is the same
  frames further apart, so a game counting per frame counts the same as at
  1×, and a robot's run replays. The builder is told to count by time, not
  by frame, which is the half that fixes a 120 Hz screen. ⚠️ It lives under
  the **Test** tab — the mode `play` — and
  off it — or behind the sidebar on a phone — it stays loaded and *paused*
  (`placePreview` tells it, when `playOnScreen` flips), never
  unloaded while a game is open: the builder's shot is taken from it when a
  message is sent from Chat — so a page that loads paused is handed one
  frame with no time in it, or that shot is a canvas nothing drew on. The
  fixed frame is cut to the scroller of Test's game side (`clip-path`), or
  scrolling it slides the frame over the tabs. Beside the game from 700px
  across, under it narrower, each side scrolling on its own, are
  the **tweaks**: config
  values tried in the running game, kept per browser, written only by Save
  (`public/tweaks.js`), each number with a slider — ⚠️ only the ones a
  person chose, a set the studio keeps for them (`tweaks_chosen`), and
  nothing stays changed out of sight: dropping one that is being tried puts
  it back first, and one being tried is shown whether chosen or not. ⚠️ A tweak reaches a
  plain number only because the games origin serves a config file's `const`
  as `let` (`withLet`, since 2026-11-30): before that, every value the
  builder writes — `const NAME = value;` — was a field that changed nothing.
- A reasoning trace is never persisted and never replayed into a later fire.
  The one time one enters a request is the thinking cap's hand-on — the same
  fire, once, as text — and the receipt keeps a placeholder for it (spec/ §8).
- A reply's `body` is the **last** turn's words; what earlier turns said is
  its **working**, in its own column, never shown as the reply and never
  replayed. Joining the turns back into one body is how a 167 KB wall got
  replayed into every fire in a chat (spec/ §8).
- `Humans only` is enforced where a helper would be *put in*
  (`takesHelpers`, read by `assertBotsAllowed` and by a mention's call-in),
  not where one would answer: a chat that promises nobody is listening keeps
  that promise at the door. ⚠️ Every other chat in a game is a **builder
  room**, refused at the same door: the builder's one seat, no `+`, and the
  builder itself goes nowhere else and cannot be taken out. A person's helper
  lives in a chat project, blind — no tree, no tools, no preamble — so there
  is no file-tools switch anywhere (spec/ §3, §8; since 2026-09-15).
- ⚠️ The **sizing** ask rides the last user message *after* everything else on
  it. Ahead of an attachment it was swamped, and anywhere but the last message
  it would break the cache prefix the fire shares with it (spec/ §8, §14). The
  *shortness* of that last message is no longer part of the invariant: V4.1
  dropped the ~6,000-token penalty a long one used to cost (§14, 2026-09-13).
- ⚠️ The preamble in `server/agents/context.js` names every capability and
  `orchestrator.test.js` asserts each name — a capability an agent is not told
  about may as well not exist. Where it names a place in the studio it uses
  the button's word, which since 2026-12-28 is a plain one again — Edit,
  Test, Controls, *the Achievements page of Edit* — and the test refuses
  `Share` and `under Play`, which are no longer places in a game. ⚠️ A
  button renamed is a preamble line to change with it, and a change there
  wants `probes/probe-prompt-eval.mjs` (two phrases moved on 2026-12-28
  without it).
- ⚠️ A game's room cards under Chat each have a box, and it is a plain field
  that hands its words to the one send — never a second composer, which is
  one node, built once, holding the draft and the `@` menu (spec/ §6, §17).
- ⚠️ The quiz, story and achievements editors are shape-locked: a stray extra
  key on an answer, a scene or a rule costs somebody their editor. The
  preamble says so, and the shape modules are shared rather than restated.
- ⚠️ A game's type is `projects.type`, a column rather than a file, so no
  `write_file` can change which editors somebody sees. The one editor a
  library brings — the level editor, with the grid library — is asked of
  `studio/grid.js`, which a helper cannot write either: an editor keyed on
  any file a helper *can* write breaks this. `'design'` is a game
  still in **Game Design**: the one type that changes, once, by Make it — and
  it has no `Building` until then, which the boot migration (`intoChats`)
  must keep passing by.
- ⚠️ The studio library's **compatibility law** (spec/ §4): a library version
  N+1 must run every game that ran N. `npm run sweep` raises every game at
  once and cannot know better; break it and the fix is by hand, game by game.
- A library is *named* to an agent rather than sent — each one's top comment
  block rides the preamble as its API note, read from the game's own copy.
  ⚠️ The largest, multiplayer.js's, is 4,088 bytes against a 4,096 cap
  (2026-12-31) — eight to spare, so a word added there is a word taken out
  of it: say a call once, and raise the cap only when the alternative is
  deleting a call somebody can still make. Each note is led
  by its library's lines of the **shape of a game**, which is what says a
  game is expected to *make* those calls rather than merely being able to;
  they are its `shape` in `studio-lib/index.json`, gated on the manifest, and
  both halves are tested. The note is the calls and the shape is the
  expectation — neither repeats the other.
- The ambient file block lives in the **system prompt**, after the brief and
  the agent description, never on the last user message; the order inside it
  and the history trim boundary hold still between fires. All of it is for the
  prompt cache, and all of it was measured (spec/ §8, §14).
- The client's rules are spec/ §17. The three most often walked into: a new
  `.scroll` container needs a `data-scroll` name; nothing calls `fetch`
  directly, `send()` does; and an `onclick` that opens something must return
  its promise all the way up, or Back stops working. ⚠️ And nothing a render
  builds asks for a render unless something changed: a picture that rendered
  whenever it loaded went round 1,100 times a second and no button in the
  studio worked. `render()` holds a runaway now, which is a net and not a
  licence.
- ⚠️ The pixel editor has **two** sizes: `MAX_DRAWN` (256) is the biggest it
  will make, per picture and per *frame* of a strip; `MAX_SIDE` (1024) is the
  biggest it will open, because uploads arrive bigger. Mixing them up makes a
  picture the editor will not open again (spec/ §6).
- ⚠️ No field's text is under 16px on a touchscreen — one `!important` rule in
  `base.css` under `@media (pointer: coarse)`, because under it iOS Safari
  zooms the page in on focus and leaves it there. A surface may still size its
  own fields for the desktop; the code editor's `<pre>` twin is the one thing
  that has to be raised alongside (spec/ §17).
- The stylesheet is one file per surface under `public/css/`, linked in order
  from `index.html`. Two of those positions are load-bearing: `base.css` first,
  because it sets the custom properties the rest read, and `narrow.css` last,
  because its media queries override rules of their own specificity. A new
  piece has to be linked or it is served and never loaded — `test/style.test.js`
  checks that the two lists match.
- ⚠️ `rename-file` is the dialog for a *file's* name and `rename` is the
  *game's*. The two are one click apart in the interface.

## Dev-environment gotchas

- **`GAMES_DIR` must live outside this checkout when running locally.** The
  sandbox refuses to *create* a `.git` directory beneath the project root, so
  `git init` inside `./games/` fails with EPERM. Use
  `GAMES_DIR=$TMPDIR/gamestudio-games`. Deployed, `./games` is fine.
  Committing into a game repo that *already* exists under `games/<slug>/` does
  work, which is how a helper's result gets carried back from a temp
  `GAMES_DIR` into this checkout.
- Outbound network goes through a CONNECT proxy and DNS does not resolve.
  `curl` reads `$https_proxy` on its own; Node's `fetch` needs
  `node --use-env-proxy`. `npm run smoke` carries the flag; `npm test` never
  needs it; **`npm start` needs `NODE_OPTIONS=--use-env-proxy`** or every
  agent reply fails with ENOTFOUND, because the server is the one calling
  DeepSeek. Deployed, none of this applies.
- `node:sqlite` has no `db.transaction()` and rejects a nested `BEGIN`; use
  `tx()` from `server/db.js`, which guards against nesting.
- **Start a server as a tracked background task. Never with `&`.** The sandbox
  denies `kill` and every Bash call is a fresh shell, so a server started with
  `&` cannot be stopped by anything in the session — it squats on its port
  until a human kills it. Instead run it as one Bash call with
  `run_in_background: true` and **no** `&`; the harness owns the process, and
  `TaskStop` with the task id it hands back really does release the port.
  Stop it in the same turn that started it, and quote the **task id**, not the
  PID, in anything you report: `kill <pid>` is denied. (`pkill -f` matches the
  *relative* command line, `server/index.js`, so a pattern with the full path
  in it silently matches nothing.)
- **Pick the port after looking, not before.** Collisions are normal here and
  the "already in use" message is telling the truth; `lsof -nP -iTCP
  -sTCP:LISTEN | grep node` lists what is up. ⚠️ **Two of those are the
  operator's and must never be killed or reused:** 8090 is `new-y`, and
  **8100/8101 is the operator's own running studio** — the defaults, which is
  exactly why they look like an abandoned test. `ps` is restricted to this
  session's own processes, so a PID from `lsof` cannot be identified by
  reading its command line: never tell the operator to kill something on the
  strength of its port number. Only ever offer up a task id this session
  started.
- A migrated game is verified in a browser at
  `localhost:8080/fam/gamestudio/games/<slug>/index.html`, which needs no
  studio running.
- **Seeing a studio change in a real browser** (the one check `npm run ui`
  cannot give an agent): the Playwright MCP tools drive a Chromium outside
  the sandbox. `mkdir -p $TMPDIR/gs-x/games`, `adduser` against
  `DB_PATH=$TMPDIR/gs-x/db`, start the studio as a tracked background task on
  a spare port pair with that `DB_PATH` and `GAMES_DIR`, sign in with the
  browser tools and drive it. ⚠️ Refs from a snapshot go stale on every
  background render, so once a page is live click by selector (`text=…`,
  `role=button[name="…"]`, `… >> nth=0`), not by ref. `browser_run_code_unsafe`
  gives `page.mouse` for a real drag on a canvas, and an in-page `fetch` PUT
  to `/api/projects/<slug>/files/x.txt` is a deterministic way to cause a
  background `files.changed` render. A file for `browser_file_upload` has to
  sit under `/tmp/claude/playwright/` or this checkout, and not be called
  `hero.png`, `icon.png` or `chat.png` — a reserved name lands as dressing and
  skips the over-1024 check. Stop the task and close the browser in the same
  turn. Checked 2026-09-07, when it caught a scroll jump no test could.

## Audience and direction

The studio is used by kids. That shapes the interface, not the engineering:
every technical affordance is present (file tree, versions, diffs, reasoning
traces, thinking levels), but user-facing strings are plain language and
destructive actions confirm first. The UI says **helper** where the code says
**agent**, **editor** where the code says `author`, and **Pictures/Sounds/
Files/Test** where the code says `pics`/`hear`/`code`/`play` (Chat,
Controls, Versions, Scores and Achievements are the same word on both
sides; the senses — Speak, See, Hear, Touch, Recall — ended 2026-12-28) —
see GLOSSARY.md, and don't let either
side's words leak across. ⚠️ The ids never move: they are in every `?mode=`
link ever sent and in every browser's memory of where it was. Anything a person reads takes the interface's word;
every id, comment, route and spec paragraph takes the code's.

Three conventions to keep. **A link looks at something, a button changes
something** (`Show changes`, `All files`, `Versions` and every path in a diff
are `button.link`; `Add a file` is a bordered button, and anything that
changes one *thing* — a scene, a line, a file, a version, a helper — is an
item in that thing's `···`, in one order, absent when it may not be pressed).
Anything a control reveals opens **in the row it belongs to**, not at the
foot of the list — one open at a time, and the same control closes it again
with its label
flipped rather than a second control appearing. And **what lights up is what
can be clicked**: a row that highlights under the pointer opens on a click
anywhere in it, or it does not highlight at all.

Nothing in the bar over a conversation is ever greyed out — a button you
cannot press is a question, and the answer (somebody else's game, an archived
one, a room that takes no helpers) is not one a bar can give. Controls that
cannot be pressed are left out instead.

The studio is dark, always: `public/css/base.css` sets `color-scheme: dark` and
there is no light theme to fall back to — the games are dark and the previews
are dark, and a light shell around them read as two applications. Four colour
roles carry it. **Cyan is the studio's own voice** (New game, the open tab, the
active row) and stays cyan whatever game is open; **pink is a helper**; **gold
is a number worth looking at** — a score, a version — and nothing else;
**crimson is danger** and nothing else. A game's own four (`primary`, `accent`,
`highlight`, `deep` in its `config/look.js`) colour that game's surfaces only:
the chat pane, the composer, the tabs' row, Test. ⚠️ Gold is the one
to police — the moment it appears on something that is not a number, the
direction stops working.

⚠️ Two colours gained a job on 2026-12-28, with the four tabs: **violet is
Edit and green is Test**, beside cyan for the Overview and pink for Chat
(`tint-<tab>`). Gold and crimson may never become a tab's. The studio's own
four places are one quiet violet-grey and light in cyan, so they do not
read as tabs.

## Current state

Complete, green, and running on a real server. What exists, with where it is
specified:

- **Game Design** (§6, built 2026-10-04): New game asks a name, and the game
  is born in Game Design — cards asked one at a time into `SPEC.md`, then
  *How it's made* picks a template or none from a table and **Make it**
  (or *Skip to making it*) writes it all as one version and opens
  `Building`. ⚠️ Make it is the one door a template or a control scheme
  comes in by: `POST /api/projects` refuses both, and a test makes a game
  with `makeGame` (test/helpers.js). Driven through the MCP browser at 1280 and 390, never on a
  finger. Jev for reading a *Something else…* answer is planned, not built.
- Projects are games or chats. A game is made with `Humans only` and
  `Building`, and every chat added to it is another **builder room** — the
  studio's helper seated, nobody else's let in — so a game is where the
  Builder is; a chat project is one room, and the one place a person's
  helper can be, blind to any tree (§3, §6). A helper belongs to a chat, with
  a chatty switch, a cooldown and a thinking level (§8).
- **The builder**: the studio's own helper, in every one of a game's builder
  rooms and nowhere else, with nobody else in there. It sizes each message first — one
  small call, no tools, thinking off, its rules in the preamble and a short
  trigger on the last message — and answers a remark as a **reply** and any
  change as a **plan** of one to six **pieces**, one fire each on the
  sizing's own prompt with fresh copies of what changed, each its own commit,
  its row filed behind the **plan card**, which is the one reply the thread
  shows: a checklist that ticks, each line a piece's title, the files it
  changed — each a link to what changed — and the start of its **headline**,
  with *more* after it only when there is more. A plan of one runs at once at the builder's
  level; a plan of two or more waits as a **draft** the person can change
  until **Build it**, and its pieces run at `none`. A message mid-plan pauses it; the
  next sizing carries on, sets aside or replaces it. Measured in §14 on
  2026-09-03 and 2026-09-06; designed in ideas/planner.md (§8).
- **Cancel** (§8, built 2026-10-05, a kid's ask): on any live reply, for
  whoever may write there, no confirmation. Stops the running fire — one
  piece, one small ask, one reply — and puts back every file it wrote; in a
  plan only that piece, and the plan pauses. Driven once in the MCP browser
  against live DeepSeek, mid-piece; never on a finger.
- Accounts split into **studio access** and players behind a waiting list; one
  admin role, per-person allowances over a studio-wide budget; games have
  authors and an **open** flag (§3, §10, §11). Somebody waiting to join
  dots the Crew for an admin, heads the Crew page and is first in Studio
  settings (§6) — and rings every admin whose bell is not off, once in ten
  minutes however many ask, the dot arriving live in an open studio. ⚠️ No
  browser and no push service has carried that ring yet. ⚠️ The form hashes
  before it looks an address up, and tells the studio only after it has
  answered: anything added to `POST /_signup` keeps both, or the form says
  by its timing what an address is (§11).
- The games origin serves the catalog, each game through the wrapper, the
  scoreboard and achievements, a **players page** per game, and each game's
  `assets/` as a live listing at `_assets` (§6, §7). The catalog says how
  *you* are doing on each card, and wears each game's icon and hero. The preview reloads itself
  on every write — and on nothing else: the frame lives outside the rendered
  tree (§17) — and reports its own errors and moments back, and a **shot**:
  a frame of its canvas, drawn when somebody sends a message, which is what
  `look_at_game` hands a helper (§3, §8).
- Both the studio and the front page install as PWAs — a manifest and a
  service worker each, neither caching anything (§7). The studio's worker has
  one other job: showing a **notification** and handling a press on one, since
  a plain `new Notification` never fires on an installed iOS PWA.
- **The arc and the Wizard** (`public/arc.js`, `public/wizard.js`, §6,
  ideas/doneness.md): how done a game is, apart from published. A game
  collects **stamps** in its type's order, each a game-making principle in
  a kid's words with checks the studio ticks from names; the person presses
  to earn one (`projects.stage`, one at a time), the checks never gate, and
  the builder is told the stamp in one preamble line. The **Wizard**
  (2027-01-01) is the page that walks it, a page of the Overview: one step,
  its asks — ⚠️ *sent* to the builder's room, which is never opened — a box,
  the button that earns it, and the game in a small player. The step is
  `stepAt`, one function for the Wizard, the Overview's card, the preamble
  and the route: the stamps held, moved past any the tree plainly has.
  ⚠️ No chat has a line of it any more. Seen in the MCP browser at 1280 and
  390 with no helper answering (no key there); never with a live builder,
  never on a finger.
- **Four big buttons** (ideas/big-buttons.md, spec/ §6, §17; built
  2026-12-28 from a design the operator drew and agreed): a game is four
  **tabs** — Overview, Chat, Edit, Test — each a coloured tile and a word,
  opening on cards every time; every other mode is a page inside one, under
  a bar with the way back. Along the foot on a phone. The game's bar is its
  name and the **search** (⌘K): things to do in a kid's words, and every
  game, chat, gallery and person. ⚠️ A game has no `···`: its choices are on
  the Overview. The sidebar lists nothing in full — New game, the four
  **places** (Games, Chats, Galleries, Crew; a page of cards each),
  *Lately*, then over the tree's spot **Playing now** (every room somebody
  is in, with Join and the link to hand on) and the two soonest
  **playtimes** with *I’m in*, you — and « puts it away.
  *Lately* is ten things, and ⚠️ looking at one never takes it off: opening
  stamps it, per browser, and the stamp counts as moving. ⚠️ A press on one
  lands on what changed (`changeIn`, 2027-01-01): straight into the room
  holding something unread — the list says which, `unread_in` — or a game's
  versions when its files changed since this browser was last in it; seen
  in the MCP browser for the unread half, the versions half only in a test.
  Chat is two cards, the builder's and the
  humans', each with the last three things said and a box; ⚠️ nothing makes
  a third room any more, and a game that has more keeps them as small
  cards. Test's deck is pause, six speeds, then a tool an icon; beside it
  only the tweaks you chose. Driven in the MCP browser at 1280 and 390, and
  the operator has been through it on a phone and in Safari and run
  `npm run ui` (2026-12-29), reporting nothing broken.
- **The Overview** (`public/overview.js`, spec/ §6; as cards since
  2026-12-28): a game's first tab, and the one home of everything that can
  be done to it. A top card — hero, the game's own sentence (the `tagline`
  of its `config/words.js`, none made up, a pencil to change it), type,
  started, changed, Copy the link, Publish — then, in the operator's order
  (2027-01-01): Playtimes when a time is picked, the Wizard while a step is
  left, Achievements (a published game's numbers), What's inside, Levels
  (the newest and who made them), Playtimes when none is picked, Scores,
  Editors (open/closed), and the Wizard last once done; Rename and Fork at
  the foot and, at its far end, whatever is red — Archive, or Unpublish on
  a published game. ⚠️ **A red choice asks first**: a red item of any `···`
  whose words do not end in `…` goes through the one dialog `sure`
  (`more()`, `public/main.js`). A playtime takes **I'm in** from anybody
  (`playtime_goers`); ⚠️ who is coming never reaches the games origin. Its
  choices are `gameChoices`. Not what a new game opens on. Held to 80 of
  the studio's words (Budgets, below).
- **A face, an alias or a name is the way to that person's page**
  (`toPerson`, `public/person.js`, spec/ §6; 2027-01-01): over a message,
  on a score, a level's maker, an editor, a thing's adder. ⚠️ Not inside a
  button, not a helper, and never on the games origin.
- **Levels have names and makers** (2027-01-01, spec/ §6): `NAMES`, a
  fourth list in `config/level.js`, written only when a level has one; who
  made a level is read from the file's history (`server/levels.js`,
  `GET …/levels`), never kept; rows are dragged into order; a kind of
  square's sign is a field; *Solid* is *Interaction*. Driven in the MCP
  browser at 1280 with a mouse — a name, a sign, a drag, Save. ⚠️ The drag
  is the browser's own, so a finger needs a long press, which nobody has
  tried; Move earlier and Move later are still in the `···`.
- **Dressing** (`server/dressing.js`, `public/dressing.js`, spec/ §3, §6;
  2026-12-29): the pictures a project wears — behind its conversation,
  behind its name and on its card, beside its name — as one thing a game, a
  chat and a gallery all have. One list of slots on each side; a slot added
  there is worn by all three. A game's are files in its tree, as before; a
  chat's and a gallery's are rows, from **Dressing…** in the bar's `···` —
  upload or the shelf, ⚠️ not drawn. Driven in the MCP browser at 1280 with
  a second browser watching at 390; never on a finger, never in Safari.
- **Every message says when** it was said, roughly, beside who said it. And
  the **connection note** comes up only for a stream that has been down five
  seconds (spec/ §17) — ⚠️ a fix for a note that came up on every open and
  every send on the real studio, whose cause was never reproduced here.
- **Notifications** (`public/notify.js`, §6, ideas/notifications.md): a
  message landing in a room you are not reading, while the studio is not the
  thing on screen. The same decision as the unread mark, made once in
  `applyMessage`, ⚠️ narrowed (2026-11-21): a person's message is told to
  everybody else, a helper's — every plan piece too — only to the person it
  `answers`, the last to speak in that chat; web push keeps the same rule.
  The switch is the bell in the sidebar's `who` row, remembered per browser,
  and a press goes round three positions: everything, **mentions** (`@`: only
  a message that mentions you — ⚠️ not a helper answering you, not a
  playtime — and the announcements), off.
- **Web push** reaches a studio that is closed (`server/push.js`,
  `server/notify.js`, §6). ⚠️ Hand-rolled VAPID and `aes128gcm` — `new-y`
  takes `web-push` off npm and this studio has no runtime dependency — so it
  is checked against the RFCs' own worked examples, never a live push
  service. `npm run pushkeys` makes the pair **once**: a new one silently
  stops every browser already subscribed from hearing anything. Three
  `VAPID_*` in the environment or none; without them the routes are 404 and
  only a live tab is told. Needs a secure origin.
- **The announcements** (`server/announcements.js`, §3, §6): one chat
  project with `announce = 1`, heading the Chats page, and at the head of
  the sidebar's Lately while something in it is unread, written by an admin
  and read and reacted to by everybody. ⚠️ The bell off no longer
  unsubscribes: it keeps the browser for the announcements alone
  (`announcements_only`), so they reach everybody whose browser ever said
  yes. Built 2026-10-02 and driven in the MCP browser; no real push service
  has carried one yet.
- Eight studio libraries — state, saves, input, sound, sprites, screens,
  moments, achievements — the **core set**, copied into every game at
  creation and raised by `npm run sweep` (§4). **Saves** (2026-11-20) is a
  game's save between plays: a `saves` row for a signed-in player, handed
  back inside the page, the browser's own under the game's id otherwise, the
  preview's apart. ⚠️ The games origin puts it into every page that does not
  load it, and it hands a game its own `localStorage`, so a game from before
  stops sharing the origin's one — three games kept `vroom_save` there and
  wiped each other. Driven in Chromium against a throwaway studio, signed out,
  signed in and on a second browser; ⚠️ never on Safari, where taking
  `window.localStorage` over is the risk. **State** (2026-10-04) is the run itself:
  everything a game changes while played lives in it as plain data, which
  is what the preview player's **Pin** and **Back** save and put back. The
  seven templates keep their run in it, and ⚠️ none takes a way in from its
  own address — *Try this scene* and *Try it* lay their fields over State
  through the savepoint, so a player cannot skip ahead. Every existing game
  was moved by hand and is live (2026-10-04, ideas/state-migration.md) —
  ⚠️ except eight archived ones, whose library commit is still to push. A
  game without State says it cannot be pinned. An **extra** goes only where a template
  names it or a person adds it, and the sweep never adds one. Four exist:
  **grid** (2026-12-28), `config/level.js` asked about — what is in a
  square, the walk between two, a body kept out of what is solid — ⚠️ and
  the one library that brings an editor: a game holding it has the level
  editor, whatever its type, from *Add levels*, a dashed card of Edit. Its version
  2 is a maze's needs: an edge to fall off (`Grid.outside`) and a bounce.
  Tag is played on it, the host picking which of its levels is the arena;
  Roll a ball's template is on it, ⚠️ and a Roll a ball from before keeps
  its own grid code; Sky Bridge holds it for the editor alone. Seen in the
  MCP browser at 1280 and 390, Tag's arena painted with a real pointer;
  ⚠️ never on a finger. **Physics** is a
  façade over vendored planck.js, **render3d** one over
  vendored three.js — ⚠️ a module, so a game using it has its own code as a
  module too, and calls `Screens.fit` once, before `Render3D.start`, since
  the WebGL buffer is the canvas's width and height (§4); its version 2 adds
  `picture`, a flat one standing up and facing the camera, seen in the MCP
  browser carrying two games' players and names, and `swing: false`, a
  camera that follows without turning — and
  **multiplayer**, below. Each library carries its own shape lines and
  each type its own preamble paragraph, in the two index files, so neither
  needs an orchestrator edit (ideas/modularity.md). Screens owns how big a game is on the screen
  (`Screens.fit`) as well as its words: a game that sizes its own canvas on
  the window's width alone comes off the bottom of a sideways phone, which
  two of them did.
- Six templates carry their own editors, so a game can be made with no
  helper at all: the quiz; the visual novel, with a guide that builds a story
  by asking one question at a time; the **point-and-click adventure**
  (Scenes), whose spots are boxes dragged on the picture and whose guide asks
  the same way; the **racing game** (Track), whose track is points dragged
  on a canvas with explicit Save (§6, built 2026-09-15); **Knock it down**
  (World), a list of levels, each a pile of physics bodies dragged and sized
  on the same **plan canvas** (§6, built 2026-09-22; levels 2026-11-20 — ⚠️
  a game from before keeps `BODIES`/`SLING`, one level, until the builder
  moves it); and **Roll a ball** (Level), the first 3D
  game, a list of mazes painted square by square on that canvas, with
  **kinds of square** a game makes up (`SQUARES`, drawn before they do
  anything; `ON_SQUARE` is what they do) — no studio surface draws 3D, *Try
  it* is where it is seen (§6, 2026-09-23; levels 2026-09-28). The track, world
  and level editors' drags and 390px layout, Delete in the first two (a
  level is painted over, so it has none), and both new games,
  were driven through the Playwright MCP browser (WebGL included), which
  caught Delete never reaching the studio and the canvas squeezed to a
  sliver on a phone. ⚠️ The adventure's box-drag has
  still not been shown in any browser, and none of it has met a real finger.
- **The robot** (🤖 under the preview, spec/ §6, ideas/dreams.md §4, built
  2026-10-04): the preview player's own player, pressing a game's verbs as
  keys and tapping its buttons, run after run, at 1× to 16×. A game teaches
  it in `js/robot.js`, which only the wrapper loads; every template ships one
  and the builder is told how to write one. It keeps a rolling savepoint and,
  when the game throws, offers *Go to just before it broke*, which replays
  into the same break. Driven in the MCP browser on all five canvas and page
  templates and a game built to break; ⚠️ 16× reached about 7.7× there,
  headless Chromium's frame cap. *Is it too hard?*, the catalog card playing
  itself and Jev are later (TODO.md).
- **Joy and chips** (spec/ §3, ideas/dreams.md §5, built 2026-10-04): every
  author gets 10 **chips** a week into a **stash** of at most 50, and puts
  them on their published games' achievements — 1, 5, 10, 20 or 50 joy in
  the editor. Everybody who holds one gets that much
  **joy**, its editors too, and is topped up when it gives more (2026-10-05):
  a bounty, inflationary on purpose. Gold on the achievement,
  the toast (achievements library v3, so the sweep carries it), the catalog
  card's *joy to earn* and beside your alias; the wardrobe shows both. Driven
  in the MCP browser end to end.
- **Quests and trophies** (spec/ §3, §6, ideas/quests.md, built 2026-12-28):
  twenty-two ladders of the right things to do — dress a game, then 5, 10,
  20 — all open at once, most about games you started. A step pays chips
  (2, 5, 10, 20, past the stash's 50; a trophy's quests 20, 35 and 50) and
  **experience**, and experience is a person's **rank**. ⚠️ Settled when
  asked (`GET /api/quests`), so the first ask pays everything already done
  at once. On the wardrobe, nearest done first, each with a **Go** wherever
  the studio has somewhere to send you, a finished one under a green ✓; ⚠️ a
  level made in somebody else's game is counted only from 2027-01-01, when
  the studio began to note it. A cyan dot marks a game you started that has no hero or no icon, in
  Lately, on its card, on Edit and on Pictures. Fifty chips on an achievement is the most joy it
  gives and makes it a **trophy** — bronze, silver at 100, gold at 200 — in
  the **case** of whoever earns it, on their page. ⚠️ A tweak saved under
  Play is counted on the client's word (`X-Studio-Doing`). Driven in the MCP
  browser at 1280 and 390; never on a finger, never in Safari. A game is
  told its own player's trophies — game, name, icon, `rank`, `tags`, `got` —
  by `Achievements.trophies()` (achievements library v5, `GET /_trophies`),
  and an achievement takes up to four **tags** on Edit's Achievements page. Both seen in the
  MCP browser: a tag typed, saved and taken off; the call made from a game's
  page signed in, signed out and inside the preview. ⚠️ No game uses it yet.
- **Avatars** (spec/ §6, ideas/dreams.md §6, built 2026-10-04): a head, a
  body and legs, each a piece of **gear** drawn in the pixel editor's gear
  mode inside its shape — a mask no tool paints outside — five a person a
  week, the maker's for nothing, everybody else's for 20 joy spent to nobody.
  Its maker changes it for nothing as its next **gear version**; an owner
  sees the newest unless they **pin** one (*keep*, in the interface), from
  a piece's dialog in the wardrobe (2026-11-20, driven in the MCP browser at
  1280 and 390). ⚠️ Every avatar carries `versions`, and a picture's address
  names its version — it is cached `immutable` by it.
  The **wardrobe** is the centre pane at `/wardrobe` and your own page —
  alias, words, colours, joy and chips — and a page whose owner has picked a
  colour wears all four where they show: the Background under it, the figure
  on a card of the Main and Second, headings in the Bright one, ⚠️ the
  Background kept dark and the Bright pale so the words stay read (seen in
  the MCP browser at 1280 and 390, picked through the boxes) — from your name in the sidebar's foot
  or your crew card — the Crew is a card a person, their whole avatar over
  their alias and, under it, their name; anybody else's opens their **person page** at
  `/people/<id>` (2026-10-29, driven in the MCP browser at 1280 and 390); heads in chat and
  the sidebar; the catalog card shows each game's maker. Driven in the MCP browser end to end
  at 1280 and 390, never on a finger. **Hair** (2026-10-13) is a fourth
  piece: the figure's whole 48×92 box, no mask, the rest of the figure over
  it as a faint outline while it is drawn, behind everything, so every figure
  is now laid out by percentages (`placeStyle`). Driven in the MCP browser —
  wardrobe, drawing at 1280 and 390, both papers, crew row, catalog card.
  ⚠️ Its first boot on a real database rebuilds the `gear` table (spec/ §3).
- **The decoration challenge** (spec/ §3, §6, built 2026-12-21): from
  1 December to 6 January the sidebar has *The tree*, the centre pane at
  `/decorations` — a bauble, a star or a bell drawn in gear mode inside its
  shape, 10 joy each, five a person a season, and an admin's `+5/+10/+20` on
  anybody's but their own. ⚠️ The second thing that makes joy. Driven in the
  MCP browser at 1280 and 390 with a real pointer; never on a finger.
- **Multiplayer** (spec/ §4, §7, built 2026-12-21): any game, of any type,
  played together over the network once a person adds the **multiplayer
  library** — an extra, from *Add multiplayer* on the Overview's Playtimes card. Up to 16
  signed-in players in a **room** the studio keeps in memory: seats,
  a host, each player's own state, what all share, and the order changes
  landed in; no game code runs on the server, and ⚠️ a restart ends every
  room. The library draws the lobby, glides the other players, draws
  anybody's avatar, and is a room of one in the preview, or on a page with
  no studio behind it at all — ⚠️ and nowhere else: behind a studio, a room
  it cannot reach is looked for again, never played alone. ⚠️ It is held by
  three games, all 3D — Tag, Sky Hop and Sky Bridge — so its calls are the
  compatibility law's to keep; version 2 takes Safari's audio session for
  the microphone, version 3's lobby shows a node of the game's own over
  Start (`extra` — Tag's arena and power-ups, the host's to pick), and both
  reach them only by `npm run sweep`. Driven in two
  Chromium contexts against a throwaway studio, a whole round, and played on
  the real studio by the operator's family (2026-12-29, *really fun*) — ⚠️
  how many at once, and on what, was not said. Tag ends a round on a **card
  a player** — in the order they joined, what each did best, what they
  earned — and ⚠️ posts no score: its studio scoreboard holds old rows and
  gets no new ones. Its host picks the robots in the waiting room, each of
  a kind (`BOTS`, the game's own `config/play.js`), and two of its
  power-ups are rare; seen in two Chromium contexts, ⚠️ never played by
  people. The catalog is
  headed by **Playing now** (§6): a row a room somebody is in, who is in it
  and a Join, to a signed-in player only, asked for again every ten seconds.
  The room you are in says *You’re in* and has no Join. Seen in the MCP
  browser at 1280 and 390 with two players in a room. **Guests** (spec/
  §7, built 2026-12-31): a room's link carries its **invite**, and somebody
  with no account who follows it plays as a guest — a name, one colour —
  or signs in and comes back to the room. The studio's sidebar has the
  link, as Join and as a copy button. ⚠️ Library version 4, so a game has
  it only after `npm run sweep`. Driven in the MCP browser with an account
  hosting, a guest at 390 and a sign-in from the lobby; the operator has
  since tried one for real (2026-12-31) and reported nothing broken — ⚠️ on
  what was not said, and Safari is where the guest's ticket rests on
  `sessionStorage`. **Away** (spec/ §7, built 2026-12-31, for a tab left
  open that held a room and its host's place for hours): a host who has
  done nothing for two minutes keeps the place only until anybody presses
  **★ Be the host**, and a seat that has done nothing for ten is let go —
  *You were away a while*, and Play to come back — which is what ends a
  room, and its link. ⚠️ Library version 5, so by `npm run sweep`; an older
  library's page is measured by whatever it sends, and let go it says
  *Finding the others…* until reloaded. Watched in real time in three
  Chromium contexts on a throwaway studio — the button at 127 s on an
  account's page and a guest's at 390, taken by the guest; again over a
  running round; the idle host let go at 602 s and back with one press; the
  guest let go and back as themselves — ⚠️ never by people, never on a
  phone or in Safari, and the button's 44px and the report that trails a
  burst of presses were added after and have met only a test. **Playtimes**
  (§3, §6): anybody names a time on a game's Overview, and every bell that
  is on hears ten minutes ahead and at the start — seen arrive over SSE,
  never through a real push service. A piece of gear's **level** (§3) goes
  up with the minutes its owner plays together wearing it; a number, not
  joy. **Voice** is WebRTC and ⚠️ **on** unless the operator says
  `VOICE_ICE_SERVERS=off`: with no server named it reaches across one
  network only, and talkers learn each other's addresses — a guest among
  them (2026-12-31), which nobody has heard. The library names
  everybody who is talking, whatever the game draws. ⚠️ Only its signalling
  has been watched from here — the browser here connects no WebRTC — but the
  operator has used the microphone in desktop Safari (2026-12-28), which is
  the fix in spec/ §7 working.
- **Microhelpers**: the guide's *Fill it in for me* and *Make one for me* —
  one request, one answer, nothing kept, through the same two token walls a
  reply goes through and billed to whoever pressed. No message row anywhere
  (§6, §10).
- The **standard set** (`public/story-art/`) is picked from a shelf — a strip
  on the guide's picture card, and a dialog with a filter behind
  `Pick a picture…` on a scene's Picture field — one file, one
  commit. 33 portraits and 9 backgrounds, all CC0 (Kenney and Stealthix).
  Beside it the **studio collection**: pictures people here have added, on
  the same shelf and first on it, put there by `Duplicate…` in a picture's
  `···` (under Pics or Code) with *The studio's collection* as its destination.
  ⚠️ Bytes in the row so `npm run backup` covers them, and ⚠️ no licence
  recorded — whoever drew it keeps it (§3).
- The **big set** is the shelf's third half: 1,775 CC0 sprites in
  `public/big-set/`, written by `npm run pullart`, searched offline by
  name *and* `tags` — `Triceratops` comes back for *dinosaur*. ⚠️ Its safety
  is the hand-written source list in `bin/pullart.js`, not a filter, and there
  is no moderation queue behind it. Reached from `+ Find a thing to put in`
  under Code, and from **Grab a picture** under Pics, which names no
  kind and shows all three halves at once; the interface says **thing** where
  the code says `sprite` and **character** where it says `portrait` (spec/ §6). The svgsilh half is written and **never run** — this
  sandbox cannot reach svgsilh at all (Cloudflare 403) — so the first real
  pull is somebody's laptop and `--dry` is how to try it. Its parser is
  tested against the site's real markup, and it refuses in three seconds
  here, which is the failure looking right rather than the source working.
- A scene takes **music** (`assets/music/`, looped, carried into the next
  scene naming the same track) and a **sound step** — a noise among the lines
  rather than a key on the scene. ⚠️ Scene-level `sound:` still plays but is
  never written back, so an existing visual novel needs its own `js/story.js`
  brought forward before its story is re-saved (§6).
- **One pane** beside the sidebar (since 2026-10-05, spec/ §6 the shell):
  the rail is gone, because on a phone there was only ever room for
  one pane and on a wide screen neither could be closed. The centre is one
  **mode** at a time (`S.mode`): a tab, or a page inside one (above, *Four
  big buttons*). Edit's pages: a game type's editors (Write, Questions),
  Pictures, Sounds, Controls, Achievements, Files, Versions — and a card
  each for `config/play.js`, `SPEC.md` and `config/words.js`, straight into
  the file.
  The selected thing's fields open **in place**, under the row or cards they
  belong to, one at a time. Pictures shows every picture by kind (a visual novel's
  Characters and Places, every game's sprites and dressing), opens one full
  width in the pixel editor, and adds one from three buttons rather than a
  dialog — Draw, Upload (straight into the device's picker) and Grab a
  picture — and is headed by a card for each dressing the game still
  lacks; Sounds lists sounds over music, a sound's editor under its row; Files is
  the tree, opening text and config forms — and on a phone an open file takes
  the whole pane, ✕ being the way back to the list; Achievements is the
  achievements editor — the moments a
  rule can wait for read from the game's own code (`saidMoments`, ⚠️ names
  written out only, and never a comment's), beside the ones the preview
  hears; the Wizard and Scores are pages of the Overview. Games and Galleries
  are five groups: started, helped, can help,
  other, archived — ⚠️ *helped* is an editor who did not start it or anybody
  who has asked its builder for something (`helped`, spec/ §6). The pixel editor,
  the sound editor, the story and the quiz save themselves; Files' text editor
  keeps Save. Everything done to a thing is behind its one `···` (§6,
  ideas/calm-shell.md) — a game's own choices excepted, which are on its
  Overview. A picture opens on one click, wherever it is pressed;
  *Shape*, among Test's controls, holds the shape to try the game in, and *Try* opens
  Test; the camera beside Pin takes the frame on screen as one of the game's
  three reserved images, no upload in it (seen at 1280 and 390, 2D and 3D,
  ⚠️ never on a finger). Driven at 1280 and 390 in the MCP browser —
  the paused-off-Test clock measured from inside the game, the shot taken
  from Chat — never on a finger.
- **Galleries** (ideas/galleries.md, spec/ §3, §4, §6; 2026-10-27): a
  project kind with no tree — pictures, movies and music in the **media
  store** (`MEDIA_DIR`, by sha256, never deleted, backed up by `npm run
  backup`), named, captioned, ordered, a hero, words and four colours — with
  a game's authors, open flag, archiving and one humans-only room. Their own
  place. The **share link** is built (2026-10-29): the gallery's Share
  tab makes a secret link on the games origin, and a new one ends the old
  (spec/ §7). A gallery with any colour picked wears all four, in the studio
  and behind its link, as a person's page does — ⚠️ the Background kept dark
  and the Bright pale, which the link's page did not do before. Steps 5–6 of the plan are still to come: the studio collection
  moved into one, games linking to them. A thing takes **reactions** as a
  message does, from anybody signed in, and never behind the link
  (2026-12-27). A movie's card is its **poster** under a play mark
  (2027-01-01, `posterOne`, spec/ §4): one frame made by ffmpeg, at the
  next boot for the movies already there; with no ffmpeg, the movie from a
  moment in on a plain panel, never the see-through checker. Driven in the MCP
  browser at 1280 and 390 with a three-second test movie and this laptop's
  ffmpeg; never on a finger, never a real phone's movie, never the
  server's older ffmpeg. A picture
  in one is edited in the **photo editor** (2026-10-29: turn, flip, crop,
  Light, Punch; the first bytes kept for *Put the original back*), driven in
  the MCP browser at 1280 with a mouse — ⚠️ never on a finger, and never on a
  real 12-megapixel photo, where an older iPad's canvas limit is the risk.
  No file has a size cap (only the uploader's 1 GB, found out mid-stream):
  10 MB is git's, not the store's. With ffmpeg on the server, what is shown
  is the file's **compressed** copy, the **original** a link away
  (`server/compress.js`, spec/ §4, 2026-11-03) — real ffmpeg 9 on this
  laptop, never yet the server's older apt one, never a real phone's file.
  ⚠️ Every file is made **clean** before the store names it
  (`server/clean.js`): no EXIF, GPS or tags — a picture in plain JS, a movie
  by ffmpeg — so only a clean original is offered behind a share link.
- Typing an `@` in the composer opens the menu of everybody it could reach,
  people over helpers, filtered by the server's own rule (§6). ⚠️ It reads its
  keys before the composer does, or Enter sends half a sentence.

Open questions:

- **What you opened, per browser or kept by the studio?** Lately's stamp is
  the browser's, so a phone and a laptop each have their own Lately.
- **The strict rule for writes on a real Safari.** It rests on
  `Sec-Fetch-Site`, seen in Chromium only. A studio that will not sign in
  or save after a deploy is this, and the proxy stripping that header is
  the other way it could go wrong — which would only loosen it.
- **Should a browser too old to send `Sec-Fetch-Site` be turned away?** It
  is held to the narrow rule today, which leaves a third origin of the same
  site. Turning it away locks out an iPad on Safari 15.
- **Draw a chat's or a gallery's dressing?** The pixel editor opens a file
  and they have none, so it is upload or the shelf.
- **The phone's row of tabs and the keyboard**: whether the row should go
  while a field has the focus, and what is under it on a phone with a home
  bar. Neither has been seen on a phone.
- **`tab`, or the plan's word, *section*?** The code and the glossary say
  tab; the design that was agreed said section.
- **A transient info panel** sliding in from the right, for a selected thing,
  may come back one day — but it does not translate to a phone, which is why
  the rail went (2026-10-05). On a wide screen the chat and the game are a tab
  apart now; *Open*, the game in its own browser tab, is how to have both.
- Touch schemes and the story editor have never been felt on a real phone.
  `npm run ui` now holds what a machine can judge at 390px — no surface
  scrolls the page sideways, no field is under 16px, and a thumb really does
  slide between neighbouring drawn buttons — so what is left is the part it
  cannot: whether a finger can hit a pixel, and whether the story editor's
  two tall stacked things are usable. Both are TODO lines.
- **The Overview's word guard**: 80, raised from 65 when the Achievements
  and Levels cards were asked for, and counted at 79. Trim the page back,
  or keep 80?
- **A level's name in the game itself.** The level editor writes `NAMES`;
  no game reads it yet, so Tag's picker still says *Arena 2*.
- **Should voice name a server by default?** Unset, it works on one network
  and tells nobody outside anything; two homes need a STUN server in
  `VOICE_ICE_SERVERS`, and whichever is named learns every talker's address.
- **Does a room need to outlive a deploy?** It is memory, so pushing
  the studio ends every game being played. Fine for a round of tag; not for
  anything long. The answer is either rows or a warning, and nobody has
  played long enough to say which.
- **The builder's second chapter** (ideas/planner.md, decided 2026-09-06).
  Built: the sizing rules stand in the builder's preamble behind a short
  trigger, every fire in `Building` is the sizing's transcript plus one turn,
  and a piece runs on the sizing's own block with fresh copies on its turn —
  because ⚠️ a last user message over ~160 tokens cost the next request
  ~6,000 tokens of prefix on V4-Flash, and the sizing ask was 250 (§14). The
  first production receipt should read ~96% where it read 50%. ⚠️ That penalty
  does not exist on V4.1 (§14, 2026-09-13): the shape is kept because it is
  still the cheapest, not because it is forced. Also built: the plan
  as the one reply, piece rows behind the card, a plan of one for any change,
  and a plan of two or more waiting as a **draft** the person can change —
  summary, **assumptions**, pieces — behind one **Build it**, which writes
  `SPEC.md` from the plan's words when the game has none. Unbuilt: the
  synopsis and sub-pieces on overrun (step 6). ⚠️ The card's editing has
  been parsed and server-tested, and `test/ui/plan-card.ui.js` is written
  for it, but no browser has shown it yet.
- Deferred by choice: spec/ §15. Typing previews are permanently out (§2).

## Budgets (overrides global)

- UI text: the global 50 words a screen holds, with two pages let past it by
  the operator. The **Overview**: its cards (2026-12-28, *don't sweat the 50
  word limit for this, it looks fine*), and a step of its arc opened, where
  the steps' own words are the point. ⚠️ It is still guarded: at most 80 of
  the studio's own words with nothing opened (65 until 2027-01-01, when two
  cards were asked for; ⚠️ raised by the agent, not yet agreed), held by
  `test/overview.test.js`, so a new line on that page takes a word from
  somewhere else on it. The game's own words are not counted. And the
  **wardrobe** (2026-12-29), which is a person's whole page — quests, rank,
  trophies and gear; no test counts it.
- ⚠️ Not let past, and over: the **search**'s empty state, about 75 of the
  studio's words (spec/ §6).

## Git policy (overrides global)

You manage git directly in this project. The global "manual git" rule does
NOT apply here. `git push` remains denied at the permission layer; the user
handles pushing.

Workflow:

- Commit after each meaningful change passes its tests. One logical change
  per commit.
- Stage only the files relevant to the change. Use `git add <path>`, never `git add .`.
- **A feature's docs ride its last commit, not each one.** spec/,
  GLOSSARY.md and the TODO line land together in the commit that finishes the
  job — which is what the global "same commit, no exceptions" rule asks for
  anyway. Editing spec/ four times across four commits costs four reads of
  its neighbourhood and buys nothing.
- Conventional commit messages: feat:, fix:, refactor:, docs:, test:, chore:.
  First line under 72 chars. Body if useful, omitted if not.
- Never commit on red. If a test was passing and now isn't, fix the test or
  the code before committing — do not commit broken state.
- Do not include AI attribution in commit messages.
