# TODO

v0 is built and green. `spec/` is the design-of-record; §15 lists what was
deliberately deferred.

- ⚠️ make the preview player take messages from the studio's origin alone:
  it checks only `event.source === window.parent`, and `/:slug/_studio.html`
  may be framed by any site, so that site can post `{tweaks}` and `into()`
  will write `location.href` or `document.cookie` on the games origin. Needs
  the games listener told the studio's origin, baked into the wrapper or
  sent as `frame-ancestors` (found 2026-11-30)
- ⚠️ a bug report still sizes as a *reply* about one time in three. The
  symptom rule took it from roughly 3-in-9 to 7-in-9 (spec/ §14), which is
  better and not fixed; a kid reporting a broken game is the commonest ask
  there is. ⚠️ Do not tune the wording against three runs an ask — that fits
  the noise. It wants a bigger ask list and more reps before another go
  — `probes/probe-prompt-eval.mjs` is that list's start (the freeze ask
  sized as work 8 times in 9 on 2026-10-06)
- ! keep a render that throws from emptying the page: `render()` clears the
  root before it builds, so one editor throwing on one game's data leaves no
  sidebar to leave by, and the address brings a reload straight back. Wants
  a decision on what the pane says instead (spec/ §17)
- tell the operator when `render()` holds a runaway: only the console of
  whoever was sitting there hears of it today (spec/ §17)
- watch what the builder does with `look_at` and `look_at_game` now it can see
  (spec/ §8). Two questions a browser cannot answer: whether a *shot* taken
  only on send is the right moment, and whether "nobody has the game open"
  comes back often enough to be worth a second trigger
- a *shot* of a game drawn in HTML rather than on a canvas — every visual
  novel has none, so the one template a kid is most likely to be looking at
  is the one a helper cannot see. Wants an answer that is not a library
- let the preview report a game that runs slowly, the way it reports an
  error: the reporter (`server/reporter.js`) times its own frames and files
  one problem when a game sits under ~24 a second for a few seconds while on
  screen, so the builder hears it from the device it was slow on. Doki Doki
  reached a frame a second on an older iPad and nobody but the person holding
  it could tell. ⚠️ iOS Low Power Mode holds every page to 30, so the line
  has to sit under that. Wants a sketch in ideas/ first
- finish ideas/planner.md's step 6. The small half: the plan card's synopsis,
  one no-tools call over the pieces' headlines when a plan of two or more
  finishes, as the card's head. The big half: sub-pieces when a piece outruns
  its budget, one level deep. Today a piece that hits a limit is marked done
  and the next builds on half a job (`runPieces`, `onLimit: 'stop'`); a
  *small ask*'s overrun is already re-sized as a plan of the rest
  (`planRest`), so this is the same for a piece, nested

- try the studio on a real phone and the older iPad: the checks a headless
  browser cannot make (ideas/device-checks.md)
- ! play a game on an iPad signed out and signed in, and check its save
  survives a reload: the saves library takes `window.localStorage` over
  (studio/saves.js), checked only in Chromium, and Safari is where that is
  likeliest to refuse
- ask the builder for the one-game chores — fixes that belong to one game
  rather than to the studio (ideas/game-chores.md)
- let a person lock a game file: the builder gets its API note, not its
  bytes, and cannot write it (ideas/api-notes.md)
- the move-and-collect template, with a map editor over `config/world.js`
  where one fits (ideas/templates.md) — the *plan canvas* is its drag half
- merge several pictures into one sprite sheet on the way into the studio
  collection — a thing's moods, angles or frames as one strip rather than a
  row each; today `Duplicate…` puts in one picture at a time (spec/ §3)
- the standard set is short of **moods**: 30 animal faces, one expression
  each, so a cast member cannot look happy and then worried. More CC0 faces
  with several moods, or the same animals redrawn — `npm test` checks the
  shape, and ⚠️ a portrait must never measure a whole multiple of its height
  or the sprites library animates it (spec/ §6)
