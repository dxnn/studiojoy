## 12. Invariants

Tests enforce each of these.

- Every path accepted by the API resolves inside its project directory, and no
  path with a `.git`-prefixed segment is ever read, written, or served. ⚠️
- The games listener never reads the `session` cookie — the `player` cookie
  is the only one, it resolves only `player_sessions`, and neither origin's
  token means anything to the other. It serves nothing but a project's own
  files — its `index.html` with where its save is kept in front of it — the
  catalog, the wrapper — that project's own `index.html` with a script in
  front of it — a live listing of its `assets/`, the scoreboard and
  achievements, and the pictures of gear (`/_gear/:id`, for the makers'
  avatars on the catalog); its writes are scoreboard, personal-best,
  achievement, save and waiting-list rows, and the minute a room's tick
  adds to a piece of gear (`gear_owned.xp`, §3) — which no request asks
  for: bounded tables, never a working tree. ⚠️
- The games origin never says an account's `display_name` — only its
  `alias`, on every board, page and answer about a person — and has no route
  that changes either (§3, §7). ⚠️
- The preview is never on a board: the preview player answers a score or an
  achievement posted with `fetch` or `sendBeacon` inside the page, and those
  requests never reach the games origin (§6).
- Joy is made in two places. By holding an achievement of a published game:
  paid up to what the chips on it give, never twice, its editors included,
  in the transaction that writes the `achievements` row or tops one up. And,
  since 2026-12-21, by a **decoration**: 10 in the transaction that makes
  it, five a person a season, and what an admin awards one that is not their
  own (`server/decorations.js`). Chips are made in two (since 2026-12-28):
  the weekly grant, which stops at a stash of 50, and a step of a **quest**,
  paid once in the transaction that writes its `quests` row and landing past
  the 50. An achievement gives 50 joy at most, whatever is on it. All are
  `ledger` rows and nothing else — no file holds any of them (§3). ⚠️
- A quest is counted from what the studio holds — rows, and files the
  editors write — when its owner asks, never from a press that says it was
  done. The one row written for a quest's sake (`doings`) is the client's
  word and is once a person a game (§3).
- The robot plays only in the preview: a game's `js/robot.js` is put on the
  page by the preview's wrapper alone, never by a game's own `index.html`
  served to a player, and its rolling savepoints never replace the person's
  pin (§6).
- An `achievements` row is never deleted by any route, and the definitions
  behind it live only in the game's `config/achievements.js`, read per request
  and never in a table: removing a definition hides its rows, it does not drop
  them. ⚠️
- A `signups` row is never an account and never deleted: only an admin's
  approval makes the account, with game access only, and a decision is
  columns on the row. ⚠️
- No HTTP response reports a successful file mutation before its bytes are on
  disk, and none but a save's before its git commit has landed. A save's
  commit is the project's *pending commit* (§5): it lands on the idle timer,
  on the client leaving, and always before any other author's commit, any
  helper's fire, and any move, restore, rollback, fork or archive — so no
  commit ever carries another person's uncommitted work, and no history read
  that writes misses one.
- At most one write+commit runs at a time per project.
- Taking somebody out of the studio deletes no row. Their sessions go — both
  kinds — and `users.deleted` is set; every path that grants access minds
  that bit, and every rendered name does not, so the removal is undone by
  clearing it. `studio_access` is read on the same access-only line. ⚠️
- A `messages` row never has both `user_id` and `agent_id` set.
- No reasoning trace is ever written to `messages.body`, to a receipt, or
  replayed into a later fire. Within one fire a capped trace is handed on
  once, as text on a user turn — to the same turn's retry, or to the sizing
  call — and the receipt's prompt keeps a placeholder where it rode (§8).
- No picture's bytes are ever written to a receipt either: `look_at` and
  `look_at_game` put one on a `role: 'tool'` result inside a fire, and the
  receipt's prompt keeps a placeholder beside the label it rode with (§8, §14).
- A **shot** commits nothing. Like a score, it is a row — one per project,
  replaced — so seeing the game never moves a version, restarts a preview or
  enters history (§3, §8).
- An image never rides the system prompt. The API refuses one there (§14), so
  the ambient file block names a picture and `look_at` shows it.
