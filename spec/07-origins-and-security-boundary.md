## 7. Origins and the game-code security boundary

⚠️ Game code is written by an LLM and served to the public. If it ran on the
studio's origin, its JavaScript could call `/api/*` with the operator's
session cookie and delete every project.

So the studio and the games are served on **separate origins** by two
listeners in the same process. `localhost:8100` and `localhost:8101` are
distinct origins to the browser: `fetch('/api/…')` from a game hits the games
server (which has no such route), each origin gets its own `localStorage` — so
games keep working save state, which a `CSP: sandbox` approach would have cost
— and no studio response is *readable* from a game, because the studio sends
no `Access-Control-Allow-Origin`. There is no CORS configuration here to
loosen, and adding one is what would turn a blind write into a read.

⚠️ That one `localStorage` is *every* game's, since every game shares the
games origin: three games that copied the same code kept their progress
under one name, `vroom_save`, and wiped each other's (2026-11-20). So a game
keeps its save with the **saves library** (`studio/saves.js`), which keeps
it under a name of the game's own — the preview's under another — or, for a
signed-in player, in the studio's `saves` table through `PUT /_saves/:slug`,
handed back inside the page itself (§6). Every game's page is served with
the library loaded first, and the library gives the page a `localStorage` of
its own, inside its save: a game written before it is moved off the shared
one without an edit. A game's code can still write any game's save for its
player, as it could the shared storage before — a game already speaks for
its player.

⚠️ What two ports on one hostname do **not** buy is a withheld cookie.
Cookies are not port-scoped (RFC 6265 §8.5), so a session set for `localhost`
is sent to `localhost:8101` as well; and `SameSite` keys on scheme plus
registrable domain while ignoring port, so `:8101` → `:8100` counts as
same-site and `Lax` does not restrain it. Game code therefore cannot read the
studio API, but it can reach it with the operator's session attached. Three
things bound that today: the games listener has no route that reads the
`session` cookie — the one cookie it reads is its own `player` cookie, which
resolves only `player_sessions` — so a replayed studio session drives nothing
there (tested); `readJson` answers 415 to
any body not declared `application/json` (tested), so a forged `POST` either
carries a CORS-safelisted type like `text/plain` — sent without preflight,
bounced before its handler runs — or declares JSON and needs a preflight the
studio never grants; and every other write method (`PUT`, `PATCH`, `DELETE`)
preflights regardless of its declared type.

⚠️ This section said until 2026-12-29 that the one `POST` reading no body
was logout. There were eleven more — approve or refuse a signup, cancel a
reply, mark seen, commit, a gallery's original back and its new share link,
Build it, archive, unarchive, add to the collection — and a form on a game's
page archived its player's game, in a test. So a fourth thing bounds it:
`forgedWrite` (`server/http/origin.js`, asked in `app.js` before any route)
answers 403 to a write — anything but a GET or a HEAD — by two rules, the
strict one wherever it can be asked.

**Strict** (2026-12-29): where the browser says where a request came from,
a write is the studio's own page's or it is refused. That is
`Sec-Fetch-Site`, which every current browser sends (Safari from 16.4), no
page's script can set or take off, and a proxy passes on like any other
header: `same-origin` and `none` (a person, not a page) pass; `same-site` —
a game, or any other program on the operator's domain — and `cross-site`
are 403, whatever `Origin` reads as. ⚠️ Not *Origin must equal Host*, which
was the first idea: the studio does not know its own address, and behind a
proxy that rewrites `Host` that rule refuses every write there is, sign-in
included. This one has no address in it.

**Narrow**, for a browser that sends no such header — an iPad that stopped
at Safari 15: a write whose `Origin` is the games origin's host, or `null`
(a sandboxed frame, a `data:` page), is 403 (tested, on a studio told its
games origin and on one that derives it). On such a browser alone, a page
on another hostname of the *same* site is held by nothing here and can
still drive a body-less `POST`.

A request with neither header passes — a script, a test. A page on another
site is held by `SameSite=Lax` as well. Seen in Chromium against a
throwaway studio: the studio's own writes pass, and a body-less archive
sent from a game's page and from a third origin on the same site both came
back 403 and archived nothing. ⚠️ Never seen in Safari.

