# Level editors: what one standard could look like

A sketch, 2026-12-27, asked for by Dann. Step 1 is built (2026-12-28); 2 and
3 are not. Dann's steer on 3 is under it, with the questions left.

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

Dann, 2026-12-28: *probably a lot more game types can support the level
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

## What I would not start with

One file shape for every level — a grid, things placed on it, a path, a
backdrop — and one editor with three tools. It is where "one level editor"
ends up if taken literally, and every game maps onto it. But it means moving
every existing game's heart file, a much bigger shape for the editor to be
locked to, and three good tools traded for one general one.

## Questions

1. For 3: is a person adding the editor to a game — a button, a row — the
   way in you want? The other way is the type, which Tag and Sky Bridge do
   not have.
2. For 3: does the legend live in the game's file (as `SQUARES` does), so
   the builder can add a kind, or with the editor?
3. For 2: do existing games move onto the library, or only new ones?
4. Names: the library needs one, and *level* already means two things here
   (an entry of `LEVELS`, and what a piece of gear has).
5. Does the adventure's stage join the plan canvas? It is the one editor
   whose boxes have never been dragged in a browser, and the one that broke
   the studio on 2026-12-27.