- ! play a multiplayer game on two real phones and behind the real proxy:
  the WebSocket upgrade, a screen that locks and comes back, a full room —
  and one of them a guest by the room's link, whose ticket back rests on
  `sessionStorage`; then leave the host's alone two minutes and take the
  place, and ten and see it let go. Desktop Chromiums on one laptop are
  all it has met (spec/ §7)
- ⚠️ hear voice between two real browsers — it is on by default and nobody
  has: its introductions were watched going both ways, and nothing more —
  the headless browser here connects no WebRTC at all, a hand-wired loopback
  on one page included — and a guest talks too now, which nobody has heard
  (spec/ §4, §7)
- keep a room across a restart, or warn the players of one: every
  deploy ends every game being played (spec/ §7)
- ask *played together?* in Game Design, so a game can be born holding the
  multiplayer library instead of having it added from the Overview
- let the room's own screen start a round from Enter or a controller, so no
  game hand-rolls it: two did, on `Input.pressed("start")`, and a results
  screen's *Back to the room* — which Screens says as "start" too — began
  the next round in both
- find why Roll a ball's robot stops for good beside the second coin of its
  first level (x −3.51, z −1.49, one coin held): the same on version 1 and
  version 2 of the 3D library, so it is the template's robot or its maze
- remind a player with no studio access of a playtime: they have no
  bell to ring, and the catalog's line is all they get (spec/ §3)
- give the wardrobe's gear-name field an id: without one a render from
  somewhere else drops the caret while a name is typed (spec/ §17) — the
  decoration's had the same and was fixed
- cap how many playtime reminders one person can set off in a day: a
  playtime set, left to ring and set again is two notifications to
  everybody each time, and calling one off deletes the row a count would
  need (spec/ §3)
- let a controller drive a null-controller game's own buttons — pad and arrow
  focus-cycling with a loud focus ring. ⚠️ It cannot live in `input.js` as it
  is: a page of buttons has no frame loop to call `Input.update()`, so it
  wants a heartbeat of its own (ideas/control-schemes.md, "The sixth")
- when the shape changes, the notes at the top of `config/controls.js` still
  describe the shape the game was seeded with. Either the panel swaps that
  block for the new shape's, or the presets are made shape-neutral and the
  prose lives only in the panel — the second is smaller and loses the
  vocabulary a hand-editor wants (ideas/control-schemes.md, "Picking one")
- the pixel editor's next steps (ideas/pixel-editor.md): pinch to zoom (1);
  and selection and move, then mirror, flip, rotate and nudge (5–7)
- finish the achievements helper (ideas/achievements.md): run it live against
  a real game once, the last step of the build, and the rest is built and
  green; then make it a *microhelper*, now that the story's fill and drawn
  stand-in have shown the shape works. It wants tools, which those two do
  not, so it is the first one that is not a single request
- ask the builder to move one real game onto the signed-in scoreboard flow
  (`/_me`, `{score}` posts, the sign-in link) and see how the preamble text
  holds up in practice
- replay the in-flight reply to a tab that connects mid-fire — the server
  holds the streamed text already; a reload today shows only what arrives
  after it (spec/ §9)
- ! keep watching real plans in production. The first ones read well
  (2026-09-11), which settles the card and leaves the numbers: whether the
  pieces the sizing cuts are the right size, whether `none` pieces come out
  as good as `low` ones, and whether the small ask's 6-turn budget is right
  — a real small
  change that keeps outrunning it and getting planned means it is too tight,
  a "small" that fills it every time means the sizing is calling big things
  small (spec/ §8, `SMALL_TURNS`)
