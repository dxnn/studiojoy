# Simplify: what can go, shrink or straighten

About 300 lines can go now, and about 300 more once the operator confirms production runs current code. Moving code along the seams below makes four big files readable and removes nothing.
The three best moves: retire the one-time boot migrations (one of them damages galleries at every restart); give the dialogs one name field and one confirm; cut `orchestrator.js` at its two seams.
The code is otherwise clean: a scan of every export, import, local and CSS class found four dead exports, three dead imports and one dead rule.

Line numbers are for `cb5d319`. Counts are estimates. "Whole repo" means `server/ public/ bin/ test/ probes/ deploy/`. No test was run for this page. The one experiment is marked where it is used.

## Remove

### R1. One-time migrations in `server/db.js` (~150–250 lines, with their tests)

Each runs once per database, or does nothing on a database made since. The repository has been public only since 2026-10-01, so the only older databases are the operator's own.

| what | where |
|---|---|
| `intoChats`, with its `project_agents` branch | `db.js:854` |
| `splitLongReplies`, `filePieceRows` | `:908`, `:923` |
| `intoOneRoom` | `:943` |
| the rename of `Just us`, run at every boot | `:756`, `:840` |
| `thinking` filled from `reasoning`; three dropped columns | `:613`–`633` |
| the alias backfill of old scores | `:663` |
| the repair of the announcements' room | after `:768` |
| `intoBuilderRooms` | `server/builder.js:102` |

- ⚠️ `gearTakesHair` (`:1021`) dates from 2026-10-13, after the repository went public. Somebody else's studio may still need it. Keep it longest.
- ⚠️ Before deleting: confirm production has booted the current code, and accept that a backup from before then can only be restored through an older checkout.
- `intoChats` also creates missing rooms. Check that every creation path makes its own before it goes. Projects are created in `routes/projects.js`; the announcements in `announcements.js`.
- `intoBuilderRooms` also makes the builder at boot, through `ensureBuilder`. Keep that call.
- The 49 `addColumnIfMissing` calls can fold into the `CREATE TABLE`s under the same condition.
- Risk: medium, because it is the database. Do B1 first, on its own.

### R2. The `template` and `scheme` halves of `POST /api/projects` (~50 lines; tests must move)

Done 2026-12-30: 43 lines out of the route and `scaffoldTemplate` with
them. The uses were 13 in five test files, one UI check and the prompt
probe, not 27 in ten; all go through `makeGame` (test/helpers.js), which is
born-in-design then Make it over HTTP. The route refuses both keys, where
ignoring them would answer 201 with a blank page. A plain game with no
`design` stays: some hundreds of tests make one. ⚠️ Two things differ from
the old door. A scheme sent beside a template no longer beats the
template's own. And the trees are the same bytes (shown for all seven
templates and for none, before the half went), but Make it writes
`config/controls.js` at the same moment as the template, so the order of
files in a first prompt can differ: 23 of 66 probe prompts, none in content.
That order is what the real studio has always sent.

- `server/routes/projects.js:232`–`301` makes a tree from a template at creation.
- The client always sends `design: true` for a game (`public/dialogs.js:250`). The tree is then made by Make it (`server/design.js`).
- The only callers left are about 27 test uses in ten files and `probes/probe-prompt-eval.mjs`.
- Shape: a test helper that creates a game and calls Make it's own function. The route then makes a design game, a chat or a gallery.
- `server/files/templates.js` still describes a New game dialog with a blank-page choice, which is gone.
- Risk: low for the studio, tedious for the tests.

### R3. Routes no client calls (~35 lines)

Done 2026-12-29, but for the first: the chats listing is gone and the
messages listing says it is for tests. `POST /api/push/unsubscribe` is kept
until somebody decides whether a browser should be able to leave entirely.

- `POST /api/push/unsubscribe` (`server/routes/push.js:55`) and `unsubscribe` (`server/notify.js:44`). Only `test/push-fanout.test.js` uses them: a bell that is off keeps its subscription for the announcements. ⚠️ Without them, no route takes a browser off entirely. That is a choice to make, not a tidy-up.
- `GET /api/projects/:slug/chats` (`server/routes/chats.js:18`). Two test uses.
- `GET /api/projects/:slug/messages` (`server/routes/messages.js:128`) also has no client, but about 45 test uses. Leave it, and say in its comment that it is for tests.

### R4. Small dead things (~15 lines, no risk)