⚠️ Player sign-in put a password form on the origin that serves LLM-written
code, and that is the new edge of this boundary. A game is same-origin with
the catalog, so left alone it could iframe `/` — or script a window it
opened onto it — and read the form as it is typed, and for a studio person
the password typed there is the studio password. Two headers on the catalog
close both hands: `Content-Security-Policy: frame-ancestors 'none'` (the
studio frames games, never the catalog, so nothing legitimate breaks) and
`Cross-Origin-Opener-Policy: same-origin`, which severs the opener handle so
`window.open('/')` from a game hands back a window it cannot touch. What a
game *can* still do is drive the authenticated routes with its player's
cookie — post a score as them, earn them an achievement, write their save,
sit them in a room (below), read their alias at `/_me`, log them out —
which is the accepted floor: a game already speaks for its
player, and the token opens nothing anywhere else. The player cookie is
`HttpOnly`, `SameSite=Lax`, `Secure` in production, `Max-Age` 90 days, like
the studio's but expiring (§11).

⚠️ **The games origin never says an account's name — only its alias** (§3).
The boundary is drawn in the data rather than in each page: what this origin
knows of a signed-in player is an id and an alias (`playerForToken`), board
rows hold the alias, and the players page joins aliases, so there is no name
here for a page or a game to leak. The studio says the name, as it always
did. The floor above is also why an alias is changed only on the studio
origin: a route here would be one more door every game could drive with its
player's cookie, and *rename this player* is not a door to leave a game. A
test walks every answer this origin gives about people and looks for the
name in each (`test/alias.test.js`). `robots.txt` asks every crawler to stay
out, since an unlinked hostname is in certificate logs all the same.

⚠️ **A gallery shared behind its link** (§3, `galleries.share_token`) is the
one thing this origin serves that is not a game's or the studio's own: the
page at `/_g/<token>` and each of its files at `/_g/<token>/<hash>`. The
token is the whole of the lock — 128 random bits, as a session's — so both
routes look it up on every request and a link replaced by *Make a new link*
or ended by *Stop sharing* is a plain 404 for the page and every file at
once. A hash reaches a file only through a gallery that shows it now, as in
the studio — but less (`sharedMediaIn`): what the page shows, and the
original, which the viewer's *Original* link opens, ⚠️ only when it is
**clean** (§4, `media.clean`). Every picture is cleaned before it is stored
and every movie and song is when there is ffmpeg, so a phone's GPS reaches
nobody through a link; a movie added with no ffmpeg keeps its metadata, and
behind the link its original is neither offered nor served. What is shown is
served whatever it is — it is the page. No cookie is read and nothing is written. The page wears the
catalog's two headers, `no-store` and `X-Robots-Tag: noindex, nofollow`;
the files `no-store` and `CSP: sandbox`, since a cached copy would outlive
the link. Its cards open as the studio's do — one thing big in a dialog,
its name and all its words under it, ‹ and › round from end to start,
Escape or ✕ back — from a few lines of the page's own script. It names nobody — not a name, not an alias: a link travels
further than the people it was sent to. It wears the gallery's four colours
as the studio does (§6, `pageLook` in `public/look.js`, which the server
reads too): ⚠️ the page's words are light, so a Background picked white is
worn as a dark shade of itself and the Bright colour, which the gallery's
name and each thing's are written in, as a pale one — until 2026-12-23 the
Background was worn as picked, under those words, the names were written in
the Main colour, which may be navy, and the Bright colour did nothing. With
none picked the page is the catalog's own, and wears no Bright colour: that
one unpicked is gold, which is a number's.

⚠️ Nor is the cookie scoped to the game that is open. Every game shares this
origin, so game A can post to game B's board as its player — and no credential
kept in the browser could have been scoped either, since game A could as well
have asked for game B's token. The row names the player, not the game's
author; the answers are clearing that board on its Scores page — whole, since one
row has no route (§6) — and `npm run deluser -- <email> --scores` for the
player, and the only real scoping would be an origin per game, a deployment
change nobody has needed (ideas/scoreboard-trust.md).

⚠️ **A room is the one thing this origin keeps open** (`server/rooms.js`,
since 2026-12-21): a WebSocket at `/_rooms/<slug>?room=<name>&max=<n>`, taken
on the games listener's `upgrade` and nowhere else, which is how a game is
played together over the network. `server/ws.js` is RFC 6455 by hand — the
studio has no runtime dependency — text frames only, checked against the
RFC's own examples. Three doors, all on the handshake, each tested:

