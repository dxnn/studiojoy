### The studio library

`studio/` is a reserved directory in a game's working tree holding the
studio's own **libraries**, described below — served, committed and cloned
like any other file. `studio/studio.json` is its **manifest**: library name
to the version this game has.

The **sound player** (`studio/sound.js`) is the second library, and proved
the shape: no orchestrator edit needed, since its API note is its own file
header — just the file and an `index.json` entry. `Sound.play("laser")`
plays `assets/sounds/laser.wav` (the sound editor's own files), so rapid fire
overlaps instead of cutting itself, plus `loop`/`stop`/`mute`. A missing file
or blocked autoplay is one console warning, never an error — a game must not
break over a sound.

Since sound 6 a call with no volume of its own takes it from **`VOLUME`** in
the game's `config/play.js` — `{ laser: 0.4, music: 0.3 }` — by the sound's
name (its file, without folder or ending), then by its folder's (`sounds`,
`music`); in neither, 1. So how loud a sound is sits in a form a person
tunes, and no call carries a number typed in by hand: a volume was the
commonest number the builder typed into `js/` (§14), and five templates did
it themselves. Read on every play, so a tweak is heard at once. A number in
the call still wins — a crash as loud as it was hard — and a game with no
`VOLUME` plays everything at 1, as before.

⚠️ Since sound 4 a shot is a **Web Audio buffer**, fetched and decoded once
per name, and a loop is still one streamed `<audio>` element. A shot used to
be a pooled element each — a new one loading its file again, every `play()` a
trip through the media stack, which is what iOS is known to stall on — and on
an older iPad Doki Doki froze for about a tenth of a second per star picked
up, worst when several came at once (2026-09-29; seen, not profiled). A loop
stays an element because it is usually music, and three minutes decoded into
memory is tens of megabytes.
Web Audio starts only from inside a press, so every press wakes it, and
`navigator.audioSession.type = "playback"` keeps an iPad in silent mode
sounding the way `<audio>` always did. The element pool is kept only for a
browser with no Web Audio. ⚠️ Not yet heard on a real iPad.

The **sprites library** (`studio/sprites.js`) is the third. One sprite is one
file: `Sprites.draw(ctx, "hero", x, y)` draws `assets/sprites/hero.png`. A PNG
whose width is a whole multiple of its height is a **strip** — square frames
cycled by a shared clock (`Sprites.tick()`, 8 fps unless the call overrides;
`frame` pins one, `scale`/`flip` transform, `frames` overrides the count for
a non-square strip). No registry, no config — the picture's shape says
everything, same name-is-the-file rule as sound (why not a packed sheet:
spec/alternatives.md). The file is the unit of naming, versioning, diffing
and thumbnailing — a kid edits `hero.png`, not a cell in a sheet. Loading
draws nothing; missing warns once.

A strip opens in the pixel editor **one frame at a time**: frame buttons, a
live preview looping the whole strip at 8 fps, Copy/Paste frame (through
`setPixel` like every tool, so undoable), and a toggleable **ghost** — the
previous frame at quarter strength, wrapping so frame one ghosts the last.
Every tool is clipped to the open frame by one shared bounds check (`inside`
in pixel-editor.js), so a brush can't spill into the neighbour and a fill
can't leak across the strip; undo jumps to the frame it changed. "Whole
strip" draws across all frames at once, frame boundaries shown as a
display-only overlay. `+ Draw a picture` offers the frame count that makes a
strip.

The **screens library** (`studio/screens.js`) is the fourth, and the first
presentational one: `Screens.fit()`, `Screens.hint()`, the phone-fit
`Screens.title()`, and the `Screens.chips()` HUD strip. Seven decisions worth
stating.

**How big the game is on the screen is the studio's answer, not the game's.**
`Screens.fit(el)` takes the game's shape from its canvas's `width`/`height`
attributes and gives it the smallest of three widths: what it is worth at
most, what the window is wide, and what the window's *height* can pay for at
that shape. Left to each game it was written as width alone — twice, in the
two games that had one — and a fixed 8:5 rectangle at 96vw of an 852pt window
is 818 across and so 512 tall, in 393pt of height: the top and bottom of the
game off the screen on a phone held sideways. ⚠️ It writes the size **inline**,
the one place the library overrules a game rather than yielding to it, because
the rule it replaces is normally `#wrap { width: … }` and no rule this file can
write beats an id. A game that wants a different answer does not call it.
⚠️ The height term is `100dvh` with a `100vh` line before it: on iOS `100vh`
is the window with the toolbars *gone*, which the browser only honours once
you scroll, and a game never scrolls. The older line survives in a browser
that cannot parse `dvh`, because the CSSOM drops a value it cannot read
rather than throwing. ⚠️ And the page is left exactly one toolbar scrollable:
`fit` writes `padding-bottom: calc(100lvh - 100dvh)` and
`box-sizing: content-box` inline on the root, because iOS hides its bars only
when the page scrolls, and a page that fits the small window to the pixel
never does — a sideways phone was playing in two thirds of its screen.
Padding under the body rather than height on it, so the game stays centred in
the visible window before the swipe; `dvh` rather than `svh` in the
subtraction, so the slack is gone the moment the bars are, or the game would
scroll off the top by the same amount; `content-box` because every game's
reset says `border-box`, under which the page's `html { height: 100% }` would
shrink to make room. Zero wherever the toolbars stand still — a desktop, the
preview, an installed app — and dropped whole by a browser too old for `lvh`.