Done 2026-12-29: the exports, the imports, `.arc-bar` and `created_by`.
`prefs.set('last-…')` had already gone. Left: `default_agent_id`, which is
a column and so a migration rather than a dead name, and the four names
only tests use.

Confirmed by whole-repo word search: nothing but the definition.

- Exports: `ACHIEVEMENT_TESTS` (`public/achievement-shape.js:19`), `countsFor` (`public/achievements-form.js:249`), `adventureSceneNow` (`public/adventure-form.js:1022`), `isSquareChar` (`public/level-editor.js:75`).
- Imports: `KINDS` (`public/adventure-form.js:25`), `canTalk` (`public/chats.js:9`), `openFile` (`public/main.js:31`).
- CSS: `.arc-bar` (`public/css/chat.css:190`).
- `prefs.set('last-…')` (`public/main.js:1082`) and its comment. Every `prefs.get` was listed, and none reads it.
- `created_by` in `projectPublic` (`server/routes/projects.js`, just under `announce`). `started_by`, a few lines above, is the same value, and `public/` never reads `created_by`.
- `studio_state.default_agent_id` (`server/db.js:740`). Written and read by nothing, kept for a rollback. The glossary mentions it too.

Used only by tests, so either the test or the export can go: `insideDecoration` (`public/decoration-shapes.js:46`), `insideShape` (`public/gear-shapes.js:35`), `PALETTE_COLUMNS` and `isBlank` (`public/pixel-editor.js:65`, `:425`).

About 70 more names are exported and used only in their own file. Dropping the keyword saves no lines. Do it when passing.

## Shrink

### S1. One name field for three dialogs (`public/dialogs.js`, ~60–80 lines, low risk)

Done 2026-12-29, with S2: `nameField` and `ask`. Nine confirms folded, not
a dozen — *Replace your face* and *Delete a helper* each do more than ask —
and the file is 37 lines shorter, not 110 to 150: the dialogs' own words
are most of what they were.

- Rename a file (`:340`), Duplicate (`:402`) and Upload (from `:727`) each hold the same machine: `parts`, `whole`, `target`, `show`, and the link that opens the whole path.
- Shape: `nameField({ path, label, onchange })` returns `{ node, target }`. Each dialog keeps its own note and its own button rule.

### S2. One confirm for about a dozen dialogs (`public/dialogs.js`, ~50–70 lines, low risk)

- Sites: `:1436`, `:1477`, `:1488`, `:1505`, `:1519`, `:1530`, `:1542`, `:1609`, `:1618`, `:1721`, and Archive at `:293`.
- Each is a sentence, `cancel` and one button.
- Shape: `ask(title, words, { go, danger, act })`, where a failed `act` always says so. That fixes B4 as well.

### S3. `dialogFor` is one function of about 1,575 lines (`public/dialogs.js:162`)

Done 2026-12-30, the table and not the two moves: `DIALOGS`, 38 entries for
40 kinds, every body untouched, `dialogFor` three lines. The seam is not the
one below. The branches shared six names by then, not three (`ask`, `hint`
and `wide` beside them), and five of the six hold no state, so they are the
module's own and a dialog takes only its Cancel button — `(d, cancel)`, or
`(d)`. A test checks each entry takes what it uses. Seen in a browser: 23
kinds opened and closed. ⚠️ Not done: `modify-image` and `studio` are still
in `dialogs.js`. Moving either is re-typing it at another indent, for no
line saved; the table makes it possible whenever its surface is next opened.

- It is a chain of 39 `if (d.kind === …)` branches that share only `wrap`, `close` and `cancel`.
- Seam: `const DIALOGS = { 'rename-file': fn, … }`, each taking `(d, { wrap, close, cancel })`. `gearDialog` and `decorationDialog` already work this way.
- Move first: `modify-image` (`:833`, ~250 lines) beside the pixel editor, and `studio` (`:1129`, ~180 lines) into `people.js`.
- No lines saved. Low risk: the bodies do not change.

### S4. `server/agents/orchestrator.js`, 2,236 lines, cut at two seams

Done 2026-12-30: 2,228 lines became 1,133, with 713 in `context.js` and 422
in `loop.js`. A move: every line of the old file is in one of the three but
14 (imports, six declarations that gained `export`, one comment's three
lines), and the new lines are imports, exports and `createLoop`, which is
`runLoop` and `noteOnto` closed over the model and the room's guards. The
four limits went to `loop.js` so `context.js` reads them without reaching
back. Checked by hashing 66 prompts — every request sent across nine
scenarios, and four contexts built for each — before and after: identical.