- **Signed in, or holding the room's own link.** The `player` cookie, as
  every write here; or, since 2026-12-31, the room's **invite** — a key
  made with the room — which lets somebody with no account in as a
  **guest** (below). With neither, told `sign-in` and closed (4401), so the
  lobby can say why: nobody plays with a stranger nobody here asked.
- **Its own origin.** A browser sends `Origin` with every WebSocket and no
  preflight, and the cookie rides along, so a page anywhere could otherwise
  open a room as its visitor. An `Origin` that is not this listener — the
  request's own `Host`, the forwarded one behind a trusted proxy, or
  `GAMES_URL` — is a 403, and so is none at all.
- **A game that asked.** The game holds `studio/multiplayer.js` on disk, so
  a room exists only where a person added the library (§4): a 404 for a
  chat, a gallery, and every game without it.

The studio **keeps** the room and runs none of a game's code: who is in it,
in the order they came, the first of them its **host** (until they leave or
the place is taken from them, below); what each player
last said of themselves; what the room shares; and the order two changes at
once landed in, which is the order everybody is told. A player's own state
is theirs alone to change — the id on every message is the seat's, never the
sender's word — and what the room shares is anybody's in it, since a game
already speaks for its player. What a player `send`s is passed on and never
kept. Every dimension is bounded: 16 seats a room, 32 rooms a game, 400
sockets in all (past that, `busy`, 4429); a message 16 KB, a player's own
state 4 KB, a room's 64 KB, a name in either 40 letters — a change that
would pass one is refused whole and said (`oops`), not cut; 80 messages a
second with a burst of 120, and 32 KB a second with a burst of 128 KB — a
whole room's state twice over, counted as bytes on the wire — past either
of which they are dropped, and whoever sent them told so, a second apart
at most (`oops`). ⚠️ A dropped one may be state, so the library holds
itself under both — 60 messages and 24 KB a second, state that does not
fit waiting on the page (§4) — and is told when something of its own is
not coming back; the `oops` is for whatever else is talking. ⚠️ The limit in bytes is what
keeps a room together: every message is passed on to every other seat, and
a reader a megabyte behind is let go as not reading (`server/ws.js`), so
counting messages alone, one seat sending the biggest it may as fast as it
may emptied its room of everybody else. A browser's ping is answered five
times a second and no more — a page cannot send one, so a stream of them is
something else talking, and the socket is closed (1008); one seat an account a
**game** — not a room, or one account could sit alone in all 32 — a second
tab taking the first's (`elsewhere`, 4410), though a room that is full is
said first, so nobody gives up a seat for one they were never getting; a
ping every 25 s, and a seat that has not answered by the next is let go;
an account taken out of the studio is out of its seat within the minute; a
room nobody is in is kept 60 s — a reload is not the end of a round — and
then forgotten, or sooner when the game is at its cap and somebody needs
one. A room's name outlives it, so every welcome says which making of the
room this is (`born`, the process's start and a count, shared by no other
room): asked for again by name, a room made since answers with nothing in
it, and the library has to know that to set it up again (§4). ⚠️ All of it is memory: a restart ends every room, which is every
deploy. An unnamed room is the first `open-<n>` with a seat; a named one is
whatever its link says. So a game has one room, `open-1`, which is where its
address leads, until that is full. ⚠️ A **playtime** is played there too
(Dann, 2027-01-01: *any way someone joins they end up in the playtime*): it
had a room of its own, `play-<id>`, until then, and whoever opened the game
some other way was not in it. A link to one of those is read as no name at
all (`OLD_PLAYTIME`), so it leads to the game's room and makes none beside
it.

⚠️ **Away** (since 2026-12-31; a tab left open held a room, and its host's
place, for hours). The room keeps when each seat last **did something**
(`seat.last`), and two things follow from how long ago that was:

- **Two minutes, and the host's place is for the asking** (`HOST_AWAY_MS`).
  Everybody is told the host is away, and told again when they are back;
  meanwhile any other seat that sends `{ t: 'host' }` is the host. Taking it
  changes nobody's place in the order. When a host leaves, the place passes
  to the first seat that is not away itself, and to the first seat when all
  are. A guest may ask as anybody may: one left alone is the host already.
- **Ten minutes, and the seat is let go** (`AWAY_MS`): told `away`, closed
  (4408), and theirs again for the asking. This is what empties a room
  nobody is at — and so ends it, and its link, a minute later.

