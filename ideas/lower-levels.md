# Lower levels: one mechanism under several features

The highest-value move is finding 1: six editors hold a config file by one mechanism, three through `plan-editor.js` and three by hand, and the copies have drifted into losing work.
Ten findings follow, ranked by code removed and features made free, against risk. None needs a database migration.
Read from commit `cb5d319`; every line number is that commit's. Nothing was run: behaviour described here is read from the code, and sizes are estimates. Every new name is a proposal.

Out of scope, because another session is changing them: dressing, the sidebar's Lately, message times, the *Not connected* note, and `games/`.

## Findings

### 1. One holder for the file under an editor

**Now.** `editor-file.js` shares the read and the write. Everything around them — park on leaving, put back while the etag matches, warn when it changed, mark stale, save, discard — is written four times:

- `public/plan-editor.js:35-108`, for the track, the world and the level
- `public/story-form.js:53, 149-273, 305-309, 324-343`
- `public/adventure-form.js:55, 91-180, 211-239`
- `public/achievements-form.js:64, 82-186`

Around those copies:

- The title screen's words, a second file held the same way, are written twice: `story-form.js:130-141, 275-302` and `adventure-form.js:78-89, 182-209`.
- `public/dialogs.js:51-58` lists all six again for the conflict dialog.
- The achievements editor is outside the editor table, so it is named by hand at `main.js:616, 1029, 1154` and `stream.js:573`.

The copies have drifted. Each of these is a bug one holder fixes once:

- A failed read loses parked work in the story and the achievements: they drop the parked copy before the request (`story-form.js:159-168`, `achievements-form.js:88-94`). The other two drop it only after a good read.
- An edit made while a save is on its way is marked saved in the plan editors and the achievements (`plan-editor.js:94`, `achievements-form.js:172`). The story and the adventure compare the text again (`story-form.js:265`, `adventure-form.js:172`).
- The story keeps its open person and title row across the re-read its own save causes (`story-form.js:196-200`). The adventure closes its title row and its thing (`adventure-form.js:118-122`).

**Underneath.** The first half of `planEditor` moves down into `editor-file.js`:

```js
holdFile({ key, file, noun, parse, write, fresh, keep, beside, autosave, before })
  // -> { load, park, changed, save, discard, touched, saveDirty }
```

- `key` is where it lives on `S`; `keep` is the selection that survives parking and a re-read.
- `autosave` is a delay or null. `before` runs ahead of a save: the achievements' trimming and new ids, the story's words.
- Each holder registers under its `key`, so the conflict dialog asks the registry and the list in `dialogs.js` goes.
- `planEditor` keeps `note` and `frame` and stands on it. The title words become one small module both scene editors use.

**What it buys.** About 300 lines net. The next editor gets parking, autosave, stale handling and the conflict dialog for a few lines, and `test/plan-editors.test.js` can hold all six to one contract.

**Risk.**
- Explicit Save against saving itself is deliberate, so it stays a setting.
- A save made on the way out needs `keepalive`, and leaving a scene commits (`story-form.js:119`, `adventure-form.js:73`).
- These modules and `main.js` import each other, so `holdFile` has to be a function declaration that touches nothing at module scope, as `planEditor` is (`plan-editor.js:23-26`).
- `ideas/modularity.md` §4.4 stopped short of this in September because the parked copy, selection and autosave differed. `planEditor` has since shown the first two are settings.
- Move one editor per commit: achievements, adventure, story.

**Size.** M.

### 2. One gate against forged requests, instead of one per body reader

**Now.** ⚠️ A game's page is same-site with the studio whenever the two differ only by port or subdomain, so a POST from it can carry the studio cookie. The barrier is a declared content type, checked wherever a body is read: `http/body.js:55-58`, `routes/gear.js:89-90`, `routes/decorations.js:36-37`, `routes/galleries.js:37-40` and `79-82`.

A route that reads no body has no barrier. `spec/07` says `POST /api/logout` is the only one. There are 11 more:

- `routes/admin.js:183, 189` — approve and refuse a signup
- `routes/agents.js:193` — cancel a reply
- `routes/chats.js:62` — mark a chat seen
- `routes/files.js:278` — commit
- `routes/galleries.js:98, 152` — put the original back; make a new share link, which ends the old one
- `routes/plans.js:61` — build a plan, which spends tokens
- `routes/projects.js:764, 789` — archive and unarchive
- `routes/collection.js:22` — reads raw bytes and checks no type