- **`agents/context.js`**, about lines 36–793: the preamble, the notes, the file block, `historyTurns`, `buildContext`. All are plain functions that take what they need. Moved whole, not a byte of a prompt changes.
- **`agents/loop.js`**: `runLoop` (`:982`–`1252`) with `weigh`, `promptFloor`, `promptText` and `noteOnto`. It closes over only `llm` and `roomLimits`.
- What stays is scheduling, `persistReply`, Cancel and the builder's plan.
- ⚠️ Check `test/orchestrator.test.js`'s imports, `_buildContext` and `NOTE_BYTES`. The order of the prompt is an invariant, so this is a move and never an edit.

### S5. Two repeats in the orchestrator (~50 lines, low risk)

Done 2026-12-29: `sayIn`, `charge` and `toolsFor`, 28 lines net against the
50 guessed. `fireAgent` says its three through a local `tell`, since two of
them come before there is a fire and one after it has failed. No prompt text
or order moved.

- `postSystemMessage(db, broker, { project, chat, agentId, body })` is written out about ten times (`:1377`, `:1412`, `:1432`, `:1447`, `:1465`, `:1663`, `:1671`, `:2097`, `:2107`, `:2177`). Inside `createOrchestrator`: `sayIn(fire, body)`.
- `consumeBudget` and then `chargeUser` are paired five times (`:1266`, `:1397`, `:1611`, `:1622`, `:1737`). One `charge(asker, tokens)` also means nobody can write half of it.
- `createToolset` is built twice with the same options (`:1720`, `:1974`).

### S6. The story and adventure editors (~200 lines, medium risk)

This belongs to the review of lower-level abstractions, so only the sites are given.

- The largest twins: controls (`public/adventure-form.js:241`, `public/story-form.js:410`), `loadWords` and `saveWords`, the save itself, `saveSoon`, and the guide's skipped set (`adventure-form.js:453`, `story-guide.js:116`).
- `public/plan-editor.js` already does this for three editors. B3 is what the copies cost: one was fixed and the other was not.
- `loadStory` (`public/story-form.js:145`) writes out by hand what `readEditorFile` does for the adventure. `loadAchievements` (`public/achievements-form.js:82`) does too. Moving both is ~30 lines and stands alone.

### S7. Smaller repeats

Done 2026-12-29, all eight: 32 lines net against about 107 guessed — each
fold pays for its own name and comment, and the two account scripts came out
even. `paper` takes the world and the colour, not the context alone; the
account finder is `accountOf` in `bin/env.js`.

| what | sites | smaller shape | saved |
|---|---|---|---|
| `copyLink`, word for word | `public/overview.js:76`, `public/search.js:225` | export one | 8 |
| `pausedPlan`, `draftPlan`, `queuedPlan` | `server/plans.js:45`–`64` | `newestPlan(db, chatId, status)` | 12 |
| `{ ...p, status: 'todo', message_id: null, note: null }` | `server/plans.js:27`, `:92`, `:110` | `fresh(p)` | 3 |
| `project.updated` written by hand | 9 in `server/routes/projects.js` (`:475` on), 2 in `routes/agents.js` (`:168`, `:224`) | `projectUpdated(ctx, project)` | ~40 |
| opening a request to DeepSeek | `server/llm/deepseek.js`, `complete` (from `:219`) and `stream` | `post(body, controller, signal)` | ~20 |
| the grid behind a plan canvas | `public/track-form.js:90`, `public/world-form.js:84` | `paper(ctx)` in `plan-editor.js` | 8 |
| finding the account | `bin/deluser.js:33`, `bin/restoreuser.js:34` | one helper in `bin/` | ~8 |
| the slug: derive, check, taken | `server/routes/projects.js:219`, `:582` | `freeSlug(ctx, body, name)` | ~8 |

⚠️ `complete` and `stream` differ in one message: only `complete` says it did not answer in time. Keep that.

### S8. `server/db.js`, 1,050 lines

Seam: `schema.js` (the `CREATE`s and the columns), `migrations.js` (the one-time moves), `db.js` (`openDb`, `tx`, the helpers). After R1 the second file is nearly empty, so do R1 first.

### S9. Comments over the wrong code, or describing what is gone