⚠️ What counts as doing something is the player's, not the game's. From its
version 5 the library says `{ t: 'here' }` on a key, a press, a pointer
moved or a gamepad, at most every 20 s, and once on coming in; a seat that
has ever said it is measured by that alone (`seat.tells`), because a game's
own messages go on with nobody at the screen — the host's most of all,
whose page runs the clock. A seat that never says it is an older library,
and anything it sends counts, or its player would be let go mid-game. ⚠️ So
a host on an older library whose game keeps sending is never away, as
before; and a seat on one that is let go is told a reason its library does
not know, which it shows as *Finding the others…* until the page is
reloaded. Saying `here` falsely keeps a seat its own place and gets it
nothing else. ⚠️ Whose the room is and whether they are away travel as
`{ t: 'leave', id: null, host, away }` — a leave of nobody — because that is
where every version of the library reads the host from: a page from before
hosts changed hands would otherwise go on running its clock beside the new
host's. A real leave and the welcome carry `away` too.

⚠️ **A guest** (since 2026-12-31) is somebody with no account, let into one
room by its link — `<games>/<slug>/?room=<name>&invite=<key>`. The key is
128 random bits, made when the room is and gone with it: there is one link
a room at a time, none before somebody signed in has made the room, and no
standing link to a game. It is told to the accounts in the room (their
welcome's `invite`, which the lobby's *Copy the link* hands on) and to the
studio (`GET /api/playing`, §6) — never to a guest, and never to the
catalog or `/_playing`. A guest is less than an account in everything but
talking:

- **A name and a colour.** The name is typed, held to an alias's length and
  characters (`server/alias.js`), and one already worn in the room or by any
  account's alias is given a number, so a guest cannot pass for somebody
  here. The avatar is no gear, in one of eight colours, by turn.
- **An id below zero**, counted down per process, so no guest is ever an
  account's id to a game, and a score, an achievement or a save posted by
  one has no player to land on — those routes read the cookie, which a
  guest has not.
- **Never the one who makes a room**: the room has to be there, with its
  key. So 4404 `ended` is the answer to a key that is wrong, a room that is
  gone, and a game that never had one, alike — compared in constant time.
- ⚠️ **Voice, as an account has** (the operator's choice, 2026-12-31: a
  guest is somebody invited; for its first day a guest had none). Where
  voice is on, a guest's welcome carries the same servers, and they are
  rung and ring like anybody — so a guest and whoever they talk with learn
  each other's network addresses. Whoever hands on a link is choosing that.
- **No gear minutes**, and not counted as somebody watching: when no
  account has had a seat for a minute (`unwatched`), every guest is told
  `ended` and put out, and the key lets nobody new in meanwhile. A guest is
  away, and let go, as anybody is, and comes back by their ticket.
- **A ticket** brings a guest back as themselves — a reload, a dropped
  connection — kept by the page in `sessionStorage`; without it the same
  name is somebody new. At most 64 guests are ever made for one room
  (`GUESTS_A_ROOM`), told `full` past that.

A name the door will not take is `guest` (4403), and the lobby asks again.
⚠️ Nobody can put one guest out, or swap a room's link for a new one, short
of everybody leaving: a link passed further than meant is answered by
starting another room. The catalog takes `?next=` — a game's own address
and nothing else, matched whole — so *Sign in* in a lobby comes back to the
room signed in, as the account.

What is **accepted**: whoever makes a room says how many it seats, so a
signed-in player with a hand-made request can make a game's room the
wrong size before anybody arrives, as they can post any score — a game already
speaks for its player, and the accounts are ones an admin let in. For the
same reason a game's code can sit its player in another game's room and
keep them busy there, which is how a piece of gear's minutes (§3) could be
run up without playing: so a minute is an **account's**, one however many
rooms it is in, and a level buys nothing.

⚠️ **Who is playing is said to nobody signed out.** The catalog is public,
and a card's *playing now*, a game's next playtime and the catalog's
*Playing now* list of rooms and the aliases in them all say when the people
here — kids — are online: each is on the page only for a signed-in player
(`server/games.js`), who is somebody an admin let in, and `/_playing`, the
list's own route, answers anybody else an empty list rather than a refusal
that would say there is one. ⚠️ A guest is the one exception, and a narrow
one: holding a room's link, they see the aliases in *that* room while it
lasts, and nothing else on this origin changes for them — the catalog they
would be shown is the signed-out one.