**Underneath.** The games side already asks the right question for a room: `ownOrigin` (`server/rooms.js:131-138`). Move it to `http/origin.js` and ask it once, before `r.handle` in `server/app.js`:

```js
sameOrigin(req, { trustProxy, also })   // also: a configured address, or null
// any method but GET and HEAD: an Origin that is present and not ours is a 403
```

`Origin: null` is refused, because the games origin sends `Referrer-Policy: no-referrer` and a no-cors POST from it arrives that way. A request with no `Origin` at all passes: that is a script or a test, and a browser sends one with a POST.

**What it buys.** The hole closes for every route there is, and a new route is safe without knowing the rule. The five content-type checks can stay as a second lock or shrink to one helper.

**Risk.**
- Behind a proxy that rewrites `Host`, every write would fail unless `trustProxy` is on or the studio is told its address. Check the deployment first; this is the one way to break the studio with it.
- The forged request itself was not tried; this is read from the routes.
- `spec/07` and `spec/11` both state the logout claim and need correcting. The 415 tests still hold.

**Size.** S.

### 3. One door for a committed write to a game

**Now.** Eight routes each write out the same sequence — take the mutex, land the pending commit, check, write, commit, send `files.changed`, send `version.new`:

- `routes/files.js`: move `58-78`, library `95-106`, import `132-141`, duplicate `159-177`, delete `290-302`
- `routes/history.js`: restore `122-147`, rollback `165-214`
- `routes/projects.js`: Make it `509-527`

The builder's `SPEC.md` is a ninth (`agents/orchestrator.js:1893-1899`).

They differ by accident too. Import checks that its target is free outside the mutex (`files.js:128-130`), so two at once can both pass, and it broadcasts outside it. The joy rule is asked by hand at `files.js:69, 233, 294` and `history.js:134, 185`, and CLAUDE.md has to warn that a new door must ask it.

**Underneath.** Beside `versionNew` in `server/files/pending.js`, or a module of its own:

```js
landWrite(ctx, project, author, async (dir) => ({ paths, message, sha }))
  // mutex -> settleLocked -> the work -> commitPaths unless sha is given -> both broadcasts
```

The joy rule sits in a `keep(rel, before, after)` handed to the work, so it is always in reach.

**What it buys.** About 70 lines, and the next write route — a move between games, a bulk import — cannot forget the pending commit or a broadcast.

**Risk.**
- The joy refusal must come before any byte is written, so `landWrite` cannot simply compare afterwards.
- The PUT at `files.js:219-272` stays out: it opens the pending window instead of committing. So do a helper's writes, which commit once per fire because Cancel depends on it.
- Leave `orchestrator.js` for last or leave it alone. **Size.** M, at the low end.

### 4. Reactions as one module over any target

**Now.** The client already has one chip row and one merge (`public/chat.js:267, 312`). The server has two of everything:

- Tables: `message_reactions` (`db.js:252-260`) and `item_reactions` (`398-404`)
- Grouping by emoji: `routes/helpers.js:152-166` and `galleries.js:51-69`
- The toggle: `routes/messages.js:193-208` and `galleries.js:127-136`
- The size check: `MAX_EMOJI_BYTES` at `routes/messages.js:15` and `routes/galleries.js:16`, with the same four lines under each
- The event: `message.reaction` and `gallery.reaction`, merged by the same call at `public/stream.js:379-389` and `530-537`

**Underneath.** `server/reactions.js`, keeping both tables:

```js
const ON = { message: ['message_reactions', 'message_id'], item: ['item_reactions', 'item_id'] };
reactionsOn(db, kind, ids)               // -> Map(id -> [{ emoji, users }])
toggleReaction(db, kind, id, user, raw)  // checks the emoji; answers 'add' or 'remove'
```

**What it buys.** About 60 lines. Reactions on a version, a playtime, a piece of gear or a decoration become a table, a line and a route. `reactionsOn` taking many ids also ends the query per message that `messagePublic` makes.

**Risk.** Low. Table names come from the constant, never the request. Names must stay out of the share link's page. Folding both tables into one `(kind, target_id)` table would need a migration and lose the foreign keys, and buys nothing more. Both test files stay as they are. **Size.** S.

### 5. A page and a mode say how they open and draw