Done 2026-12-30. The first four were as said, and each comment is over its
own code now. The fifth was stale as well as misplaced — it drew the editors
dialog as two sides with a button between — and is gone. Two had already
been fixed. "Crew tab" was in eleven comments, not two; all say page. ⚠️
Left: "the rail" in the present tense in about a dozen comments
(`files-tab.js:4`, `level-form.js:9`, `track-form.js:6`, `scoreboard.js:3`
and `:56`, `story-guide.js:12`, `tweaks.js:34`, `main.js:923`, `:928` and
`:1405`, `dialogs.js`, `drawing.js:67` and `:612`). Each needs somebody to
say what took the rail's place there, which is not a word swap.

- `server/db.js:210`–`215`: the studio-wide budget, over `mentions`.
- `server/db.js:595`–`600`: a message's chat, over `admin`.
- `server/db.js:796`–`806`: `updated_at`, over `stage`.
- `server/routes/projects.js:57`: `lastSaid`, over `recentSaid`.
- `public/dialogs.js`, about `:1085`: the authors dialog, over Draw one and `studio`.
- `public/story-form.js:14`: "Explicit Save, like every editor here". It saves itself, and `:319` says so.
- `public/achievements-form.js:247`: "the rail's default summary". The rail is gone.
- "Crew tab": `public/main.js:87`, the head of `public/wardrobe.js`.

## Re-model

### M1. What the centre shows is one thing kept in five fields (`public/main.js`; M)

- Now: `S.wardrobe`, `S.person`, `S.decorations`, `S.project` and `S.place` exclude each other, and nothing says so. The order is a chain of ternaries, in `render` (`:1622`), in `sidebar.js:131`, in `followUrl` (`:915`–`932`) and in the address.
- `openProject` has to close three of them by hand. Every opener has to call it first, and paint nothing in between.
- Better: `S.page = { kind: 'place' | 'project' | 'wardrobe' | 'person' | 'tree', … }`, set in one call by `openPage(page)`. Each kind has one entry: `render`, `url`, `leave`.
- A new page is then one entry. ⚠️ Touches the address rules (spec/ §17) and its tests. No migration.
- ⚠️ The bug where the menu flashes before the wardrobe is in this same path. Fix that small first.

### M2. Leaving a project is three hand-written lists of resets (`public/main.js:1039`–`1135`; S)

- Now: `openProject` resets some fields before it asks the server, some in the branch for nothing open, and others in the branch for a game. The lists differ. `S.look`, `S.controlsVerb` and `S.controlsKey` are cleared only on the way *into* a project.
- Better: `Object.assign(S, noProject())`, in one place, after the server has answered. That fixes B5 too.

### M3. The bell is one choice stored as two booleans (S, with a migration)

- Now: the client has `on`, `mentions` and `off`. The wire and the row have `announcements_only` and `mentions_only`, of which both-true means nothing.
- Sites: `server/db.js:829`, `:832`; `server/notify.js:30`–`66`; `server/routes/push.js:46`; `public/notify.js:133`.
- Better: one column, `hears`: `all`, `mentions` or `announcements`. ⚠️ An already open tab still sends the old keys, so the route reads both for a while.
- Touches `test/push-fanout.test.js` and `test/notifications.test.js`.

### M4. What a room is, is two booleans (M, with a migration)

- Now: `chats.bots` and `chats.builder` give three real kinds: humans only, a builder room, a room for people's helpers. Builder without bots means nothing.
- Read in `server/chats.js` (`takesHelpers`, `assertBotsAllowed`), `server/builder.js`, `server/routes/projects.js`, `server/routes/messages.js`, the orchestrator, and four client files.
- Better: `chats.kind`. ⚠️ `Humans only` is a promise kept at one door (spec/ §12), so its tests come first. Worth doing only when a fourth kind is wanted.

### M5. Sizing still speaks its old words inside (S)

- `server/agents/orchestrator.js:1616`, `:1618`, `:1625` fall back to `size: 'small'`. `parseSizing` and the glossary say `reply`. `server/agents/sizing.js` still turns `small` and `big` into the new words, and its head still describes them.
- Better: one word, `reply`. ⚠️ The fallback `'{"size":"small"}'` at `:1616` is sent to the model as its own earlier answer. That line changes a prompt, so it wants the prompt probe. The other two do not.

### M6. A new project's kind arrives as `d.chat` and `d.gallery` (`public/dialogs.js:224`; S)

Done 2026-12-30: `what`, set by all four openers, with a test that each of
the three sends its own kind.

- Better: `{ kind: 'new-project', what: 'game' | 'chat' | 'gallery' }`, which is what the server is sent anyway.

## Looks wrong, is right

