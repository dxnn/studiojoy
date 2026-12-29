# Four big buttons

(Dann, 2026-12-28: *maybe it's just overview / chat / edit / test on the top
level… it's okay that it's a couple extra clicks, it beats trying to parse a
bunch of words each time.* Drawn in four rounds the same day and agreed:
*I like this, let's make it happen.*)

The screens are in `extra/big-buttons/`: `png/` to look at, the `.dc.html`
beside each to read the exact colours and sizes from, or to open and click
through (it needs the network, for React and the typefaces). `extra/` is
gitignored, so this note has to stand without it. ⚠️ The mock-ups are inline
styles and invented names, scores and joy: take the look from them and none of
the code.

This is what ideas/calm-shell.md, "Crowded again", asked for.

## The shape

**In a game, four sections**, each a coloured icon tile and a word, across the
centre under the game's bar. On a phone the same four are a row along the
foot, and the view changer (‹ mode ›) goes.

| section | colour | what it opens on |
| --- | --- | --- |
| **Overview** | cyan `#4fdfe6` | the game at a glance, as cards |
| **Chat** | pink `#f79ac6` | two cards, Builder and Humans |
| **Edit** | violet `#ada0ff` | a card for each thing the game is made of |
| **Test** | green `#74e0a0` | the game, its controls, your tweaks |

Edit and Chat open on their cards **every time**, never on where you were last
(Dann: *it's an extra click, but maybe it's worth it*). There is no second row
of pills. A thing opened from a card has a bar with ‹, its icon and its name;
‹ goes back to the cards, and so does pressing the section again.

**The senses are over.** Speak, See, Hear, Touch and Recall read Chat,
Pictures, Sounds, Controls and Versions, and Play reads Test. That ends the
trial in CLAUDE.md, and the preamble's `Controls` is now simply the button's
name.

**In the studio, four places**: Games, Chats, Galleries and Crew, as buttons in
the sidebar, each a page of cards in the centre.

**The game's bar** is the game's name and Search. The `···` goes, and so does
*published*: Overview has all of it. The lock stays.

⚠️ Two colours gain a job. Violet is Edit and green is Test, beside the four
roles CLAUDE.md polices. Gold is still a number and crimson is still danger, so
neither may become a section. The studio's own four places are one quiet
violet-grey (`#3b2f70`) and light in cyan, so they do not read as sections.

## What does not change

- ⚠️ **Mode ids.** `pics`, `hear`, `controls`, `code`, `versions`, `share` and
  `play` are in every `?mode=` link ever sent and in `mode-<slug>` in every
  browser. Labels move; ids do not (test/modes.test.js holds this).
- Two ids are new: `edit`, the cards, and `rooms`, Chat's two cards. `chat`
  stays a room's thread, so `?chat=` links and a notification still land in
  the conversation they are about. `achievements` and `scores` are new too,
  since Share is taken apart; an old `?mode=share` opens Overview.
- Each mode belongs to one section, and that is what is lit: `versions` and
  `scores` to Overview; `rooms` and `chat` to Chat; `edit`, the type's
  editors, `pics`, `hear`, `controls`, `achievements` and `code` to Edit;
  `play` to Test.
- Which editors a game has is still `editorsFor`: a card each, first in Edit.
  Where a game opens the first time is still `firstEditor`.
- A control that may not be pressed is left out, not greyed.

## Where everything goes

Everything on screen today, so nothing is lost on the way. *Not drawn* means no
mock-up shows it and the place is this note's suggestion.

| today | goes to |
| --- | --- |
| Overview's lines | its cards |
| Speak, the room pills | Chat, two cards |
| the plan in progress | the Builder card, with its bar; pressed, the plan's own card in the thread |
| the type's editor, See, Hear, Touch, Files | Edit, a card each |
| Share: achievements | Edit › Achievements |
| Share: the link | Overview's top block, *Copy the link* |
| Share: scoreboard, its switch, *Delete all scores* | the Scores card, *See everybody* |
| Recall | the Versions card, *Go back to one* |
| `···`: Rename, Fork, Archive | Overview's foot |
| `···`: Editors, Publish, Unarchive | the Editors card; the top block |
| `···`: Add chat | **gone** (Dann) |
| the arc, its steps, earning one | the Next step card; pressed, every step opens in place as today |
| *Add levels* | a dashed card in Edit, on a game with no editor — *not drawn* |
| *Add multiplayer* | the Playtimes card, on a game that cannot be played together yet — *not drawn* |
| Play's shape list | `···` at the end of Test's controls — *not drawn* |
| one frame on | beside pause while paused, as today — *not drawn* |
| problems, moments, the robot's note | under the game on Test, as today — *not drawn* |
| the sidebar's Search | the one Search, which finds games too |
| `+ New chat`, `+ New gallery`, `+ New helper` | the top of their own pages — *not drawn* |
| Sign out | the wardrobe — *not drawn* |
| Studio settings, an admin's | the foot of Crew — *not drawn* |
| *The announcements*, while unread | a row over Lately — *not drawn* |
| « putting the sidebar away | stays, in the wordmark's row — *not drawn* |

⚠️ **Rooms somebody already added.** A game can hold up to 20 builder rooms,
and `askForAchievements` (chats.js) makes one called *Achievements* by itself.
Nothing makes them any more: that ask goes to `Building`. The ones that exist
keep their threads and are smaller cards under the two, only in a game that
has them.

⚠️ **A game in Game Design** has no Test, no Controls and no builder yet: three
sections, Edit opening on the design cards.

⚠️ **A gallery and a chat project** are not games and have no sections. A
gallery keeps its three modes in this look, with Speak reading Chat; a chat
project is its one room.

## Overview

A block across the top: the hero, a sentence about the game, how it is played,
when it was started and last changed, *Copy the link*, *Publish* or
*Unpublish*, and whether it is out. Under it, six cards, each of which says
something rather than only going somewhere:

- **Next step** — which of how many, its name and principle, its checks.
- **Scores** — the top three by alias, and how many players.
- **Versions** — the last three, who and when, and how many.
- **Playtimes** — below.
- **Editors (open)**, or **(closed)** — in the title, no sentence under it —
  then who, and *Add somebody*.
- **What's inside** — how many levels, sounds, achievements, pictures, files.

The sentence is the first paragraph under the heading in `SPEC.md`, cut at two
sentences. No `SPEC.md`, no sentence: nothing is made up.

⚠️ Dann lifted the 50-word budget for this page (*don't sweat the 50 word limit
for this, it looks fine*). CLAUDE.md's Budgets paragraph and the count in
`test/overview.test.js` go with it.

## Chat

Two cards side by side, one over the other on a phone: the last few messages,
the unread mark, and a box to type in. Sending from the box posts to that room
and opens it, so an ask costs no more presses than it does today.

⚠️ `composerBox` is one node, built once, holding the draft and the `@` menu.
The cards' boxes are plain fields of their own that hand their words to the
same send. They must not be a second composer.

## Test

Under the game, one deck: pause, the six speeds side by side, then Robot, Pin,
Back, Picture, Tweaks and Open, each an icon over its word.

### Your tweaks

Dann: *I need to be able to "select" some tweaks for a run, and have those be
the ones I can see with the test player open.*

- Beside the game (under it on a phone) are only the tweaks **you chose**.
  *Choose* swaps that panel for all of them, grouped, with a filter, and *Done*
  swaps it back.
- Touching one chooses it. Changing one chooses it too.
- Each chosen one has two icons: **reset**, back to what the file says, there
  only while it is changed; and **drop**, out of your set. ⚠️ Dropping a
  changed one resets it as well, so nothing stays changed out of sight.
- *Reset all* and *Save them* appear when something is changed. Saving keeps
  the set.
- **The set is saved for that person and that game**, so it is on the server: a
  row by user and project holding which values, each a path and where in the
  file. What is being *tried* stays in the browser, as now. A choice whose
  value has left the file is skipped, not deleted; it may come back.

The words come from the file. The comment after a value is its line, as
`commentFor` already reads it. Two things are new: the key read as words
(`PLANK_SHAKE`, *Plank shake*), where the form shows the key itself today, and
the comment over a run of values as the group's name, which nothing reads yet.
⚠️ The mock-up's names are nicer than that because they were typed by hand
(`COYOTE` is *Late jump* there). A colour, a word and a switch keep the fields
they have; only a number has a slider.

## Playtimes you can say yes to

Dann: *if there's a playtime listed, and I haven't joined, show me the button
right there so I can join.*

| | the card says | its button |
| --- | --- | --- |
| listed, not joined | when, who set it, who is in | **I'm in** |
| joined | the same, with you | *You're in*, and *Can't make it* |
| on now | who is there | **Join them**, into its room |
| none | nobody has picked a time | **Set a playtime** |

- A row a person a playtime, on the server. Whoever sets one is in from the
  start. Anybody in the studio may say yes, as anybody may set one.
- `upcomingPlaytimes` carries who is in, and saying yes or no broadcasts the
  same `playtimes.changed`.
- **Reminders do not change**: they go to everybody (Dann), in or not.
- More than one coming: the soonest as drawn, the rest a line each with its own
  button.
- ⚠️ `foreign_keys` is on: calling a playtime off deletes its yeses first, or
  the delete is refused.
- ⚠️ The catalog says when a game is next played, to signed-in players. Who is
  in stays off it.

## Search

One box, in the game's bar and on every page, `⌘K` or `Ctrl K`; on a phone, a
magnifier. It opens over the page. It finds **things to do** and **games**.

- 56 actions to start from are in `extra/big-buttons/actions.js`, each with a
  title, a line saying what it does, where it lives, and the other words a kid
  might use for it. Those are never shown.
- **A soft match**: words in any order, the start of a word is enough, and a
  word that shares enough letter pairs with one it knows counts for less. No
  list of misspellings and no sounding out (Dann: *don't worry about hardcoding
  misspellings*).
- The old names find the new places: *see* finds Pictures.
- A result wears its section's colour and says where it is. While it is the one
  chosen, that section's button lights too, so looking something up teaches
  where it was.
- The last result is always **Ask the Builder**, with what was typed. It puts
  the words in the box and does not send them. The helper that can help anywhere
  (TODO.md) is a different thing, but this row is a likely door for it.
- What may not be pressed here is not found here: the same tests as the buttons
  themselves, never a second set.

## The sidebar

Top to bottom: the wordmark; **New game**; the four places, two by two;
**Lately**, four or five games; the tree while it is up; and you, with your joy
and chips, and the bell.

- **Lately** is the games you started or helped, last changed first, and the
  open one if it is not among them. Each row wears the game's hero at its right
  end, faded out before it reaches the words. The groups are gone from here.
- **Games** is a page: *You started*, *You helped*, *You can help* as cards,
  then *Other games* and *Archived* as buttons that open theirs. Same groups,
  same order within them. A game with no hero is its own colours.
- An address each, `/games` and so on, as `/wardrobe` has.
- The dot for something unread is on the game's row and on the place that holds
  it. The dressing dot is on the game's row, on Edit, and on Pictures.
- On a phone this is the screen behind ☰.

⚠️ Only Games is drawn. Chats, Galleries and Crew are the lists that exist
today, given a page and the same cards.

## Order

Each leaves the studio whole, and could be pushed by itself.

1. **The sections**: the four buttons, Edit's cards, Chat's cards, the new
   words, the phone's row. `···` stays until 2 is in.
2. **Overview's cards**, and the end of Share.
3. **Playtimes** you can say yes to.
4. **Your tweaks**, and the deck under the game.
5. **Search.**
6. **The sidebar**, the places' pages, and the end of its search box. After 5,
   which takes over from it.

## To check, not guess

- The phone's row and the keyboard: whether it should go while a field has the
  focus, and `env(safe-area-inset-bottom)` under it.
- The preview is a fixed frame laid over its slot, clipped to its scroller.
  Test's new layout, and the panel changing beside it, must keep
  `placePreview` true.
- Three columns of cards at 861 to 1,100px, where the sidebar narrows.
- The hero behind the phone's title: pale art under a pale name.
- Never seen on a finger, none of it.

## Questions

1. **Lately** by last changed, as above, or by what you opened last? The first
   needs nothing new kept.
2. A playtime you have not answered: also in the sidebar, where you would see
   it from another game?
