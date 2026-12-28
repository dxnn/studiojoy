# Level editors: what one standard could look like

A sketch, 2026-12-27, asked for by Dann. Steps 1 (2026-12-27) and 3
(2026-12-28) are built; 2 is not. What 3 came to is under *Built*, below
Dann's steer on it; spec/ §4 and §6 are the record.

## What is there

Three editors draw a game's world flat and let somebody change it there: the
**track editor** (racing), the **world editor** (Knock it down) and the
**level editor** (Roll a ball). A fourth, the adventure's, draws boxes on a
picture in DOM rather than on a canvas.

In the game, the two with levels each hand-roll the same thing: `LEVELS`,
`State.at`, "next one, or the end", `Moments.say("level", n)` and a HUD chip
once there is more than one (`roll.js` 309–312 and 353, `knock.js` 204–215
and 266). No library knows what a level is.

And an editor comes only with a type: `projects.type` decides the pills, a
free-form game brings none, and a typed game cannot gain a second.

## Three things "standard" could mean

They stack. Each is worth having without the next.

### 1. The repeated part, once — built

`public/plan-editor.js`. The three forms call it for the file (read, park,
changed, save, discard), the note when there is no plan, the bar, the game's
colours and the levels' rows; each keeps its model, its checks, its paint,
its press/drag/lift and its own sections of the column.

What it came to: the three forms went from 1,432 lines to 1,072, and the
shared module is 246 — 114 fewer in all. The sketch guessed 450 out for 120
in; the module's own comments and the levels' rows are the difference.

Found on the way, and fixed with it:

- Every plan was drawn in the studio's fallback colours, never the open
  game's (`--look-*` read off the root; the look is on `.app`, from
  `S.look`).
- *Take the crate out*, under a chosen thing in the world editor, named a
  variable that was not there: the crate went, and it stayed chosen, unsaved
  and undrawn.

Held by `test/plan-editors.test.js`, written against the three copies first
and passing on them before anything moved.

### 2. One meaning of a level, in the game

A studio library for the half both templates wrote by hand: which level, the
next one, the last one, the `level` moment, how many. It draws nothing and
knows no engine. `Try it` becomes the same fields for every game with levels,
and the robot, Pin and Back, the arc's checks and *Is it too hard?* can all
ask "which level" without knowing the template.

- Buys: a third game with levels writes none of it; a free-form game's levels
  mean the same thing as a template's.
- Costs: a library is the compatibility law for good. Two templates and every
  game made from them move onto it by hand, or stay as they are — which is
  two ways of doing it, the thing this is meant to end.
- "Kinds a game makes up" belongs here too, as one idea with one hook:
  `SQUARES` + `ON_SQUARE` exists, `KINDS` + `ON_HIT` is planned
  (ideas/knockdown-levels.md). Same shape, two spellings, before a third.

### 3. An editor a game holds, not one its type brings

Dann, 2026-12-27: *probably a lot more game types can support the level
editor, like the new multiplayer games.* They can, and two of the three
already keep the same thing the level editor paints:

| game | file | what it is |
| --- | --- | --- |
| Sky Bridge | `config/level.js` | `LEVELS` and `SQUARES`, Roll a ball's shape — but a level has as many `S` as it has players |
| Tag | `config/arena.js` | `ARENA`, one grid: `#` `=` `.` `S` `>` `*` and teleporters `1`–`9`, each exactly twice |
| Sky Hop | `config/course.js` | `COURSE`, pieces at `[x, y, z]` — not a grid; a different editor |

What stops the level editor opening the first two is three things it has
hard-coded, none of them the painting:

1. **Where it lives.** The pill comes from `projects.type === 'rollball'`.
2. **What the file is called.** `config/level.js`, and `LEVELS` then
   `SQUARES`, in that order, or it declines.
3. **What a square can be.** Six characters are the studio's, and two rules
   ride on them: one `S`, one `G`. Tag has five starts and no goal; Sky
   Bridge has a start a player.

So the shape of 3 is a **legend the game declares** — every character, the
six included, as an entry: a name, a colour, solid or not, and whatever
rules the checks need (*only one*, *exactly two*, *at least one*). Roll a
ball's six become a ready-made legend, written into the file once. The
editor paints with whatever the legend holds and checks what it says; a
grid is one level or a list of them.