- Files in the system prompt and not on the last message; notes and masked traces in odd places: prompt cache, measured (spec/ §8, §14).
- The sizing ask comes last, after attachments: ahead of them it was swamped (spec/ §8).
- `tx` refuses to nest: `node:sqlite` has no nested `BEGIN`.
- Users are never deleted, only marked: messages and commits carry their names.
- `chats.archived` is ignored: a chat with the bit from before reads as not archived (spec/ §11).
- `editorConflict` is a function, and `game-types.js` reads its hooks late: circular imports.
- The preview's frame lives outside the rendered tree: moving it would reload the game.
- `tok-*` and `tint-*` look unused in CSS: they are built from strings.
- `modeFromOld` in `main.js`: old links are in people's messages and must open.
- The two login routes look alike (`server/games.js:369`, `server/routes/auth.js:48`): different accounts, cookies and answers. A shared one would blur the two origins.
- Moving and duplicating a file look alike (`server/routes/files.js:50`, `:151`): one asks about joy, the other about capacity.
- An unknown address still pays for a password check: otherwise the timing says who has an account.
- `projectPublic` makes about eight queries a project: fine at this size.
- `POST /api/projects/:slug/chats` has no button in a game: extra rooms from before still work, and the route is allowed on purpose.
- The adventure stage renders on a picture's load only when the size is news: without that it looped 1,100 times a second.
- Constants that look unused in `public/templates/` and the story art's examples: they are game files.

## Things that look like bugs

**All seven were real, and all are fixed (2026-12-29), each with a test.**
B1's leftover rooms are folded into the gallery's one room at boot. B3 went
with the four editors' loading and saving, which is one thing now
(`holdFile`, `public/editor-file.js`) — as is the title-words half of S6.

- ⚠️ **B1. A gallery grows a helper room at the next restart.** `intoChats` (`server/db.js:854`) runs at every boot over every project that is not a design or the announcements, so galleries are included.
  - Shown by experiment on a throwaway database: a gallery with only `Humans only` was reopened and had a second room, `Building`, with `bots = 1` and `builder = 0`.
  - `takesHelpers` is true for that room, which breaks *no helper is ever in a gallery's room* (spec/ §12).
  - Fix: only `p.kind = 'game'`, or a gallery named as an exception. Existing galleries already have the extra room, so it has to be taken out where nobody has spoken in it. `test/galleries.test.js` never reopens its database, which is why it is green.
- **B2. Build it is checked against the wrong person's tokens.** `fireAgent` (`server/agents/orchestrator.js:2087`, `:2106`) asks whether the last person to *speak* has tokens. Only later does `runQueued` (`:1852`) charge whoever *pressed*.
  - Robin is out of tokens and spoke last. Sam presses Build it. The room says Robin has used up today's tokens, and the plan stays `queued`. The next message in that chat then builds it instead of being sized.
  - The other way round, Sam is out and Robin is not: the first request runs on Sam's empty allowance.
  - From reading, not run.
- **B3. Unsaved story and achievement edits are lost if the read back fails.** `loadStory` (`public/story-form.js:160`) and `loadAchievements` (`public/achievements-form.js:89`) take the parked copy out *before* reading the file. If the read fails they return, and the copy is gone, with nothing said.
  - A story is parked only when its save failed, so a bad connection is the usual case for both halves.
  - `adventure-form.js:104` and `plan-editor.js` take it out after the read. Fix: move one line in each. From reading, not run.
- **B4. A helper that could not be deleted says nothing.** `public/dialogs.js:1721` ignores the answer to its DELETE and closes.
- **B5. A project that will not open leaves the one behind it half closed.** `openProject` resets every editor and the achievements (`public/main.js:1039`–`1046`), then asks the server. On a failure it returns, with `S.slug` still the old game and `S.story` null.
  - Follow a dead link, or lose the connection, from inside a visual novel: Write then says *Reading the story…* until the game is opened again. From reading, not run.
- **B6. A room named `Just us` is renamed at every boot.** `server/db.js:756` cannot tell the old default from a name somebody chose. Goes away with R1.
- **B7. Two sentences name places that are gone.** `public/dialogs.js:1408` sends people to "the Crew tab of the left sidebar"; it is a place now. `public/dialogs.js:303` says Unarchive is "in the same ··· menu"; a game has no `···`, and its choices are on the Overview.

## Unverified

- Whether every `CREATE TABLE` could take its later columns without a rebuild on somebody else's existing studio.
- Whether production has booted current code, which R1 rests on.
- Not read closely: `drawing.js`, `chat.js`, `level-form.js`, `catalog.js`, and the tests as tests. This page says nothing about useless ones.
