# Level editors: what one standard could look like

A sketch, 2026-12-27, asked for by Dann. Nothing here is built. Waiting on
the questions at the end.

## What is there, measured

Three editors draw a game's world flat and let somebody change it there: the
**track editor** (racing), the **world editor** (Knock it down) and the
**level editor** (Roll a ball). A fourth, the adventure's, draws boxes on a
picture in DOM rather than on a canvas.

What the three already share:

- the split into a model (`*-editor.js`: read, write, change, check) and an
  interface (`*-form.js`);
- `public/editor-file.js`, 60 lines: read the file, write it, the 409;
- `public/plan-canvas.js`, 97 lines: the pointer, the drag, Delete;
- explicit Save, *Try it*, *Show the text*, a *To look at* list of checks.

What each still carries its own copy of — read side by side, the same code
but for the nouns:

- `load…`, `park…`, `…Changed`, `save…`, `discard…`, `markUnsaved`. The only
  real differences: which of its own keys is parked (`tool, at` / `selected,
  at` / `selected`), and the track also reads `config/play.js`.
- `colours()`, the bar (status, *Show the text*, *Try it*, Save), and the
  three notes for a file that is missing, grown, or open as text.
- In the two that have levels, the *Levels* rows and their four `···` items
  (Duplicate, Move earlier, Move later, Delete) and `?level=`.

That is roughly 150 of each form's 455, 463 and 514 lines — an estimate from
reading, not a count by a tool.

⚠️ One copy has a mistake in it three times: `colours()` reads `--look-*` off
`document.documentElement`, and the studio sets a game's four colours on
`.app` (base.css says so). So every plan is drawn in the studio's fallback
colours, never the open game's. Read in the code, not looked at in a browser.

In the game, the two with levels each hand-roll the same thing: `LEVELS`,
`State.at`, "next one, or the end", `Moments.say("level", n)` and a HUD chip
once there is more than one (`roll.js` 309–312 and 353, `knock.js` 204–215
and 266). No library knows what a level is.

And an editor comes only with a type: `projects.type` decides the pills, a
free-form game brings none, and a typed game cannot gain a second.

## Three things "standard" could mean

They stack. Each is worth having without the next.

### 1. The repeated part, once

One function the three forms call for everything in the list above; each
keeps its model, its checks, its paint, its press/drag/lift and its own
sections of the side panel. No change anybody can see, except the plans
start wearing the game's colours.

- Buys: about 450 lines out for about 120 in; one place for the colours fix;
  the next plan editor — the move-and-collect map, Knock it down's kinds — is
  its drawing and its checks and nothing else.
- Costs: ideas/modularity.md tried this and stopped short "because they
  differ". Today they differ by a list of keys and one extra file, which a
  parameter covers. The story and adventure editors save themselves and stay
  out.
- Risk: three forms to drive again in a browser at 1280 and 390.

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

The grid painter is nearly engine-free already: six characters, a legend of
made-up kinds, checks. Let any game hold it, the way any game can hold an
extra library — a platformer, a collect game, a free-form game the builder
wrote from nothing. The move-and-collect template stops being a template
with an editor and becomes a game that holds the grid.

- Buys: "make me a level" works in a game that was never a template.
- Costs, and the hard part: ⚠️ it meets an invariant. A type is a column so
  that no `write_file` changes which editors somebody sees (spec/ §12). An
  editor that appears because a file has a shape breaks that. The way that
  keeps it: a person adds the editor, as *Add multiplayer* adds a library —
  a row, not a file — and the six built-in squares become the game's own
  legend with a ready-made set, so the checks ask for roles (a start, a
  goal, what is solid) rather than for `S`, `G` and `#`.

## What I would not start with

One file shape for every level — a grid, things placed on it, a path, a
backdrop — and one editor with three tools. It is where "one level editor"
ends up if taken literally, and every game maps onto it: Roll a ball is the
grid, Knock it down the things, racing the path, the adventure boxes on a
backdrop. But it means moving every existing game's heart file, a much
bigger shape for the editor to be locked to, and three good tools traded for
one general one. Worth knowing it is there; not worth doing first.

## Order

1, then 2 for the two templates that have levels, then 3. 1 is small and
changes nothing anybody sees. 2 is the one that outlives everything, so its
calls want the most care. 3 is a product decision before it is an
engineering one.

## Questions

1. Which of the three did you mean — or all of them, in that order?
2. For 2: do existing games move onto the library, or only new ones?
3. For 3: is a person adding an editor to any game the model you want, and
   does it start with the grid alone?
4. Names. The repeated part needs one in code; the library needs one, and
   *level* already means two things here (an entry of `LEVELS`, and what a
   piece of gear has).
5. Does the adventure's stage join the plan canvas? It is the one editor
   whose boxes have never been dragged in a browser, and the one that just
   broke the studio.