**Now.** The studio's pages — the wardrobe, a person, the tree, the four places — are four slots on `S`, each named by hand in `main.js` at `urlNow` (`748-752`), `followUrl` (`908-933`), `openProject` (`1013-1015`) and the render (`1622`), and again at `sidebar.js:131-133` and `server/app.js:143-149`. Each opens with the same steps (`wardrobe.js:46-56`, `person.js:19-24`, `decorations.js:23-30`, `places.js:31-36`) and builds the same pane shell (`wardrobe.js:320`, `person.js:86`, `decorations.js:116`, `places.js:143-145`).

Modes repeat it. `game-types.js:244-296` lists every mode, but what one draws is a chain of 12 tests (`main.js:1425-1444`), and what one fetches on arrival is written twice: `openMode` (`709-714`) and `applyView` (`869-894`).

**Underneath.** Two registries of the kind the editors already have:

```js
PAGES = [{ id, path, open(params), close(), render(), url(), lights }]   // S.page = { id, …state }
MODES[id] = { …label, icon, what, render(), arrive({ file, version }) }
```

`openPage(id, params)` does the leaving, the one step of history, and one render when the page is ready.

**What it buys.** About 80 lines, and the next page is one entry and one server path. It also gives page changes one place to decide what shows between the old page and the new, which today is four.

**Risk.**
- The URL is the view (`spec/17`): `urlNow` and `followUrl` have to stay inverses, and `open` has to return its promise all the way up.
- Entries must be functions read when called, for the import cycle described at `game-types.js:69-70`.
- Another session is fixing the menu that flashes on the way to the wardrobe, in this same code. Wait for that to land.
- Do modes first; they are the smaller half. **Size.** M.

### 6. One way to make a project and to say it changed

**Now.** `project.updated` is sent from 11 places with fields picked by hand: `routes/projects.js:475, 531, 656, 670, 687, 714, 739, 778, 793` and `routes/agents.js:168, 224`. The open game copies only four of them (`public/stream.js:367-370`), so `published` is sent and never read there.

Making one is written three times: `routes/projects.js:219-230` with `306-348`, the fork's `582-588` with `603-637`, and `announcements.js:30-41`. The last writes no author row and leaves it to the next boot.

**Underneath.**

```js
freeSlug(db, name, asked)        // derive, check, 409 when taken
makeProject(db, { slug, name, kind, type, by, open, announce, rooms }, now)   // the row, author and rooms, in one tx
changeProject(ctx, project, fields)   // the UPDATE from a fixed list of columns, one payload, the broadcast
```

**What it buys.** About 70 lines. A new column on a project reaches every open tab by being in one list, and creating a project becomes atomic as the fork already is.

**Risk.** Sending `project.updated` also stamps `updated_at` and moves the row up its list (`broker.js:62-65`), so a change that is silent today must stay silent. The repository must exist before the row does (`spec/12`). Publishing pays joy in the same transaction. **Size.** M, at the low end.

### 7. A small picture somebody draws and names

**Now.** Gear and decorations are the same act, and the studio collection shares half of it.

- The name and PNG check: `gear.js:143-157` and `decorations.js:95-106`, nearly word for word; `collection.js:64-81` in part
- Reading the PNG body: `routes/gear.js:88-92` and `routes/decorations.js:36-38`
- Sending it back: `routes/gear.js:102-108`, `routes/decorations.js:22-28`, `routes/collection.js:46-52`
- The drawing page on the client — start, stop, name field, bar, send: `wardrobe.js:148-152, 217-240, 328-352` and `decorations.js:49-83, 121-139`
- The mask loop: `gear-shapes.js:61-68` and `decoration-shapes.js:49-55`

The client copies have drifted. The tree refuses a second press while the first is on its way (`decorations.js:64-68`); `makeIt` in the wardrobe does not, so two presses can make two of the week's five pieces. The tree's name field has an id, which is what puts the caret back after a background render; the wardrobe's has none.

**Underneath.** `server/drawn.js` with `readPng(ctx, max)` and `checkDrawn({ name, bytes }, { width, height, max, what })`. On the client, `drawingPage({ hint, verb, url, method, done, beside })`.

**What it buys.** About 90 lines and both drifts. The next thing kids draw — a sticker, a flag, a card back — is a table, a shape and a caption.

**Risk.** Tables stay apart: gear has versions and owners, a decoration never changes, a collection picture can be deleted. Refusal words differ and are tested. Gear mode never saves itself, and that must stay so. **Size.** M, at the low end.

### 8. "In the studio" asked in one place

