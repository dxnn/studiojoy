## 6. HTTP routes

Two listeners in one process, on two origins (§7).

### Studio origin (`PORT`)

All `/api` routes require a valid `session` cookie and return JSON unless
noted. A request for an unknown project slug gets 404. A write to an archived
project gets 409. A JSON body must be declared `Content-Type:
application/json` (parameters and case ignored) or the request is a 415
before its handler runs — that check is a security boundary, not hygiene (§7).

#### Auth

| method | path | body | effect |
|---|---|---|---|
| POST | `/api/login` | `{email, password}` | set cookie, return user |
| POST | `/api/logout` | — | delete session, clear cookie |
| GET | `/api/me` | — | current user, `alias` included, and `joy`, `stash`, `avatar` (`{hair, head, body, legs}`, a gear id or null each, and `versions`, `{slot: n}`, the version of each worn piece its wearer sees — every avatar anywhere carries it), and your page's `about` and `look` |
| PATCH | `/api/me` | `{alias?, about?, look?}` | your own settings, each changed only when sent, all or nothing: the alias through `setAlias` (§3), `about` ≤ 500 characters with newlines, `look` the four colours replaced whole as a *gallery*'s are. A refusal is a 400 saying why. Changed in the *wardrobe*. ⚠️ No twin on the games origin (§7) |
| GET | `/api/users/:id` | — | somebody's *person page*: `{id, display_name, about, look, avatar, joy, stash, made, owned}` — `made` and `owned` the gear they made and the gear they bought, each as the wardrobe lists it. Never an address. 404 for nobody, somebody removed, or a player without the studio |
| PUT | `/api/me/avatar` | `{hair?, head?, body?, legs?}` | what your avatar wears: each a piece of gear you own, of that slot, or null for the bare shape; a slot left out stays as it is. 404 for a piece you do not own, 400 for one of another slot. Answers the avatar |
| GET | `/api/users` | — | everyone in the studio: `{id, display_name, alias, avatar}` only |
| GET | `/api/gear` | — | the *wardrobe*: every piece, newest first, `{gear: [{id, slot, name, made_by, maker, created_at, version, owned, pinned, shows, mine}], wearing, joy, stash, price, made_this_week, makes_a_week}` — `shows` the version this person sees (`pinned`, else the newest `version`) and `name` its name |
| GET | `/api/gear/:id` | — | one piece as the wardrobe lists it, with `versions`, `[{version, name, at}]`, every one it has had, newest first. 404 for none |
| GET | `/api/gear/:id/picture?v=` | — | a piece's PNG at version `v`, cached `immutable` — a version never changes; with no `v`, the newest, `no-cache`. 404 for a version it has not had |
| POST | `/api/gear?slot=&name=` | raw PNG bytes, `content-type: image/png` | make a piece (server/gear.js): a PNG exactly its slot's size — hair 48×92, head 32×32, body 32×28, legs 32×24 — named, ≤ 40 characters. Yours at once, for nothing. 409 past five this week (since Monday, UTC). ⚠️ 415 for any other content type: a PNG declared as one needs a preflight, which a page on the same site never gets |
| PUT | `/api/gear/:id?name=` | raw PNG bytes, `content-type: image/png` | change a piece you made, its picture and name, as its next version — free, and not one of the week's five. The same checks as making one; 403 for anybody but its maker; nothing new when nothing changed. Answers `{id, slot, name, version}` |
| POST | `/api/gear/:id/buy` | `{version?}` | 20 joy for a piece somebody else made, spent to nobody, kept at `version` if one is sent and always the newest if not: 201 `{joy}` left; 400 for a version it has not had; 409 when it is yours already or the joy is short. ⚠️ The JSON body is required (415 without), so a page on the same site cannot spend joy without a preflight |
| PUT | `/api/gear/:id/pin` | `{version}` | which version of a piece you own you **keep**: one it has had, or null for always the newest. 404 for a piece you do not own, 400 for a version it has not had. Answers `{pinned, avatar}` |
| GET | `/api/decorations` | — | the tree of the **decoration** challenge (server/decorations.js): `{season, open, decorations: [{id, shape, name, made_by, maker, joy, mine}], made, most, joy_each, joy}` — the season that is on, or else the last one, oldest first; `joy` on a decoration is all it has brought its maker |
| GET | `/api/decorations/:id/picture` | — | its PNG, cached `immutable`: a decoration never changes |
| POST | `/api/decorations?shape=&name=` | raw PNG bytes, `content-type: image/png` | hang one: `bauble`, `star` or `bell`, a 32×32 PNG, named, ≤ 40 characters. 201 `{id, shape, name, joy}` and 10 joy in the same transaction. 409 past five this season, and outside it (1 December to 6 January, UTC). ⚠️ 415 for any other content type, as for gear |
| POST | `/api/decorations/:id/award` | `{joy}` | an admin's (403): 1 to 100 more joy to whoever made it, as often as they like. 409 for their own. 201 `{id, joy}`. ⚠️ The JSON body is required (415 without) |

There is no signup route **on this origin**: studio accounts come from
`npm run adduser` and the admin panel, and the games origin's public sign-up
only feeds a waiting list whose approval makes a player account (§3,
`signups`). Login requires `studio_access = 1`; a player account takes the
unknown-email path, same as a removed one. `/api/users` lists who is *in the
studio* for the sidebar's Crew tab — players excluded — each with their
alias and avatar, and carries no address: a list of names needn't be a list
of emails to do its job.