The height the game does *not* get is added up — the page's padding, the
game's own margins and frame, and every sibling sharing its parent, skipping
anything positioned out of the flow. ⚠️ Not subtracted from the page's height,
which looks like the same sum and is not: a page with `min-height: 100vh`
reports the window's height whatever is on it, so the subtraction moves with
the game's own size and never settles. And ⚠️ the page around a game is not
all there at boot — one game's scene-name line is an empty `div` until the
first scene loads, and the 27px it then takes came out of the game — so a
`ResizeObserver` on the parent re-runs the sum. It cannot chase its own tail:
the width depends on the *siblings*, which resizing the game does not change.

**Only a game with a fixed shape needs it.** Of the 20 canvas games the day
`fit` landed, 17 already set `canvas.width` to the window and redraw on
resize; they are fluid, were never cut off, and `fit` — which needs a shape
to preserve — has nothing to say to them. Three had a fixed rectangle, and
all three were cut off on a phone held sideways.

**The HUD goes in the letterbox band above the game when there is one.** Once
`fit()` has said where the game is, `chips()` places the row against it —
above it when the band can hold the row, over the top of the game when it
cannot, which is the desktop case. A chip's value may be a number, a **meter**
(`{ value, max, text }`, a bar beside the number), or a node the game built
itself, which the strip places once and never touches again; the key is both
the label and, by its place in the object, the chip's place in the row.
⚠️ Placement measures the row, so it must never run in the per-frame path: it
runs when the row gains or loses a chip, when the window or the game moves,
and when a `ResizeObserver` on the row itself reports it can be measured
again — the case a screen closing creates, which the library cannot otherwise
hear about when the screen is the game's own.

**Every injected rule weighs exactly one element selector.** `injectStyle()`
appends a `<style>` after the game's own `<link>`, so at equal specificity
the library would win every tie — unless every rule is written
`body :where(…)`, which contributes zero specificity and puts the whole
sheet at 0-0-1:

| the game's rule | weight | who wins | why it matters |
| --- | --- | --- | --- |
| `.screens-name { … }` | 0-1-0 | the game | it meant this |
| `button { … }` | 0-0-1 | the library, by being later | its page style should not eat the Start button |
| `* { margin: 0 }` | 0-0-0 | the library | a reset is not an opinion about a title screen |

⚠️ **A styling contract is only tested against a stylesheet that did not
expect it** — two earlier designs failed here in ways a harness page with no
reset never showed (spec/alternatives.md).

The library's variables are the deliberate exception, declared at
`:where(:root)` (specificity zero) so a game's own `:root` replaces a default
instead of fighting it. ⚠️ The four `LOOK` colours are the other exception —
set inline on the screen node, from the game's own `config/look.js`, and
beat any stylesheet; where `LOOK` names nothing, the default stands.

**Its default is the studio's form in the game's colour.** The four `LOOK`
names carry the colour; the shapes — halftone dots, a hairline, a panel
card, a glowing pill button, tabular-figure numbers — are the studio's own,
a fallback rather than white-on-black since most games haven't picked
colours yet. ⚠️ Gold is policed here as everywhere: the game-over score, a
board score, a chip value that is a number, a meter's fill, nothing else. A
chip's value is not always a number — `Guns · Cannon` in gold is the colour
losing its meaning — so a value with no digit in it takes the reading face and
the reading ink instead. Every chip in the fleet the day that rule landed had
a digit in it, so it changed nothing anybody could see.

**The title screen takes the focus only from a game that already has it.**
`title()` focuses its Start button when `document.hasFocus()`, and otherwise
leaves the focus where it is. ⚠️ The preview reloads the game on every write,
and a cross-origin frame that calls `focus()` on load takes the keyboard from
the page around it — measured in Chromium on 2026-09-28: a field in the studio
lost the next keystrokes to the game. A game being played keeps the focus
across a reload, because the frame is still the focused element, so the new
document has it too. Nothing is lost either way: Enter and Space start the game
through a listener on `window`, not through the focused button. Screens 15.

**It carries its own typefaces.** Space Grotesk and Space Mono (OFL 1.1,
`studio/fonts-license.txt`), four `.woff2` files beside the library — ~60 KB,
of which an ASCII page fetches 41 KB via Google's own `unicode-range` (why
not a font host: spec/alternatives.md). ⚠️ A relative `url()` in an injected
`<style>` resolves against the document, not the script, so paths are
derived from `document.currentScript.src`.

The library also carries **snippets**: pieces of a screen it builds and the
game places. `Screens.board()` is the scoreboard — calls `/_scores` itself,
marks the given rank, brackets a rank past the shown rows with the four
either side, numbered where they really are. `Screens.rows()` is a
label-and-value list, `Screens.signin()` is who's playing or the catalog
link, and `Screens.me()`/`Screens.post()` back them. `title({ score, post:
true, board: true })` is the whole game-over dance in one line — what every
game was writing by hand. Signed out, the post answers 401 and offers the
sign-in link instead of a name box (§6).