⚠️ It meets an invariant. A type is a column so that no `write_file` changes
which editors somebody sees (spec/ §12). An editor that appears because a
file has a shape breaks that. The way that keeps it: a person adds the
editor, as *Add multiplayer* adds a library — a row, not a file.

#### What it takes (Dann asked, 2026-12-27)

Dann: *yes* to the legend, *make it a config file, ideally* — and on the way
in, *it almost seems like different game types should just automatically have
their associated level editor, and then we can hand tweak the existing games
to sweep them up to the new studio library versions.*

Two facts first. Tag, Sky Hop and Sky Bridge were each made from a blank
page, so none has a type. And Sky Bridge's `config/level.js` is already
Roll a ball's shape to the letter — `LEVELS` as lists of rows, `SQUARES` as
name, colour, solid — so the level editor would open it today but for its
type and the one-start rule.

**The legend, in the game's file** (needed whichever way in; ~250 lines with
tests, a guess). `SQUARES` holds every kind, the six included, and an entry
may say a rule: `only: 1` (Roll a ball's start and goal), `pairs: true`
(Tag's teleporters), nothing (as many as you like). A kind's character is
any one character, so Tag keeps `=`, `>`, `*` and its digits. A file that
leaves the six out is lent them, so no Roll a ball game needs touching. It
stays in `config/level.js` beside `LEVELS`: that is a config file, and one
file is one read, one Save and one commit — a second file would be two of
each, with a level that can point at a kind the other file has lost.

**The way in, by type alone** — Dann's words as said:

- A type is a template's key: its title, its preamble paragraph and its arc
  all hang off the template. So Tag and Sky Bridge become templates (worth
  having anyway — *Start from: A game of tag*), each a copy of a 1,500-line
  game made general, with its index entry, arc and template tests.
- `npm run settype -- <slug> <type>`, the operator's, for the games that
  exist (~80 lines).
- ⚠️ Every game the builder makes from a blank page from then on has no
  editor until the operator retypes it. That is how all three got here.

**The way in, by a library the type brings** — recommended:

- A new extra, the level library: the grid code Tag wrote for itself
  (`js/grid.js`, 110 lines: what is in a square, where a kind is, how far
  every square is from one, keeping a body out of walls) reading `LEVELS`
  and `SQUARES`, plus step 2's "which level, the next one".
- A game that holds it has the Level pill — the way a game that holds
  `studio/multiplayer.js` has the Playtime line today. ⚠️ The invariant
  holds as it stands: nothing a helper writes lands under `studio/`.
- A template names the library, so its type has the editor automatically —
  Dann's instinct, kept. A blank-page game gets it from one button on the
  Overview, *Add a level editor*, which adds the library and puts the ask in
  the builder's box, exactly as *Add multiplayer* does.
- Then the hand tweaks: Sky Bridge takes the library and gains the rule on
  its starts (~10 lines); Tag's `config/arena.js` becomes `config/level.js`
  with one level and its legend, and its `js/grid.js` gives way to the
  library (~40 lines). Sky Hop is pieces at `[x, y, z]`: not this editor.
- ~400 lines with tests (a guess, and the last guess in this file was out
  by three times), and a library is the compatibility law from its first
  holder.

Either way `editorsFor(type)` grows a second argument — it is asked in 12
places — or the library's editor is added in `modesFor` beside it.

#### Built (2026-12-28)

Dann: *the library*, *grid is fine*, *same file*.

- **The legend.** `SQUARES` names any one character, with an optional
  `only: n` — a level has n or none, which is Roll a ball's one start
  (`only: 1`) and Tag's teleporter pair (`only: 2`) as one rule, so
  `pairs` was never needed. A file that names none of the six is lent all
  of them and is a Roll a ball as before; a file that names any is lent
  only the floor and hears nothing about a ball.
- **The grid library**, version 1: Tag's `js/grid.js` made general, over
  `LEVELS` and `SQUARES`. ⚠️ Without step 2's "which level, the next one" —
  it has `use(n)` and nothing about a run.
- **The pill**: `editorsFor(type, files)` asks for `studio/grid.js`.
- **Add levels**, on the Overview of a game with no editor.
- **The hand tweaks.** Tag: `config/arena.js` → `config/level.js`, its
  `js/grid.js` gone, and its squares' colours moved out of `config/look.js`
  into `SQUARES`, so recolouring one in the editor recolours the game. Sky
  Bridge: the library for the editor's sake, the six named in `SQUARES`,
  and the notes that sat inside `LEVELS` moved over it, where a save keeps
  them. Its game still reads the file with its own code and draws in
  `look.js`'s colours.

What it came to: 879 lines in and 111 out across code and tests, against a
guess of 650 for the two halves — the editor's own `//` notes surviving a
save, which Tag's file needed, was not in the guess.

Then, the same day (Dann: *a selector*, *yes*, *yes*, *do it now*):

- **Tag picks its arena**, and which power-ups turn up, in the waiting room:
  the host's, for everybody, kept in the room's state. It needed somewhere to
  stand, so the multiplayer library's lobby takes a node of the game's own
  (`extra`, version 3). A second arena went in so there is one to pick.
- **`only` has a field**: *How many*, under a kind's row.
- **Roll a ball's template is on the grid library**, which needed two
  things a maze has and a playground does not — an edge to fall off
  (`Grid.outside`) and a bounce (`keepOut`'s third argument): version 2.
  ⚠️ A Roll a ball made before keeps its own grid code, which works; so does
  the template's robot.
- **Sky Bridge draws in its `SQUARES` colours**: every other square of
  ground a little darker (`LOOK.CHECK`), a pad's plank its pad's colour.

Left:

- Game Design has no card that leads to a game on squares.
- Sky Bridge still reads the file with its own code (`js/world.js`): it has
  heights, which the grid library knows nothing of.

## Who a level is for

Dann, 2026-12-28: *need to think about how to handle multiplayer levels:
it's almost like we need "tags" or something on the levels themselves, to
distinguish who they're for.*

Two different questions hide in "who":

- **How many.** A level already says. It has as many start squares as it has
  room for players — Tag's arenas have six `S` — so "fits four" is
  `Grid.where("S").length`, and a picker can leave out an arena too small for
  the room with nothing added to the file.
- **Which way of playing.** A race, a round of tag, a maze alone. Nothing in
  the squares says, and this is what a tag is for.

A tag would be a word the game makes up, as a kind of square is: the studio
keeps it and draws it, the game says what it means.

Where it lives is the only hard part. ⚠️ `LEVELS` is a list of levels and a
level is a list of rows; the grid library and every game on it read
`LEVELS[n][row]`. Turning a level into `{ tags, rows }` breaks all of them,
which the compatibility law forbids. So: a third list beside the two,

    const TAGS = [["tag"], ["tag", "race"], []];

one entry a level, missing meaning none. The editor's file check takes
`LEVELS`, `LEVELS, SQUARES` and now a third; a file from before reads as it
did. The level's row in the editor shows its tags as chips, with the ones
already used offered. The grid library's version 3 answers `Grid.tagged(
"race")` with the levels that hold it — which is all Tag's picker needs to
show only arenas, the day Tag has something else as well.

**Built 2026-12-28**, the same day: Dann's answer was that Sky Bridge needs
it now — its twenty levels were one list numbered through, though each is
for one, two, four or eight players. So "how many" is a tag after all: the
count of starts says how many a level *fits*, and the tag says who it is
*for*, where the maker can see it and change it. What was built is the third
list, the tags under a level's row from its `···`, levels shown in groups
each counted from its own first, and `Grid.tagged`. Sky Bridge's file is in
order by size and tagged, and reads the number a tag starts with.

## What I would not start with

One file shape for every level — a grid, things placed on it, a path, a
backdrop — and one editor with three tools. It is where "one level editor"
ends up if taken literally, and every game maps onto it. But it means moving
every existing game's heart file, a much bigger shape for the editor to be
locked to, and three good tools traded for one general one.

## Questions

1. For 3: answered 2026-12-28 — by a library the type brings.
2. For 3: answered 2026-12-28 — `config/level.js`, beside `LEVELS`.
3. For 2: do existing games move onto the library, or only new ones? And is
   it the grid library's version 2, or a library of its own — Knock it down
   has levels and no squares.
4. Names: answered 2026-12-28 for 3 — *grid*. Step 2's is still open.
5. Does the adventure's stage join the plan canvas? It is the one editor
   whose boxes have never been dragged in a browser, and the one that broke
   the studio on 2026-12-27.
6. Tags on a level: answered 2026-12-28 — a third list, built, Sky Bridge
   first.