**Avatars and the wardrobe** (ideas/dreams.md §6, since 2026-10-04). An
avatar is four pieces of **gear** — a head, a body, legs stacked into one
figure 32 pixels wide, and **hair** (since 2026-10-13) behind them all — each
the bare shape (`public/gear-shapes.js`) where nothing is worn, and nothing
for hair. Hair is the figure's whole box, 48×92, with the rest 8 pixels in
from its left and top, so a hairdo has 8 to spare beside and over the head
and can hang to the feet; it has no shape, so nothing stops a tool, and
gear mode draws the head, body and legs over it as a faint **outline** — the
edge of each shape in its place, display only (`outlineFor`) — so a face has
a place before it has a picture. Each
piece is placed in that box by its own style attribute, in percentages
(`placeStyle`), so a page only says how wide a figure is. A worn piece is
drawn alone, over whatever is behind it, and its gaps are gaps (since
2026-10-05; the bare shape used to show through them) — a head's show its
hair. Everybody in the
studio draws gear, five pieces a week, in the pixel editor's **gear mode**:
a blank picture of the slot's size, the slot's shape as a mask every tool
stays inside (the editor's one bounds check) and everything outside it
shaded, the studio's own colours, nothing autosaved — the wardrobe makes the
piece when its maker names it. Beside the drawing (above it, small, on a
phone) the piece stands in its place on a figure with the others, live as
it is drawn, so where a neck or a waist meets shows while it is made: those
are what you wear, else somebody's piece for that place at random, else
the bare shape, and pressing one tries the next piece for that place,
everybody's in turn and the bare shape last (since 2026-10-05). A piece is its maker's for nothing and
everybody else's for 20 joy, which is spent to nobody; no approval. Pressing
any piece in the wardrobe opens its **dialog** (since 2026-11-20): the
version looked at, big, who made it, and — once it has had more than one —
every **version**, pressed to look at it. Its maker gets *Change it*, which
opens gear mode on the piece as it is now and *Save the change* makes the
next version, free and outside the week's five; everybody who owns it sees
the newest, except an owner who **keeps** one. An owner may *Keep version
n* — the one looked at, the newest included — or go back to *Always have the
newest*, and *Wear it* or *Take it off*. Somebody who does not own it buys
the version looked at: an older one is kept as bought, and the newest is
kept only when *Keep this version* is ticked. The tile of a kept piece says
which version it keeps. A piece somebody owns also says its **level**
there — *Level 3 — it goes up as you play together wearing it* — the number
in gold (§3, since 2026-12-21). The
**wardrobe** is the centre pane at `/wardrobe`, and your own page: named
*‹alias›’s wardrobe*, with ✎ to change the alias in place; your joy and
chips beside it and what they are under it; what you say about yourself,
and *How your page looks* — four colours, as a gallery has — which the page
wears, and somebody else's the same (`pageLook`, `public/look.js`). A page
whose owner has picked none is the studio's own. One with any wears all four
where nobody can miss them, those not picked as the boxes show them: the
**Background** is the page's own colour; the **Main**, **Second** and
**Bright** colours are a stripe under the bar; the figure stands on a card of
the Main colour running into the Second, ringed in the Bright one — the
figure's own size in the wardrobe, the whole width on somebody's page; every
heading is written in the Bright colour, and every tile's edge is the Main.
⚠️ Whatever is written is written on the Background, never on one of the
other three, since a colour somebody picked may be white — so the Background
worn is a darker shade of the one picked and the Bright colour a paler one,
each only as far as it takes for the studio's light words to be read
(luminance 0.03 under 0.4; one already there is left alone), and the boxes
keep showing what was picked. ⚠️ Nothing of this without `own-look` on the
shell (`public/main.js`), which it wears while `S.look` has anything in it:
unpicked, the Bright colour is the studio's gold, and gold is a number
(`test/style.test.js`). A colour shows as it is picked, the boxes still open
(§17). Then your **quests** (`public/quests.js`, §3; 2026-12-28): *Rank n*
and a bar of the way to the next, then the five ladders nearest done — each
its words, `have / need`, what it pays, and **Go** (`wayTo`): since
2027-01-01 on every quest the studio has somewhere to send you for — the
game that needs dressing, on Pictures; a game to tweak, on Test; for *a
level in somebody else's game*, the level editor of a published game of
somebody else's that has levels, picked at random, one you may change
before one you may only look at (`gamesToLevel`); left out only where
there is nowhere to go, as in a studio with nothing published — with the
rest and the finished ones behind *All 22 quests*, the same button closing
them as *Show fewer*. A finished quest wears a green ✓ before its words and
keeps its Go, which is still the way there. *See your quests*, wherever the
studio says it, opens this page with them all showing. This is the
**guide**'s other half: not
one next step but the list of right things to do. The studio asks for them
on the way in, when this page opens, and after anything that could finish
one (Publish, the tweaks' Save, a hero or an icon landing, chips put on),
and says what a read paid in the banner, after the words about the thing
done: *This game is published now. Quest done — Publish a game. 2 chips for
your stash.* Then wear and take off what you own, your **trophy case** —
each trophy its medal, its own icon, its name and its game, the best first,
and no heading at all while it is empty — your published games, and gear
in the order it is yours: made, bought, to buy. Reached from your face and
name in the sidebar's foot — which turns the list to the Crew too, your own
card lit — and from your own crew card. Everybody else's crew
card opens their **person page** at `/people/<id>` (`public/person.js`),
*‹name›’s page*: their words, in their colours, their avatar, rank, joy and
chips, their trophy case, the games they have published as links out to the
games site, and the gear they made and bought (since 2026-10-29; it was a
dialog). `GET /api/users/:id` carries `rank`, `experience`, `from`, `next`
and `trophies` for it; nobody's quests but your own are ever sent.
⚠️ **A face, an alias or a name is the way there** (`toPerson`,
`public/person.js`; the operator's ask, 2027-01-01): a link around
whatever was going to be shown, to `/people/<id>` — your own to your
wardrobe — which puts away a dialog or a menu it was pressed in and keeps
its press from the row around it. Over a message, on a score, on who holds
an achievement, on a level's maker, an editor, who is in for a playtime,
who added a thing to a gallery, who made a piece of gear. ⚠️ Not where the
name is inside a button — a room's card, a piece in the wardrobe — since a
link in a button is two things under one press; not a helper, which has no
page; and never on the games origin, which knows no such page and says no
name (§7).

**The dot** (`needsDressing`, `questDot`): the one mark a quest leaves
outside your page. Cyan — the studio's own voice, ⚠️ never crimson — and
8px, with words only in its title: on the sidebar row of a game **you
started** that has no `hero.png` or no `icon.png`, and on that game's See
pill while you are on another. Never on somebody else's game, an archived
one, or one still in Game Design. The list's rows carry `dressing` for it —
what each project wears, a flag a slot (below, *Dressing*) — which the
stream keeps current as a picture is saved or taken off. Every person's message in
a chat has their head beside the name, and every message says roughly when
it was said beside who said it — *recently*, *2 hours ago*, *5 days ago*
(`agoWhen`), the moment itself under the pointer; your own head replaces your initial
once you wear a head or hair. A head shown alone is the square at the top of
the figure, 48×48, its hair around it, in a box half as big again as the face
in it. On the games origin each catalog card shows whoever made
the game as their avatar, with their alias on hover — never a name (§7).

**The decoration challenge** (`public/decorations.js`, since 2026-12-21, a
kid-sized ask of Dann's). From 1 December to Twelfth Night the sidebar
carries a row, *The tree*, over every tab; it opens the centre pane at
`/decorations`: one tree, everybody's **decorations** on it in rows — one in
the first, two in the second, oldest at the top, so where one hangs never
moves, and as many rows as it takes. *Draw a bauble*, *a star* or *a bell*
opens the pixel editor's gear mode with that shape as the mask
(`public/decoration-shapes.js`); *Hang it on the tree* makes it and pays its
10 joy, five a person a season. Pressing one opens its dialog — who made it
and the joy it has brought them, in gold — and an admin has `+5`, `+10` and
`+20` there for anybody's but their own, left out rather than greyed where
they may not be pressed. The rest of the year the row is gone and
`/decorations` shows the last tree, nothing to draw. Driven in the MCP
browser at 1280 and 390, a real pointer scribbling the whole square and only
the bell's 518 pixels sticking; never on a finger.

#### Projects

| method | path | body | effect |
|---|---|---|---|
| GET | `/api/projects` | — | all projects incl. archived, with last-message preview and who it is from (`preview_from`); each says what it wears, `dressing: {chat, hero, icon}`, a flag a slot — so nothing is asked for a picture a project lacks (§6, *Dressing*) |
| GET | `/api/projects/:slug/dressing/:slot` | — | the PNG a project wears in `chat`, `hero` or `icon`, whatever kind it is: a game's out of its tree, a chat's or a gallery's out of its `dressing` row (§3). `no-store`. 404 for a slot nothing is worn in, or a name that is no slot |
| PUT | `/api/projects/:slug/dressing/:slot` | a PNG, as the body, `image/png` | put one on a **chat** or a **gallery**: whoever may change it. 415 for another type, 413 over 2 MB, 400 for bytes that are not a PNG or over 2,048 a side, 409 for a game — its dressing is a file. `{dressing}`, and `dressing.changed` to everybody (§9) |
| DELETE | `/api/projects/:slug/dressing/:slot` | — | take one off a chat or a gallery; 404 when nothing is worn there. `{dressing}`, and `dressing.changed` |
| POST | `/api/projects` | `{name, slug?, kind?, design?}` | create row, and for a game its directory and git repo — three commits: the repo, the core libraries with the default scheme's seed, the blank start page; slug derived from name when omitted; `kind` defaults to `game`. `design: true` — what New game always sends — is a game born in **Game Design**: type `'design'` and `Humans only` alone; 400 for anything but a game. Without it a game is the same tree with type null and `Building` open — what Make it leaves when nothing is chosen, and what the suite makes. ⚠️ `template` and `scheme` are a 400 (since 2026-12-30): they are Make it's to choose, below, and a body from before is told so where ignoring it would answer 201 with a blank page. Answers with the project plus `chats` and `chat` — the conversation to open: `Building`, where the *builder* is waiting, `Humans only` for a game in Game Design, and a chat project's one room |
| POST | `/api/projects/:slug/design` | `{template?, scheme?, libraries?}` | Game Design's **Make it**, an editor's, once (409 after): the template's tree over the blank page — or none — the scheme's seed, the extras, and `SPEC.md` as the answers over the template's own spec, every heading of that one level down; all one commit, `make it: <title>`, the pending commit landed first. A template decides its own scheme and extras, and a scheme sent beside one is not used; without one they are the body's. ⚠️ The one door a template or a scheme comes in by: each is checked by key against its index before anything touches the disk, so a name shaped like a path is a 400 and never a read of another file. Then the type is set, `Building` opened with the builder, and the answer is the project with `chats` and `chat` (`Building`) |
| GET | `/api/projects/:slug` | — | project, attached agents, recent messages |
| PATCH | `/api/projects/:slug` | `{name?, scores_on?}` | rename (display name only), and the scoreboard switch; a rename needs the project open, the switch is moderation and works archived |
| GET | `/api/projects/:slug/scores` | — | every kept score with id and time, best first, plus the switch: `{scores, scores_on}`. Each row is its alias as `name` and the account's name as `real`, for Share's *Show real names* — this origin only |
| DELETE | `/api/projects/:slug/scores` | — | delete them all; there is no undo — scores are not files. ⚠️ The board's only deletion: one row has no route, deliberately. Works archived, as the switch does (`requireProject`'s `archived: true`) — both said so and were refused at the door until 2026-12-29 |
| GET | `/api/projects/:slug/achievements` | — | each definition in `config/achievements.js` with who holds it, how many that is and the joy it gives: `{achievements: [{id, name, how, icon, players, joy, chips, trophy, holders: [{name, real}]}], moments, stash, can_put}` — `joy` never past 50, `chips` what is on it, `trophy` null or `bronze`, `silver`, `gold` (§3); `moments` the names the game's own pages and scripts say as a literal, `Moments.say("pop", …)`, read off its files (`saidMoments`: no studio library's, none built as the game runs), sorted; `holders` in the order they earned it, each the alias as `name` and the account's name as `real`, as a score's row is (above; ⚠️ this origin alone, the games origin's list says `got` and nobody's name); `stash` the reader's own chips (any weeks owed added first), `can_put` whether they are one of this game's editors and it is published; a read, so anybody in the studio; the *achievements editor*'s structural read |
| POST | `/api/projects/:slug/achievements/:id/chips` | `{chips}` | chips from the reader's stash onto one achievement, for good (server/joy.js), and everybody who already holds it paid the difference: 201 `{joy, chips, trophy, stash}` — the joy it gives now (50 at most), the chips on it, the trophy that makes it and what is left; 400 for anything but a whole number from 1; 403 for somebody not one of its editors; 404 for an id the file does not define; 409 when the game is not published, the stash is short, or the chips would pass a gold trophy's 200 |
| GET | `/api/quests` | — | the reader's own quests, **settled first** (§3): `{rank, experience, from, next, quests: [{id, about, name, have, need, chips, experience, steps, of, done}], fresh, stash}` — each ladder as the step they are on, `fresh` the steps this very read paid, `from` and `next` the experience the rank starts at and the next one does. ⚠️ A GET that writes, as reading the stash does: asking is how a quest is paid |
| GET | `/api/trophies` | — | the reader's own trophy **case**: `{trophies: [{slug, game, id, name, icon, rank, tags, got}]}`, oldest first (§3) — the list a game is given for its player at `/_trophies`. Anybody else's comes with their page, below |
| GET | `/api/collection` | — | the *studio collection*: `{art: [{id, file, kind, name, who?, mood?, by, made_here, mine, created_at}]}`. ⚠️ No `licence` on any of them — see §3 |
| POST | `/api/collection?kind=&name=&who=&mood=` | raw PNG bytes | add a picture, ≤ 2 MB. Refuses anything but a PNG, a background that is not landscape, and ⚠️ a portrait whose width is a whole multiple of its height; a sprite may be any shape, a strip included. Broadcasts `collection.changed` |
| GET | `/api/collection/:id` | — | the bytes. The one studio read that may be cached hard (`immutable`): a row's bytes never change |
| DELETE | `/api/collection/:id` | — | take it out — whoever added it, or an admin. ⚠️ The only copy; games that picked it keep theirs |
| POST | `/api/projects/:slug/items?name=` | raw bytes, `content-type: application/octet-stream` | put a picture, a movie or a song into a *gallery* (editors only), streamed into the media store (§4). ⚠️ The content type is required for readJson's reason — a same-site game could send a form or plain text without a preflight. 415 for a kind the store refuses, 409 past 500 things or the uploader's 1 GB — that one found out mid-stream, since no file has a cap of its own — each answered before the socket goes. `name` is the file's, its extension dropped. ⚠️ Made clean before it is stored (§4) — a movie's by ffmpeg, which the answer waits for. Answers with the item; broadcasts `gallery.changed` |
| PATCH | `/api/projects/:slug/items/:id` | `{name?, caption?}` | name ≤ 60, caption ≤ 500 with newlines; no zero-width or bidi characters |
| PUT | `/api/projects/:slug/items/:id/media` | raw bytes, `content-type: application/octet-stream` | a picture edited in the *photo editor* (`public/photo-editor.js`): new bytes into the store, the item moved onto them, the first bytes it showed kept as `original_hash`. Pictures only, both ways — 409 for a movie or a song, 415 for bytes that are not a picture; the uploader's 1 GB counts what it shows now. Answers with the item, `edited: true` |
| POST | `/api/projects/:slug/items/:id/original` | — | *Put the original back*: every edit undone at once. 409 when it has not been edited |
| POST | `/api/projects/:slug/items/:id/reactions/toggle` | `{emoji}` | toggle that emoji on that thing for the signed-in person, as a message's toggle does (below): ⚠️ anybody signed in, not its editors alone, archived or not. Answers `{action: 'add'\|'remove'}` and broadcasts `gallery.reaction` (§9), never `gallery.changed`. 404 for a thing that is not in that gallery, 409 for a project that is not one |
| DELETE | `/api/projects/:slug/items/:id` | — | take it out of the gallery. ⚠️ No Versions behind it; the media stays in the store, and the picture at the top is let go if it was this |
| PATCH | `/api/projects/:slug/gallery` | `{blurb?, look?, hero_item?, order?}` | how it looks and in what order: `blurb` ≤ 2,000; `look` the four colours as `#rrggbb`, replaced whole (`{}` is the studio's); `hero_item` a picture of its own or null; `order` every item id once, else 409 |
| POST | `/api/projects/:slug/gallery/link` | — | the *share link*: a new token, replacing any there was, so the old link is a 404 from now (§7). Editors only. 201 `{share_token}`; broadcasts `gallery.changed`. The gallery's own read carries `share_token` for everybody in the studio. In the interface it is the gallery's **Share** pill: the link, *Copy*, *Open*, and *Make a new link…* and *Stop sharing…*, each confirmed first |
| DELETE | `/api/projects/:slug/gallery/link` | — | stop sharing: the link is a 404, and only the studio sees the gallery again |
| GET | `/api/projects/:slug/media/:hash` | — | a gallery thing's bytes, to anybody in the studio — ⚠️ only a hash this gallery shows: an item's own, its compressed copy or its original. `immutable`, Range answered, `Content-Security-Policy: sandbox` |
| GET | `/api/push/key` | — | the VAPID public key, which a browser needs before it can subscribe at all. ⚠️ **404 when no keys are configured**, which the client reads as "push is not set up here" and says nothing about |
| POST | `/api/push/subscribe` | `{endpoint, keys: {p256dh, auth}, announcements_only?, mentions_only?}` | remember where to reach this browser (`push_subscriptions`, §3), and what its bell says: neither is on, `announcements_only` off, `mentions_only` on mentions. ⚠️ `endpoint` is UNIQUE, so a second person on the same browser takes the row over — the first can no longer be reached there. 404 like the above when push is not set up |
| POST | `/api/push/unsubscribe` | `{endpoint}` | forget it. ⚠️ Scoped to the caller, so knowing somebody's endpoint is not a way to switch their notifications off. 204 whether there was a row or not — turning a thing off should never fail |
| POST | `/api/projects/:slug/story/fill` | `{sentence, scene: {key, about}, cast: [{key, name, about}], lines: [{who, say}]}` | the *fill*: a sentence about what happens back as `{lines: [{who, say}], tokens}` in the story's own keys. An editor's, like every change to a game |
| POST | `/api/projects/:slug/story/picture` | `{kind, name?, about?, colours?}` | the drawn *stand-in*: `{svg, width, height, tokens}` — a flat SVG at the size `kind` (`portrait` 128², `background` 480×270) wants. The browser draws and saves it; the server writes nothing |
| POST | `/api/projects/:slug/archive` | — | archive: the *originator*'s alone, refused while the game is published, and always for a chat, which is never archived (§11). The pending commit lands first |
| POST | `/api/projects/:slug/unarchive` | — | the way back, the same person's alone (§11); 409 on a game that is not archived. Settles nothing — an archived tree owes no commit. `npm run unarchive` stays for a game whose originator has been removed |
| POST | `/api/projects/:slug/authors` | `{user_id}` | add an editor; 404 for anybody deleted or without `studio_access` |
| DELETE | `/api/projects/:slug/authors/:user_id` | — | drop an editor |
| POST | `/api/projects/:slug/open` | `{open_edit: bool}` | open the game to every account, or close it to its editors |
| GET | `/api/projects/:slug/levels` | — | who made each level of a game that has them (`server/levels.js`, below): `{levels: [{n, name, by, by_id, alias, at}]}`, read from the level file's history. Anybody signed in; ⚠️ the studio's alone, since it says a name |
| POST | `/api/projects/:slug/stage` | `{stage: n}` | the arc's ratchet: how many *stamps* the game holds, one more or one fewer than now (409 otherwise), 0 to the arc's length; an editor's; a chat is 400. Broadcasts `project.updated` with `stage` |
| POST | `/api/projects/:slug/fork` | `{name, slug?}` | copy the working tree and its history into a new game — neither the thread nor the original's helpers come along; the copy has the *builder* in its own `Building` like any game; games only |
| POST | `/api/projects/:slug/publish` | `{published: bool}` | list or unlist the game in the public catalog; games only |

⚠️ The three author and open routes are the exception to **open**: they need
an *author*, not merely somebody who may write, even when the game is open.
Open is about the work, not about who decides (§11).

#### Running the studio

Every route here requires `users.admin`; everything else in the API is open to
any account (§11).

| method | path | body | effect |
|---|---|---|---|
| GET | `/api/admin/studio` | — | the people, what each has spent today, the studio-wide budget, and `waiting` — the undecided sign-ups |
| POST | `/api/admin/users` | `{email, display_name, password, daily_tokens?}` | add an account |
| PATCH | `/api/admin/users/:id` | any of `display_name`, `alias`, `daily_tokens`, `admin`, `studio_access`, `password` | change one; the alias goes through the same `setAlias` as a person's own, after any new name; the bit off ends their studio sessions, off-for-an-admin is 409, a password change ends both kinds of session |
| POST | `/api/admin/signups/:id/approve` | — | the waiting list's yes: makes the player account, marks the row; 404 once decided |
| POST | `/api/admin/signups/:id/refuse` | — | the waiting list's no: marks the row and keeps it (§3) |
| PATCH | `/api/admin/studio` | `{daily_token_budget}` | the wall around everybody. (`starter_agent_id` used to ride here too; the *builder* made it moot, §3) |

The panel has no Save buttons: every field saves itself on `change` — when
focus leaves it, so a half-typed number is never sent — and the row repaints
from the server's answer, so a refused value reverts.

⚠️ A password set here ends that person's sessions: a password changed because
somebody else knew it has to end the somebody else's session too.

⚠️ **There is no `DELETE /api/admin/users/:id`, and no Remove in the panel.**
Taking somebody out of the studio is `npm run deluser -- <email>` and nothing
else, undone with `npm run restoreuser` (§3, §11 has why). Every route above
refuses a person who is already out — the panel lists only the people still
in the studio, and a `PATCH` naming a removed id is a 404.

#### Chats

| method | path | body | effect |
|---|---|---|---|
| POST | `/api/projects/:slug/chats` | `{name}` | a new *builder room* under that name, the builder seated; games only, 409 for a chat project |
| PATCH | `/api/projects/:slug/chats/:chat_id` | `{name}` | rename |
| POST | `/api/projects/:slug/chats/:chat_id/seen` | — | clear your own *marks* on that chat |

`GET /api/projects/:slug` and `GET /api/projects/:slug/messages` both take
`?chat=`; `POST .../messages` takes `chat_id` in the body. Absent, all three
mean the chat the project opens on — so a client that knows nothing about
chats posts into the human-only one rather than into whichever one it guessed.
A chat id belonging to another project is a 404: from here it is simply not
one of this project's.

There is no route that deletes a chat.

#### Agents

| method | path | body | effect |
|---|---|---|---|
| GET | `/api/agents` | — | every agent people made — never the *builder*, which is in every game's `Building` already and goes nowhere else |
| POST | `/api/agents` | `{name, description, thinking?}` | create. A `model` or a `file_tools` from an old tab is ignored, never honoured |
| PATCH | `/api/agents/:id` | any of the above | update; 403 for the builder |
| DELETE | `/api/agents/:id` | — | soft delete; detaches from all projects; 403 for the builder |
| POST | `/api/projects/:slug/chats/:chat_id/agents` | `{agent_id, chatty?}` | put a helper in a *chat project*'s room; 409 anywhere in a game — `Humans only` and every *builder room* — and for the builder itself |
| PATCH | `/api/projects/:slug/chats/:chat_id/agents/:agent_id` | `{chatty}` | update |
| DELETE | `/api/projects/:slug/chats/:chat_id/agents/:agent_id` | — | take out; 409 for the builder, whose seat is the room's |
| POST | `/api/projects/:slug/chats/:chat_id/agents/:agent_id/cancel` | — | **Cancel**: stop that helper's fire there and put back what it wrote (§8); 202, 409 when nothing is running; an editor's, the builder included |

#### Messages

| method | path | body | effect |
|---|---|---|---|
| POST | `/api/projects/:slug/messages` | `{body, context_paths?: string[]}` | post a human message; fires eligible agents (§8) |
| GET | `/api/projects/:slug/messages` | `?before=<id>&limit=<n>` | page backwards through history; a *piece*'s row is left out, as it is from the project detail — its plan card stands for it (§8) |
| GET | `/api/messages/:id` | — | one message, as the thread would carry it. For a *piece*'s row, which lives behind its plan card and is opened from it (§8); anything readable is readable by anybody signed in, as the thread is |
| PATCH | `/api/plans/:id` | `{summary?, assumptions?, pieces?}` | change a plan's words while it is `draft` or `paused` (409 otherwise): the pieces given are the ones still to do, the done ones stay; each held to the sizing's own shapes, an empty list 400. The game's editors' to do, as the room is; broadcasts `plan.update` and marks the plan edited (§8) |
| POST | `/api/plans/:id/build` | — | Build it, or Carry on for a paused plan: the plan becomes the builder's next fire in its room, charged to whoever pressed; 202, or 409 while the builder is mid-fire there, the plan is not waiting, or whoever pressed — or the studio — is out of tokens for today (§8) |
| POST | `/api/projects/:slug/errors` | `{version, errors: [{message, location}]}` | record what the running game reported (§8); `version` is the commit the reporter was built with and the report is dropped unless it is HEAD; games only, allowed on an archived one |
| PUT | `/api/projects/:slug/shot` | `{data, version}` | keep the frame of the running game the preview just drew, for `look_at_game` (§8); `data` is a base64 `image/jpeg`, `image/png` or `image/webp` data URI, decoded and capped here and never trusted; one row per game, replaced; nothing broadcast |
| GET | `/api/messages/:id/receipt` | — | `{breakdown, prompt_held}`: what that reply was given and what each request cost (§8); a *plan card*'s is its pieces' as one — the last piece's context, every request in order, `pieces` counted — and `/prompt` on a card is its last piece's; 404 for a message with no receipt, a card with no piece landed included |
| GET | `/api/messages/:id/prompt` | — | the last request of that fire as plain text; 404 unless the message is the one reply in its project whose prompt is still held |
| GET | `/api/messages/:id/working` | — | what the helper said on the way to that reply — its *working*, every turn's words but the last — as plain text (§8); 404 when it said nothing more than the reply |
| POST | `/api/messages/:id/reactions/toggle` | `{emoji}` | toggle that emoji on that message for the signed-in person; answers `{action: 'add'\|'remove'}` and broadcasts `message.reaction` (§9) |

Message ids are global and every account sees every project (§3), so the two
receipt routes, the working route and the reaction toggle check only that
someone is signed in.
For the toggle that is deliberate: a reaction is talk about the work, not a
change to it, so neither authorship nor archiving stands in the way.

#### Files

| method | path | notes |
|---|---|---|
| GET | `/api/projects/:slug/files` | recursive listing: `[{path, size, mime, modified_at}]`, sorted |
| GET | `/api/projects/:slug/files/*path` | raw bytes, `ETag: "<sha256>"` |
| PUT | `/api/projects/:slug/files/*path` | raw request body is the content; honours `If-Match`; creates or updates; written at once, committed with the project's *pending commit* (§5) — answers `{path, size, etag, pending}` |
| POST | `/api/projects/:slug/commit` | land the pending commit now: the client saying it is leaving. `{commit}`, null when nothing was owed |
| DELETE | `/api/projects/:slug/files/*path` | commits, the pending commit first |
| POST | `/api/projects/:slug/files/move` | `{from, to}` — `git mv`, commits |
| POST | `/api/projects/:slug/files/duplicate` | `{from, to}` — copies the bytes into a new file, commits; 409 if `to` exists |
| POST | `/api/projects/:slug/files/import` | `{from_slug, from_path, to_path?}` — copies a file **in from another game**, commits; 409 if `to_path` exists |
| POST | `/api/projects/:slug/libraries` | `{name}` — an **extra** studio library into the game, the studio's bytes, one commit `added the <name> library`; 400 for a name that is not an extra, 409 if held (§4) |
| GET | `/api/playtimes` | — | every playtime coming, whichever game's, soonest first, each with its game's slug and name and who is `going`: the sidebar's rows. Anybody signed in — everybody is asked to each |
| GET | `/api/playing` | — | every **room** somebody is in (`rooms.list(me)`, §7), of an unarchived game, published or not — the studio is signed in, so nothing here is the catalog's to hide: `[{slug, name, room, players, full, mine, url}]`, `players` the aliases host first, guests among them, `mine` whether the asker's account has a seat, ⚠️ `url` the room's own link with its **invite** — `<games>/<slug>/?room=<name>&invite=<key>` — which lets a guest in (§7). The sidebar's *Playing now*. Anybody signed in; `[]` where the studio has no games origin to name |
| POST | `/api/projects/:slug/playtimes` | `{at}` — a **playtime** (§3): an ISO time ahead of now, at most 60 days. **Anybody in the studio**, whoever's game it is; 409 unless the game holds the multiplayer library, and past ten coming; 201 `{playtimes}` — the game's list, as on the open project |
| DELETE | `/api/projects/:slug/playtimes/:id` | call one off: whoever set it, or anybody who may change the game; 403 otherwise, 404 for one that is not this game's. `{playtimes}` |
| PUT, DELETE | `/api/projects/:slug/playtimes/:id/going` | say you are coming to a playtime, or that you cannot after all: anybody signed in, twice the same as once; 404 for one that is not this game's. `{playtimes}`, and `playtimes.changed` to everybody with the game open |
| PUT | `/api/projects/:slug/tweaks/chosen` | `{chosen: [{path, at}]}` — the **tweaks** this person has beside this game (below, Play), the whole set each time, at most 200: `path` a file of the game (`checkProjectPath`; none is opened), `at` the keys and indexes down to the value. Anybody who can open the game; 400 for a shape that is not that. `{chosen}` |

`import` is the copy/paste between games: reading the source is every
account's, so only the destination's rights matter — `write: true` on
`:slug`, nothing on the source. Bytes only, no history, no link; the two
games stay strangers afterwards.

`PUT` takes a **raw body**, not `multipart/form-data` — no multipart parsing
to hand-roll, and it fits a file tree better than an upload endpoint: the
browser reads a dropped `File` and `PUT`s its bytes at the path it should
occupy.

`If-Match` carries the ETag from the last `GET`; on mismatch the server
returns 409 with the current content, so the editor can't silently clobber an
agent's write while you had the file open. Omitting the header forces the
write.

The tag is matched by the sha inside it, not byte for byte — comparing the
hash *is* the conflict check the header is for. A compressing proxy renames a
strong ETag per encoding (Caddy's `encode` suffixes it `-zstd`, stripped only
from `If-None-Match`; nginx's gzip weakens it to `W/"<sha>"`), so behind the
recommended Caddyfile every save 409'd as a phantom conflict until the
comparison allowed for the rename.

`+ Upload` — one of **Add a file**'s four choices — puts **any** file into
the game the same way: the studio `PUT`s the dropped or picked `File`'s
bytes, one request and one commit per file. Client-side only; no route
distinguishes an upload from an edit or one kind of file from another —
`checkProjectPath` validates a path's shape, never its extension, so
accepting a `.zip` needed no server change, only a button that no longer
claims to take just pictures and sounds. The dialog names each file the
Rename dialog's way: the name to type, the folder and the ending fixed around
it, one *Change the folder or the ending too* opening every row up to its
whole path; the folder starts as the one the file's kind goes to and the name
as the file's own, tidied (`assetPath`). Naming a file on the way in is the
same question as naming it later, so it is the same control. (formerly: one
folder box overruling every file at once, and no way to change a name.)

What the pane can *show* is separate, answered by `MEDIA_KINDS` in
`public/files-tab.js`: one entry per kind, matched in order — the only place
a new kind gets added. A file no entry matches gets a plain description with a link to
save it, since an unknown extension is already served as a download (§4).
Three choices worth naming:

- **Four folders under `assets/`, by what the file is** (named in the agent
  preamble): a short noise to `assets/sounds/`, a track to `assets/music/`, a
  *strip* to `assets/sprites/`, any other picture to `assets/images/`,
  anything else to `assets/`. Not tidiness: `Sound.play("laser")` and
  `Sprites.draw(ctx, "hero", x, y)` resolve a plain name inside the first and
  third folders unaided; a still picture or a track (whose ending varies)
  can't, so those are drawn by whole path instead. A dropped file is
  **measured** first — shape says strip, length says noise or tune (over ten
  seconds is music, as wrong for a long wav or sting as the strip test can
  be) — with one override box for whatever the guess gets wrong, and
  anything undecodable treated the same way.
- **The filename is tidied, not trusted.** Lowercased, runs of
  non-alphanumerics collapsed to one dash, extension kept, and
  `checkProjectPath` validates the result regardless. Two files that tidy to
  one name are refused, not silently overwritten.
- **One commit per file.** A dozen sprites make a dozen versions, exactly as a
  dozen agent writes would. Batching them would need a route that takes several
  files, and nothing else in the app wants one.

An asset opens as the thing itself — a picture in the *pixel editor* full
width under Pics or Code, a sound's sliders or player under its row in Hear,
an `img`, `audio` or `video` pointed at the studio's own read route for
anything it cannot edit. An agent never sees its bytes (§8), and `write_file`
takes text, so a helper can point a game at `assets/sprites/hero.png` but
cannot create or change it.

A code file opens with its syntax coloured by the studio's own tokenizer
(`public/highlight.js`) rather than a library: comments, strings, numbers,
keywords, tags and attributes for `.js`/`.json`, `.css` and `.html`, else
plain. The mechanism is an overlay — the same characters tokenized onto a
`<pre>` behind a transparent-ink textarea — so the textarea stays the only
editor: caret, selection, focus snapshot, dirty state and save are untouched,
and a mistokenized read is a wrong colour, never a changed file. ⚠️ Token
styles may vary `color` only — a bold or italic glyph is a different width,
and the overlay must sit exactly on the text. A file past 128 KB stays
plain, and a JS regex literal stays plain too: telling `/` the operator from
`/` the regex needs a parser, and a wrong guess would paint the rest of the
line as a comment or string. The tokenizer is pure — no DOM — and covered by
`npm test`.

An asset can also be **made** here rather than added, by two tools that end in
the same `PUT`, at the same tidied path, in one commit each.

`+ Make a sound` asks two things — what it's called, and which preset it
starts from — writes the `.wav`, and opens it in the **sound editor**: a
preset row, a shape, and a slider per number with its comment beside it. The
render is arithmetic in `public/sound-maker.js` rather than Web Audio — a few
hundred samples per millisecond of blip, then a 44-byte PCM header — so what
the studio plays is what got saved, not a live approximation, and the whole
thing is checked in `npm test` without a browser, which no `AudioContext`
would allow.

The editor is also simply how a `.wav` opens, which is the point: a sound is
worth changing a week later, and samples can't be turned back into sliders.
So the numbers ride inside the file, as the **sound note** — a JSON comment
in a `LIST`/`INFO`/`ICMT` chunk, ~200 bytes, between `fmt ` and `data`. RIFF
is a list of chunks any player skips what it doesn't know, so the samples
stay byte for byte unchanged. Three choices worth naming:

- **In the file, not beside it.** A sidecar `laser.json` would break on
  rename, duplicate or restore, since those all move one file at a time.
- **A comment chunk rather than a private one.** `ICMT` is the documented
  place for a note about a sound, so any audio editor shows it instead of
  dropping it on save — a chunk of the studio's own invention would be
  invisible everywhere and no easier to write.
- **Nothing in the file is trusted.** The bytes may have been uploaded — a
  value the sliders couldn't have produced is replaced by the default, so a
  hand-edited note is a strange sound at worst, never a broken editor. A
  `.wav` with no note opens as the plain player it always did, with one line
  saying why.

`+ Draw a picture` makes a transparent PNG at the size asked for and opens it
in the **pixel editor**, which is also simply how a PNG opens: saved at
exactly the size it arrived. Pixels are RGBA, as a canvas keeps them, so an
uploaded picture loses nothing on open. The tools live in
`public/pixel-editor.js`, arithmetic over bytes for the same reason the sound
editor's are; the canvas, pointer and `toBlob` stay in `public/drawing.js`.
Twelve choices worth naming:

- **What it draws is smaller than what it opens.** `MAX_DRAWN` is 256 and
  `MAX_SIDE` is 1024: a picture made here is at most 256 a side — and at most
  256 per *frame* of a strip, whose whole width is still held to `MAX_SIDE` —
  while anything uploaded up to 1024 still opens to be drawn on. The line is
  where the editor already changes character: past 256 it stops blocking the
  pixels up (`chunky` in `renderDrawing`) because the picture is being shown
  at or below its own size, and a one-pixel brush is thinner than the pane can
  show. Above the line what comes out is a photograph drawn by hand rather
  than pixel art, so the studio does not offer to make one.

- **`Modify image…` is how a picture changes whole** (`modify-image` in
  `dialogs.js`; ideas/pixel-editor.md, item 4; formerly *Make pixel art*):
  in any picture's `···`, and offered by Upload before the bytes land for a
  picture over `MAX_SIDE`, the one kind the editor cannot open. Three
  sections, each headed by its own switch and each optional — **Crop**, a box
  dragged around the part wanted; **Resize**, the longest side brought to one
  of the editor's sizes or to 512 or `MAX_SIDE`, for a backdrop or a hero
  that is not pixel art and still wants cutting down; **Recolor**, every
  pixel snapped to the game's palette with every edge made hard — the result
  shown blocked up before anything is written, with the note saying what size
  was boxed and what it becomes. Touching what is under a switch turns it on
  (dragging a box, picking a size) and the switch turns it off without losing
  the box or the size, which is how a crop is undone. Everything starts off —
  the dialog opens on the picture as it is and the button waits until one
  switch is on — except for a picture over `MAX_SIDE`, which comes in with
  Resize on at `MAX_SIDE`, the one change that has to happen. Four
  operations in `pixel-editor.js`, each tested without a screen — a crop, a
  box-average shrink weighted by alpha, the nearest palette colour, and
  posterize — and `modifyPicture`, the three sections as one call. The dialog
  works on a working copy fitted into `MAX_SIDE`, so a 4,000-wide photo's box
  moves at the speed of a finger, and a picture over `MAX_SIDE` comes down to
  it whether or not Resize is on, which the note says. ⚠️ Not an undo step —
  a step is indexes into a picture of one width — so it **replaces** the
  file: the same path for a PNG, the old bytes a version; a `.jpg` becomes
  the `.png` of the same name and the `.jpg` is deleted, as under Rename,
  since only a PNG keeps see-through parts — the write and then the delete,
  two commits, and the dialog says the game will have to ask for the new
  name. Duplicate first is how to keep both. Under `assets/sprites/` a result
  a whole multiple wider than tall comes out one pixel narrower, as the
  guide's `asPng` does, so the sprites library does not play it.

- **There is no look-only view of a picture** — one would look identical to
  the editor, so it would cost a click for nothing. A PNG too big to draw on
  stays on screen as a picture with the reason underneath, which is the one
  case where the two differ.
- **The picture comes out of the file, not out of the studio's memory.** Every
  open re-reads the bytes, so a version brought back from history is what gets
  drawn on.
- **Which tool, how wide and what colour live outside the open file.** A save
  is a commit, a commit is a `files.changed`, which re-opens the file
  underneath the editor — so anything held per-file would be thrown away on
  every save. The picture and its undo stack are per-file; the choices are
  not.
- **The picture has a box of its own and the canvas fills it**, so there is
  no letterbox and the pointer maths is a division. `.picture-box` is given
  both sides in pixels off one scale by
  `renderDrawing`, the edge and the frame lines are inset on it, and `.media`
  centres it while it is smaller than the pane and scrolls it once it is
  bigger — which is the whole of panning. ⚠️ Sizing by `width: 100%` and a
  capped height is what squashes: a canvas has an intrinsic size, so that
  draws a 16-square sprite at 16 by 7. Both sides in pixels is exact.

- **A freehand stroke is stamped one pixel behind the pointer**, so that
  **pixel-perfect** can drop the corners a hand did not mean: where three
  pixels in a row make an L, the middle one goes and a clean diagonal step is
  left (`isCorner` in `pixel-editor.js`). ⚠️ The question cannot be asked
  until the pixel *after* the middle one arrives, which is why the stroke lags
  rather than being filtered afterwards — filtering afterwards means
  un-drawing pixels already in the step, and a stroke that crosses itself
  makes that the wrong answer. The lag is one pixel of movement and a tap that
  never moves is only ever the held pixel, flushed when the pointer lifts.
  It applies **at one pixel across only**, with no switch: wider than that the
  doubling is inside the brush and invisible, and dropping a corner would thin
  the stroke. The lag runs either way, so there is one stroke path rather than
  two. A deliberate square corner is what Rectangle is for.

- **A shape is dragged out and exists nowhere until it lands.** Line,
  Rectangle and Ellipse (`SHAPES` in `drawing.js`, `drawRect` and
  `drawEllipse` in `pixel-editor.js`) are drawn from the pointer going down to
  where it is now — two corners, neither of them a centre, which is what a
  hand is actually doing. While the pointer is down the shape is on a **preview
  canvas** over the picture, drawn by *the same call* that will land, into a
  scratch picture; the real picture is not touched and no step is opened, so
  an abandoned shape costs a clear and a landed one is one Undo. ⚠️ `spotOf`
  answers in the picture's coordinates and the preview holds one frame of a
  strip, so the frame's offset comes off for the preview and stays on for the
  real thing. **Fill it in** (`S.drawPrefs.filled`) is the rectangle's and the
  ellipse's alone and is left out for everything else. Filled and outline come
  out of one arithmetic rather than two — the outline is the boundary pixels,
  the fill is the span between that boundary's own ends on each row — so
  turning it on cannot move the shape's edge by a pixel. The ellipse is
  Bresenham's bounding-box form, which gets odd and even diameters both right.
  **Everywhere** (`S.drawPrefs.everywhere`, `replaceColour`) is Fill's alone in
  the same way: every pixel of the clicked colour rather than only the ones
  joined to it, one Undo. It goes through the clip like every tool, so on one
  frame of a strip it means that frame and *Whole strip* means all of them.

- **Zoom is Fit or a whole number of screen pixels per picture pixel**
  (`ZOOMS` in `drawing.js`, `S.drawPrefs.zoom`). Fit is as big as the pane
  allows and is where a picture opens; `−` and `+` step from whatever the
  scale currently is, so the first press from Fit changes something you can
  see instead of jumping to 1×. A zoom holds the middle of the view still,
  survives the pane resizing under it, and is a standing choice like the tool
  and the brush. A trackpad pinch — a wheel with ctrl held — zooms; a plain
  wheel scrolls the pane. One finger draws, so two are how a picture bigger
  than its pane is moved about, and a second finger landing ends the stroke
  the first one started rather than bending it. ⚠️ Ending it there must not
  render: a render replaces the canvas under the fingers still on it.
  From 8 screen pixels a square (`GRID_FROM`), Fit included, a **grid** shows
  the lines between squares, with **Every 8** in the bar beside the zoom for a
  brighter line every eighth square — left out while there is no grid. It is
  an SVG in the picture's own units (`gridPath`) with one-screen-pixel
  strokes, so each line is placed on its own square's edge, at a fractional
  Fit too, and nothing is sized by hand; display only, like the edge.
  At the end of that row the **paper**, a black-and-white icon: what shows
  through a see-through pixel, dark (the studio's checkerboard) or light
  (white and pale grey, lit while it is), still a checker either way so a
  white pixel never passes for an empty one. Its title says what a press
  does — *Switch to light paper*, *Switch to dark paper* — and it is
  remembered per browser (`draw-paper`); gear mode's shade outside the shape
  follows it, near-black on dark and mid grey on light (since 2026-10-05),
  and so does hair's faint outline, pale on dark and dark on light.
  The canvas's floor against the tools' is
  `clamp(min(150px, 25vh), calc(100vh - 470px), 320px)` — too small a floor
  and the canvas goes to nothing, which is no canvas at all since a pointer
  has to land on it; too big a one and the palette had 24px to live in on a
  phone held sideways.
- **The palette is the game's, and it is built rather than chosen from.**
  Thirty-two colours in `PALETTE` in the game's own `config/look.js` — two
  rows of sixteen, greys then rainbow then the ones with character. The
  chosen square is both what the pencil draws with and what the colour box
  and the eyedropper write into, so lifting a colour off a picture is how the
  palette fills up.

  Being a *config file* is the point, not an implementation detail: a colour
  change is a commit on the game, appears in Versions, and a helper reads the
  same list — the file also opens as a config form of thirty-two colour
  fields (an earlier design's tradeoff: spec/alternatives.md). A game with no
  `look.js` sees the studio's own thirty-two, written on first change; a
  `look.js` with no `PALETTE` gets one appended rather than overwritten.
  Otherwise each changed colour is a splice of that one value, so every
  comment and untouched colour survives.

  **Colour changes are batched** — held in memory and written when the
  picture is saved, when the editor is left for another file, or on
  `pagehide` with `keepalive` for the tab simply closing (a plain `fetch` is
  cancelled on unload and `sendBeacon` can't `PUT`). Writing each one as it
  happened turned eyedropping six colours into six commits — versioning
  working against the drawing instead of for it. The picture saves itself two
  seconds after a stroke and the colours go with it (§5's *pending commit* is
  what makes that affordable); the bar says which is on its way. There is no
  Save. The seven tools are icons, with words on `title` and `aria-label` so
  nothing is only a picture, and the chosen tool's word heads the row of brush
  widths, because a finger never hovers. The colour box stands left of the
  tools and the widths, as tall as both, over the palette (2026-10-05): a row
  of its own under the palette made the tools scroll on an iPad, and a 32px
  box was hard to hit. The words that row held — where the colours come from,
  whether they are saved — went with it; the bar says the second.

- **A step is the pixels it changed, not a copy of the picture.** One
  gesture — a stroke from pointer down to up, or a fill — records each pixel
  it touched with its colour on both sides: a few kilobytes for a stroke at
  any picture size, where a copy would be 4 MB, and what makes redo possible
  at all — undo writes the old colours back, redo the new ones. The recording
  happens inside `setPixel`, the one function every tool goes through, so a
  tool added later gets undo by existing. Measured in a browser: a fill of a
  670×330 background took 57 ms and undoing it took 8 ms (why not replay
  actions instead: spec/alternatives.md).

  ⚠️ Undo applies its entries **last to first**. A stroke that crosses itself
  writes the same pixel twice, so that pixel has two entries: the first holds
  the colour it really started as, the second holds what the first left behind.
  In record order, undo would stop at the middle colour.

- **Both stacks together are bounded by bytes**, because one case is
  genuinely large: flooding a whole 1024-square picture is twelve bytes a
  pixel — a 4-byte index and 4 bytes of colour each side — 12 MB. One step is
  always kept however big; the alternative is a fill that can't be undone.

A conflict is reported rather than merged. The save carries `If-Match` like the
text editor, but two pictures cannot be offered side by side in a dialog, and
nothing but a person writes a PNG — so a 409 says what happened and changes
nothing.

In **Versions**, a commit that touched a picture shows it as a thumbnail
unasked, and opening the row shows it whole. The unified diff of a PNG is the
sentence "Binary files differ" — git talking about itself, not the game — so
the patch renders only when it has a real hunk. `logCommits` carries the
paths each commit touched, from `--name-only` in the same process: fifty
extra git invocations just to learn a version has no picture would cost more
than the feature is worth.

A commit that touched a sound gets a player on the same terms, pointed at
the same read-at-a-commit route — a subject line can't say what a version of
a blip sounded like. It sits beside the row's controls, not inside the button
that opens them, since pressing play must not open the changes; it preloads
metadata only, so a version that deleted the sound removes its own row the
way a picture with nothing behind it does.

The history route answers `{ commits, total }` — a page of versions and how
many there are. The count, a `rev-list --count` beside the log, is what the
open file's bar says (`12 versions` rather than `Versions`, asked for with
`limit=1` on open) — worth knowing before deciding whether the list is worth
opening at all, rather than a page-size count quietly meaning "or more".

A file matching `config/<name>.js` opens as a **config form** — one labelled
field per value, its own comment beside it — instead of as text. Entirely
client-side: `public/config-file.js` reads the `const NAME = value;` subset
(§8), returns each value with its span in the source, and an edit splices
that span so comments, alignment and every other byte survive. Four rules
hold it together:

- **Nothing is executed.** No `eval`, no `new Function`. Config files are
  written by LLMs and by kids and are served from the games origin; running one
  in the studio would hand game code the studio's own context (§7).
- **All or nothing.** A file holding anything outside the subset — a function, a
  sum, a template literal — opens as text with a line number, rather than a form
  showing the part it understood and hiding the rest.
- **A value it writes is a value it can read.** A number field validates against
  the same pattern the reader accepts, so the form cannot produce a file it would
  then refuse to open.
- **A comment belongs to one value.** Read from the raw text — a `//` inside
  a string isn't a comment — and counted as a value's own only if it follows
  with nothing but a comma or closing semicolon between, or sits above the
  line that value's text starts. `{ width: 320, height: 200 };  // the play
  area` describes the group, so both fields show no note rather than
  repeating that one.

Each edit re-reads the file and finds the value by path rather than reusing the
last render's offsets: a splice moves every offset behind it, and re-rendering
the pane per keystroke would replace the Save button under the pointer.

#### The shell

Two panes: the sidebar and the centre. Each choice is about where a thing is
reachable from, not how it looks. ⚠️ There were three until 2026-10-05: the
**rail** on the right held the preview and the selected thing's fields, and
went — on a phone there was only ever room for one pane,
and on a wide screen neither pane could be closed. The preview is **Play**, a
mode of the centre, and every selected thing's fields open **in place**, under
the row or the cards they belong to.

**The sidebar lists nothing in full** (`public/sidebar.js`, since
2026-12-28, a person's design, ideas/big-buttons.md: the menus were crowded
and nothing in them could be found). 300px: the wordmark, and in its row
the « that puts the whole pane away on a wide screen (`S.sidebar`, per
browser; the button at the head of every bar brings it back); **New
game**, the biggest button in the studio; the four **places** — Games,
Chats, Galleries, Crew — as a two-by-two of buttons, the one on screen lit,
a dot on one that holds something unread; **Lately**, at most ten things
you have a hand in (started, may change, helped), have opened, or that hold
something unread, whichever moved or was opened last first, never an
archived one (`lately()`), the announcements at their head while
something there is unread and one more row otherwise. ⚠️ Looking at a thing
never takes it off: opening one stamps it (`stampOpened`, the newest kept
per browser under `gs.opened`), and the stamp counts as moving, so the thing
on screen is at the head and only ten newer things push one off. Until
2026-12-29 the thing on screen took the last row's place, and one that was
there for being unread left the moment it was read. ⚠️ **A press on a row
lands on what changed** (`changeIn`, since 2027-01-01), not wherever the
thing was last left. Something said that you have not read opens straight
into the room it was said in, with no tab in between: every project in the
list says `unread_in` — the chat that named you, newest first, else the one
holding the newest thing unread (`unreadChat`, `server/reads.js`), null
when nothing is waiting — and the stream and `readChat` keep it current. A
game whose files have changed since this browser was last in it — by its
stamp, which leaving a game renews, and by more than a minute, since
leaving lands your own last save a beat later — opens on its versions.
Never the game on screen, never one this browser has not been in. Anything
else opens as it always did. A message landing live also moves the row's
`last_message_at`, which it did not, so a game's line said *Changed today*
over a message a second old. Under Lately's list,
where they never scroll away (since 2026-12-31; over Lately before),
**Playing now** — at most three rooms somebody is in (`GET /api/playing`,
`S.playing`, kept current by `playing.changed`), a row each: the game, who
is in it, **Join** — a link, the room's own with its invite, in a new tab —
or *You’re in* or *Full* in its place, and a button that copies that link
for somebody else, saying in its hover that whoever has it can play as a
guest (§7). Then **Playtimes**, the two soonest of every game's
(`GET /api/playtimes`, `S.playtimes`, kept current by `playtimes.changed`),
a row each — the game, when, how many are in, and **I’m in** until you
have said so, or **Join** once it has begun — opening that game's
Overview; a playtime whose room is a row of Playing now is not said twice.
Each is absent when it has nothing. Then *The tree* while its season is up; and at the
foot **you** — head, name, and your joy and chips in gold — one button to
your wardrobe, beside the bell. ⚠️ It was one list at a time behind four
tabs and a filter box until then, and three stacked foldable sections
before that. No tabs, no filter, no Sign out: finding is the search's
(below), and Sign out is at the foot of your wardrobe. A row with a hero
wears it under a dark wash.

**A place** (`public/places.js`) is the centre when nothing is open, so one
is always chosen (`S.place`): Games at `/` — `/games` answers too, and is
rewritten to `/` — and `/chats`, `/galleries`,
`/crew`. Its bar says what it is, has the one thing it makes (*New chat*,
*New gallery*, *New helper*; New game is the sidebar's) and the search.
**Games** and **Galleries** are cards — a thing's hero, or its own colour
and initials, a globe on a published one, its name, and one line: when it
changed (yours), *With Robin* (one you help), *By Robin* (somebody else's)
— in five groups (`GAME_GROUPS`): *You started*, *You helped*, *You can
help* on the page, and *Other games* and *Archived* shut behind a button
each at its foot, which says how many it holds, opens it in place and is
remembered (`gs.group-<id>`). ⚠️ A shut group is its button **or** its
cards, never both: opened, the button is gone from the foot and *Hide* is
in the group's own heading, which is what shuts it again (2026-12-29 — the
button used to stay at the foot, still saying the name of a group that was
open above it). Within a group the published come first, and
then whatever changed last. **Chats** is a row a chat with the last thing
said, the announcements first. **Crew** is everyone in the studio,
**Humans** over **Helpers**, from `GET /api/users` — names, aliases and
ids, no addresses — read once at boot: the humans lined up as cards, each
their whole avatar over their **alias** — the name they chose for
themselves, which is who they are on the games site — and, under it and
quieter, their name (flipped 2026-12-27: the name was on top); a press
opens their page, your own your wardrobe. *Studio settings*, an admin's
alone, is at its foot. ⚠️ **Somebody waiting to join is said three times,
to an admin alone** (2026-12-29): `GET /api/me` carries `waiting`, how many
undecided rows the waiting list holds — the key is absent for anybody else
— and while it is over nothing the Crew place wears the sidebar's dot, the
Crew page is headed by a row, *Waiting to join · 1 person asked*, that
opens Studio settings, and that dialog lists them first. The count is read
at boot, on opening the Crew and whenever the panel is, and it arrives:
`signups.waiting` (§9) goes to every admin's open studio when somebody asks
and when one is decided, so the dot comes up and goes out without a reload.
Until then the list was the dialog's last section, drawn only when somebody
was on it, so no request anywhere looked exactly like no way to see one.

**And an ask rings** (`createWaitingBell`, `server/notify.js`; 2026-12-29,
before which an admin who never opened the studio was told nothing). A
sign-up that made a row is a *notification* — *The studio · Robin asked to
join* — for every admin whose bell is on or on mentions, and never one whose
bell is off: by *web push* to each of their browsers, and from an open
studio that is not the thing on screen. A press opens the Crew (`place` in
the push's payload, which the worker hands to an open window or opens at
`/crew`); one `tag`, so a second ask replaces the first rather than stacking.
⚠️ **Once in ten minutes**, however many ask: the form is the public's, and
a bell anybody on the internet can ring is rung at most 144 times a day. The
count still goes out every time. ⚠️ The games listener hands the ask over
*after* it has answered, never awaited (`onSignup`, `server/games.js`), so
the form's answer is the same, and as soon, whether or not a row was made
(§11). An address already spoken for rings nobody. The `@` menu and the sidebar's foot say the
name alone: a mention is typed by a name.

**The search** (`public/search.js`) is one box over everything, at the end
of the bar over every page and under ⌘K or Ctrl+K. It finds what somebody
wants to *do* — "draw", "too hard", "undo" — as well as every game, chat,
gallery and person by name: each hit is an action in a kid's words with
where in the studio it is (*Edit › Pictures*), wearing its tab's colour,
and pressed it goes there. An action somebody may not take is left out, as
everywhere. The matching is small and its own — a typed word against a
title's words (most), the other things people call it, and the rest; by its
start, or by the letter pairs two words share, so a typo lands — and the
pills' old names find the pages they were. An empty box offers *Things
people do*; whatever is typed ends with *Ask the Builder: "…"*, which opens
its room with the words in the box and sends nothing; nothing found says
*Nothing goes by that name. The Builder might know.* While the box is up,
the tab its lit hit is in wears a ring. ⚠️ Its empty state is about 75 of
the studio's words — over the 50 a screen is held to, with no budget
written for it (CLAUDE.md, Budgets).

**A gallery** (`public/gallery.js`, ideas/galleries.md, 2026-10-27) is
grouped on Galleries as a game is on Games, and has three tabs: its own,
**Gallery**, then **Chat**,
its one humans-only room, and **Share**, its *share link*. The first is its
things as cards, each with the first two lines of its caption; a press
anywhere on one opens it as big as leaves its words on screen, then its name
and the whole caption. For somebody who may change it, the press goes
straight into changing it: the name and caption as fields, saved as they
are left, and a picture in the photo editor; for anybody else they are
words. ✕ in the corner or Escape goes back to the cards, as does the Gallery
tab pressed again. There is no stepping from one to the next here; the
page behind the share link has that (§7). Everywhere a thing is shown — card,
opened, the picture at the top, and behind the share link — it is its
**compressed** copy where the server made one (§4), an animated GIF's playing
round and round, silent, and an opened one says so (*1.5 MB, compressed*)
beside **Original · 8.5 MB**, a link to the bytes it was added with in a tab
of its own, there whenever they are not what is shown. The photo editor
opens what is shown, so an older iPad never draws the original; a GIF shown
as a movie has no *Edit the picture*. *Add
pictures, movies or music* goes straight to the device's picker, one request
a file, each saying where it has got to. *How it looks* opens the words and
the four colours in place and closes from the same button; the studio wears
the colours while the gallery is open, as a game's — and, once any is
picked, all four where they show, as a person's page does (above; the same
`pageLook`, the same `own-look`, `public/css/gallery.css`): the
**Background** is the pane's own in every one of its modes; the **Main**,
**Second** and **Bright** are the stripe under its bar; its name is written in the Bright colour, which rings the picture at the
top; its words stand beside the Second; every card is edged in the Main.
Behind its link (§7) it wears them the same way. A thing's `···` holds
*Put it at the top*, *Edit the picture* (back into the photo editor after
Save or Never mind), *Put
the original back*, *Move earlier*, *Move later* and *Take it out…*, which
confirms because nothing brings it back. A gallery starts closed — its
maker's — and wears no lock, since that is no news; its `···` holds Editors
and Archive and nothing about being played. Driven in the MCP browser at
1280 and 390 as an editor and a reader, never on a finger.

A thing takes **reactions** as a message does (2026-12-27): the same chips
and `+`, the same twenty, drawn by the chat's own `reactionsRow` handed where
its toggle goes — at the foot of its card and under it once it is open. ⚠️
Everybody's, whoever may change the gallery and archived or not, so nothing
about it asks `frozen()`. A chip pressed on a card is not the card pressed. A
press is applied at once and put back if the studio refuses it; somebody
else's arrives as `gallery.reaction` (§9) and lands by the same merge.
⚠️ Not behind the share link: who reacted is a name, and that page names
nobody (§7).

**The studio can tell you things while you are away** (ideas/notifications.md).
A message landing in a room you are not reading already leaves a *mark*; if
the studio is not the thing on screen (`document.hidden`) it also shows an OS
**notification** — the game's name, then who said what, cut to one line. The
decision is `applyMessage`'s, the same one that sets the mark, so the two can
never disagree — narrowed by one rule the mark does not have (2026-11-21):
⚠️ a person's message is told to everybody else, and a helper's, the
studio's and every piece of a plan **only to the person it answers**, every
one of them — `answers` on the message, the last person to speak in that
conversation before it, and null on a person's own. A builder working
through somebody else's plan used to be a notification a piece, to
everybody; the web push below keeps the same rule (`tell`). One per
conversation (`tag`, with `renotify`), so a helper
saying four things in a row is one line that keeps changing. Pressing it
focuses a studio tab and opens that conversation, or opens a window at
`/p/<slug>?chat=<id>` when there is no tab. ⚠️ It is shown through the
service worker's registration (§7) and wears the studio's icon, never the
game's: this is the studio talking, the same reason the sidebar stays cyan.

The switch is the bell in the `who` row — about you rather than about any
game, and that row is the only thing in the studio that is. Whether you want
them is remembered per browser (`gs.notify`) rather than stored, because
permission is per browser and a row saying yes on a laptop that has denied it
is a row that lies; the browser's answer outranks the switch. Absent where
`Notification` does not exist — except an iPhone or iPad in a Safari tab
(`navigator.standalone === false`), where it only exists for the studio opened
from the Home Screen: there the bell is offered and its press says so, for the
same reason as the next sentence. ⚠️ Offered while the browser is
*blocking* them, which is the one place the studio explains a control instead
of hiding it: unlike a greyed button in a bar, this one has a real answer to
give, and somebody who has pressed a bell twice with nothing happening
deserves to hear it. ⚠️ The permission is asked from the press and nowhere
else — asked without a gesture it resolves `denied` without a prompt, which
spends the one chance the browser gives, permanently.

**The bell has three positions** (2026-12-27), and a press goes round them:
everything, **mentions**, off. On mentions it wears `@`, the sign a mark
counts with, and tells you one thing: a message that *mentions* you — the
ids a person's message carries as `mentions` (§9), the same ones that leave
the mark. ⚠️ Only that. Not what anybody else says; not a helper answering
you, which names nobody; not a playtime. The announcements still come, as
they do with the bell off, or mentions would be quieter than off. The press
that narrows it shows one notification saying so — *Only when somebody calls
you by name* — since on a touchscreen nothing else tells what the bell has
become; its title says what the next press does, and `aria-pressed` is
`mixed`. The same rule both ways out: `notifyMessage` in the open studio,
`audience` for web push (`mentions_only`, §3). Its faces, titles and the
round were driven in Chromium with real presses, at one fixed width. ⚠️ No
notification was: that browser refuses them, so what is told and to whom is
held by `test/notifications.test.js` and `test/push-fanout.test.js` alone,
and no real push service has carried one.

**And when the studio is closed altogether**, through web push. A browser
that has said yes subscribes with the push service its vendor runs and hands
the studio the address and two keys of its own (`push_subscriptions`, §3);
the studio signs each send with **VAPID** (RFC 8292) and encrypts the body to
those keys with **`aes128gcm`** (RFC 8291), so the push service carries what
was said and cannot read it. Three routes: `GET /api/push/key`,
`POST /api/push/subscribe`, `POST /api/push/unsubscribe`. Everything is
hand-rolled in `server/push.js` against the RFCs' own worked examples,
because `new-y` gets it from the `web-push` package and this studio has no
runtime dependency at all.

⚠️ **The announcements reach a bell that is off** (2026-10-02). Off is
quieter rather than silent: pressing the bell off subscribes the browser
again with `announcements_only: true` instead of unsubscribing it, every open
renews that wherever the browser has said yes, and an announcement is shown
in a hidden tab with the bell off too. So an announcement goes to every
subscription and anything else to the bell-on ones — and to a bell on
mentions when it names that browser's person (`audience` in
`server/notify.js`). The bell says so in its title. A browser that never said
yes is the one place an announcement cannot reach, past its mark.

**The announcements head the Chats tab** — over every filter, with 📣 in
front of the name and the last thing said under it — because it is the
studio talking to everybody rather than another conversation to look for.
While something in it is unread it is pinned over the sidebar as well, above
the search box and the tabs, on every tab but Chats, so news is seen from
wherever you are; and while it is the room open, so pressing it does not take
it away. Read and left, it is only in Chats (since 2026-10-05: always pinned,
it was furniture). It opens like any
chat project; it lights up in the studio's cyan while something in it is
unread, over the mark every row wears. Its composer is an admin's: anybody
else reads *Only an admin writes here. You can still react.*, and there is no
`+` for a helper and no Archive in its `···`.

⚠️ **No keys in the environment is a 404 on all three**, and the client reads
that as "nobody set push up here" and says nothing: a studio without them
still tells everybody whose tab is alive. ⚠️ The audience is **every studio
account except whoever spoke** — every account can see every project (§3),
which is the same reason the broker has no membership to filter on — narrowed
to whoever has a row, which is what having asked means. ⚠️ It hangs off
`broker.watchMessages` rather than sitting beside each `message.new`: three
places broadcast one, a push has to reach a browser with no connection at
all, and the fourth place is the one that would forget. Never awaited — a
slow push service must not hold up a reply landing in the thread.

⚠️ **Every push shows a notification, a studio window on screen included.**
Until 2026-10-01 the worker skipped one while a window was visible, taking
that for the exemption `userVisibleOnly` allows. WebKit allows none: a push
that shows nothing gets its subscription revoked, so every iPhone, iPad and
Mac Safari would have lost push the first few times somebody spoke while
it was open. In a studio this quiet the banner is wanted anyway — it is
what is being said in the rooms you do not have open. A hidden tab shows
rung 1's and the push's, and the shared `tag` collapses them into one.
⚠️ **The studio subscribes again on every open with the bell on**
(`renewPush`), because the bell reads permission and preference rather than
the subscription and would go on saying 🔔 over one the browser had dropped.
The server takes a repeat as an update to the same endpoint. ⚠️ **404 or 410 from the
push service drops the row** — the browser threw the subscription away and
every send after that is a request nobody will ever read. ⚠️ So does
`npm run deluser`: a push reaches a browser rather than a session, so it is
the one thing removing an account really deletes.

**Games come in five groups** (2026-12-28; four until then, the first two
one *Yours*) — *Games you started* (`originator`), *Games you helped*,
*Games you can help* (open, and not yet either of those), *Other games*, and
*Archived games* last; a list of galleries says *Galleries*. ⚠️ *Helped* is a
hand in a game somebody else started: one of its editors (`mine`), or
`helped` on the project's row — having said anything in a chat of it that
takes helpers, which is asking its builder for something, or, in a gallery,
having put a thing in it. It outlives the game being closed again. ⚠️ It is
only what the studio has a row for: a file saved by hand in an open game,
with nothing said, leaves a commit and no row, and that game stays under
*can help*. The first four are about what you may *do* to a game, so
an archived one is only ever in the fifth whoever made it; it was italic
rows scattered through the others until 2026-09-06, which put a game
nobody is working on any more in the list of games you are looking for. Each
group carries a count, because a shut group with no number on it is a
question. Open or shut is remembered per browser (`gs.group-<id>`), and only
the last two can be shut — *Other games* and *Archived*, which are shut
until opened; how is the place's, above. (The headings were the controls,
with a caret, and a filter opened every group, while the groups were a list
in the sidebar; both went with that list on 2026-12-28.) A group with
nothing in it is still absent entirely.
Within a group, the *published* games come first, under a faint wash of the
studio's cyan, then the rest; in each half the game that changed last comes
first (`updated_at`, §3): a write to its tree or a change to its row, never a
message — a busy chat is not a changed game. A `files.changed` from any game moves that game's row as
it lands, on the tab's own clock; a `project.updated` refetches the list
(§9). The line under a game's name still follows its newest message, and
says who it is from first (`preview_from`, worded by `lastSaid`): *You*, a
person's name, *Bot* for any helper, *Studio* for the studio's own notices —
so a helper's name is never needed for a game that is not open.

**The arc** (`public/arc.js`, ideas/doneness.md), walked with the
**Wizard** (`public/wizard.js`, below): how done a game is,
apart from whether it is out. A game
collects **stamps** in the order its type sets: seven for the arcade, eight
for a visual novel — story where the loop is, reading aloud where tuning is —
five for a quiz, and a blank game takes the arcade's seven with the question a
template would have answered in front — whose check, a `SPEC.md`, Game Design
has usually ticked already. A game still in Game Design has no `Building`, so
no line there.
The steps are numbered from their position — *Step 3* — so no stamp's name
carries a number of its own. ⚠️ The stamps themselves — their ids,
their order and every word on them — are `public/arc.js` and are not repeated
here: they are the wording of a card a kid reads, reworded whenever the words
are wrong, and a list of them in the design-of-record is a second truth that
goes stale the first time somebody improves a sentence. The tests hold the
ids for the same reason. Each stamp is one principle real game makers hold,
in a kid's words, with what makers say about it, the **checks** the studio
ticks from the
tree and the row (names, never a file's bytes), and two or three **asks**.
The stamp is the person's call: *This one's done ✓*
moves `projects.stage` (§3) by one, the last earned stamp's `···` takes one
back, and the checks are hints, never gates — publishing never waits for a
stamp. Editors press; everybody sees. The
preamble carries the same stamp so the builder's answers fit it (§8).
Nothing about stamps on the front page or in the sidebar, yet: doneness is
the maker's.

**The Wizard** (`public/wizard.js`, `?mode=wizard`, a page of the Overview;
since 2027-01-01) is where the arc is walked. Until then a line at the top
of every builder room went to the Overview, whose asks went back to the
room with words waiting in the box: three screens to say one thing, and a
line in a chat that did nothing there. ⚠️ No chat has that line now. One
page, one step at a time: a little wizard, drawn in the studio's cyan, says
what the step is for in a speech bubble; under it the step's checks, its
asks as chips, a box — *Or say what you want…* — and the one button that
earns it; beside them (under them on a phone) the game itself in a small
player, with *Open Test*. ⚠️ An ask is **sent**, not put in a box: to the
builder's room, which is never opened, and what the builder is doing about
it is said on the page (`wizardSees`, `public/stream.js`, is what redraws
it for a message landing in that room). A step may ask a question of its
own — *Hey, tell me a little about the game you want to make* — whose
answer goes on the end of the ask. Earning a step shows the next one in
place. *Every step* / *Hide the steps* opens the whole arc under it; a game
still in Game Design has *Go to the design* and no steps.

⚠️ The step a game is on is `stepAt(arc, stage, facts)` (`public/arc.js`),
one function for the Wizard, the Overview's card, the preamble's line and
`POST /api/projects/:slug/stage`: the stamps it holds, moved past every
stamp marked `auto` whose checks the tree already meets — a `SPEC.md`
written by Game Design, a hero and an icon — so the Wizard never asks for
what is plainly done. Looking writes nothing; the column moves when
somebody earns the step that lands on.

**The Overview** (`public/overview.js`, since 2026-12-21; as cards since
2026-12-28): a game's first tab, `?mode=overview`, the whole game on one
page — asked for because too much was behind the `···`, the publish button
most of all. Everything that can be done with a game is one press from it,
and ⚠️ a game has no `···` any more: its choices are here and nowhere else
(a gallery and a chat project, having no Overview, keep theirs). ⚠️ Still
short on purpose: a line says a state in a word or two and explains
nothing, and the one thing that takes room — every step of the arc — is
closed until its line is pressed. At most 80 of the studio's own words with
nothing opened, which `test/overview.test.js` holds it to (79 at its
busiest: a published game with levels and a playtime): the operator
lifted the 50 for this page (2026-12-28, CLAUDE.md Budgets), and the guard
is what keeps a new line from being free — ⚠️ it was 65 until 2027-01-01,
when the Achievements and Levels cards were asked for. The game's own words
— its sentence, a level's name, an editor's name, the step's name — are not
counted. In order (the operator's, 2027-01-01):

- The top card: the hero (or the icon); **a sentence about the game**, its
  own — the `tagline` of its `config/words.js`, which is what its own title
  screen says (`taglineOf`, `server/routes/projects.js`; the open project's
  `about`; it was the first paragraph of `SPEC.md` until 2027-01-01), and
  ⚠️ nothing when the file has none: none is made up. After it, for whoever
  may change the game, a small pencil: the way to `config/words.js`, whose
  ✕ comes back here. One line of facts — the **game type** by its
  own name (its template's title less the article, *Racing game*; ⚠️ left
  out for a game no template made, and in Game Design; `typeTitle`),
  *Multiplayer* in a game that holds the multiplayer library, when it
  was started and when it last changed, each as a day (`dayWhen`) — and the
  choices: **Copy the link**, whose hover says *Anyone with this link
  can play this game* over the address; **Publish**, green; Unarchive. A
  published game wears a *Published* pill and an archived one a tag.
- Cards, two across where there is room, each a tile, a name and at most
  one gold number. **Playtimes** first when somebody has picked a time
  (below). **Wizard** — *3 of 8*, a segment a step, the step's name and
  *Do this step*, which opens the Wizard; ⚠️ here while a step is left and
  the last card once none is. **Achievements**, on a published game only,
  once its numbers are read: how many there are to earn, then *Joy to
  earn*, *Trophies*, *Joy given*, *Trophies won* and, where the game keeps
  a board, *High score* — a zero said as a zero. **What's inside** — Edit's
  pages as underlined links with their counts (*20 levels*, *2 pictures*,
  *44 files*), Versions among them, and *Go to Edit*. **Levels**, in a game
  that has them: how many, the three newest — its name or *Level 3*, who
  made it, when — and *Make one*, into its editor (`GET
  /api/projects/:slug/levels`, below). **Playtimes** here when nobody has
  picked a time. **Scores** — the top three and how many players, and *See
  everybody*. **Editors (open)**, or **(closed)**, which is all that says
  whether the studio may change it — a row a person, *started it* or *can
  change it*, and *Add somebody*.
- The choices made once in a while, at the foot: Rename, Fork, and at the
  far end whatever is red — **Archive**, or on a published game, which
  cannot be archived, **Unpublish** — so the thing that takes something
  away is always in the one place.

⚠️ **A red choice asks first** (since 2027-01-01). Anything red in a `···`
whose words do not end in `…` — which already says a dialog is coming — is
wrapped by `more()` in the one dialog `sure` (`public/main.js`,
`DIALOGS.sure`): its own words as the question, Cancel, and the same words
on the button. The red links of the track and world editors go through it
too. Archive and Unpublish have dialogs of their own, as before.

**Who made a level** (`server/levels.js`, `GET /api/projects/:slug/levels`,
signed in): read from the level file's own history rather than kept — no
row, no key in a file a helper could write. Each of the last 40 versions of
`config/level.js` or `config/bodies.js` is read oldest first, and a level
is followed from one to the next as the same rows, else the same name, else
the same place; one that matches nothing is new, and whoever committed that
version made it. Kept by HEAD, so it is read once a version; a save still
waiting to be committed is its saver's (`pending.authorOf`). Each answer is
`{ n, name, by, by_id, alias, at }`. ⚠️ The studio's alone: it says a
person's name.

**The Playtimes card** says one of four things. In a game that cannot be
played together yet: *Not played together yet* and **Add multiplayer**, for
whoever may change it, and no card for anybody else. With none coming:
*Nobody has picked a time* and **Set a playtime**. With some: a `+` in the
card's corner sets another, the soonest is drawn in full — its day on a
block, when, *Today* / *Tomorrow* / *In 3 days*, who set it up, the heads of
who is in, and its one button: **I'm in**; or a *You're in* pill beside
*Can't make it*; and from ten minutes ahead **Join them**, into its room —
and each one after it is a line, when and how many are in, with the same
button.

⚠️ What it no longer has: ▶ Play (the Test tab), a row a chat (the Chat
tab's cards, which carry the plan under way), thumbnails (Edit's cards)
and, since 2027-01-01, a Versions card — it took seconds to arrive, and is
Edit's last card now, drawn at once and filled in when the log lands, with
*See all versions*. The Wizard and Scores are pages inside the Overview,
each under a bar with the way back; Versions is a page of Edit.

**Edit's cards** (since 2027-01-01), in order: the type's own editors and
the level editor where the game has one; Pictures; Sounds; Controls;
**play.js** — *The numbers it plays by*, straight into the file's form;
Achievements; Files; **SPEC.md**; **words.js**; Versions. A file's card is
there only when the game holds the file, and its ✕ comes back to Edit.
⚠️ *Add levels* is not a card any more — it made no sense on a game with
no use for a grid — and is a thing to do in the search (`addLevels`,
`public/overview.js`).

⚠️ Every choice is an item of `gameChoices` (`public/chat.js`), so what
somebody may not press is decided once and left out — nothing is greyed.
The open project carries what it needs: each of `chats` its `preview` and
`preview_from`, and `recent`, the last three things said in it, oldest
first, cut to 160 characters, never a plan's piece (`recentSaid`), which
the stream keeps current; `plan`, the newest plan that is a draft, queued,
running or paused (`planGlance`, `server/plans.js`), which a `plan.update`
keeps current; `started_by`; `about`; `tweaks_chosen` (below, Test); and
`playtimes`, each with who is `going`. A new
game does not open on it: the address, then what this browser remembers,
then the type's first editor, then the chat, as before. Seen in the MCP
browser at 1280 and 390; never on a finger.

**Who is coming to a playtime** (2026-12-28): `playtime_goers`, a row a
person a playtime (§3). Whoever sets one is in; anybody signed in says so
or takes it back with `PUT` / `DELETE
/api/projects/:slug/playtimes/:id/going`, which answers the game's
playtimes and tells everybody with the game open. A row shows their heads
and *You and Robin are in*. It changes nobody's notifications: every bell
that is on still hears every playtime.

**A game on squares.** *Add levels* is a dashed card, the last of Edit's,
in a game that has no editor (`editorsFor` answers none: a blank page's, an
arcade game's, never one still in Game Design), for whoever may change it
(`public/edit.js`; it was at the Overview's foot until 2026-12-28).
The **grid library** goes in (`POST …/libraries`, §4) with a first level for
`config/level.js` unless the game has one; the **Level** card is on Edit as
soon as the files land — `editorsFor` asks them (below) — and the builder's
chat opens with the ask to use it in the box, sent only when the person
sends it. Until the builder has, the game does not read the squares that
are painted. Driven in the MCP browser on a blank-page game (2026-12-28).

**Playing together, on the Overview.** *Add multiplayer* is on the
Playtimes card of a game without the multiplayer library (§4), for whoever
may change it: the library goes in (`POST …/libraries`) and the builder's
chat opens with the ask to use it in the box — avatars, the lobby, and
voice — since the page's `<script>` tag and the game's own code are the
builder's to write; nothing is sent until the person sends it. In a game
with the library, *Set a playtime* is everybody's in the studio: a dialog
with one `datetime-local` field, tomorrow on the hour to start with. Each
**playtime** (§3) says when, in the reader's own time, and who set it up;
*Join them* is a link to the game (`<play_url>`, its plain address): a
playtime is played in the game's one room, so that however anybody comes to
the game they are in it (Dann, 2027-01-01; §7); the soonest's `···` has *Call it off* for
whoever set it or may change the game. The open project
carries `playtimes`, and `playtimes.changed` keeps every tab's current
(§9) — ⚠️ but whoever set or called one off takes the list from the answer
itself, and a tab back from a dropped stream reads `playtimes` and `plan`
again (`catchUp`, §17): left to the event alone, a list still saying *None
yet* got the playtime set twice. *Set it* takes one press at a time, and a
playtime an hour gone is dropped from an open tab as it is from a fresh
look. The reminders are `playtime.soon`: a notification through the same
service worker as a message's (`notifyPlaytime`, `public/notify.js`), shown
whenever the bell is on — the studio on screen or not, since it is about
another place — and pressed, it opens that game's Overview. Through web
push it is kept ten minutes for a phone that is off, where a message's is
kept four hours: *Playtime now* that evening is worse than nothing. ⚠️ No
real push service has carried one.

**Typing an `@` in the composer opens the menu of everybody it could reach**
— the people, then the helpers, in the order the Crew tab lists them, each
with a line saying what naming them does. Arrows walk it, Enter or Tab picks,
Escape shuts it, and what has been typed after the `@` narrows it by the
server's own rule, so an email address in a message never opens it
(`server/mentions.js`, §3). A helper who is not in this room is offered too,
because naming one is what puts them in it — except where the `+` that does
the same thing is not offered either: the human-only room, the *builder*'s,
and a game this account may not change. An `@` is what makes a helper answer
at all and what leaves a person a mark, and the only way to find out a name
was mentionable used to be to guess it or go and click it in the sidebar.

**A `:name:` in a message becomes its emoji on the way out**
(`public/shortcodes.js`, decided 2026-10-02): the thousand emoji used most,
by Unicode's 2021 frequency ranking, under every name GitHub's gemoji gives
each, typed into the file under gemoji's MIT notice. ⚠️ Less four, because
kids use the studio: 🖕 🔞 🔫 🚬 under any name, and 💩 as `:poop:` and
`:hankey:` but not its third — 996 emoji, 1,029 names, held by a test that
asks of the emoji rather than the names. It happens
in the browser, in `sendMessage`, before the pending bubble is drawn, so what
shows while it sends is what was sent; the stored body holds the emoji and
never the name, and the server takes it like any other text, cap included.
Any case; never with a letter or digit against either side, so `10:30:45`
and `1:100:1` stay as typed; never inside backticks, where code pasted for a
helper is meant character for character. A reaction is untouched — its
palette is a fixed twenty (§10).

**Everything you can do to the whole game is one list** (`gameChoices`,
`public/chat.js`) — Rename, Fork, Editors, Publish, Archive, Unarchive —
absent rather than greyed for anybody who may not press it: Fork is
everybody's; Rename, Editors and Publish are an editor's; Archive is
the *originator*'s, only while the game is unpublished, and Unarchive is the
same person's, only while it is archived (§11). ⚠️ A game's are on its
Overview, each beside what it is about, and a game's bar has no `···`
(2026-12-28; until then they were all behind one beside its name, with
*Add chat*, which is gone). A gallery and a chat project, having no
Overview, keep theirs behind the `···`: nothing to offer means no `···`,
and every item asks in a dialog and ends in an ellipsis — except Unarchive,
which asks nothing, because it undoes rather than does. A bar holds
only state: the padlock and the `archived` tag.

**Every thing has one `···`, on its row, and nothing else that changes it.**
A scene, a line, a choice, a mood, a file, a version, a helper, the chat
you're in: each row's `···` holds what can be done to it, in one order —
Rename, Duplicate, then what is its own (Start here, Move up, Move down,
Bring back), Delete last in crimson — with nothing the reader may not press:
a refused item is absent, and a thing with nothing to offer has no `···`.
What *looks* at a thing is a link on the row (`Show changes`, `All files
changed`, a scene's *comes from*); what makes a new one is a bordered button
where it lands (`Add a file`, `+ Add a scene`). One `Duplicate…` covers all
three destinations a file can go — this game, another, or a picture into the
*studio collection*. `more()` in `main.js` is the one implementation;
`S.menu` holds which is open, keyed by the thing, so a render keeps it and a
click elsewhere closes it.

**The inspector** (a working name, ideas/calm-shell.md) is the selected
thing's fields, opened **in place** (since 2026-10-05, when it left the
rail; `inspector()` and `fieldRow()` in `dom.js`, one box for every editor):
in the story editor a scene's name, ways in, note,
picture and music, a person's name, note and moods, and the title screen's
two lines, each at the head of the steps; the adventure's the same at the head
of the spots; a sound's editor under its row in Hear; a character's under
Pics' cards; the plan canvases' chosen point, thing or kind of square under
its row in the side column. One open at a time, the same row or card closing
it. Its fields keep the ids the focus snapshot knows (§17), so the caret
survives a render. A file has none: its bar in the centre already says what
it is, and a picture the studio wears says under it what it dresses.

Beside the game in Play, or under it on a narrow one (below), are the
**tweaks** (`public/tweaks.js`, 2026-10-04;
until then the scores and achievements, which are pages of their own now):
the game's tuning files — every `config/` file but the ones that are content
with editors of their own — as the config form's own rows. ⚠️ Only the
ones **you chose** (2026-12-28, a person's ask: *select some tweaks for a
run*): one list, each a name, its field, the comment on its line, and two
icons — *reset*, there only while it is changed, with what the file says
beside it (*was 9*), and *drop*, out of your set. **Choose** swaps the
panel for every value there is, a tick each, under the name of its run —
the one-line comment standing over a run of values (`// Jumping`,
`headingOver`), else the group it is in, else the file — with a box that
finds one by its name, its keys or its comment; **Done** swaps it back.
Touching a row chooses it, and so does changing its value. A name is the
key read as words, less its group (`PLANK_SHAKE` is *Plank shake*,
`tweakName`): nothing nicer is made up.

⚠️ The set is a person's and a game's, so it is the studio's to keep:
`tweaks_chosen` (§3), written whole by `PUT
/api/projects/:slug/tweaks/chosen` — a file and the path to the value,
each path through `checkProjectPath`, no file opened — and carried on the
open project. Anybody who can open the game may choose, since choosing
changes nothing in it. Until somebody chooses, it is the first six numbers
of `config/play.js`. A choice whose value has left the file is skipped,
not deleted: it may come back. ⚠️ Nothing stays changed out of sight:
dropping a value that is being tried puts it back first — asked when the
button is pressed, never remembered from when the row was drawn, since a
number changed lights its row in place — and a value being tried is beside
the game whether it is chosen or not, because what is tried is one
browser's and the set is on every device.

A value changed there is **tried**, not saved: it goes into the
running game at once, the preview player writing it into the live object
(`PLAY.GRAVITY = 600`) or, for a plain value, assigning it (`GRAVITY = 600`),
its row lit cyan with a dot, and it is kept in this browser for this game.
⚠️ The assignment works because the games origin serves a config file's
`const` as `let` (§7's route table). Until 2026-11-30 a plain value kept what
the file said, and its field did nothing: the builder writes every value
plain (`const NAME = value;`, §8), so 23 games' tweaks — `hehehe`'s 116 of
123 — were fields that changed nothing. Only a plain value over a plain value
is assigned, never over an object. Every number has a **slider** beside it,
dropping under the box when the row has no room for 7rem of it: from 0 to
twice the file's own value — the tried one never moves it — or as far below
zero as above for a negative one, in steps of the value's own decimals; a
number typed past an end widens it, a negative one making it reach both ways,
and it never narrows. The config form under Code has the same rows, so the
same sliders. ⚠️ A number's row is lit in place when it is left,
never by a render: it is left by pressing something else, and a render
between that press and its release replaced the button under it, so **Save
them** or **Reset all** (*Undo*, then) pressed straight from a number did
nothing until pressed again (2026-10-05, `test/tweaks.test.js`); what it
was and the way back to it are in every row for the same reason, hidden
until it is changed. Every new page of the preview is handed the
tweaks before the game's own code runs — each file's the moment that file has
run, from the games origin's own copy the player keeps — so a reload keeps
them, and so does Back to a pin. Kept as values where they sit, never as a
copy of the file, so somebody else's change to the same file meanwhile
stands: **Save them** splices each tweak into the file as it is then and
writes it — the chosen set is kept — and **Reset all** drops them all. A
tweak let go — reset, dropped, or a field put
back to the file's own value — is undone where the game is, with no fresh
page: the player keeps each object's values from before it first wrote into
it, and puts back the ones nothing tries any more. **Make some with the
builder**, which this section once
carried for a game with no achievements, is beside *+ Add an achievement*
on Edit's Achievements page. It opens the builder's first room with the ask
waiting in the composer, unsent (it made a room called *Achievements* until
2026-12-28, when nothing makes a room any more). An achievement is a rule over
the moments a game says, and saying them is code, so the first ones are the
builder's job rather than the form's.

⚠️ It was an icon strip with the name and the headcount on a `title` until
2026-09-06, which is nothing at all on a touchscreen: the studio is used on
phones, where there is no hover. Anything a row has to say goes in the row.
The best score stays in the preview's own foot as well — it is the number the
game is being played for, and it belongs on the frame rather than in a list
below it.

**The row under it is the tabs** (since 2026-12-28; `renderTabs`,
`public/chat.js`): a game has four — **Overview**, **Chat**, **Edit**,
**Test** — each its icon on a tile of its own colour (cyan, pink, violet,
green: the tab's and its pages', `tint-<tab>` in the stylesheet, and never
one of the four colour roles) over its name, the one you are in lit along
its foot. Every other surface the centre can show
is a **page** inside one of them (`modesFor`, `tabsFor`, `pagesIn` in
`public/game-types.js`): the Wizard and Scores inside the Overview; the
type's editors (**Write** for a visual novel), Pictures, Sounds, Controls,
Achievements, Files and — since 2027-01-01 — Versions inside Edit, which
is itself a card a page, each
with a look at what is in it and a count (`public/edit.js`). A page inside
a tab has a bar over it — a chevron back to the tab, the page's tile and
its name (`subBar`) — and keeps its tab lit. A gallery's three are all
tabs; a chat project has no row; a game in Game Design has no Test, having
no game yet. **The tab you are on, pressed again, goes back to how it
opens**: a page inside it closes, an open file closes, a room goes back to
Chat's cards. On a phone the same row is along the foot of the screen
(§17). Chat wears the game's unread mark while no room is on screen; Edit
wears the dressing dot.

⚠️ **The ids are the code's words and did not move when the buttons did.**
`pics`, `hear`, `controls`, `code` and `versions` are Pictures, Sounds,
Controls, Files and Versions on screen, and `play` is the tab called Test;
`edit`, `achievements` and `scores` are new, and a game's `share` is gone —
its link is on the Overview, its achievements a page of Edit, its board a
page of the Overview (`?mode=share` opens the Overview, which has the
link, and `?tab=scoreboard` Scores). A tab pressed opens on itself — its
cards — every time, never on where you were last; ⚠️ but for Edit in a game
still in Game Design, which opens on the design's cards, there being
nothing else to edit yet (`tabOpens`), the way back over them leading to
the rest of Edit. The pills were named for the senses from
2026-09-04 until this — Speak, See, Hear, Touch, Recall — and that trial is
over: every button says what is behind it, which is also what the preamble
calls it (§8), `Controls` included. `what` on each mode is the line on its
card, under the pointer on its tab, and in the search. Which is showing is
the centre's one piece of state (`S.mode`), in the address as `?mode=`,
remembered per game; a game opens on what the address says, else what the
browser remembers, else its type's first editor, else Chat. Leaving a mode
lands the game's *pending commit* (§5).

**Chat, in a game, is two cards** (`renderRooms`), side by side, one over
the other on a phone: the builder's room, then the humans'. Each says who
answers in it — *Say it, and it gets built*, or *Just the people* — the
last three things said and by whom (`recent`; a helper's name in pink),
its mark, the plan under way as a segment a piece, and a box that says
something into it and opens it. ⚠️ The box is a plain field of its own
that hands its words to the same send: never a second composer, which is
one node holding the draft and the `@` menu (§17). A card pressed opens
the room: its thread and composer, under a bar with the way back to the
cards, the room's name, and the helpers listening. `S.room` says which of
the two is up; bare `/p/<slug>` is the cards and `?chat=<id>` a room. A
chat project and a gallery's Chat are one room and have no cards.

⚠️ **Nothing in the studio makes a third room any more** (2026-12-28): the
`···`'s *Add chat* went with the `···`, and the achievements editor's ask
(`askForAchievements`) goes to the builder's first room, where it made one
called *Achievements*. `POST /api/projects/:slug/chats` still answers, and
a game that holds more rooms keeps their threads: each is a smaller card
under the two — its name, the last thing said, the way in.

**The body of the centre pane is the mode's.** A room is its own bar —
the way back, its name, the helpers listening and the `+` that calls
another in — over the thread and composer. An
**editor** is a surface a *game type* brings, one mode each
(`public/game-types.js` maps `projects.type` to its editors — the whole
registry), taking the whole pane like the chat does. Code — the **Files**
pill — is the file list with the open file's editor under it: folders first,
then files, each alphabetical (ignoring case) at every depth, each folder a
step further in, every folder shut until it is opened, and the folders on
the way to a file opened from elsewhere opened for it (`files-tab.js`, since
2026-10-29); Versions
is every past version of the game — `git log`, one row a commit, each
opening its diff — its own mode now, no longer folded into Share; Share is
one page — the game's address, then the achievements
and the scoreboard, each keeping the rendering it had as a rail tab. Under
the address it says one thing, published or not — *Anyone with this link can
play this game* — and what changes is its originator's button: **Publish**,
green, or **Unpublish**, red, each opening the dialog that says what it means
(2026-12-27). `S.chat` is
untouched by the mode, so the chat behind another mode keeps filling and a
mention marks the Chat tab rather than being read. The *story editor* is
the first editor (below); a type may bring several. Old addresses still
read: `?edit=` is a mode, `?tab=files` is Code, `?tab=versions` is Versions,
the rest are Share.

**Pics and Hear are the game's files by kind, not by folder.** Pics is
cards: for a visual novel, **Characters** (one per *cast* member, first
mood) over **Places** (backgrounds, with scene counts); for an *adventure*,
**Places** then **Things** (the pictures its spots pick up); for every game,
**Sprites** (first frame), **Pictures**, the three *reserved images* under
**Studio dressing**, and **Other pictures** last, so nothing the tree holds
is missing. ⚠️ A card pressed **once** opens full width in the *pixel
editor*, the bar's ✕ — or the Edit tab pressed again — the way back, the file's
own `···` beside the ✕ since on a phone the card it came from is gone; a
picture the studio wears says under the bar what it dresses. Selecting a
picture first and opening it on the second click was a step that bought
nothing, and Code's rows already went straight to the editor. A character's
card opens their fields under the cards, the same card closing them. Hear is
rows, sounds over music; the open one's *sound editor* — or a player, for one
not made here — opens under its own row, closed by the same row. Each has its
maker at the top. Pics'
is three buttons rather than a dialog — **Draw a picture**, **Upload a
picture** straight into the device's own picker, and **Grab a picture**
(*Add from the studio* until 2027-01-01),
the *shelf* (below) with every kind on it at once. Every way into Pics adds a
picture, so a dialog there was a menu whose every road led to one of three
places anyway; Code's *Add a file*, which really does choose between kinds,
keeps its dialog and its own copies of all three. *Add a sound* is that
dialog narrowed to uploading and the sliders — no shelf, which is pictures
only. The tree is still Code's — a file opened elsewhere still opens under
Code.

⚠️ **Studio dressing is the one section that shows with nothing in it**, and
it heads the page (Dann, 2027-01-01). The three are the only files in the
studio whose *name* is what makes them work, so nothing on any pane could
ever have said they exist: a game wearing none simply had no section, and the
only way to learn that a file called `hero.png` would show was to be told.
Each one the game does not wear yet is a **dashed card** in the section's own
row — its name, what it dresses, the studio's dot on the hero and the icon
while a game you started lacks them — and pressed it asks how: drawn here on
a blank canvas of the right shape, brought from the device, or picked off the
*shelf* — **Grab a picture** again, every kind on it as under Pics, the one
shelf whose pick lands under the reserved name rather than its own. ⚠️ Once
it is worn that card is gone: the picture is a card like any other, opened to
be drawn on, and **Replace…** in its `···` asks the same three ways (and
*Take it off*). Replace is there because a picture found by its name cannot
be swapped by adding another: anything else added under Pics lands under its
own name. Until then a button at the far end of the label — *Add dressing*, then
*Change dressing* — led to a dialog of the three, which a chat and a gallery
still have behind **Dressing…**. A picture from the device or the shelf
is made a `.png` whatever it arrived as and fitted (`asPng`, shared with the
story guide): the studio looks for these three by name, and a JPEG called
`hero.png` is a lie the browser happens to forgive. On a game nobody here may
change the section is absent again — an empty section with no button under it
is an offer that cannot be taken up.

**Questions** is the quiz's editor as a mode: `config/questions.js` opens on
arriving, its bar has no ✕ — nowhere to close it to — and the form saves
itself like the story does.

**Controls** is how the game is held, the same way: `config/controls.js`
opens on arriving, no ✕, saves itself. Two halves.

The **shape** is one wide row per thing the studio offers, in the registry's
order and words — the same ones Game Design's *How do you play it?* offers (§4) — with the
*arcade* family opening into its three manners underneath while the game
wears one: one open at a time, in its row. The row already worn is cyan and
*not a button* — a greyed-out row is a question it can't answer — nor is
any row in a game you may not change. Picking one writes `SCHEME` only —
⚠️ never the bindings, whose left-hand words are the game's own code, and
⚠️ not the notes above it either, which still describe the shape it was
seeded with (a TODO line).

Then **what each player does**: a row per verb with its bindings as chips,
read-only for the same reason. A verb **opens in the row it belongs to**,
into a row per binding — the chip, its words for a player ("the space bar",
"the controller's right stick pushed left"), and *Take it out* in its `···`
— over the three ways to add one. A key is **pressed** rather than picked
from a list of a hundred: the button installs one `keydown` listener that
takes itself off with the first key, Esc cancels, and the friendly name is
what gets written (`key:space`, not a space nobody can see). A controller
button or on-screen control is a select of the shape's own vocabulary, so a
shape can only be given what it draws; a drawn button also carries its
**name** (starting as the verb's own) and *it latches* (`touch:` ↔
`toggle:`) — only a drawn one does, since a key or pad button staying
momentary keeps the desktop feel.

The shape's two knobs sit under it: `BUTTON_SIDE` where anything is drawn,
`STICK_DEADZONE` where a thumb works a stick — ⚠️ **written the first time
one is used**, since a shape seeded without them never declared them, and
`input.js` reads `"right"`/`0.35` for itself until one is there.

Under the verbs, every binding this shape lacks — a `stick:` in a swipe
game, a drawn button in a `none` one — is said in words, with *Take it out*
in its `···` too, and struck through in the verb rows above, or a row would
show a control that looks like it works. One check runs over the whole
file: a shape that draws something with bindings that never name it is
unplayable on a phone — exactly what picking a shape without rebinding
causes. That's what declaring the shape is for: a file claiming `swipe-tap`
while binding six drawn buttons has left its shape, and the panel says so.

⚠️ Shape-locked like the quiz: `CONTROLS` must be a group of players, each a
group of things to do, each **one line** of bindings. A list where a line
belongs, or anything the reader won't touch, falls back through the generic
form to the text with the reason said; a declaration the panel doesn't know
is named at the foot rather than hidden. The model is
`public/controls-editor.js`, shared with `npm test`; the panel is
`public/controls-form.js` — both render wherever the file is open, Code
included, since one renderer reached two ways isn't two surfaces (the
*story editor*'s rule).

**A game a person makes is open** — the whole studio may change it — until
an editor closes it in the `Editors` dialog, putting a padlock on its name.
This is a studio of people who trust each other: a game nobody else may
touch should be a decision somebody made, not the default. A fork starts
open too, whatever the original was. ⚠️ Stated at the INSERT rather than the
column's default (which stays 0), since a database from before already has
the column and SQLite can't change a default after the fact. A chat project
is everyone's by rule rather than by column (§11): nothing reads its
`open_edit`, so it wears no padlock and has no `Editors`.

**Play is the running game** (since 2026-10-05; until then the rail, beside
every mode): the preview, the preview player's controls and `Open` on its
foot, the note or the robot's under it, the problems and moments it reported,
on the game's own loud surface; and the tweaks (above), each side scrolling
on its own so the game stays on screen while a number is tried (2026-10-05).
From 700px across — Play's own width, a container query, since the sidebar
takes 260 of a laptop's — the tweaks are a 320px column beside the game, and
**Hide tweaks** on the preview's foot puts them away for a bigger game,
remembered per browser (`tweaks-panel`); its label flips to *Show tweaks*.
Narrower, they are under the game, which takes at most `GAME_SHARE` (55%) of
Play, and there is no button: put away, they would gain the game nothing.
Without a tweakable file Play is the game alone, as big as ever. Nothing
folds the game away: leaving the tab is how. ⚠️ **Off Play the game stays loaded and
paused** — off its tab, and on a phone while the list is up instead — the
preview player told so whenever that changes (`placePreview`, `playOnScreen`)
and on every new page — because the builder's *shot* is taken from the live
preview when a message is sent, and messages are sent from Speak: unloaded
off its tab, the builder would never see the game. A page that loads off Play
— every helper write reloads it — is paused before its first frame, so it is
handed one with no time in it the moment the game asks, or the shot would be
a canvas nothing ever drew on. It carries on coming back,
unless it was paused by hand; it is unloaded only when no game is open. The
preview is a thing, so what changes it is in its own `···`: the **shape** to
try the game in — Normal (4:3), Wide (16:9), Phone (9:16), Square — a tick on
the one it is in, remembered per browser. A game decides its own size from
the window it is given (`Screens.fit`), so giving it a phone's window is the
only way to find out what it does on one. The frame is the biggest box of
that shape Play's width and height allow less room for its foot, centred,
with the foot under it the same width — a bar wider than the game it belongs
to reads as a bar belonging to something else. `Reload` is gone — a save
already reloads it. **Try this scene** and **Try it** open Play (`tryFrom`),
on the editor's place when it names one; the address carries the mode, so
Back is the way back to the editor. The file editors open by kind: a picture
under Pics or Code, a sound under its row in Hear, everything else under
Code.

**A game lends the studio its four colours** — its *look* — while it is
open. `config/look.js` is read once for both the *palette* and these; the
four are set on the shell as `--look-*`, read only by the chat pane, its
buttons, the composer, the game's actions and Play. The sidebar stays
the studio's own cyan on purpose, so the studio never looks like whichever
game is open. ⚠️ Each value is checked before reaching a style attribute —
no colon or semicolon, so it can't close the declaration and open another,
and no `url()` or `var()`. A game naming none of them wears the studio's
defaults, so a partial look is fine; a helper's edit to `look.js` re-reads
unless the editor holds unsaved colours.

**Three picture names at a game's root are reserved images** — the studio's
dressing, not the game's: `chat.png` tiles behind the conversation,
`hero.png` backs the bar over it and the game's card in the catalog (§7),
`icon.png` sits before the game's name in the sidebar and on its card in the
catalog (§7). Root rather than
`assets/` on purpose, so a sprite happening to be named `icon.png` doesn't
become the studio's dressing; the upload dialog routes the three names to
the root the same way it routes a strip to `assets/sprites/`. All optional
— a game without one wears the studio's own look — and person-made like
any other picture; the preamble names them so a helper asks rather than
filing a wallpaper where nothing looks. They sit under a wash of the game's
`deep` colour in the studio, a plain dark one on the catalog card.

**Dressing** (`server/dressing.js`, `public/dressing.js`; Dann, 2026-12-29:
*a kind of universal primitive, so if we expand the dressing then it affects
everything that gets dressed*) is those three as one thing every project
has. One list of **slots** — `chat`, `hero`, `icon` — on each side of the
wire, tested to match; a project's row says which it wears
(`dressing: {chat, hero, icon}`), one route reads any of them
(`/api/projects/:slug/dressing/:slot`), and one cache holds what was fetched
(`S.worn`, `worn(slug, slot)`), which every surface that shows a project
asks: the bar over it, the pane behind its conversation, its row in Lately,
its card on Games and Galleries, its row on Chats. ⚠️ A new thing to wear is
a slot added to the two lists, and a chat, a gallery and a game all have it:
no surface that shows a project names the three. (A game's three *file*
names are still said where its files are the subject — the arc's checks,
the catalog on the games origin, the preamble.) Where the bytes are kept is the
one difference, and it stays inside `server/dressing.js`: a game's are the
reserved images above — files, written through the file door, so each is a
version and the games origin can serve two of them — and a chat's or a
gallery's are rows (§3), put on with `PUT` and taken off with `DELETE`. The
way in for those two is **Dressing…** in the `···` of the bar, then which of
the three, then *Upload one*, *Grab a picture* or *Take it off* —
⚠️ no *Draw it*: the pixel editor opens a file, and they have none. A
gallery's own picture at the top of its page is a different thing and is
left as it was. The client holds every project's icon and hero that a list
could show, and the open one's wallpaper, as object URLs — fetched when the
row says it is worn, asked for again on `files.changed` (a game's) or
`dressing.changed` (the others'), revoked on replace, and let go of with
nothing asked when one is taken off. The routes send `no-store`, and a
background rebuilt by every render would refetch on every keystroke.

The libraries under `studio/` — the eight in the core set and the physics
and render3d extras, what each does, the manifest, the compatibility law, the sweep, and
picking a game's control scheme — are documented separately, in
spec/06-studio-library.md.

### Game Design

New game asks a name and nothing else (decided 2026-10-04, ideas/dreams.md
§2): the game is born in **Game Design**, type `'design'` (§3), holding the
blank page, the default control scheme, and `Humans only` — no `Building`,
since nothing is decided yet to build — and it opens on its one editor, the
**Game Design** page of Edit (`game-design-form.js` over `game-design.js`). Its modes
leave out Controls: how the game is held is one of the cards.

The pane is the story guide's posture as a whole page. One card at a time,
the next read off `SPEC.md`, each answer that card's `## ` section of it, so
the cards work on a spec somebody has been editing by hand and the only state
is the file. *Not sure yet* is always an answer. The six every game is asked:
**What do you do?** (seven choices, one per template, and *Something else…*),
**Who are you?**, **Where does it happen?**, **What are you trying to do?**,
**What gets in your way?**, **How does it end?** — and when the first answer
names no template, three more: **How do you play it?** (the six schemes in a
kid's words), **Flat or 3D?** and **Do things fall and bounce?** (the two
extras). What has been answered sits over the card, a row each with
*Change*.

Under them, **How it's made**: what Make it would make, from a table — the
first answer's template, or a blank page with the free-form cards' scheme and
engines — no model anywhere. *Start from* overrules it with any template or a
blank page. The button reads *Skip to making it* until every card is answered
and **Make it** after; both are `POST /api/projects/:slug/design`, which
writes it all as one version, opens `Building`, and the game opens where a
game of its kind opens (its editor, else `Building` with a template's heart
under Code). Another tab sees the type change on `project.updated` and opens
the game again. A spec editor for coming back to the cards later is a
different thing and not built. Jev — a typed-decision model — for reading a
*Something else…* answer is planned, not built.

### Game templates

A **game template** is a starter tree: Game Design's *How it's made* picks
one, and Make it copies the chosen template's files over the blank page,
server-side, in the one commit that press makes. ⚠️ That is the only door:
`template` on `POST /api/projects` made the same tree as three commits until
2026-12-30, when only tests and a probe still used it, and is refused now.
From then on they are the game's own — no version,
no updates — unlike a library, since genre code must stay editable: "add a
timer to my quiz" has to land in files a helper can change, not behind the
`studio/` write-wall. Not a fork either: a fork copies history and attached
agents; a template wants a clean thread and current libraries.
`public/game-templates/` is the source (distinct from `public/templates/`,
the seeds); its `index.json` carries the dialog's words and is the
validation list. Every template follows one shape: a remixable heart in a
config file, a pre-written `BRIEF.md` and `SPEC.md`, the library script tags
already in `index.html`, a `js/robot.js` teaching the preview's **robot** to
play it (below), and placeholder assets the studio's own makers can
replace. Server-side copying is byte-safe, so templates can ship sounds and
pictures.

"A blank page" — the dialog's other, default choice — is one page, committed
after the library scaffold like a template, from
`public/game-templates/blank/index.html`; a game with no `index.html` is
nothing the games origin can serve. That page is the one thing under
`game-templates/` not copied byte for byte (`{{name}}` becomes the game's
name, escaped), and is absent from `index.json` since the dialog already
offers it as the empty choice. It loads every library the game holds — the
core set, since a blank game holds no extra —
including input, since a game holds a *control scheme* from its first
minute — the default, until Make it writes the one chosen: the
null controller draws nothing, and an arcade shape wants its two tags from
the first minute.

A `BRIEF.md` is committed with the page, copied byte for byte (§8, Project
documents) — every template ships one, and it's the only place saying which
script tags the page carries and which `SCHEME` was chosen.

`index.json` also names each template's **heart**: the file the studio opens
the new game on, since a template with its own editor is made in that editor
rather than asked for. The *builder* sits in a template game's `Building`
like any game's; opening on the heart just keeps it out of the way until
wanted.

The **quiz** template is the first, with its own editor: a quiz is a form
pretending to be a game. `config/questions.js` holds `QUESTIONS` (each answer
counting toward an ending) and `RESULTS`; while the file keeps that shape,
the studio opens it as the **quiz editor** — add and remove questions,
answers and endings, wire each answer to an ending by name, no code in
sight. Ending keys (`ending_4`) are internal wiring the editor invents and
never shows. Unlike the generic form's one-value splicing, the quiz editor
regenerates the whole file with the template's standard comments, so opening
and saving the shipped template is byte-identical (tested). A file that
outgrows the shape falls back to the generic form, then to text, and a
helper can grow it freely from there.

The **achievements editor** is the third, and the first every game has:
`config/achievements.js` is seeded into every game (§4), so its editor is
the studio's own — the **Achievements** part of Share: each achievement in
its own row with name, how to get it, an icon and the *moment* it waits for;
`+ Add an achievement`; **Delete**, a bin and the word, crimson, confirmed
with how many players keep what they earned — and absent on one that gives
*joy*, which says it stays instead, since somebody may be playing for it. ⚠️
The server holds the same rule at every door (`joyRefusal`, §3): a save under
Code, a helper's write, patch or delete, a delete, a move, a file brought back
or the game rolled back to a version without it — each is refused, a person
with a 422 (not 409, which every editor reads as a conflict) and a helper with
a sentence it can act on. Anything else about the entry may change. Like the
quiz and story it regenerates the whole file and
is byte-identical on an untouched save; a file that outgrows the shape keeps
its tab with a reason and the text. Under Files it opens as plain text only
— one surface writes it. It reads two things no field can: who holds each
achievement (`GET /api/projects/:slug/achievements`) — how many on its row,
and once it is open a **Players** list in the order they earned it, in
aliases with the scoreboard's own *Show real names* beside it — and the
moments the *reporter* has heard this game say this session (§8) — offered
where a rule names one, flagged where a rule names one never heard — unless
somebody holds an achievement waiting on that same moment, which proves the
game says it; asteriskoids' six levels share `level`, and only the one nobody
had reached was flagged. Explicit
Save with `if-match` and a conflict dialog on 409; unsaved edits park per
game like the story's. The libraries and seed reach an existing game through
the *sweep*; `<script>` tags and `Moments.say()` calls stay a helper's job.

As it reads since 2026-12-27: no heading of its own, since the bar over its
page says **Achievements** (Share's section did, until 2026-12-28); an open row's names are as big as its fields,
on a touchscreen too; **Joy** is the number alone, `0` plain and anything
more in gold; and its bar is one link on the left, *Edit the achievements.js
file directly* (*Show the text* for somebody who may not change the game),
with *Not saved yet* and **Save** beside it only once something has changed
— ⚠️ both are in the bar from the start, `hidden`, because a field edit shows
them without a render. The text editor under Files has the same rule: its
*Not saved yet*, **Save** and **Save and close** are one bar (`save-bar`),
hidden until the text is typed in and absent where saving is off; ✕ closes a
file that has not changed. And the text behind an editor closes **back to
that editor** — Share for the achievements, Write, Scenes, Track, World or
Level for a type's file — from ✕ and from Save and close alike, when that is
where it was opened from (`S.open.back`, `closeBack` in `files.js`); the note
over the text promises it only then, and names the editor by its page.
Opened from the list under Files, it closes to the list.

And since 2026-12-28: **the moments to wait for come from the game's code**
— the same read's `moments` (the route table, above), joined with whatever
the reporter has heard — so the field's suggestions and the line under it,
*The game says: …*, are there before anybody has played; a game whose code
names none says *This game says no moments yet. Ask the builder to add
some.* A rule on a moment the code names is never flagged as unheard. A
row's rule reads without its *when* — *pop happens 15 times*, *level is at
least 5*. An open row's names are the quiet colour in a column of their own,
as big as the values and no longer mistaken for them; the **Id** is one of
those rows rather than a line of small code type; and an unpublished game's
achievement says *Publish to add joy* and no more.

The **visual novel** is the second, and the one that says what a template is
for. Its heart is `config/story.js`: `CAST` (who speaks, and their moods) and
`SCENES`, each a picture, an optional sound, and lines said one at a time,
ending in exactly one of `choices` (branch), `go` (carry on), or neither
(end). A choice may `set` a switch; one that `need`s a switch is only
offered once something has set it. DOM rather than canvas, since a story is
mostly text that wants to wrap on a phone; it uses the sound and screens
libraries, neither input nor sprites.

⚠️ It came before the point-and-click adventure on purpose: the two share
scenes and switches, but an adventure's spots are rectangles on a picture and
agents could not see pictures then (§14; they can since 2026-09-12, and still
cannot measure one) — a visual novel has no coordinates anywhere, so nothing
about it was blocked on eyes. Building it first also settled the vocabulary
the adventure inherits, `set`/`need` rather than the sketch's `flip`. The
adventure itself is at the end of this section.

A visual novel is the first **game type** (§3), edited in the **story
editor** — an *editor* in the centre pane, with TyranoBuilder's three regions
in one tab. The **scene strip** down the left — every scene with its
problems and tail (*3 choices* / *→ hall* / *the end*), then the cast — is
the editor's own navigation, letting a type bring several editors without
each wanting a rail tab. For the selected scene, the **stage** draws what the
player sees at the selected **step**, from the *unsaved* model, instantly and
without a commit (`stageFor` in `story-editor.js`, pure and tested); its
pictures are cached object URLs, dropped when `files.changed` names their
path. Under it, the **steps**: one row per line, dragged into order or moved
from its `···`, then the exit (choices, go, or end) and the scene's problems.
What the scene *is* — name, *comes from* links, note, picture, music — heads
the steps, in the **inspector** opened in place; what can be done to it whole
(*Start here*, *Duplicate*, *Delete*) is the `···` on its strip row.

Like the quiz editor it regenerates the whole file and is byte-identical on
an untouched save, and it says five things no single field can: a scene
nothing leads to, a dangling way out, a switch nothing sets, a missing
picture or portrait, and a mood the cast lacks. **No Save button** — the
story saves itself two seconds after the last edit or sooner on leaving a
field, scene, editor or game, with `if-match` and a conflict dialog on 409;
its commit is the project's *pending commit* (§5), which is what makes an
editor that saves itself affordable. The pixel editor, sound editor and quiz
form save themselves the same way, since every state they pass through is a
picture, sound or quiz; Code's text editor keeps its Save, since half-typed
code is a broken game the *reporter* would post. *Show the text* saves first
and opens the file as plain text — the editor is in the middle, and a form
there too would be a second surface writing the same file. *Try this scene*
saves first, then opens Play on a fresh page put on the scene through the
*preview player*'s savepoint — `{playing, scene, line: 0}` laid over the
game's State and pinned (`tryFrom`, below) — held across Play and the editor,
so each save's reload lands back there, and forgotten in any other mode. The game takes no way in from its own
address any more: a player cannot skip to an ending with `?scene=`. ⚠️
Unsaved edits park per game on leaving and return while the file's etag
still matches, so a mis-click in the sidebar can't cost a scene; a changed
file drops them with a word. ⚠️ A reload after a save keeps the story on
screen until the new one is read, so the address isn't written without its
scene as a spurious history entry. It keeps the person whose card is open
too: a save's own `files.changed` often lands after its PUT has answered,
and the re-read closed the card mid-edit.

**The title screen** is a row above the scenes — the one thing here that
isn't a scene. Its two lines are `config/words.js`'s, read and spliced back
by Save (`titleWords`/`withTitleWords`, its own commit made first), so the
rest of that form stays one link away. A words file reshaped past the two
lines shows no row rather than a wrong one. **Duplicate** sits in a scene's
`···` beside Delete: a copy under the next free name. The shape has no lines
after a choice on purpose, so "the door is locked, still in the hall" is a
second scene, and Duplicate is how one is made without retyping it.

The template **ships empty** — no cast, no scenes — so the first thing an
author meets is the **guide**: one card asking who the main character is,
how they look, where the story starts, what happens first, who else is
there, then where each scene leads, with every scene the story points at but
hasn't filled coming round as its own question. **Deterministic**:
`nextQuestion(model, paths, skipped)` in `story-editor.js` reads the next
question off the story and the file list — the same facts the checks read —
so the guide carries no state of its own beyond what the author set aside
(*Later*, cleared by *Ask me again*), and works on a new story, a half-built
one, or one hand-edited for a week. An ending looks like a scene without a
way out, so *Then what?* is asked once per such scene, and *The story ends
here* sets it aside. Every answer edits the model and the autosave writes it.

A picture is a file, so the guide offers four ways to it: **Draw it** (a
blank PNG opened in the pixel editor), **Upload one**, **Make one for me**
(below), or **A plain card for now** — a flat card in the game's *look*, a
round face or place drawn on canvas. It costs nothing and never fails, and
is where the drawn one falls back to.

The shape grows two optional keys, `about` on a cast member and a scene: a
line for the studio and its helpers (never the game), shown as one field and
doubling as what to draw on the picture card. Absent, it writes nothing, so
a story without it is byte-identical through a save.

#### Music, and sound as a step

Two ways to be heard, depending on whether it belongs to the scene or to a
moment in it.

**Music** is `music:` on a scene — a whole path under `assets/music/`, unlike
`sound:`, since a track has no one ending a bare name could give it. The
player calls `Sound.loop(track, 0.4)` on entering a scene and stops the
previous one only when it differs, so the same track **carries into the next
scene without restarting** — the sound library already leaves a running loop
alone, so this needed no library change. Quieter than a noise, since people
talk over it.

**A sound is a step among the lines**: an entry in `lines` that is only
`{ sound: "page" }`, playing the moment it's passed while the story carries
straight on (waiting for a tap would leave the box empty), or on leaving the
scene if written after the last line. `isSoundStep` tells the two kinds
apart; they share one list, so a noise drags between lines with the same
`moveLine`.

⚠️ **Scene-level `sound:` is the older shape**, meaning "at the start". The
editor reads it as a sound step in front of the lines and **never writes it
back** — saving an old story moves the sound into the draggable timeline, but
the template's player still plays the old key, so an unsaved story is
unchanged. Because a template is the game's own code with no sweep behind
it, every existing visual novel needs its `js/story.js` brought forward by
hand or its sound goes quiet on the first re-save.

On the stage a noise has nothing to show, so `stageFor` names it beside the
words still on screen. The guide counts *said* lines (`saidIn`), so a scene
holding only a door slam is still unwritten.

#### The two small asks

**Fill it in for me** and **Make one for me** are the studio's own requests
to the model: no helper row, chat, message, receipt, eligibility, cooldown,
tools, transcript or file block. One request, one answer, nothing kept —
`llm.complete()`, thinking off, a small `max_tokens`. Server-side, since the
key never reaches a browser, through the same two walls every reply goes
through: the studio-wide budget and the presser's own allowance, charged to
whoever pressed (§10). Neither is a *fire*, so neither leaves a row anywhere
but `user_tokens` and `studio_state`; the UI never says "prompt" or "model".

JSON is asked for in the system prompt and parsed by taking the outermost
braces, not through `response_format` — unmeasured by §14, and an
unrecognised parameter fails open there anyway, so the defensive parse is
needed regardless.

⚠️ **The story comes up from the browser, not off disk.** The guide works on
the unsaved model — the scene it asks about was likely made a moment ago and
may not be saved yet. It's the author's own words going into a prompt billed
to them, so the trust is theirs either way; every field is cut to a cap
rather than refused (§10), and a `who` the cast doesn't hold comes back as
the story narrating, so a fill can't leave a line said by nobody.

The **drawn stand-in** asks for a flat SVG at the kind's size and the game's
colours. The server checks only that it's plainly an SVG within 20 KB; the
browser probes it in an `<img>` (an SVG runs no scripts there, the same
probe the `.svg` editor uses, §7), draws it to canvas, and saves it as the
PNG the story expects — so the pixel editor opens it like any picture and
drawing over it is the next step. ⚠️ The probe is sized explicitly, since an
SVG with only a `viewBox` has no intrinsic size and draws as nothing. An
answer that won't draw falls back to the plain card; a refusal writes
nothing and lets its own banner stand.

These are the second and third *microhelper* — smaller even than the first
(the achievements helper): no tools, one request, JSON back.

The Mila story is the **example**: *Or put in an example story* on the first
card, while the story is empty, copies its seven files from the **standard
set** and saves the story with its endings marked meant.

#### The standard set

`public/story-art/` — pictures and sounds an author can use without drawing.
Studio-side rather than in the template tree (which is copied whole into
every game, so any size here would bloat every repository): one file copies
in when picked, one commit, no history or link back. `index.json` is the
registry: `art` (file, kind, name, `by`, `licence`, `who`/`mood` on a
portrait) and `examples`, whole stories the guide can insert.

The **shelf** is how it's picked, from four places — the guide stops asking
once a scene or a mood has a picture, so the others exist to *change* one: a
sideways-scrolling row on the guide's picture card; `Pick a face…` on a
mood's `···` in the story editor's person inspector, confirming first
(*Replace \<name\>'s \<mood\> face?*) when one is already drawn there;
`+ Pick a character from the shelf` / `+ Pick a picture from the shelf` in the
*Add a file* dialog, beside Upload and Draw — every picture of that kind,
shipped set and collection together, found by name or maker (forty-two
pictures is not a strip, ideas/calm-shell.md); and **Grab a picture**
under Pics, which asks for no kind at all and shows all three halves at once,
because a face, a place and a thing are three folders to the game and one
shelf to whoever is looking for a dragon — and still pictures only: the
index lists the example's page-turn sound beside them, and this shelf leaves
it out. The interface says **character** where the code says `portrait`, the
way it says **thing** for `sprite`; a **face** is one mood's picture of a
character, which is why a mood's `···` still says `Pick a face…` and the
dialog it opens is titled so. What people here made comes first on every
shelf — the guide's strip by order alone; the dialog under **Made here**,
with the rest under **Everything else**, all of the first and 120 of the
second — because in index order the collection sat behind the big set's
1,775 and past the cap, so a picture drawn here never showed until its name
was typed. The two labels appear only when there is something under each;
with nothing made here it is one grid. ⚠️ From the guide's card or a
mood's `···`, picking copies the bytes to the path the *story* expects, not
the set's own path — the set says what a picture looks like, the story says
what it's called ("Mila, worried" becomes `assets/sprites/ben-normal.png`);
from the other two there is no such path to expect, so it lands under a name
of its own, in the folder its kind belongs to — a face or a thing to
`assets/sprites/`, a picture to `assets/images/` — counted up past any
collision, and never over a file already there. Credit and licence ride the banner
and tooltip; the index is read once a session, the shelf filled in as it
lands rather than through `render()`, since the guide's card persists for as
long as its question stands. A plain `<img src>` works here, unlike a game's
own files, whose routes send `no-store`.

Pictures only — a sound has `+ Make a sound`, which beats stock ones.

What it holds: 33 portraits and 9 backgrounds, all CC0 — the studio's own
three-and-three from the example story, 30 animal faces by **Kenney**, and 6
pixel-art scenes by **Stealthix**.

`test/story-art.test.js` keeps a growing set honest: every file present in
the right folder, every licence named, a portrait's file matching its `who`
and `mood`, every example's art actually listed. ⚠️ A portrait must not be a
whole multiple of its own height — copied into `assets/sprites/`, that shape
reads as a *strip* of square frames to the sprites library, so a 2:1
portrait would animate instead of standing still.

#### The big set

`public/big-set/` — 1,775 CC0 pictures, written by `npm run pullart`
and committed. Where the standard set is 42 pictures somebody chose, this is
the half that is large and machine-gathered, so a kid can type a word and get
a picture with **no network, no key and no third party deciding what is
safe**. 5.3 MB; `index.json` is 350 KB, read once a session with the other
two halves.

One kind, `sprite` — one thing on a transparent background, landing in
`assets/sprites/`. A background or a portrait belongs in the standard set,
where somebody looked at it. The interface says **thing** (`Pick a thing`,
`+ Find a thing to put in` in *Add a file*); every id, route and paragraph
says `sprite`, the same split *editor*/author keeps. Pics' **Add from the
studio** reaches the same pictures without naming a kind, so the word only
has to be learnt by somebody working from Code.

Each entry carries `tags` on top of the standard set's fields — the pack's
own subject, or for a silhouette the words a kid would type. It is what makes
the set searchable at all: `Fish red` comes back for *underwater* and
`Triceratops` for *dinosaur*, and neither word is in either name. The shelf
dialog matches name, tags and maker, and ⚠️ draws at most **120** of the
shipped halves at a time with `loading="lazy"` — 1,775 `<img>` at once is a
second of layout for a grid nobody scrolls. The collection is never counted
against that: it is shown whole, above.

Three sources, all hand-listed in `bin/pullart.js` because ⚠️ **safety here is
the source list, not a filter**: a pack or a word is added by somebody who
looked at it, and there is no moderation queue behind that and none intended.

- **Kenney** — 16 packs, 1,685 pictures, shooter packs left out on purpose.
  The pack page is scraped for its zip and read with `bin/unzip.js`, which
  exists so no dependency has to.
- **PhyloPic** — 90 silhouettes, the only dinosaurs in the studio. ⚠️ Mostly
  CC BY, so its licence is checked per image and roughly half are left
  behind; ⚠️ its `filter_name` is lowercase and taxonomic — `owl` and `cow`
  answer 404 — so the list names taxa and carries the common word as a tag.
- **svgsilh** — up to 1,152 CC0 silhouettes, 12 for each of 96 game words,
  read through **the site's own search** (`bin/svgsilh.js`, tested against
  its real markup in `test/svgsilh.test.js`). `search/<word>-1.html` returns
  twenty RDFa cards, each carrying the file, its keywords and ⚠️ **its
  licence, from the people hosting it** — so `cards()` drops any card whose
  own `rel="license"` does not say CC0, rather than taking an aggregator's
  word about somebody else's file. The keywords are better tags than the
  search word alone: a tiger found under *animal* says *tiger* itself.
  **The word list is the curation**, which is why nobody has to audit its
  358,000 rows. ⚠️ Cloudflare refuses a datacenter address outright (403 on
  every path, `/svg/<id>.svg` included), so this source runs from a laptop or
  not at all.

This went through **Openverse** until its search went down on 2026-09-04 and
answered 504 to every query for an hour — filters or none, while its unsearched
endpoints answered in under two seconds. Reading svgsilh directly is one host
instead of two, no key, no published rate limit, and a licence one hop closer
to the file. The pull is a guest there all the same: it waits 400 ms between
requests, which is under ten minutes for the source.

It is the source most likely to refuse, so it goes **first**: a run that is
going to fail says so before sixteen pack downloads rather than after them.
It gives up after **four words in a row**,
because however it fails it fails on every word, and asking ninety more times
only makes knowing slower. A search page that answers *without cards on it* —
a 404 body, an interstitial, a challenge — counts as a failure rather than an
empty word, or a redesign would quietly write an empty source. ⚠️ Every fetch
carries a 30-second timeout, because Node's `fetch` waits forever and a host
that is *slow to refuse* costs more than one that refuses: without these rules
the Openverse outage was ninety minutes before the run said so, and with them
a refusal is seconds. It also stops if more than half its words fail overall.

svgsilh's half is kept as **SVG** — 2 KB against 40, and sharp at whatever
size is asked for. `artBytes()` rasterises one to PNG when somebody picks it,
through the same `<img>` probe the drawn *stand-in* uses (an SVG there runs no
scripts and loads nothing); every other entry is already a PNG and comes back
untouched. ⚠️ `svgBox()` reads the `viewBox` for the shape, because svgsilh's
files carry no width or height and an SVG with neither draws as nothing —
and it shaves a pixel off a whole multiple of its own height, because the
*strip* rule cannot be checked at pull time on a vector with no pixel size.

Nothing is resized by the pull — a decoder and an encoder is what that would
cost in a repository with no dependencies. Anything over 512 a side or 128 KB
(64 KB for an SVG) is skipped instead, and `asPng()` in the browser does the
fitting when somebody picks a bitmap, exactly as it does for an upload. Also
skipped: a picture that reads as a *strip*, and one whose name is a word and a
number (`characterBlue (13)`, `tile_0044`) — one of a run of near-identical
variants that would bury every picture somebody could have named.

`npm run pullart` is run on a machine that can reach the sources, like
`npm run sweep`, and never in `npm test`, which has no network. `--dry`
fetches everything and writes nothing, which is what a first run wants;
naming a source (`npm run pullart -- kenney`) pulls only that one.

⚠️ **Art belongs to whatever fetched it, and only a fetch that succeeded
replaces it.** A source declares what it is authoritative for this run —
Kenney *per pack*, the other two per source — and everything else in the set
is left byte for byte where it was. A picture the final index no longer names
is then deleted, so a picture dropped upstream still leaves rather than
lingering. This was "the set is written whole" until 2026-09-04, and that rule
was wrong twice in one afternoon: one host refusing took the other two down
with it and there was no way to pull the two that worked, and one pack's zip
timing out silently deleted its 27 pictures. The invariant worth having
survives at a finer grain, and the thing it was paying for turns out to be
free. A run only fails outright when **nothing** came back.

`test/big-set.test.js` checks what it left behind: every file
present, every picture drawable and under the caps, every silhouette carrying
a viewBox, no strips, no unsearchable names, every licence CC0 and credited in
`licences.txt`, and nothing on disk the index does not name.
`test/svg-box.test.js` covers the fit arithmetic, which is the half of the
rasterising that does not need a browser.

The quiz editor grew the same read, since a quiz's authoring bug is never a
typo: endings unreachable, or all fed by one answer.

The module reads its bindings through `try`/`catch` rather than assuming
`CONTROLS` exists, so a game loading only one of the two config files falls
back to playable rather than throwing on the first frame.

#### History

| method | path | notes |
|---|---|---|
| GET | `/api/projects/:slug/history` | `?path=&limit=` — commits, newest first: `{sha, short, author, subject, at, paths}` |
| GET | `/api/projects/:slug/history/:sha/*path` | file content at that commit |
| GET | `/api/projects/:slug/diff/:sha` | the whole commit: `{sha, paths, patch}` |
| POST | `/api/projects/:slug/restore` | `{sha, path}` — write the old content, new commit |
| POST | `/api/projects/:slug/rollback` | `{sha}` — the whole tree back to that commit, new commit; returns `{commit, restored, removed}`, with `commit: null` when the tree already matched |

**A version is always sent whole.** `?path=` on the log selects which commits
come back and nothing else: `paths` names every file each one touched, and the
diff route has no filter at all. Narrowing to one file — its part of the patch,
its picture, nothing else — is done by the reader, in `public/patch.js`.

A **rename** is one section under two names — git heads it `a/<old> b/<new>` —
so `patchFor` matches either side, and a move with nothing else in it, which has
no hunk and no picture to show, is rendered as *Renamed to &lt;path&gt;*, or
*Renamed from* when the reader is standing on the destination, rather than as an
empty drawer.

`Rename…` is in the file's `···` on its row under Code, with `Duplicate…`,
`Modify image…` for a picture, and `Delete…`, and takes the whole path, so
it also moves: `sprite.png` to
`art/hero.png` is the same one commit. The dialog says what the new name
will mean before it happens, and ⚠️ crossing into or out of `studio/` gets
its own sentence, because that is the one move that changes who may edit the
file rather than only where it lives. It is allowed either way — the
library is refused to *agents*, not to people (§4) — but not silently.

**Enter in a dialog's one text field presses its one filled button**, the way
a form submits — a new name, a new game's, a chat's (`submitOnEnter` in
`dialogs.js`). Only in a dialog with exactly one such field and one such
button: a page of fields with a button per row, Studio settings, is left to
its rows, and a textarea keeps Enter for a new line.

`Duplicate…` sits beside it and copies instead of moving, to one of three
places its own `Where to?` picks between: **this game** (the default), one
new file, one commit, the original untouched; **another game**, which opens
a second select for which one and calls `files/import` instead, the two
trees staying strangers to each other; or, for a picture, the **studio
collection** (§3), which calls `POST /api/collection` instead of either. The
name field for the first two is the *rename* dialog's own shape — just the
stem to begin with, the folder and ending fixed until "Change the folder or
the ending too" opens the whole path — pre-filled with a free `-copy` name
for this game, and the file's own name unchanged into another one, since
that tree has never heard of it. Landing in `studio/` gets the same sentence
a rename there gets. The within-game copy is made server-side from the bytes
on disk — so a picture duplicates without a round trip through the browser,
and unsaved editor text stays where it is, which the dialog says when it
applies — and its route refuses an occupied name rather than overwriting.

The reason is that the two halves have to agree. Git's pathspec filters the
*names* along with the commits, so a log scoped to one file used to report
every version of it as a one-file version: a nine-file refactor read from one
of its files looked like it changed nothing else, and there was nothing to
click through to. The fix could have been a second count beside the filtered
list, and was for one commit; sending the whole thing and narrowing in the UI
is the same information with one field, one endpoint and no way for the two to
disagree. The cost is one extra `git log --no-walk` over the page's shas —
never one call per commit — and a filtered drawer fetching a patch bigger than
it shows.

#### Stream

| method | path | notes |
|---|---|---|
| GET | `/api/stream?tab=<id>` | one SSE per tab; `: ping` heartbeat every 25 s |

The stream is also how the client knows it is connected at all: `error` fires on
the drop and on every retry, `open` when the studio is back. A request that
cannot be sent says so too, but only the stream reopening clears it, because the
stream is the one connection held open. While it is down the studio says **Not
connected** at the top of the window and stays usable — nothing typed is thrown
away, and a message refused by a dead connection stays in the composer.

#### Static

`GET /` and `GET /p/:slug` serve `public/index.html` for client-side routing.
Other paths serve from `public/`.

The rest of the view is in the query string, which the server never reads:
`?mode=<id>` for the centre's *mode* when it is not the chat — an editor's
id, `code` or `share` — with `?scene=<key>` for the story editor's selected
scene when it is not the first, `?file=<path>` for the open file under Code
or the filter on Versions, and `?version=<sha>` for the changes opened
there; or `?chat=<id>` for a conversation other than the one the project
opens on — never both, because a mode stands in front of whichever chat was
open, so Back to the chat is the address without `?mode=`. Addresses from
before are still read: `?edit=<id>` is a mode, `?tab=files` is Code, the
other tabs are Share, and `?tab=play` is nothing at all.
Switching tab or scene is a navigation and its own entry; selecting a step
inside a scene is not. The client writes it from its own state on every render
rather than at each click, so no control can forget to, and every view is an
entry of its own: Back walks back through the files, tabs and versions opened
inside a game the way it walks back through games. `replaceState` is used only
while *following* an address the browser already has — the load, Back itself —
where a push would duplicate the entry being arrived at.

Reading it back is the same code path on load and on Back, and it takes away
what the address does not say as well as putting in what it does: Back out of a
file closes it. Within one game the centre moves on its own rather than the
project being refetched, because reopening a project clears the pins, the
reasoning traces and anything mid-stream. A part that no longer exists — a
deleted file, a commit past the end of the list — simply does not open.

An open dialog is a decision in progress, and two rules keep it one. The
address is held while it is open, so Back out of unsaved work cannot overwrite
the entry it was going to. And the dialog's node is built once and re-appended
by every later render rather than rebuilt — a background render (a helper's
commit landing, the banner timer firing) used to replace the form and wipe
what was being typed into it. Focus and caret are snapshotted across a render
for a dialog's controls the same way as for the composer.

#### The point-and-click adventure

The **adventure** is the fourth template (`public/game-templates/adventure/`,
key `adventure`, built 2026-09-15 from ideas/point-and-click.md). Its heart
is `config/scenes.js`, `SCENES` alone: each **scene** a `picture`, an
optional `about`, and its **spots** — a box on the picture,
`at: [x, y, width, height]` in the picture's own pixels, and exactly one of
`go` (to a scene), `say` (a line, or a list read one at a time) or `take`
(an **item**, which may `say` as it goes). Any spot may `need` a *switch*,
`set` one, and play a `sound`; a take is gone once taken unless `keep: true`,
and taking an item sets a switch of the item's own name, so a locked door
`need`s the key by name. A click lands on the first spot, top to bottom,
whose box holds the point and whose need is met — two spots on one box with
different needs are a door locked and then not — or on nothing, and the box
says *Nothing happens.* What the player carries is a strip in the top corner:
`assets/sprites/<item>.png`, or the word until there is one. A scene with no
spots is the end, the visual novel's rule reused rather than a key added. DOM
like the story: the picture is an `<img>` drawn to fit, and `js/adventure.js`
lays its spots layer over exactly the drawn part of it, so a click's place in
the layer is a place in the picture's pixels on any screen. It fixes the null
*control scheme* — the pointer is the control and a touchscreen needs nothing
drawn — and the pad-driven cursor stays a TODO line of the input library's.
Ships empty and pictureless; the **example**, *The Key and the Cake*
(`story-art/examples/key-adventure.js`, `examples.key` in the set's index),
is four scenes on the standard set's porch, hall, kitchen and dawn sky, with
a plain *stand-in* drawn for each of its two items when it is put in.

The **adventure editor** (`public/adventure-editor.js` the model,
`public/adventure-form.js` the interface, the **Scenes** mode) is the story
editor's three regions with the stage doing more. The strip: every scene
with its problems and its tail (*3 spots* / *the end*), then the **Things** —
the items, each saying whether it has a picture. The **stage** is the scene's
picture with every spot drawn on it as a box in the game's primary colour,
sized by the editor to the biggest box of the picture's shape that fits so
the picture fills it exactly and a box's percentages are the picture's own
pixels; **dragging a box on the picture makes a spot**, dragging a box's
middle moves it, its corner grip resizes it, and a tap on one opens its row.
Under it one row per spot — *goes to* / *says* / *picks up*, then its target,
its words or its item, then *only if*, *remembers* and a sound — and the
scene's problems; the bar carries the whisper, *Show the text* and *Try this
scene*. At the head of the spots, in place, the scene's name, ways in, note and picture (with
*Pick a picture…* to the shelf and the picture's size), an item's picture
with *Draw one* / *Pick a thing…*, or the title screen's two lines. It saves
itself like the story's, regenerates the file (byte-identical on an untouched
save), parks unsaved edits per game, and has its own conflict dialog. ⚠️ The
checks read the whole graph and what the editor has learned of the pictures'
sizes: a scene nothing leads to, a `go` to a scene that is gone, a switch
nothing sets, an item with no picture (said by the path it wants), a sound
not in the game, a spot under an earlier one asking for the same thing (the
first wins every time, so it can never be clicked — different needs are the
locked door and fine), and **a spot off the edge of its picture**, the one a
picture replaced by a smaller one causes. Its guide asks where the adventure
starts, what that looks like (the shelf, Draw it, Upload one, a plain card —
no *Make one for me*, which is the story's), what is there to click on
(answered on the stage, or *The adventure ends here*), then every scene a
spot leads to but nobody has made, then a picture for each item. Pics shows
an adventure's **Places** then its **Things**. ⚠️ Helpers are told what a
spot is and **never to write or change an `at`** (§8): a helper can look at
a picture and cannot measure it, and a box guessed from a look is
confidently wrong, so it adds a spot with any other change and asks the
person to drag its box into place.

#### The racing game

The **racing template** is the fifth (`public/game-templates/racing/`, key
`racing`, "A racing game", built 2026-09-15 from ideas/racing-template.md):
laps on a closed track against rivals, with the track the thing a kid most
wants to change. Its heart is `config/track.js`: `TRACK` — `width`, the
`points` the road passes through in order in the game's own 960 × 600
world, closing back to the first on its own, and `start`, which point the
start line sits at — and `THINGS`, what sits on the road, each a `kind`
(`rock`, `boost`, `puddle`), an `at` and a `size`. The road is the closed
polyline through the points stroked `width` wide, and **one distance test is
the whole physics of "off the track"**: a car, or a thing, is on the road
when it is within half the width of the nearest segment — the same test the
editor's checks read, so the game and the editor agree. `config/play.js` is
the feel (turn, thrust, drag, top and boost speed, the rivals' speed and
wobble, what the grass, a rock, a pad and a puddle do, laps, the countdown,
par and place points); `config/words.js` the words and the place names;
`config/look.js` the four colours, the road's and the size. ⚠️ It is the one
template that **ships its own `config/controls.js`** — `buttons`, with
`left`/`right` as the big pair under one thumb and `GO` plus a latching
`BOOST` under the other — because no seed says those words; the registry
fixes the same scheme, the seed lands first and the template's copy lands
over it, which is also what an explicit `scheme` on creation is overwritten
by. `js/race.js` measures the road once (each segment's length and where it
starts round the loop), draws it once to its own canvas, counts a lap when
the car's progress wraps forwards past the start and uncounts one backwards,
runs rivals down the centreline in lanes with a wobble and rubber-banding,
and finishes on `Screens.title` with `post` and `board`: the score is ten
points a second under `PAR` plus `PLACE_POINTS` a rival beaten, bigger being
better on the board. Moments: `lap`, `bash`, `boost`, `finished` (the time),
`place`, `score`; the shipped achievements are rules over them. Its four
sounds — `engine` looped while GO is held, `bash`, `boost`, `lap` — are made
by the studio's own sound maker so each opens in the sound editor; a car
drawn at `assets/sprites/car.png` replaces the triangle. `test/racing-
template.test.js` holds the shape: every studio call in its place, every
verb the game asks for bound in its own controls file, every achievement
over a moment it says, and the shipped track one the editor reads clean.

The **track editor** (`public/track-editor.js` the model and geometry,
`public/track-form.js` the interface, the **Track** mode) is the canvas: the
game's world, drawn by the studio from the unsaved model — the road at its
width, the start line, what is on it — with the **points as handles**, a
thumb's size on screen whatever the canvas is scaled to. Drag a handle to
move it; click on the road between two handles to add a point there, already
in hand; drag a rock, a pad or a puddle to move it; Delete takes the selected
one out, never below three points. The column beside it holds the width as a
slider, how long the loop is, **On the road** — a row per thing and a button
to drop each kind, landing on the road nearest the middle — and the checks;
the selected thing's own numbers open under its row, and a point's — it has
no row — under the road's, with *Start here* and the way to take it out. ⚠️ **Explicit Save**, unlike the story's and the
adventure's: a half-dragged track is a race nobody can finish, and Save is
what puts the preview on the new road; *Try it* saves first. Regenerates the
file (byte-identical on an untouched save), parks unsaved edits per game,
`if-match` and a conflict dialog on 409. Its checks are what only the whole
track can say: the road **crosses itself** (two non-neighbouring segments
intersect, drawn in crimson where they do), a segment **shorter than the road
is wide** (a kink), a thing **off the road** where no car can meet it, the
start on a point that is gone, and — when `config/play.js` reads in the plain
shape — a track so short a rival laps it before the countdown ends. Helpers
are told the track is drawn and **never to type or change the points** (§8):
a track written from numbers is a track nobody drove. The interface says
**On the road** for what the file calls `THINGS`, because *thing* is already
the interface's word for a picture a spot picks up or a sprite on the shelf.

⚠️ The track editor's canvas is the **plan canvas** now (`public/plan-canvas.js`,
since 2026-09-22), shared with the world editor below: the canvas in world
pixels, the pointer mapped through the drawn box, the drag held by pointer
capture, handles measured in screen pixels, Delete for the selected thing.
The canvas takes focus when pressed — the preview's game holds the keyboard
otherwise, and Delete never reached the studio — and Delete is answered only
while a plan canvas is on screen. On a phone the canvas keeps its own height
and the column under it scrolls (`css/plan-editor.css`). Beside the canvas
the column is three tenths of the pane, never under 250px nor over 440
(2026-12-28; a fixed 250 before, where a kind of square's fields and the
lines under them wrapped every third word): 306 of a 1280 screen's pane, 354
of a 1440's, and the canvas gives up 56px of 751 at 1280 for it — the track's
and the world's too, since the column is one rule.

What the track, world and level editors are *around* that canvas is one
module as well (`public/plan-editor.js`, since 2026-12-27; each carried its
own copy before): the note that stands in for a plan — reading, no file,
grown past the editor, open as text — the bar (*Show the text*, *Try it*,
and *Not saved yet* with Save only once something has changed), and for a
game with levels their rows, the same four
choices in every `···`. ⚠️ The bar says nothing about saving until then
(2026-12-27, as Share's achievements the same day): an idle *Saved* over a
greyed Save was a claim about nothing and a button that did nothing. Both
are in the bar and `hidden`, so the first change shows them where they are
without a render, and somebody who may not save has no Save at all. The
config form under Files (`config-form.js`) is the same. Not the editors that
save themselves — the story, the scenes, the quiz, the controls, a sound —
whose *Saving… / Saved* is the one sign that they did. An editor hands it its file, its nouns, its model's
reader and writer, and what a fresh read keeps of where the person was; what
is drawn, the checks and the column's own sections stay the editor's.

The file itself is one level further down, and every editor of a whole game
stands on it — the three plans, the story, the adventure and the
achievements (`holdFile`, `public/editor-file.js`, since 2026-12-29; four
copies before, each with a bug another had fixed). It reads the file into
`S[key]`; parks unsaved work per game on the way out and puts it back while
the file is the one it was made on — ⚠️ taken out only after a read that
worked, so a dropped connection costs nobody a scene; meets a change on
disk (re-read, or kept and marked `stale` while there is unsaved work);
and saves: against the etag it read, nothing at all when nothing differs,
`dirty` again when the model moved on while the PUT was out, one save at a
time, and ⚠️ none but the answer while the conflict dialog is asking — an
editor that saves itself tried again at every render the dialog caused, 36
refused PUTs in three seconds in a browser. An editor gives it `before`
(the story's title words, saved first to their own file; the achievements'
names trimmed and ids made) and `autosave` (two seconds for the story and
the adventure, none for a Save button). The conflict dialog finds its
editor by key (`heldFile`), so a new editor is in it by being made.
⚠️ A plan is drawn in the open game's colours from `S.look`, the way the
shell wears them: until then all three read `--look-*` off the root, where
only the studio's fallback is, and no plan had ever worn its game's colours.

#### Knock it down

The **knock-it-down template** is the sixth (`public/game-templates/knockdown/`,
key `knockdown`, "Knock it down", built 2026-09-22 from ideas/modularity.md)
and the first born holding an **extra**: its index entry names `libraries:
["physics"]`, so creation installs the physics library beside the core set.
A sling, a pile of crates and stone, and targets in it; a few shots to knock
every target down. Its heart is `config/bodies.js`: `LEVELS` (since
2026-11-20), played in order, each `{ sling, bodies }` — `sling` the `[x, y]`
the shots come from, and `bodies` each a `kind` (`box`, `block`, `ball`,
`target`), an `at` (its middle), a `size` — `[wide, tall]` for the square
kinds, a radius for the round ones — and, for the square ones only, an
`angle` in degrees. The template ships two. ⚠️ A game made before then has
`BODIES` and `SLING`, `{ at }`, its one world, and its own `js/knock.js`
reads those names, so the world editor reads that file as one level and
writes it back in its own shape; the builder is told to move both files onto
levels in one piece when asked for more. Levels as files of their own —
which a builder wrote once, `config/level2.js` and on — are never read by
the editor. ⚠️ A `block` is the one kind that never moves, and the file
does not say `still`: the game adds it when it builds the level, so the kind
is the one truth. `config/play.js` is the feel (shots, gravity, bounce,
friction, the shot's size and weight, how hard the sling throws and how far
it pulls, the aiming dots, how hard a target must be hit — `POP` — how long a
shot waits for the dust to settle, and the points). The scheme is `none` and
the template ships its own `config/controls.js`: the sling is pulled on the
canvas with a finger or a mouse — pressed anywhere, so a small screen needs no
precise first touch — and the keys turn the aim, change how hard, and fire.
`js/knock.js` builds each level with `Physics.build`, steps it, knocks a
target down on a hit at `POP` or harder or when it leaves the world, ends a
shot when `Physics.moving()` is false or `SETTLE` runs out, gives a cleared
level's shots left as points and builds the next with a full set of shots,
and finishes — the last level cleared, or a level's shots gone — on
`Screens.title` with `post` and `board`; the score carries across levels. Its
State is the run (`at`, the level, from 0), and a State `playing` a level not
yet `started` is one to build fresh, which is how *Try it* lands on a level.
Moments: `shot`, `crash`, `pop`, `cleared` (a level's, with the shots it
took), `level` (the one cleared, when another follows), `score`. Its three
sounds — `hit`, `pop`, `fling` — are the sound maker's. A target drawn at
`assets/sprites/target.png` replaces the face. `test/knockdown-template.test.js`
holds the shape and ⚠️ runs every shipped pile through the real physics for
three seconds: nothing moves and nothing is hit hard, because a pile that
falls before the first shot is a game that plays itself.

The **world editor** (`public/world-editor.js` the model and geometry,
`public/world-form.js` the interface, the **World** mode) is the plan canvas
over one level's bodies, drawn from the unsaved model with the sling as the
game draws it. Drag a thing by wherever it was pressed to move it; the chosen
one's white dot sizes it (a rectangle's corner in its own turned frame, a
round thing's edge); drag the sling; Delete takes the chosen one out. The
column holds the **levels** first — a row each, opened by a click anywhere on
it, its `···` holding Duplicate, Move earlier, Move later and Delete (never
the last), `+ Add a level` under them (the ground and one target), and
`?level=` in the address past the first, as the level editor has — then a
button per kind — dropped in the middle of the sky — a row per thing in that
level — the chosen one's kind, place, size and turn open under its row — the
sling's place as numbers, and the checks. A game from before levels shows its
one, no `···`, and a line saying to ask the builder for levels. Explicit
Save, like the track's; *Try it* saves and plays from the level open. Its
checks, a level at a time: **nothing to knock down**, **nothing still** (no block,
so everything falls off the bottom), a body **past the edge of the world**,
two bodies **starting inside each other** — measured by separating axes for
two rectangles, the nearest point for a ball against one — which the physics
throws apart on the first frame (two blocks may overlap: neither moves), the
**sling inside something**, and more than 60 things, past which a phone
crawls. Helpers are told the world is built by hand and **never to type or
change a body's `at`, `size` or `angle`** (§8). The interface says **Crate**
and **Stone** where the file says `box` and `block`.

#### Roll a ball

The **roll-a-ball template** is the seventh (`public/game-templates/rollball/`,
key `rollball`, "Roll a ball", built 2026-09-23) and the first game in 3D: it
is born holding the **render3d** extra, and its page is the one whose own
code is a module (`js/roll.js`, after `studio/render3d.js`, after every
classic script). A ball on mazes seen from behind, rolled to each goal with
coins on the way, a goal taking it on to the next level. Its heart is
`config/level.js`: `LEVELS`, the levels in the order they are played, each
rows of characters seen from above, the top row the far end — `#` a wall, `.`
floor, a space a hole, `S` the start, `G` the goal, `o` a coin — the
move-and-collect heart ideas/templates.md sketched; and `SQUARES`, the game's
**kinds of square**, each a letter the six do not use with exactly
`{ name, colour, solid }`. A short row reads as ending in holes, since a
text editor is apt to trim trailing spaces. The game draws every kind of
square in its colour before it does anything — a block the ball bumps into
when `solid`, a marker on the floor when not — and runs its letter's function
in `ON_SQUARE` (`js/roll.js`) when the ball rolls onto one, so a new kind is
seen the moment it is painted and the builder only writes what it does. The
run starts on the first level, always — `?level=` is gone from the game, so
nobody skips ahead — and *Try it* puts the preview on the level being painted
through State: `{playing, at, coins: null}`, no coins being how the game
knows to arrive at that level fresh. The coins and the clock carry across, a
level's goal says `level` with its number, and the last one's is the end
(`LEVEL`, one level, was the shape until 2026-09-28; the editor declines it,
and the one game made from it was brought forward by hand). A level with
no `S` starts the ball on its first floor square. `config/play.js` is the feel (the
ball's size, push, top speed, friction, brake, bounce, falling, how close a
coin must be, respawn, points), `config/look.js` the colours, the walls'
height and where the camera sits. Scheme `stick-buttons`, its own
`config/controls.js`: the stick rolls it, a round **STOP** button brakes. The
rolling is the game's own — a circle on the grid, pushed out of each wall
square it overlaps and keeping `BOUNCE` of the speed it hit with, dropping
when the square under its middle is a hole — because a few lines say that
better than an engine would; three.js only draws, the floor and the walls one
`Render3D.boxes` call each, drawn afresh on `Render3D.clear()` as each
level begins. Moments: `coin`, `fall`, `level` (the one just finished),
`goal` (the run's time), `score`; sounds `coin`, `fall`, `goal`. `test/rollball-template.test.js`
holds the shape; the game itself was played in a WebGL browser through the
Playwright MCP tools, where the shot was read back lit.

The **level editor** (`public/level-editor.js` the model, `public/level-form.js`
the interface, the **Level** mode) is the plan canvas as a tile painter: the
chosen level from above, a square a cell — walls pale, floor dark, the start
and the goal in the game's `primary` and `accent`, a coin pale rather than
gold (gold is a number in the studio), a kind of square in its own colour
with its letter, as a block when solid. Over the palette, **Levels**: a row
each, the chosen one lit and in the address as `?level=` past the first,
Duplicate, Move earlier, Move later and Delete in its `···` (never the last
one), and `+ Add a level`, which puts a walled room with a start and a goal
after the chosen one, so a new level is one the ball can already finish.
Pick what a square is — Wall, Floor, Hole, Coin, Start, Goal, or a row under
**Made up for this game** — then click or drag to paint; a second Start or
Goal moves the first. `+ A new kind of square` takes the next free letter,
a name to change and a colour, and under its row is where it is named,
coloured and made solid; its `···` has Delete only while no level uses it, since a
letter SQUARES no longer names would shut the editor out of the file. `+ Row`, `− Row`, `+ Column`, `− Column`
grow and shrink the grid at the near end and the right, between 3 and 32 a
side (24 until 2026-12-28: Tag's arena is 25 across); squares the ball can
never reach are dimmed. The plan canvas takes its
shape from the grid and is never much taller than a track's. Explicit Save,
like the track's; *Try it* saves, then puts the preview on the chosen level
through the preview player's savepoint, as *Try this scene* does (the
editor's `viewParam` is the studio's address alone now). Its checks, per level, with each
level's count on its row: no start or more than one, no goal or more than
one, the goal the ball **cannot roll to** (a search from the start, four ways,
never through a wall, a solid kind of square or over a hole), coins it cannot
reach, and a level past 32 a side. ⚠️ No studio surface draws 3D: the plan is flat, and *Try it*
is where the level is seen as the game draws it.

**The level editor on any game** (2026-12-28, ideas/level-editors.md). A game
that holds the **grid library** (§4) has the Level page whatever its type —
after its type's own editors, and never where it opens (`firstEditor` is the
type's alone). `editorsFor(type, files)` (`public/game-types.js`) asks the
open game's file list for `studio/grid.js`. ⚠️ That keeps §12: nothing a
helper writes lands under `studio/`, so still no `write_file` changes which
editors somebody sees; a person adds the library, or a template names it.
⚠️ So the files are set before the mode when a game opens, and a
`files.changed` asks the editors once the tree has landed — the library and
the level under it arrive in one write.

`SQUARES` is where such a game says what its squares are, and the editor
reads two kinds of file by it alone (`lentAll`, level-editor.js):

- **Names none of the six** — it is *lent* all of them, with Roll a ball's
  meanings, words and checks, exactly as above. That template, every game
  made from it, and any file from before.
- **Names any of the six** — it has said which it has. It is lent only the
  floor (`.`), which every grid has: no hole, goal or coin it never named,
  a row shorter than the rest is declined unless it names the space, the
  side column says *A player* where it said *The ball*, and the checks are
  only what the studio can know — a level with no `S` when it names one,
  none of its `G`, and `only`.

A key is any one character — a letter bare, anything else quoted, ⚠️ and a
digit written back before every other, the order a JS object keeps. A value
is `{ name, colour, solid }` and, new, an optional `only: n` (1–99): a level
has that many or none (a pair of doors), painting one more moves the first,
and the lent start and goal are `only: 1`. It has a field of its own since
2026-12-28 — *How many*, under the kind's row with its name and colour:
empty is as many as you like, a whole number from 1 to 99 is that many, and
anything else typed there changes nothing. A named one of the six keeps its
shape on the plan — wall, floor, coin, the start's and goal's circles — in
the game's colour; it is a row like any kind, never deleted (the last one
gone, the file would read as a Roll a ball). A new level is the walled room
with whichever of `#`, `S`, `G` the game has. *Try it* in such a game plays
from its start: its State is its own. ⚠️ The `//` lines a file has over
`LEVELS` and over `SQUARES` are kept by a save (since 2026-12-28, for every
level file); a comment inside either is still lost, and without any the
studio writes its own note — Roll a ball's, or one with no ball in it.
Seen in the MCP browser at 1280 and 390 on Tag's arena: ten kinds as rows,
a real drag painting crates, a third teleporter moving the first, Save
changing two lines of the file and nothing else; *How many* typed into,
and the level over it warned about at once. Never on a finger.

**Two things a kind's row got wrong** (2026-12-28). The fields under a row
were open whenever that kind was the one being painted with, so nothing
closed them: they are their own state now (`open`, apart from `tool`), a
press on the open row closes it and it is still what is painted with, and
nothing is open on the way in. And the words beside **Solid** said *bumps
into it, like a wall* whatever the box held, so the floor read as a wall:
they say what the box is set to — *A player goes over it* when it is empty.

**Tags** (2026-12-28, ideas/level-editors.md): who or what a level is for —
`"2 players"`, `"race"` — words the game makes up and reads its own way.
⚠️ A third list in the file, `TAGS`, one list of words a level in the
levels' own order, and never a key on the level: a level is its rows to the
grid library and to every game reading `LEVELS[n][row]`, and the
compatibility law (§4) keeps it so. The file check takes `LEVELS`,
`LEVELS, SQUARES` and `LEVELS, SQUARES, TAGS`, in that order and nothing
else; fewer lists than levels is the later ones having none, more is
declined, and so is a tag that is empty, over 20 characters, not trimmed,
said twice, or a fifth on one level. `TAGS` is written only when some level
has one, so a file from before is read and written as it always was, and
the `//` lines over it are kept like the other two's. In the model the
tags ride the level (`{ rows, tags }`), so a move carries them, a copy
copies them, and a new level takes those of the one it follows. A level's
`···` has **Tags** ahead of the four — *Hide tags* while they are open —
and under its row is every tag the file has, each a button that puts it on
or takes it off, and a field for a new word. ⚠️ Levels with tags are shown
in **groups**: a heading over each run of levels with the very same tags
(*No tag* for a run with none), and each level counted from its own
group's first — so Sky Bridge's reads *1 player*: Level 1–6, *2 players*:
Level 1–6, where it read Level 1–20. `?level=` is still the place in the
file. A file with no tag has no headings and counts as it did.
`Grid.tagged(word)` (the grid library's version 3, §4) is the levels
holding one. Sky Bridge is the first game on it: its twenty levels put in
order by size, each tagged, and `World.sets` reading the number a tag
starts with before it counts starts.

**Names, makers, order, signs** (2027-01-01, the operator's asks). A level
takes a **name**: **Name** heads its `···` (*Done naming* while it is open),
the field is under its row, and the name is what the row, the Overview's
Levels card and the heading over the plan say in place of *Level 3*. ⚠️ A
fourth list in the file, `NAMES`, one string a level in the levels' own
order, for the reason `TAGS` is a list and not a key: a level is its rows.
The file check takes `LEVELS, SQUARES, NAMES` and
`LEVELS, SQUARES, TAGS, NAMES` beside the three from before; fewer names
than levels is the later ones having none, more is declined; a name is
tidied going in and coming out (`levelName`: trimmed, one line, 40
characters), and `NAMES` is written only when some level has one. ⚠️ A
shared-scope `const`, so a game whose own code declares `NAMES` would not
load; no game or template does. The world editor's levels
(`config/bodies.js`) are dragged and not named. Each row says **who made
it** — their head and alias, the way to their page (`whoMade`, asked of
`GET …/levels` a beat after each read of the file; above). Rows are
**dragged** into order, by the browser's own drag, so a finger needs a long
press; *Move earlier* and *Move later* stay in the `···` for a phone. A
kind of square's **Sign** is a field: any one printable character that is
not a space and is not taken — *# is taken* — and changing it rewrites
every level that used the old one; the studio's six have no such field.
And **Solid** is **Interaction**, a choice of two said whole — *The ball
rolls over it*, *The ball bumps into it, like a wall* — in the game's own
noun.

⚠️ What a game does with more than one level is the game's: the editor
lists them and the grid library answers about one at a time (`Grid.use`).
Roll a ball plays them in order. Tag (2026-12-28) lets the host pick — every
level is an arena, shown in the waiting room as a small plan between two
arrows, beside a switch for each power-up, through the multiplayer
library's `extra` (§4); the choice is the room's state, so the next round
and whoever joins late have it, and a room that names an arena since
deleted plays the first. Driven in two Chromium contexts against a
throwaway studio — a host's buttons, a guest's pictures with nothing to
press, a round started in the second arena on a start square for both, and
17 seconds of it with only the two kinds left on turning up. ⚠️ On the
multiplayer library from before, the picker is simply not there and the
game plays its first arena, so the game's push and the sweep can land in
either order.

### Games origin (`GAMES_PORT`)

| method | path | effect |
|---|---|---|
| GET, HEAD | `/` | the catalog: the studio's front door, in its own dark dress — wordmark, halftone, hairline. Published games as cards, names escaped, each wearing its `icon.png` before its name and its `hero.png` behind, when its tree holds them (§6), the hero under a dark wash, and its board's best score in gold; signed in, each card also says how *you* are doing — your *personal best* (gold, a score) and your trophies against what the game's `config/achievements.js` defines (`★ 3 of 7`, not gold: a count is not a score), counting only ids the file still defines. Sign-in and ask-to-join for the signed-out, alias and sign-out for the signed-in. Under each card, *Scores & trophies* links to the game's players page. ⚠️ To a signed-in player only (§7), a game with somebody in a room says how many are *playing now*, and one with a playtime coming says *Playtime* and when — a link into that playtime's own room, the time written in UTC and turned to the reader's own by the page's script (§3). ⚠️ To the same reader only, under the header and over everything else, the catalog's *Playing now* list: a row a room somebody is in, of a game the catalog lists — its icon and name, who is in it by alias, host first, and **Join**, a link dressed as a solid cyan button into that room (`/<slug>/?room=<name>`), or plain *Full* when no seat is free. The room the reader is in says *You’re in* and has no Join, full or not: an account has one seat a game (§7), so a second way in would take it from the tab they are playing in. Not on the page while nobody is playing; the page's script asks `/_playing` again every 10 s and when the tab is looked at again, and rebuilds the rows from text. ⚠️ Sent with `frame-ancestors 'none'` and `COOP: same-origin` (§7) |
| GET, HEAD | `/:slug/_players` | the game's **players page** (`catalog.js`): one *personal best* per person, the game's achievements with who holds each — *nobody yet* when nobody does — and under those the board's top 100, the viewer's own rows marked in cyan. Nothing about scores while the game's `scores_on` is off (a moderated board is not public in either direction, as for both `_scores` routes); the trophies stay, because earned is forever. Everybody on it is their alias, board, bests and trophy holders alike; removed accounts are joined out. A plain 404 for anything that is not a game's. Same headers as the catalog: no form here, but one posture for the two studio-authored pages |
| GET, HEAD | `/:slug/_assets` | what the game has in `assets/`, live from disk: `{files: [{path, size, mime}]}` sorted by path, nothing outside `assets/` and never a path the validator refuses. `no-store`, like the game's own files, because live is the point. A plain 404 for anything that is not a game's. The preamble names it (§8), so a game can find its own pictures and sounds without a hand-kept list |
| GET | `/_me` | who is signed in, for game code: `{user: {name}}` or `{user: null}`, never an error. ⚠️ `name` is the **alias**: the key every game and the screens library read stayed, its value changed (§3) |
| GET, HEAD | `/_playing` | the catalog's *Playing now* list, for the page's script: `{rooms: [{slug, name, icon, room, players, max, full, mine}]}` — every room somebody is in (`rooms.list(me)`, §7) of a published, unarchived game, `players` their aliases host first, `icon` whether the tree holds `icon.png`, `full` no seat free, `mine` whether the player asking has a seat in it — a yes or no, never anybody's id. ⚠️ `{rooms: []}` to anybody signed out — a 200, never a 401, which would say there is something to see (§7). `no-store` |
| POST | `/_login` | `{email, password}` → set the `player` cookie, answer `{user: {name}}`, `name` the alias as above. Any account still in, either kind; same lockouts, dummy-hash path and undisclosing 401 as `/api/login` (§11) |
| POST | `/_logout` | delete the player session, clear the cookie |
| POST | `/_signup` | `{name, email, password}` → a `signups` row (§3), rate-limited per IP; answers 202 `{waiting: true}` whether or not it wrote, so the form never says what an address is to this studio |
| GET, HEAD | `/robots.txt` | `Disallow: /` for every crawler: the games are for whoever was sent the link and the boards were never meant for the whole internet, and a hostname with a certificate is in public logs whether it is linked or not. No slug holds a dot, so no game can shadow it |
| GET, HEAD | `/:slug/_studio.html` | the wrapper: the project's `index.html` with the reporter and its commit injected (§8), and after it the **preview player** (`server/preview-player.js`, below), and after that where the preview's own save is kept and the saves library, as `/:slug/` has them; the game's `js/robot.js`, when it has one, last of all; 404 when there is no `index.html` |
| GET, HEAD | `/:slug/` | `<GAMES_DIR>/<slug>/index.html` with one thing put first in its head (`server/saves.js`, since 2026-11-20): `<script type="application/json" id="studio-saves">`, where the game's save is kept — `{mode: 'local', key}` signed out, `{mode: 'player', key, url, save}` with the signed-in player's save in it — and `<script src="studio/saves.js">` after it when the page does not load the library and the game holds it. Not its bytes on disk — nor is a config file (below) — and `no-store` like all of them |
| PUT | `/_saves/:slug` | `{save}` → 204: the signed-in player's whole save for the game, replaced; `null` forgets it. 401 with nobody signed in, 413 past 256 KB, 400 for anything but `{save}`, sixty a minute per player — the origin's **fourth write** (§3, §7) |
| GET, HEAD | `/:slug/*path` | that file from the project directory — but a `config/*.js` the config reader can read goes out with `let` where each declaration says `const` (`withLet`, `public/config-file.js`, since 2026-11-30), so the preview player can assign a plain number (the tweaks, §6). The same bytes to the public and the preview; the same program for every game that runs, since nothing reassigns a config value without throwing. A file the reader refuses goes out as it is |
| GET, HEAD | `/_scores/:slug` | the game's scoreboard, best first: `{scores: [{name, score}, …]}`, 10 unless `?limit=` asks for up to 100 |
| POST | `/_scores/:slug` | add one entry `{score}` under the signed-in player's alias; 401 with nobody signed in; ten a minute per player; answers 201 `{rank}` — null when it missed the board (§3, §10) |
| GET | `/_gear/:id?v=` | a piece of gear's PNG at version `v` — the one its wearer sees — for the avatars on the catalog's cards and in a room; everybody's, cached `immutable`, since a version never changes; with no `v`, the newest, `no-cache`. There is no approval |
| GET (WebSocket) | `/_rooms/:slug?room=&max=` | a seat in one of the game's **rooms** (`server/rooms.js`, §7): taken on the listener's `upgrade`, never a route. 404 unless the game holds the multiplayer library, 403 from any other `Origin`, 400 for a room name outside `[a-z0-9-]`, 24 long; then, as messages, since a page cannot read why an upgrade failed: `{t:'no', why}` and a close — `sign-in` 4401, `full` 4409, `elsewhere` 4410, `busy` 4429 — or `{t:'welcome', you, room, born, max, host, players, state, voice}` — `born` is which making of the room it is, different once the name has been given to a new one. From the page: `{t:'me', s}` its player's own state, `{t:'set', s}` the room's, `{t:'say', e, d, to?}` something that happened. To it: `join {p}`, `leave {id, host}`, `me {id, s}`, `set {s, by}` — its own back too, in the room's order — `say {e, d, from}`, and `oops {why}` for a change that did not fit, or — a second apart at most — while a seat's messages are being dropped as too many. With no `room`, the first open one with a seat; `max` counts only for whoever makes the room |
| GET | `/_achievements/:slug` | what this game defines and what the signed-in player has: `{achievements: [{id, name, how, icon, got, joy}]}` in the file's order, `got` the ISO time they earned it or null — null throughout when nobody is signed in — and `joy` what it gives whoever earns it |
| GET | `/_trophies` | the signed-in player's own **trophies**, from every published game, for a game that does something with them (Dann, 2026-12-28): `{trophies: [{slug, game, id, name, icon, rank, tags, got}]}`, oldest first — `rank` is `bronze`, `silver` or `gold`, `tags` the achievement's own, `got` when they earned it (§3). `{trophies: []}` with nobody signed in, never an error. `no-store`. ⚠️ A read: nothing in it is anybody's name, and any game's code may ask with its player's cookie — which is the point. `Achievements.trophies()` is the call |
| POST | `/_achievements/:slug` | `{id}` → 201 `{new: bool, joy}` when it counts, `joy` what it paid — only the first time, only in a published game, its editors included; 401 with nobody signed in; 404 for an id the file does not define; twenty a minute per player (§3, §10) |

The `/_achievements` routes are the origin's **third write** and sit in the
scoreboard's posture: a plain 404 for anything that is not a game's, no cookie
but the player's, every dimension bounded. The definitions are read from the
game's own `config/achievements.js` on every request — parsed, never run, by
the client's own `parseConfigFile` (§16) — so a helper's edit is live at once
and a *fork* carries its achievements with it. The server never sees a
*moment*, only the unlock a rule produced in the browser. Archived games keep
handing them out; a chat is a 404. The earned rows have no route on this origin
— no list, no delete — because earned is forever (§3). The studio side is one
route, `GET /api/projects/:slug/achievements`, which returns each definition
with how many players hold it, for the *achievements editor*.

A game whose `scores_on` switch is off answers the same plain 404 on both
`/_scores` routes: a moderated board is not public in either direction. The
rows are kept — the switch, the admin's list, and delete-all live on the
studio origin under `/api`, because moderation is running the studio. A board
is moderated whole: **one score cannot be deleted**, by anybody, anywhere —
there is no route and no button, so the moves are switch it off or clear it.
The studio shows it as the Scoreboard part of Share, in aliases like
everywhere else, with *Show real names* — a link, since it changes how the
list reads and not the board — flipping it to who is behind each one and
back. That is the studio's to know and never the games origin's (§7).

**The preview player** (since 2026-10-04, ideas/dreams.md §3). The studio's
preview is a player of its own, different from anybody playing the game:
always debugging and never on a board — no switch, and only there. The script
injected after the reporter owns the game's time: the timestamps
`requestAnimationFrame` hands it, `performance.now()`, `Date.now()` and
`new Date()` with nothing given, an input event's `timeStamp`, `setTimeout`,
`setInterval` and `Math.random()` (a seeded stream with a state of its own)
all come from it, so the preview's foot can **pause** a game,
step it **one frame on** (exactly 1/60 s, one arrow to a bar) and run it at
**¼×**, **½×**, **2×**, **4×** or **16×** — picked from a list under the
speed, the one running lit; the same list is the injected player's, which
ignores any other — every canvas game, unchanged, its timers included. Paused,
another speed and the robot playing each light their button, the background
too, since 🤖 is an emoji no text colour reaches. A
timer runs at the top of the frame it comes due in; one that throws is thrown
again on a real timer, so the reporter files it and the frame goes on. ⚠️
Time goes in **whole frames** of exactly 1/60 s at every speed, as many as
are owed and at most four times the speed in one real frame — the rest let go
when a machine cannot keep up — with 4 ms of slack, so a 60 Hz screen's
jitter still runs one a frame. The game is a 60 Hz machine whatever the
screen and the speed: ¼× is a whole frame every fourth screen frame, choppy
and exact, and a 120 Hz screen runs one every other. Until 2026-10-05 a
person at 1× or slower got the time that really passed in one frame, which
was smooth and was wrong for any game counting per frame rather than per
second — Asteriskoids' skimming risk built four times as fast at ¼× while
its rocks moved at a quarter. A run is the same run however fast the machine
is, which is what lets the robot's moment before a break break the same way
again. What it cannot slow: an `AudioContext`'s own clock and a CSS
animation keep real time. Above 1× every
`AudioContext` the page made is suspended (its own `resume()` held off) and
an element's `play()` skipped. Paused, speed and the robot are per game in
the tab and survive a reload: a new page posts `player-ready` and the studio
answers with them. A game's own callback that throws is let
through, so the reporter still files it against the game's line. It answers
the boards itself, in the page: a `POST` to `/_scores` is `{rank: null,
preview: true}` and to `/_achievements` `{new: true, preview: true}` — the
game-over screen shows, an achievement toasts every time it is met — `/_me`
is a player called **Preview**, and asking what this player has earned
answers nothing yet. ⚠️ Only `fetch` and `sendBeacon` are answered; a game's
own `XMLHttpRequest` to a board still reaches it. A line under the preview
says its scores and achievements never count.

**Pin** (📌) and **Back** (↩) are the preview player's **savepoint**: the
game's `State.save()` and where its random stream stood, found by name
through an indirect `eval` since `State` is a `const` on the page. One a game,
Pin again replacing it, kept by the studio per tab (`public/preview-player.js`)
so a reload of the game does not lose it. Back is `State.load()` and the
stream put back; the clock is left alone — it only goes forward, so no game is
handed a frame from before its last — and a paused game is drawn once with no
time passing, so the moment shows without moving. The tweaks stay as they
are, which is the point. A game with no State, or with something in it that
is not plain, says so under the preview in words rather than pinning half of
it.

**The camera** (📷, Dann, 2026-12-28) is the third way to a *reserved image*,
and the one with no upload in it: it asks the reporter for the frame on
screen as the press lands — the **shot**'s own message with `png: true`, so
flat colour comes back as it was drawn — and a dialog shows that picture
over one question, which of the three the game wears it as, each said in the
words its card under Pics wears, the one already there saying it is replaced.
The answer is the same write the dressing dialog makes: a PNG scaled to that
name's `fit`, one file, one commit. Nothing is stored until then, and never
in `project_shots` — this is a file, the builder's shot is a row. Shown only
to whoever may change the game. ⚠️ What comes back is a string from a page
of the game's own code and becomes an `<img>`'s address, so anything that
does not start `data:image/png;base64,` is no picture: a game drawn on no
canvas and a game lying about its canvas both get the one sentence, and no
dialog. Seen in the MCP browser at 1280 and 390 on a 2D and a 3D game, with
both of those refusals; never on a finger.

**Try** goes through the savepoint too — not a way in of its own (decided
2026-10-04). *Try this scene* in the story and the adventure, *Try it* in
their guides and in the level editor, call `tryFrom(fields)`: the preview
reloads, and once the new page has loaded the player lays the editor's
fields over the game's State, loads it and pins it, so Back comes there as
well. It replaces the pin, which is fine — trying a scene is not tuning the
last one. The fields are the template's, which the editor knows the way it
knows the file it edits: `{playing, scene, line: 0}` for the story,
`{playing, scene, lines: []}` for the adventure, `{playing, at, coins: null}`
for Roll a ball. Held while that editor is showing, so a save's reload lands
back on the scene, as `?scene=` used to. ⚠️ No template takes a way in from
its own address (`test/state-templates.test.js`): a player cannot skip ahead.

**The robot** (🤖, since 2026-10-04, ideas/dreams.md §4) is the preview
player's own player: it plays the game for whoever is watching, run after
run, and keeps playing through a save's reload. Its hands are key events —
player one's verbs in `config/controls.js`, each sent as its first key
(`FALLBACK`'s arrows, Space and Enter without one) — which the input library
and a game's own listeners hear alike, and taps with the coordinates a
finger would give — on the thing itself when the robot chose one, in its
middle, so a button a small preview has cut in half is still pressed, and on
whatever is under the point when it chose a point. Untaught, it
holds a few verbs at a time for a spell each, never both ways of a pair, with
Start now and then and a tap mid-page every four seconds; where `SCHEME` is
`none` and the page shows a button, it taps one of those instead. On a
`Screens` title or game-over screen it lets go and taps **Start** after a
second and a half. Its choices come from a seeded stream of its own, so the
game's dice are the same whoever plays, and every savepoint — the pin too —
carries that stream and what its hands were doing. A person's own (trusted)
key or tap stops it: your hands take over.

A game **teaches** it with `js/robot.js`, which only the wrapper loads — last,
after the game's own scripts, when the file exists (`ROBOT_FILE` in
`server/reporter.js`) — so nobody playing ever does. `Robot` is the preview
player's, not a library: `Robot.play(fn)` hands `fn` State every frame, and
its answer is the verbs to hold, a thing on the page to tap (in its middle),
or `{x, y}` to tap there; after a tap it waits 0.6 s before deciding again.
`Robot.random()` is its dice. Every template ships one
(`test/robot-templates.test.js`), and the builder's preamble says how to write
one. ⚠️ A teacher that keeps anything of its own between frames breaks the
replay below; the template comments say so.

While it plays it keeps a **rolling savepoint** of its own every two seconds,
the last three, taken between frames like a pin — never the pin itself (Dann:
"one savepoint" keeps things simple for the kids, it does not stop the studio
doing more behind them). When code of the game's throws — a window `error`,
which a failed picture or sound never is — it stops and hands the studio the
oldest, a moment four to six seconds back, with the error's words. Under the
preview, in place of the board note, *The robot broke the game: …* and **Go
to just before it broke**, which loads that moment paused and makes it the
pin; 🤖 again carries on from there and breaks it again. ⚠️ Checked in the
MCP browser: replays from one moment break at the same frame every time, and
within one frame of the run that found it. Timers pending at a savepoint are
not part of it, so a game timed by `setTimeout` replays less exactly. A
teacher that throws stops the robot too, its error filed against
`js/robot.js` like any other file's.

The underscore routes cannot collide with a game: an underscore is not legal
in a slug. No `/api` surface, no directory index, any other method 405.
Archived projects stay playable — and keep taking scores. `Cache-Control:
no-store` throughout, so iterating on a game shows fresh bytes on reload
without cache-busting.

⚠️ The one cookie this listener reads is its own `player` cookie, backed by
`player_sessions` (§3) — never `session`, which still opens nothing here.
Everything a player token can do, LLM-written game code running in that
player's browser can do silently with it; that is why the authenticated
surface is a handful of routes and one socket (§7 lists them), and why the
biggest of them is "post a score as yourself" — which is what the game was
going to do anyway. The
game files themselves are served to anybody, signed in or not, exactly as
before.

The catalog, the wrapper, and the scoreboard are not the project's own bytes.
`_studio.html` is reserved in every project — a working tree containing a
file of that name has it shadowed and never served.

⚠️ The origin's writes are rows — the scoreboard and the waiting list, here,
and achievements, saves and a room's gear minute, each in its own place
(§12 has the list) — every one a bounded table, never a working tree — so a
score commits nothing, restarts
no preview, and never enters an agent's context, and a sign-up is a row an
admin has to turn into anything. Both hold the rules a public write needs:
every field capped (§10), a 1 KB `application/json`-only body, and their own
rate limits — per player for a score, per address for a sign-up — in-memory
like the lockouts (§11); `/_login` carries the login lockouts themselves. A
score is keyed by the player because every post has an account behind it
and a household shares one address: siblings on one wifi were sharing one
ration of ten.

"Per address" is only true if the address is. Deployed, everyone arrives from
the reverse proxy, so this listener reads `X-Forwarded-For` under the same
`TRUST_PROXY` flag as the login limiter (§13) and shares its rule: unproxied
the header is ignored, because a client that can name its own address can
name a fresh one per request and never be limited. Unset behind a proxy, the
limits still hold — as one bucket for everybody, so the whole world shares
five sign-up asks in ten minutes and one `/_login` lockout. Scores, keyed by
player, never notice.

⚠️ And an IPv6 address is not a client. Every residential connection holds a
/64 at least, so a limiter keyed on the whole address is stepped around with
a fresh one per request, each a new map entry. `clientIp` folds an IPv6
address to its /64 before anything keys on it — the login lockouts on both
origins and the sign-up limiter — so the household is the bucket. IPv4 stays
whole, the `::ffff:` mapped form included.

⚠️ The wrapper is the one unauthenticated route that spawns a process. It is
cheap and read-only, but it is a bigger amplification than a file read, and it
sits alongside the "no rate limiting outside login" tradeoff in §11.