⚠️ Three things about a socket taken off the listener by hand, each a way
to take the studio down or fill it up otherwise (`test/ws.test.js`): Node
hands an upgrade's socket over with **nobody listening for its errors**, so
it is listened to before anything is written — a peer resetting mid-refusal
is otherwise an error nobody heard, which ends the process; the listener's
sockets are **half open**, so one that has been refused or said goodbye to
is destroyed two seconds later rather than left for a peer that never hangs
up; and the door, a message and the rooms' tick each **catch what they
throw** — they are event handlers, where a throw is the whole studio's.

⚠️ **Voice is the operator's switch** (`VOICE_ICE_SERVERS`, §13), on unless
it says `off` (since 2026-12-21, the operator's call; it was off unless
set). Talking is WebRTC, browser to browser: the room passes two players'
introductions along and never hears a word, but each of the two learns the
other's network address — which is why it is a switch at all. ⚠️ Everybody
in a room is somebody an admin let in or, since 2026-12-31, a **guest**
somebody here handed the room's link to (above), and a guest talks. Unset, no server is named,
so nobody outside the studio is told anything and two players find each
other only on one network; a list in the variable names the servers that
help across two, and each of those learns its talkers' addresses too. So a
game can only ask for the 🎤; whether there is one is the studio's, and a
microphone is asked for only when its player presses it.

⚠️ **Safari has one audio session a page**, and two libraries want it. The
sound library says `playback`, so a game sounds with an iPhone switched to
silent; under that WebKit refuses every microphone (*AudioSession category
is not compatible with audio capture*, met on a desk 2026-12-27). So the
multiplayer library, from its version 2, sets `play-and-record` for as long
as its player is talking and hands back what was there when they stop.
Anything else that sets `navigator.audioSession` has to give way the same.
Held by a test that refuses as WebKit does; ⚠️ never heard in a Safari.

In production the two listeners sit behind separate hostnames
(`studio.example.com`, `games.example.com`), and `GAMES_URL` names the games
one. ⚠️ Whatever sits in front of the games one has to pass a WebSocket
upgrade through (`Upgrade` and `Connection`, HTTP/1.1), or every room is a
lobby that never finds anybody. Left unset — the default — the studio derives the games origin from each
request's own `Host`: same hostname, `GAMES_PORT` in place of `PORT`. So no
hostname is configured anywhere and the studio answers correctly at every name
it can be reached by; reached at `chunk.local:8100`, it plays games at
`chunk.local:8101`. Only the hostname is taken from `Host` — the scheme is
always `http`, the port is always `GAMES_PORT` — and a `Host` that is not a
plausible hostname yields no games origin at all, making `play_url` `null`
rather than a URL built around a guess.

Header posture:

- Studio origin: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, no `X-Powered-By`.
- Games origin: `nosniff` and `Referrer-Policy: no-referrer` only —
  deliberately **not** `X-Frame-Options`, because the studio embeds the game
  in a preview iframe. The catalog page alone adds `frame-ancestors 'none'`
  and `COOP: same-origin`, for the password form above.

No CSRF token in v0: the session cookie is `HttpOnly`, `SameSite=Lax`,
`Secure` when `NODE_ENV=production`. The content-type guard and `forgedWrite`
above stand in for it — a token would close what is left: a body-less `POST`
from another hostname of the studio's own site, in a browser too old to
send `Sec-Fetch-Site`.

Each origin is also its own installable PWA — a manifest and service worker
are scoped per-origin, so one studio person installing the studio and the
catalog gets two distinct home-screen apps, named "Unbridled Joy Studio" and
"Unbridled Joy". The studio's live at `/manifest.json` and `/sw.js`; the
games origin's at the underscore-prefixed `/_manifest.json` and `/_sw.js`
(plus `/_icons/*`), following the same can't-collide-with-a-slug convention
as `/_players` and the rest. Neither service worker caches anything —
`fetch` is a no-op in both — since there is no build step or filename hashing
to make a cache-first strategy safe, and the catalog is personalized per
request (sign-in state, live scores) so it must never be served stale. The
games origin's does nothing else at all. The studio's has one more job:
showing a *notification* and handling a press on one (§6), because a plain
`new Notification` never fires on an installed iOS PWA — so even a page in
the foreground has to go through its registration. `playersPage()` stays scriptless as before: it carries the
manifest `<link>` but does not register the service worker, which
`catalogPage()` already does for the whole origin.