The **moments library** (`studio/moments.js`) is the fifth, and smallest.
`Moments.say("name", value)` validates the name (slug-shaped, ≤ 40) and value
(number, text ≤ 100, or nothing = `true`) and dispatches one
`CustomEvent("moment")`; anything outside the shape is a console warning and
dropped, so saying one every frame is safe. `Moments.on(name, fn)` is sugar
over `addEventListener`. The DOM event *is* the bus — the *reporter*,
injected before any library loads, hears every moment without the library
existing, and so can anything later (§8). Publishing is the game's; nothing
here knows what an *achievement* is.

The **achievements library** (`studio/achievements.js`) is the sixth. On load
it reads `config/achievements.js`, asks `/_achievements/<slug>` once for what
the player already holds, and subscribes to every moment a rule names. When
a rule is first met — or `Achievements.unlock("id")` is called — it posts
the unlock and shows a toast: DOM like Screens, the game's `primary`/`accent`
and ⚠️ never its `highlight` (gold stays a number). Signed out the toast
still shows with a sign-in line, storing nothing; a missing file, unknown id
or dead network is a console warning, never an error. Each award also fires
an `achievement` window event (`{ id, name, how, icon }`); the screens
library keeps them across game-overs as *Won this run*, so a late one still
agrees with the toasts. `Achievements.mine()` answers `/_achievements` for a
trophy screen. **Version 5** (2026-12-28) adds `Achievements.trophies()`:
the player's own **trophies** from every game in the studio (§3) —
`[{ game, name, icon, rank, tags, got }]`, `rank` being `"bronze"`,
`"silver"` or `"gold"` — asked fresh each time from `/_trophies`. ⚠️ Every
way of not knowing is an empty list, never a throw or a warning: nobody
signed in, no studio behind the page, a studio that does not answer. A game
built on trophies has to play for somebody who has none. The preview
player lets the ask through to the games origin, since reading puts nothing
on a board: there it is whoever that browser is signed in as on the games
site, or nobody. It **seeds** `config/achievements.js` the way input seeds
`controls.js`, so the sweep gives an existing game both the file and the
library. ⚠️ It carries its own copy of the shape rules — a classic script
can't import — kept from drifting against `public/achievement-shape.js` by a
shared test (§16).

The **state library** (`studio/state.js`, 2026-10-04, ideas/dreams.md §3) is
the seventh, and first in the index, so its game-shape line leads. `State`
*is* the run — `State.score += 10` — and its five calls are hidden from the
data (non-enumerable, refused as field names): `reset(fresh)` empties it and
fills it from a new run's object; `save()` is the run as JSON text with each
library's own part beside it, or null and one warning when something in it
is not plain; `load(text)` replaces the data whole, hands each library its
part, then calls everybody who asked through `loaded(fn)` — a page drawn
from State draws itself again there; `include(name, save, load)` is how a
library keeps state of its own with the game's. The rule it exists for, said
in the game shape: everything that changes while a game is played lives in
State — never in a variable, closure or class of the game's — as plain data
reached through State every time. That is what makes a **savepoint** in the
*preview player* (§6) a `save()`, and a save file one call. The four canvas
templates keep their run in it; a loaded moment closes the title or end
screen in front of it. Roll a ball draws its level from State — coins got
and squares hidden are State, the meshes are drawn from it — and Knock it
down keeps no body in State, finding its shot by kind.

The **saves library** (`studio/saves.js`, 2026-11-20) is the eighth: a
game's **save**, what it keeps *between* plays, where State is one play.
`Saves.load()` is what was kept, or null — a copy, so changing it changes
nothing until `Saves.store(value)`; `Saves.clear()` forgets it; and
`Saves.old(name)` reads what the browser kept under a name in the games
origin's shared `localStorage` before, once, to bring an old save over.
Plain data under 256 KB, or `store` says why once and keeps nothing. Where
it is kept is the page's to say, in a JSON element the games origin puts
first in its head (`server/saves.js`, §6): `{mode: 'local', key}` keeps it
in the browser under `saves:<project id>` — the preview's under
`saves:preview:<project id>`, so trying a game never touches anybody's —
and `{mode: 'player', key, url, save}` is a signed-in player's, the save in
the page itself and every change sent to `url` a second after the last one,
and at once when the page is put away; a save kept signed out in that
browser is brought along the first time. A page with no element — opened
off a plain file server — keeps it under its own address. ⚠️ It also gives
the page a `localStorage` of its own, inside its save, one entry a name: a
name never kept there is looked for once in the shared storage, and a name
removed stays removed. That is how a game written before it is moved off the
shared storage with no edit, keeping its progress. Its shape line is said
with a ⚠️ — never `localStorage` of the game's own — because every game the
builder wrote reached for it, and three wiped each other's progress through
it. Every template loads it first, and the games origin loads it into any
page that does not, once the sweep has given the game its copy.

The **physics library**, version 2, keeps its bodies in State's saves: it
enlists with `State.include` the first time a world exists, saves every body
as plain data (its config entry, place, angle, speed, spin, awake) and loads
by building each again — new objects, so a game holding an old one holds
nothing. `Physics.tune(opts)` sets gravity, bounce and friction on the live
world, gravity at once and the other two on every body that does not say its
own; Knock it down calls it every frame, so a tweak reaches a level already
built.

**Copied, not shared**: real bytes, in the tree, in the history — at the
cost of drift, which the manifest makes visible rather than silent (other
designs tried and rejected: spec/alternatives.md). **Every game is born
holding the core set**: creation scaffolds it server-side
(`server/files/library.js`, reading `public/studio-lib/index.json`) in one
commit right after `init`. The sweep is the same install pointed at a game
that already exists.