- keep the stylesheet honest on its own: a rule for a class nothing renders any
  more. ⚠️ Two ways to get this wrong, both met on 2026-09-03: a substring
  match hides a dead class behind a live *id* (`story-choice` inside
  `story-choice-0`, so nine rules read as seven), and splitting `class:`
  template literals naively calls a composed name dead (`tok-${cls}`,
  `ctl-shape${' manner'}` — 6 of 13, then 47 hits of which most were noise).
  A test that cries wolf gets ignored, so it wants the `${…}` handling right
  before it goes in
- ⚠️ before exposing this beyond a trusted group, revisit the v1 security list
  in spec/ §11: no CSRF token — a write is the studio's own page's on the
  browser's word now, and a browser too old to say (Safari before 16.4) is
  held only to *not the games origin* (spec/ §7) — in-memory lockouts,
  no rate limit outside login, and sessions that never expire or rotate
- give Knock it down levels and kinds of body it makes up, the way Roll a ball
  has them — ideas/knockdown-levels.md, three questions waiting
- give games one meaning of a level, as a library — ideas/level-editors.md
  step 2: which level a run is on and the next one, which Roll a ball and
  Tag each still say for themselves
- decide how a free-form game reaches three.js and a 3D physics engine —
  ideas/open-engines.md, three questions waiting
- read a Game Design *Something else…* answer with Jev: the answers as
  `state`, a `choice` over the eight starts and two `noul`s for the extras,
  called from the server with its key in `studio.env` (ideas/dreams.md §2)
- bring Game Design's cards back after Make it — a spec editor over
  `SPEC.md`, a different thing from the cards (ideas/dreams.md §2)
- ! push the eight archived games' library commits
  (`deploy/sync-games.sh user@host push`): their State migration went up
  without `studio/state.js`, and an archived game is still playable
  (ideas/state-migration.md)
- ask the robot whether a game is too hard: a hundred runs from the pin at
  16×, hidden, each from its own seed, summed up in one line in the rail —
  and the same hundred again after a tweak (ideas/dreams.md §4, item 5)
- let the catalog card play itself — a clip recorded while the robot plays,
  or a recorded run played back (ideas/dreams.md §4, item 7)
- undo a forged earn of joy from a terminal — a `bin/` script that writes the
  reversing `ledger` row, in `deluser`'s spirit (decided 2026-10-04)
- let the story editor open a story holding steps it does not know — a
  game's own `{ flash: true }` or `{ video: … }` line, carried through a save
  untouched — so a game like qiby-fam-days gets its editor and *Try this
  scene* back (decided 2026-10-04)
- ⚠️ move `collection_art` into *The studio's collection* gallery and make the
  shelf read galleries — only once the media store's backup has run
  (ideas/galleries.md, 5)
- link galleries to games, `Duplicate…` to a gallery, and stored assets over
  `MAX_FILE_BYTES` as config (ideas/galleries.md, 6)
- work through what is left of the two reviews of 2026-12-29:
  ideas/simplify.md (R1, what can be removed; S6 and S8, what can shrink —
  and of S3 the two dialogs still to move out; M1 to M5, what is modelled
  twice) and
  ideas/lower-levels.md (3 to 10). Their suspected bugs are all fixed, the
  file holder (1) and the gate (2) are built, and R2 to R4, S1 to S5, S7,
  S9 and M6 are done. ⚠️ An agent's
  findings: every bug checked so far was real, the rest are unverified
- make the achievements editor one of a game's editors (`allEditors`,
  `public/game-types.js`): it is loaded, parked and told of a change by
  name in `main.js` and `stream.js`, the last editor that is
- keep Tag's robots' round numbers across a change of host: the host counts
  them, so a new host's cards start the robots from nothing (games/tag)
- build the meta game in the studio: an adventure that uses everyone's
  trophies — a game is told only its own player's today, so it needs a
  second call, by alias, built with it (ideas/quests.md §7; Dann said yes
  to the call, 2026-12-29)
- let a helper help with anything, anywhere in the studio — not only a
  game's own Building — found from wherever you are. Dann wants to think it
  through first (2026-12-28)