- Every chat in a game is the humans' or a builder room, and a builder room
  holds the builder and nobody else: one rule, `takesHelpers`, refuses every
  other helper there at the attach route and at a mention alike; no route
  puts the builder in a chat project or takes it out of its room, and nothing
  edits or deletes its row. A chat project's helper has no tools, so tools
  are the builder's by construction (§3, §8).
- An agent message never makes an agent eligible to respond.
- An agent whose `cooldown_until` is in the future cannot post a message.
- `studio_state.tokens_used_today` is monotone non-decreasing within a UTC day,
  and `budget_reset_at` is always strictly in the future of the value used to
  compute it.
- An archived project rejects every write with 409, while its game stays
  publicly served. Only its originator can archive it, never while it is
  published, and only its originator can unarchive it (`npm run unarchive`
  is for the game whose originator has been removed).
- A project's git repository has at least one commit from the moment the
  project exists.
- A game's `type` is written at creation and changed once after, by Make it,
  from `'design'` — never by a file write. A game in Game Design has no
  builder room until then, and a restart does not give it one (§3, §6).
- The sweep adds a core library a game lacks and raises every one it holds,
  and never adds an extra; an extra reaches a game only from Make it — its
  template's `libraries`, or the design's own — or
  `POST /api/projects/:slug/libraries`, named by
  key against the studio's own index, the bytes always the studio's.
- A template and a control scheme reach a game by Make it alone, each named
  by key and checked before anything touches the disk; `POST /api/projects`
  refuses both (§6).
- A room (§7) takes nobody who is neither signed in nor holding that room's
  own invite, no `Origin` but the games listener's own, and no game that
  does not hold `studio/multiplayer.js`; the id on everything a seat says
  is the seat's; nothing a room holds is a row, and nothing in the door, a
  message or the tick can throw past it (§7).
- A guest (§7) never makes a room, never wears a name somebody in the room
  or any account's alias has, earns no minute, is never told the invite,
  and is put out a minute after the last account leaves. The invite is in
  an account's welcome and `GET /api/playing`, and on no page or route of
  the games origin. A guest talks as an account does (§7).
- A room's host (§7) is one seat in it; the place is taken only from a host
  who has done nothing for two minutes, and a seat that has done nothing
  for ten is let go. What a seat did is what its library says its player
  did, once it has ever said so, and anything it sent until then.
- A piece of gear's level moves only by the rooms' own minute — an account's
  seat that did something, in a room with somebody else — and never by a
  route (§3).
- A chat has nothing on disk: no directory is created for it, every route that
  would reach one answers 409, and the games origin answers 404 for its slug
  even if a directory with that name exists. ⚠️ The same holds for a gallery,
  and both are asked as `hasTree` (`kind === 'game'`), never as
  `kind !== 'chat'`, which read a gallery as a game the day it came.
- A gallery's media is reachable only through a gallery that shows it: no
  route takes a bare hash. No helper is ever in a gallery's room. ⚠️ Through
  a restart too: the boot step that gives a game its `Building` passes a
  gallery by (`intoChats`), which it did not until 2026-12-29 — every
  gallery got a helper-taking room at the first restart after it was made.
  Those rooms are folded into the gallery's one room at boot
  (`intoOneRoom`, as a chat project's are): what was said in them moves, in
  the order it was said, with its mentions and plans; a helper that was in
  one is let go; and the room that is left keeps its own name and `bots = 0`.
- A write — anything but a GET or a HEAD — is answered only when it is the
  studio's own page's, on the browser's word (`Sec-Fetch-Site`), and never
  from the games origin or an origin of `null` in a browser that does not
  say (`forgedWrite`, §7): LLM-written game code runs there with the
  studio's cookie attached.
- An editor of a whole game holds its file through `holdFile`
  (`public/editor-file.js`), never a copy of it: work parked on the way out
  of a game outlives a read that fails; an edit made while a save is on its
  way is still unsaved when it lands; saves go one at a time, and ⚠️ none
  but the answer goes while somebody is asked which to keep — the field
  under the dialog loses the focus at every render, and an editor that
  saves itself sent a refused PUT each time.
- The media store is never changed and never deleted from by the studio, and
  takes nothing whose first bytes are not one of its kinds (§4).