**Core and extras.** A library with `core: true` in the index is every
game's; one without is an **extra**, held only where somebody asked — an
engine is the case, since a quiz carrying a renderer costs its tree the bytes
and every fire its note (ideas/modularity.md). A template names the extras it
is born holding in its own `libraries` list (`game-templates/index.json`),
and a person adds one to an existing game from *Add a file* under Code —
one choice per extra the game lacks, absent when there is none, through
`POST /api/projects/:slug/libraries`, named by key and never a helper's
bytes. The install rule is **core ∪ held ∪ asked**: the sweep asks for
nothing, so it raises a held extra and never hands one to a game without it.
No removal: taking an engine out of a game whose code calls it is a broken
game nobody asked for. A helper cannot add one either; the page's
`<script>` tag stays the page-writer's job, and the toast says to ask the
builder for it.

**Every game is kept current by the sweep.** Pinning each game to its birth
version split the fleet into generations: a helper asked to use a library
its game lacked had no file and no API note to find. `npm run sweep`
(`bin/sweep.js`), run on the machine holding the games, closes the gap:
every non-archived game gets the core libraries it lacks and the current
version of every one it holds, one commit per game, authored as the studio
(`studio@gamestudio.local`). Seeds and the game's own files are never
touched; `<script>` tags stay the page-writer's job.

⚠️ What makes the sweep safe is the **compatibility law**: a library version
N+1 must run every game that ran N, or it's a new library under a new name,
not a version bump. The escape hatch is the fleet's size — few enough to fix
by hand if the law ever breaks. One refusal guards the edge: a manifest
newer than the studio's own is left alone (a rolled-back studio, not a game
to fix). An archived game is swept like any other since 2026-10-04 — it is
still playable, and eight of them took their move onto State without the
library it needed while the sweep skipped them.

The **physics library** (`studio/physics.js`, the first extra, 2026-09-22) is
a **façade**: the studio's own file, carrying its note, over a vendored
engine it ships beside it — `studio/planck.min.js`, planck.js 1.5.0 (Box2D in
JavaScript, MIT, a classic UMD script setting `planck`), with
`planck-license.txt`, the fonts' precedent. It speaks the game's pixels with y
down and degrees in config: `Physics.build(list)` makes a body from each
config entry (`at`, a `size` pair for a box or a radius for a ball, `angle`,
`still`, `bounce`/`friction`/`weight`), keeping every other key on
`b.thing`; `step(dt)` runs a fixed 60 Hz clock whatever the frame rate, so a
tower falls the same way on a phone and a laptop; `onHit(fn)` is told each
contact **after** the step — planck locks the world while it steps, so a
listener may remove bodies — with how hard the two met along the push
between them; `fling`, `at`, `remove`, `all`, `moving`, `clear`, `world` are
the rest. Nothing in it draws. ⚠️ **The engine's version is in the library's
name**: `physics` is planck 1.x, and its own integer counts façade changes
that keep the compatibility law. An engine that plays a tuned tower
differently is a new library, `physics2`, which no sweep installs into a game
that did not ask. The note says the engine is there and the game's own code
may use `planck`; the studio supports what the façade offers.