**Now.** `deleted = 0 AND studio_access = 1`, or its opposite, is written by hand at 14 sites: `auth.js:114`, `authors.js:48, 68`, `mentions.js:111`, `notify.js:62`, `people.js:16`, `routes/auth.js:47, 89`, `routes/projects.js:651`, `gear.js:40-43`, `decorations.js:54, 88-91, 130`, `joy.js:80-83`. `gear.js` already has a private `studioPerson`.

**Underneath.** In `server/auth.js`: an SQL fragment `inStudio('u')` for the queries, and `studioPerson(db, id)`, which answers the row or null.

**What it buys.** Few lines. When who counts as here changes — a pause, a guest, a third kind of account — it changes once.

**Risk.** `deleted = 0` alone is a different question, any living account, and is meant where it stands: `games.js:316, 323, 368`, `players.js:51`, `rooms.js:127`, `playtimes.js:32`. Do not sweep those up. ⚠️ Two of the 14 are the session and the login, so change those last. **Size.** S.

### 9. One hand that writes the ledger

**Now.** `INSERT INTO ledger` is written three times, each knowing different columns: `joy.js:69-74`, `gear.js:229-232`, `decorations.js:79-84`.

**Underneath.** Export `write` from `joy.js` under a better name (`pay`, say), taking `gearId` and `decorationId` as well.

**What it buys.** About 12 lines. More usefully, every way joy or chips move becomes the list of callers of one function, which is the thing CLAUDE.md asks a reader to keep in mind.

**Risk.** Low. The callers keep their own checks and transactions, and both already import from `joy.js`. **Size.** S.

### 10. Sending bytes

**Now.** `http/respond.js:15-20` says every writer funnels through it, so the rule for HEAD lives in one place. Ten do not: `games.js:269, 287, 437, 625, 642`, `routes/files.js:205`, `routes/history.js:83`, `routes/gear.js:107`, `routes/decorations.js:27`, `routes/collection.js:51`.

**Underneath.** `bytes(res, status, body, headers)` beside `json` and `text`.

**What it buys.** About 30 lines, and the comment becomes true.

**Risk.** Low. Cache headers differ on purpose and stay the caller's. `static.js` streams, and keeps its own. **Size.** S. Do it with finding 7.

## Looked at and left alone

- **One table of what each kind of project may do.** `kind` is tested in dozens of places, but most ask different questions, and `hasTree` already took the one that was asked wrongly. A flag per question would move the branches, not remove them.
- **`mentions.seen` against `chat_reads`.** Opening a chat clears both, and `seen` could be worked out from the last message read. But a mention seen before `chat_reads` existed may have no row there and would light up again. One column is not worth that.
- **`sessions` and `player_sessions`.** Two origins and two powers, apart on purpose (`db.js:281-291`). The two logins look alike for the same reason.
- **A helper's writes and a person's.** One commit a fire is what makes Cancel right.
- **Pictures in rows and media on disk.** Rows ride the database backup; the store has its own (`db.js:322-326`).
- **Bests, saves, tweaks chosen, doings, playtime goers.** All a row per person and game, each with its own rule for overwriting. Sharing the shape would save nothing.
- **Warn-once and `el()` in the studio libraries.** Copied in several, and right to be: each library is a file that runs alone inside a game, and a shared helper would be one more file every game has to load, under the compatibility law.
- **The catalog's rows, drawn by the server and again in the page.** The page is self-contained and cannot import the studio's code.
- **The quiz, controls and config forms.** They already stand on one thing, the open file (`files.js:329-373`).
- **Game Design's own read and write.** It reads the file again before each answer so nobody else's is lost. That is a merge, not a held file.
- **The small field helpers** in the story and adventure forms (`field`, `renameField`, `pick`, `filesUnder`, `thumb`; `story-form.js:418-445`, `adventure-form.js:247-274`). Worth sharing, about 30 lines, but inside finding 1 rather than on their own.
- **The orchestrator.** Its repeats are few, and its order is measured.

## Seen on the way

**Both fixed 2026-12-29, with tests.** So are finding 1 (`holdFile`, with
the edit-during-a-save and double-press bugs it named) and finding 2's
gate, which is strict now: `Sec-Fetch-Site`, spec/ §7.

Not about levels, and not tested:

- The scoreboard's switch and Clear are meant to work on an archived game (`routes/projects.js:451-456, 541-544`), but both routes ask `requireProject` with `write: true`, which refuses an archived game first (`routes/helpers.js:47`).
- A gallery is refused as "a chat": `routes/projects.js:238, 261, 577, 700`.