The **render3d library** (`studio/render3d.js`, the second extra, 2026-09-23)
is the 3D façade: three.js 0.186 (MIT) vendored as `three.module.js` and the
`three.core.js` it imports — 2.1 MB unminified, since npm ships no minified
build and the studio has no build step — with `three-license.txt`. ⚠️ **It is
a module**: three.js ships no classic build any more, so the façade is
`<script type="module">`, sets `window.Render3D` and `window.THREE`, and a
game using it has its own code as a module after it. Modules run in page
order after every classic script, so `Input`, `Screens` and `config/` are
there when they do; the index marks the library `module: true` and the
template harness holds the order (classic tags first, a module library as a
module, the game's own code a module). `start(canvas)` makes the renderer,
scene, camera and two lights; `box`, `ball` and `boxes` — many of one box as
a single instanced mesh, which is how a phone draws a floor — answer
`THREE.Mesh`es; `follow`, `look`, `remove`, `clear`, `draw(dt)`. The world is
whole units with y up. `follow` eases where the camera *is* and looks
straight at the thing, so while it catches up the whole view turns: the
**camera swing**, right for a ball in a maze and wrong for somebody running,
where every sidestep swung the floor — two games turned the easing off and
did their own. `swing: false` (version 2) has the camera look the way it
will once it has arrived, from wherever it has got to, so it glides and
never turns; ⚠️ said nothing, a game keeps the swing, since Roll a ball's
look is the compatibility law's. **`picture(of, {at, size, over, top})`**
(version 2, 2026-12-22; ⚠️ never `portrait`, which is the code's word for a
visual novel's character) stands a flat picture up, always facing the camera —
a `THREE.Sprite` over a picture's path, an image or a canvas the game drew
on, `size` its height in the world, its width the picture's shape (known
only once an image has arrived; until then nothing is drawn), `at` its feet
rather than its middle, pixels kept square close up. ⚠️ `over` lifts it as
the player sees it, by where the sprite is pinned (`center`), never by a
height in the world: a sprite is full height on the screen while the world
under it is foreshortened, so a name put at head height lands across the
face — the first two games to show their players each did exactly that
before finding it. `over` stays settable on the thing, for a sign that bobs;
`top` draws it over everything, walls too; a canvas drawn on again is shown
by `it.material.map.needsUpdate = true`, three.js's own way, since an avatar
fills in as its gear's pictures arrive. With it `clear` takes sprites as
well as meshes, and `remove` takes a thing off whatever it rides on
(`base.add(it)`), not only out of the scene, and gives back the textures of
every sprite under it — version 1's did neither, and neither mattered until
there was a picture to hold. ⚠️ The drawing buffer is sized from the canvas's CSS
box (at most twice the screen's pixels, kept by a ResizeObserver) and never
the CSS, which is `Screens.fit`'s; but the buffer *is* the canvas's `width`
and `height`, which `fit` reads the game's shape from, so `fit` runs once,
before `start`, and never again. ⚠️ The renderer keeps its last frame
(`preserveDrawingBuffer`), because the preview's shot copies the biggest
canvas into a 2D one and a WebGL canvas that does not reads back black — a
helper told to look at the game would have seen nothing. No models or
shadows yet: `.glb`/`.gltf` are served and uploaded to `assets/models/`
(§4), and loading one wants three.js's GLTFLoader vendored beside it.

The **multiplayer library** (`studio/multiplayer.js`, the third extra,
2026-12-21, global `Multiplayer`) is how a game is played together over the
network, up to 16 in a **room** the studio keeps (§7). ⚠️ **It is not a
game type**: any game of any type takes it, from the Overview's *Add
multiplayer* (§6) or *Add a file*, and holding it is also what opens the
door — the games listener gives rooms only to a game with the file on disk.
A classic script, and all of it the studio's own: nothing is vendored.
`join({max, voice})` once; `lobby({min, onStart, onEnd})`, a waiting screen
the library draws itself — who is here as avatars, the link to the room,
Start for the host — which comes and goes with `state.playing`, so a round's
end is `set({playing: false})`; `players`, each `{id, name, me, host, level,
talking, state, smooth}`; `update(patch)`, a player's own state; `state` and
`set(patch)`, what the room shares; `host`, true for the first seat still
taken; `send(name, data, to?)`, `on(name, fn)` and `off(name, fn)`, things
that just happened; `drawAvatar(ctx, p, x, y, height)` and `avatar(p,
height)`, a player's gear on a canvas or as a node, the bare shape where
nothing is worn; `invite()`, `status`, `room`. Four things it does so a game
need not:

- **It sends little, and never more than a room takes.** `update` and `set`
  are called every frame and go out twenty times a second, only the keys
  that changed; `send` is held to twenty a second and says so in the console
  past it. ⚠️ A room limits a seat by bytes as well as by messages (§7) and
  *drops* what is over, and a dropped message might be state, which is
  never said twice. So the page keeps its own budget under the room's —
  24 KB a second, 96 KB at once, against 32 and 128 — and state that does
  not fit a beat **waits** for the next, merged with whatever is set
  meanwhile: late, never lost. A `send` that does not fit is dropped, out
  loud. It counts what a room holds the way the room does, and refuses
  first — whole, with a line in the console said once — a change that would
  take a player's own state past 4 KB or the room's past 64 KB, a name over
  40 letters, and any one value or `send` over 15 KB, since one message is
  16 KB at most and a bigger one *closes the socket* (§7): refused only by
  the room, the page had already changed its own copy, the two no longer
  agreed, and nothing said so. A `set` of several big keys goes out as
  several messages. ⚠️ A key has
  changed when its **JSON text** has, against the text last sent — not when
  the value differs from the one held, because `Multiplayer.state` and
  `me.state` *are* the objects held: a game that pushed onto
  `state.board` and handed it back was comparing a thing with itself, and
  the others never saw the move. What cannot travel — `NaN`, a function —
  takes the key away rather than arriving as something else.
- **It glides.** `p.smooth` is `p.state` with every number on its way from
  where it was to where it last was said to be, over the time between two
  updates, so twenty a second draws as sixty. Every number, so it is for
  where a player is drawn: an animation frame or a facing glided is a
  frame that was never set, and those are read from `p.state`.
- **One order.** A `set` shows at once in the page that made it and is sent;
  the room sends every change back to everybody, its maker included, in the
  order it took them, so two players setting one key end up agreeing. ⚠️ A
  page's own change coming back is old news if it has set that key again
  since, so a key is taken only from the last of its own sets still owed
  (`owed`): taken as it came, a room 200 ms away wound a counter back on
  every press — which two browsers on one laptop never showed, and a
  reviewer reading the code did.
- **It comes back to where it was.** A lost socket is looked for again, a
  second to ten apart, and asked for *by the room's name*, since asked for
  none it would be seated in the next open one, alone, while its own seat
  waited. What the player is is said again whole; what was `set` while out
  is kept and said once in. ⚠️ A `set` made before the room was ever found
  is **not** sent, and the room's state replaces it: a game that sets its
  score to 0 as it loads would otherwise wipe everybody's each time
  somebody joined. The console says so, once; a room's starting state
  belongs on `ready`, `if (Multiplayer.host)`. ⚠️ `ready` is said for **a
  room new to the page** — a game sets its room up on it — and to a handler
  put on after it was said, since in the preview that is before `join()`
  returns. The same room found again says instead what went by: `leave` and
  `join` for who went and came, `state` for what changed (its `by` is null:
  the room says it, no player), `host` if that did — never `ready`, or a
  round would be wiped every time a phone blinked. ⚠️ But a name outlives
  its room: after a restart, or once everybody has been gone a minute, the
  room that answers to it holds nothing. A welcome says which making of the
  room it is (`born`, §7), and one that differs is a new room: what was
  `set` while out is let go rather than said to it, the same four are said,
  and then `ready` again. Said once a page, as it first was, a host came
  back from a deploy to a lobby and pressed Start on a state with nothing
  in it. Whoever was in the room and still is stays **the same object**
  through all of it — a game keeps things on a player and holds one between
  frames. `Multiplayer.host` is false for everybody while the room is being
  looked for: what only the host does must not run on behind *Finding the
  others…*, to be said over what the player who took over has decided. A
  handler that throws is thrown again on its own, so the page still reports
  it and the rest of what arrived is still heard. A room name the studio
  would refuse — a link mangled on its way — is never asked for (an open
  room instead), since a refusal before the socket opens says nothing and
  would be looked for again for ever.

⚠️ The studio's preview is **a room of one**: `/_studio.html` owns the
game's clock and has no player in it, so there the library is alone —
`status` is `alone`, the lobby shows *You* and Start — and the same is true
of a page with no studio behind it at all, which it tells by the page
having no `#studio-saves` (the games origin puts that into every page it
serves, §7). ⚠️ Behind a studio it is never alone because a room could not
be reached: it looks again, a second to ten apart and never quite in step
with everybody else a restart dropped, and the lobby says *Finding the
others…* until it is in — a studio restarting or a phone's first try
failing is not a game for one, and a lobby with Start on it would say it
was. *Too many playing* is looked for again too, ten seconds on. Playing
with somebody is the game in its own tab, signed in. While the lobby is up
the body wears `screens-open`, as under a Screens screen, so Input's drawn
controls hide and let go rather than sit over it — put on and taken off
*before* `onStart` and `onEnd` run, so a screen the game opens there keeps
its own mark. There is one lobby: `lobby()` called again, each round say,
is the same screen with the new answers.

`lobby({extra: node})` (version 3, 2026-12-28) is where a game's own choices
stand — which map, which rules — between everybody's avatars and Start. Tag
wanted its arena and its power-ups picked there and the lobby had nowhere
for them: a screen of the game's own in front of the waiting room is a step
more for everybody, every round. The node is the game's and the very same
one goes into each card the lobby draws, so what it holds survives a
redraw; it is shown to everybody in the room, host or not, and never while
the room is still being found. ⚠️ The library decides nothing about it:
that only the host presses anything, that a choice is the room's state
(`set`) and so there for whoever joins late, and what somebody who is not
the host sees, are all the game's. Anything that is not an element is
passed by. Its shape lines say so, since a builder that does not know the
slot is there writes the screen.

**A guest** (version 4, 2026-12-31) is somebody with no account, let in by
the room's link (§7). The library does all of it and a game does nothing:
a page opened with `?invite=` and no cookie is refused `sign-in` as before,
and the lobby then says `"guest"` — a field for a name, **Play**, and
*Sign in*, which goes to the catalog with `?next=` and comes back to the
room as the account. The name is sent on the handshake (`&guest=`); the
welcome's `ticket` is kept in `sessionStorage` under the game's slug with
the key it came by, so a reload is the same guest and a different room's
link is not. To a game a guest is a player like any other, with `p.guest`
true, an id below zero and `p.avatar.colour`, which `drawAvatar` and
`avatar` fill the bare shape with; the lobby writes *guest* under the name.
`invite()` gives an account the link with the room's key and a guest the
plain one — ⚠️ so *Copy the link* is not on a guest's lobby at all. A
guest has the 🎤 where anybody has (§7; the room's to say, so with no new
library). `"ended"` is a link whose room is gone, or whose last
account left a minute ago: *That game is over. Ask for a new link.*
⚠️ Under the compatibility law this is N+1 running N: a game written
before draws a guest as it draws anybody wearing nothing, and one that
keys on a player's id being an account's finds a negative one, which Tag,
Sky Hop, Sky Bridge and the duck game do not. An older library behind a
newer studio shows a guest *Sign in on the games page* and copies the link
without its key, until `npm run sweep` raises it.

**Still here, and the host's place** (version 5, 2026-12-31; §7 has the
room's half). The library listens on the window — `keydown`, `pointerdown`,
`pointermove`, `touchstart`, `wheel`, and a look at the gamepads every two
seconds — and says `here` to the room at most every 20 s, and once on
coming in; what comes inside the twenty seconds is said when they are up,
so the room never takes a player to have stopped sooner than they did
(without it a host was offered up 109 s after their last press, in the
browser check). ⚠️ Nothing the game does counts: `update`, `set` and `send` go
on with nobody at the screen. Two things come of it, neither a game's to
write. When the room says the host is away, everybody else gets **★ Be the
host**, a button fixed at the top left over whatever is showing — the
lobby or a round, since a round whose host has gone is one nobody else can
end — and a press asks the room for the place; `"host"` is emitted when the
room says whose it is, as when a host leaves. And somebody let go after
ten minutes has `status` `"away"`, is not looked for again, and the lobby
says *You were away a while.* over **Play**, which asks for the seat again
in the room they were in. ⚠️ Under the compatibility law: a game already
handles the host changing, since it changes when one leaves; what is new is
that a page can stop being the host while it is still in the room, so
anything a game started `if (Multiplayer.host)` and never asks again goes on
in two pages — Tag, Sky Hop, Sky Bridge and the duck game ask every frame
(read, 2026-12-31; not played).

**Voice** is `join({voice: true})`: a 🎤 that is there unless the studio's
operator switched voice off (`VOICE_ICE_SERVERS`, §7, §13), a WebRTC
connection to each of at most eight who are talking, introduced through the
room under an event name of the library's own, and `p.talking` for the game
to draw. Keys that start with `_` in a player's own state are the library's
(`_voice`). ⚠️ A microphone goes only to somebody **the room says is
talking** — `_voice` in their own state, which the studio relays — and the
library itself names everybody that is true of, under the 🎤 and on the
lobby's tiles, whatever the game draws: nobody with a hand-made client
listens without being seen to. Of any two the lower id rings, an offer from
the other side is not answered, and a fresh offer replaces a call still
held from one that failed; only an offer or a ring makes a call, so a
candidate still on its way from one that was hung up makes none. One ask of
the microphone at a time, and one
answered after the player left the room is switched straight off. ⚠️ An
event under one of the library's own names — `ready`, `join`, `leave`,
`host`, `state`, anything starting `~` — is never taken from another
player. The library's logic is run against a scripted room in
`test/multiplayer-library.test.js`; ⚠️ no sound has been heard through it.

The **grid library** (`studio/grid.js`, the fourth extra, 2026-12-28, global
`Grid`) is `config/level.js` asked about: the code Tag wrote for itself,
made every game's. A classic script, all the studio's own, drawing nothing
and keeping nothing but which level is being asked about. `use(n)` picks a
level (from 0; false when there is none), `levels`, `level`, `rows` and
`cols` say where that is, `at(r, c)` is the character in a square (`""`
outside the level, a space past the end of a short row), `solid(ch)` is
what `SQUARES` says of a kind — `#` solid unless it says not, and outside
always — `open(r, c)` whether something can move in, `where(ch)` every
square of a kind, `toWorld`/`toSquare` between a square and the world (a
square one unit across, the level's middle at 0, 0; `y` is `z` on a 3D
floor), `key` one number a square, `steps(r, c)` the walk from a square to
every other, `next(steps, r, c, nearer, pick)` the square beside one to
walk to, and `keepOut(body, size)` a round body pushed out of what is solid
and stopped going in — `{x, y, vx, vy}`, or `{x, z, vx, vz}` when the body
has a `z`. It reads `LEVELS` and `SQUARES` when asked, never when loaded,
so the order of script tags is nobody's problem, and with neither on the
page it has no levels and throws nothing.

**Version 2** (2026-12-28) is what a maze has and a playground does not,
found moving Roll a ball onto it. `Grid.outside = " "` says what every
square past the edge is — one character, `""` until a game says otherwise,
which is solid: with a space the edge is a hole to roll off, where version
1 would have put a wall nobody could see round every level. And `keepOut`
takes a third argument, 0 to 1: how much of the speed a body hit a wall
with it comes back with, 0 — a stop, version 1's — when it is left out.
⚠️ `steps` and `next` still end at the edge whatever is outside, or a
chaser's walk would run off into squares that are not there. A game that
says neither has version 1's answers exactly, which is the law's whole
demand of it: Tag and Sky Bridge are raised by the sweep and notice
nothing.

**Version 3** (2026-12-28) is one call: `Grid.tagged(word)`, the levels
holding a tag, as the numbers `use` takes, in the order they are played.
`TAGS` is a third list in `config/level.js` (§6) — one list of words a
level — read when asked, like the other two; a file without it, a level
with no list of its own, and a page with no level file all answer `[]`.
Nothing else changed, so every game on version 2 is raised and notices
nothing. The shape lines now say `TAGS` is part of the file's shape, and
⚠️ to leave one the file has alone: before, they said *LEVELS and SQUARES
and nothing else*, which a builder would have read as licence to delete it.

⚠️ **It is the one library that brings an editor**: a game holding it has
the **level editor** (§6), whatever its type, because the file asked for is
under `studio/` — a person's to add, never a helper's. It is added from
*Add levels* on the Overview or from *Add a file*, and it comes with a seed
(`public/templates/level.js` → `config/level.js`, never over one the game
has): one walled room whose `SQUARES` names a wall, the floor and a start,
which is what makes the file the game's own to say (§6, *lent*). A template
that names it has the editor from birth, and brings its own
`config/level.js`, which the seed never overwrites: **Roll a ball** is the
first (2026-12-28) — its `js/roll.js` counts no rows of its own, asks
`Grid` what is in a square and where a kind is, and is kept out of walls by
`keepOut` with the game's own `BOUNCE`. ⚠️ A Roll a ball made before that
keeps the grid code it was born with, and so does the template's robot,
which has its own idea of a safe square. Its shape lines
tell the builder the file's shape, since no type's paragraph does for a
game on a blank page — and that in a file naming none of the six, those six
are the studio's and are never named. ⚠️ Its calls are the compatibility
law's from version 1: Tag holds all of them. Sky Bridge holds the library
for the editor and reads the file with code of its own.
`test/grid-library.test.js` runs it in a vm the way a page loads it, and
`test/rollball-template.test.js` plays the template on it — a fast ball
never through a wall, off the edge, back off a wall with `BOUNCE` of its
speed. Tag was played on it in Chromium, alone against robots and, for the
length of one start, with a second browser; a Roll a ball made from the
moved template was rolled there too.

Two rules make it a library rather than a folder, both load-bearing:

- ⚠️ **A helper may read it and may not write it.** `isLibraryPath` in
  `paths.js` is the security boundary; `write_file`, `patch_file` and
  `delete_file` refuse with an actionable reason. Writable, a helper would
  fork a shared engine into one game with the drift invisible. A person may
  still write it — that's how it's installed.
- **It is named to an agent, never sent.** `listTree` flags library files;
  the ambient block lists them under `STUDIO LIBRARY` with a total size
  instead of contents (§8), sparing the budget the game's own code competes
  for. `read_file` still reaches it; pinning is disabled for the same reason.
- **It documents itself with an API note.** The comment block at the top of
  `studio/<name>.js` is reproduced in the preamble for each library the
  manifest holds, read from the game's own copy so the note matches the
  held version, and capped so it stays a note. A library adds no
  orchestrator edit; a game holding none gets no note.
- **A note closes its surface**, naming what the library deliberately lacks
  — no init, no unlock, no registry — so an absence reads as a closed
  question rather than uncertainty worth re-checking against the source.

`config/controls.js` is **not** part of the library: the game's own
bindings, seeded once from `public/templates/` and never replaced, since
they're buttons somebody chose. `seeds` in the index marks that distinction.

#### Picking the control scheme

Which `config/controls.js` a game is seeded with is chosen with its template,
like its type — Game Design's **How do you play it?** card for a game no
template makes, Make it writing the seed (§6; `scheme` on
`POST /api/projects/:slug/design`, and no longer on creation) — but the two stay unalike after that: a type is a column (`projects.type`), so no
`write_file` can change which editors somebody sees; a scheme has to be a
file, since `input.js` reads `SCHEME` at runtime, which is also why it alone
stays changeable afterwards.

`public/templates/index.json` is the registry — one entry per scheme, the
dialog's words and its seed file — doubling as the validation list the way
`game-templates/index.json` does for templates. Three things it settles:

- **A request names a key, never a path.** Make it
  (`POST /api/projects/:slug/design`) checks
  `scheme` against the registry before touching disk; a name shaped like a
  path is a 400, ⚠️ never a read of another file.
- **A family is an interface grouping, not a word in the file.** An entry
  naming a family — **Arcade** — is offered in the family's words and starts
  as its first manner (`stick-buttons`), narrowed afterwards in the panel.
  `SCHEME` itself is always one concrete shape, since "explicit is checkable"
  is the whole reason the declaration exists rather than being inferred from
  the bindings.
- **The default is the null controller**, which draws nothing. The
  registry's `default` and the input library's own `seeds[].from` must name
  the same file — `test/schemes.test.js` holds them together, the only two
  places that could disagree.

**A declared scheme owns the screen**, unless it is `none`: the body gets
`touch-action: none` and no text selection, and since input 7 Safari's
`gesturestart` and any two-finger `touchmove` are refused too. iOS zooms on a
pinch whatever the viewport and `touch-action` say, and on a kid's iPad the
zoomed game could not be pinched back out mid-run (2026-09-29). ⚠️ Not yet
felt on a real iPad. `none` and a file with no `SCHEME` keep the browser's
zoom, so a story or a quiz can still be enlarged to be read.

**A game that names no controller is lent one** (input 8, 2026-10-02). Three
games had keys and thumbs and no `pad:` at all, so a controller did nothing
in them. When no `pad:` binding appears anywhere in a game's bindings, the
arrow verbs get the d-pad and the left stick, every other verb a face button
in the order the file lists them — A, B, X, Y — the first two the right and
left triggers as well, and `start` gets Start and A; a verb in `HIDDEN` gets
nothing. ⚠️ Lent, never written: the file stays as it is, and one `pad:`
binding anywhere means the game has said how it is held, so nothing is lent
at all. `Input.bindings()` hands back what is actually played, and screens
16 reads its how-to-play line through it when the game holds input 8, so
the hint names what the controller really does. No game's own code reads a
controller (searched before it went in), so a lent button cannot be read
twice.

A template may fix its own scheme, and all three that ship do: the quiz and
the visual novel say `none`, since buttons are pressed rather than steered,
and the arcade template says `buttons`. So the dialog drops the question
rather than offering one it would overrule, and **only a blank page is asked
how it is played** — which is the right place for the question, since a blank
page is the only one whose shape nobody has decided yet. An explicit scheme
still wins over a template's.

⚠️ The word **Arcade** is on two things and means the same thing on both: the
control-scheme family, and the template that fixes one of its manners. They
never both need answering — picking the template takes the scheme question
away — and the template is listed as *An arcade game*, in the same voice as
*A quiz*, so the two strings differ where they do appear together. `scaffoldLibraries` takes the override as a
destination-to-source map, so `npm run sweep` never learns about schemes at
all — it can't replace a seed that already exists, the same rule.
