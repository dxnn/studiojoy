## 17. The client

One page, no framework, no build step. `render()` builds the whole tree from
`S` and replaces it. Everything below follows from that one sentence, and
every rule here was found by breaking it.

⚠️ **The shell starts the studio; `main.js` does not start itself.**
`public/index.html` imports `start` and calls it. Importing the module used
to fire it — ask the server who you are, open the stream — so `npm test`
could not load any file that renders, and the *three conventions* could only
ever be checked by eye in a browser. They are tests now
(`test/conventions.test.js`) over a hand-rolled DOM stand-in
(`test/dom-stand-in.js`, under 300 lines with its comments): what lights up is what can be
clicked, nothing is greyed where a row would have to explain why, one thing
open at a time in the row it belongs to, and gold only on a number. Three of
them every surface keeps, and `conventionBreaks` reads them off
`public/css/` rather than a list by hand: a node a `:hover` rule lights up
is pressable, every `.scroll` has a `data-scroll` name, and whatever a
`var(--num)` rule colours reads as a number. `press` hands back what an
onclick returned, so an opener is asked for its promise. Controls, Pics,
Hear, Achievements, Scores, Versions, the story editor, the tabs, Edit's
cards, the sidebar, every place and the search are held to them
(`test/pics.test.js` for Pics), and
the first run found Controls' shape rows lighting up in a game nobody could
change. The @ menu is checked the same way
(`test/at-menu.test.js`) — through the composer's own keydown handler rather
than its own function, or the two would pass having never been wired
together. ⚠️ Each
one was held to the only standard a convention test has — the bug put back,
the test watched failing, the bug taken out again — because a convention
test that cannot fail is decoration. ⚠️ Zero dependencies still holds: a
hundred lines against jsdom, which is a browser. What genuinely needs one —
layout, computed colour, a real pointer — stays a Playwright check by hand,
and that list is now short. `install()` runs before the import, because the
client still reads `document` on the way in.

### What a render destroys

A render throws away every node, so anything the browser was keeping on one
is gone unless it is snapshotted and put back.

- **The caret and the text of whatever is being typed in.** `focusSnapshot`
  holds the composer and any control with an id, found again by it; the
  search's box loses its second character without that, because
  every keystroke re-renders the pane it is in. ⚠️ So a field that must
  survive a background render carries an id — and a write to *anybody's* game
  is one, so in a busy studio that is every few seconds. The config form's
  are `cfg.` and the value's path (`cfg.TRACKS.1.width`), and it writes each
  keystroke into the open file rather than waiting for `change`, or the
  rebuilt field comes back with what the file said before the typing; the
  quiz's and the achievements' fields do the same. ⚠️ A field that turns what
  is typed into something else — a controls name's spaces into dashes, an
  adventure's thing into a key, a story's scene or mood name — still writes
  on `change`, since doing it mid-word takes the space before the next word
  arrives. ⚠️ But Chrome fires a field's `change` and then its `blur` when a
  render takes it away, synchronously and while it is still in the page
  (measured 2026-10-02), so such a field commits whatever half a word it
  holds at that moment, and an emptied one comes back as its stand-in: a
  new mood read "mood" again when its own autosave landed. So every one of
  them — the story's scene and mood names, the adventure's scene, thing and
  switch names, a drawn button's name in Controls — goes through
  `typedField` (`public/typed.js`): what is typed waits there, shown again by
  the rebuilt field while it stands for the same value in the same game, and
  `change` and `blur` are looked at only once the render is over, ignored
  when a field with the same id came straight back under the fingers. A
  rebuilt field sends no `change` when it is left, so leaving commits too.
  `test/typed.test.js` holds it. And nothing is taken from a field's words as they are
  typed — an achievement's id comes from its name on Save — because leaving
  a field is no sign it is finished.
  The dialog's fields need none of this: the dialog is one node, re-appended.
- **Every scroller's position.** A `.scroll` container needs a `data-scroll`
  name or it jumps to the top on the next render.
- **An open colour picker.** It is the browser's own, over the page, and it
  closes when its `<input type="color">` leaves the document. On an iPad that
  was a second into dragging a slider, since every pick rendered (2026-10-05).
  So while a colour box has the focus, `render()` notes that it is owed and
  does one thing more: it puts the *look* on the shell that is already there
  (`showLook`), since a colour box is what picks one and a page that stays as
  it was reads as a button that did nothing. The hold ends on a press
  anywhere else, or when the focus really leaves the box. The second pays the
  owed render at once; the first pays it when the press is let go — a press
  may be the start of a stroke, and a render then would take the canvas from
  under it. ⚠️ Until 2026-12-22 a press was trusted to render for itself, and
  one on nothing at all never did. ⚠️ And since the boxes on screen may be
  older than the last colour picked, nothing they save may be read from when
  they were drawn: `lookFields` asks for the look as it is (`now()`), because
  a second colour saved over the old one took the first away. A window losing
  the focus leaves the box the active element, and the
  hold stands. ⚠️ So `focusSnapshot` never puts the focus back on a colour box.
  Focus from code opens no picker on an iPad, left the box focused so the
  next tap opened nothing, and would start the hold again. Every colour box
  is covered — the pixel editor's, the config form's, the level editor's — by
  its type, with no id or class needed. Driven in Chromium; no iPad has felt
  it yet.
- **A slider being dragged** (`<input type="range">`, since 2026-11-30): a
  render takes it from under the pointer and the drag stops dead. The same
  hold, from the press on it to the release (or a cancel), and the owed
  render runs just after the release — as it does after any release, a
  slider's or not. Covered by its type, like a colour box.
  Never driven in a browser yet.
- **The open dialog**, which is built once and re-appended as the same node,
  never rebuilt mid-decision — a background render used to wipe what was
  being typed into it. ⚠️ Re-appending is still a leave and a return, and
  leaving the document empties a scroller, so the dialog's box is a named one
  (`dialog`) and so is the shelf grid inside it (`shelf`): a banner leaving
  six seconds after it arrived used to send Modify image back to its top
  while its bottom was being set. The focus restore that follows uses
  `preventScroll`, since `focus()` otherwise scrolls the control into view —
  centred, in Chrome — after the snapshot has already put the scroller back.
  **Escape puts it away** (2026-12-29), by the one way every dialog already
  goes — the window's handler presses what is behind it (`wrap`,
  `dialogs.js`), so a dialog that guards its own closing guards Escape too.
  A `···` menu in front of it goes first, and a key pressed mid-composition
  (`isComposing`) is the keyboard's, not the dialog's.
- **The @ menu over the composer**, for the same reason the composer itself
  survives a render: it is one node on the body, painted in place and never
  through `render()`. Rendering it would rebuild the whole thread on every
  keystroke of a name — and the composer is the one box in the studio that is
  typed into while helpers are writing into the pane behind it. ⚠️ Its keys
  are read *before* the composer's own handler, or Enter sends half a
  sentence instead of picking the name. `chats.js`.
- **The preview iframe** — which is why it is no longer in the tree. ⚠️ An
  `<iframe>` reloads the moment it leaves the document, so while it lived in
  the tree every render restarted the game: a banner arriving and leaving six
  seconds later, a line typed in the story editor, a file opened. The one
  frame is appended to the body once and never moved; Play holds a
  placeholder of its size, and `placePreview` lays the fixed frame over the
  placeholder's rectangle after every render, on resize and on any scroll —
  hidden while the placeholder is hidden or gone, which is every mode but
  Play. ⚠️ And cut to the scroller of Play's game side with a `clip-path`,
  which clips the pointer as well: Play scrolled to reach the tweaks, and a
  fixed frame following its placeholder up slid over the pills and the bar
  and took their clicks. The tweaks scroll on their own now (§6), but the
  game's side still scrolls under a long list of problems. ⚠️ Hidden, not unloaded: the game stays loaded and paused off Play
  (§6), so the builder's shot is still there to take; `settlePreview` loads
  the open game's wrapper whatever the mode, and `about:blank` only when no
  game is open. The problems panel and the moments panel are still painted in
  place, never through `render()`: the game does restart on every commit, and
  a report that rendered would render a report. ⚠️

Streamed text is painted at most once per animation frame (`paintSoon`),
never per delta: repainting the box and forcing a reflow ~90 times a second
grows with the trace and froze the page right at the thinking cap. The trace
panel sticks to the newest thought unless the reader has scrolled up, and the
elapsed line (`thinking, 2m 14s`) counts off the deltas themselves, not a
timer. Checked at 87,000 characters of trace. A file being written moves the
same line by its arrival (`agent.tool` with `bytes`, §9) and the sizing call
names itself on it: every movement there is something that arrived.

### A render that asks for a render

⚠️ **Nothing a render builds may ask for a render unless something changed.**
A render builds every node again, so whatever a node does when it is ready —
a picture loading, a size measured — happens again after every render, and
if that asks for a render the studio goes round for good. The adventure's
stage did: its picture's `load` rendered "for a size just learned" whether or
not the size was news, and every render built the picture again. Measured at
1,100 renders a second in Chromium (2026-12-27), with any adventure whose
scene has a picture open on Scenes and nothing unsaved. Each one takes the
node from under the pointer, so a press never ends on the node it began on
and no `click` fires: every button in the studio was dead, the sidebar's
too. The stage now renders only for a size that differs from the one it
knew.

And since a rule gets broken, `render()` holds what runs away, whoever asked:
past 30 renders in one second with no release or key among them the rest are
owed, the way a colour box's are, and paid one at a time — after 1 s, then
2, 4 and 8 — until a wait goes by with nothing owed. Never under a press
younger than 2 s, so the node a press began on is there when it is let go;
the limit is for a press let go over the preview, which this page never
hears end. A release or a key ends the hold at once and pays what is owed,
so what somebody does shows as they do it; a loop still going is held again
30 renders later. The console is told once a hold, with the stack of who
asked. Opening a game costs 2 renders in its first second, so 30 is far from
anything ordinary, and a false alarm costs one second's delay on a
background change. `test/render-hold.test.js` holds both halves, each
watched failing with its bug put back. Driven in Chromium with a real
pointer: a loop made on purpose ran 32 renders in 3.5 s, and a 90 ms press on
a pill during it landed. The adventure it was built for opens and takes
presses on desktop Safari and an iPad since (the operator, 2026-12-27); ⚠️
the hold itself has only ever been made to fire in Chromium — and it is a
net, not a cure: a loop it catches still wants finding.

### The URL is the view

`?mode=`, `?file=`, `?version=`, `?chat=` and `?scene=` carry what you are
looking at, so a link sends it and a reload comes back to it. Written
by `render()`, read by the same code on load and on Back. The server never
looks at the query.

Every view is its own entry, so Back closes a file; inside one game it does
that without refetching the project. Three modes:

| mode | when |
|---|---|
| push | the default: a view the reader navigated to |
| replace | following an address that already exists, and background events — a helper's commit landing is not somewhere anybody went |
| hold | a decision in progress, and multi-step navigation |

⚠️ **The mode is held only for the duration of an `await`, so every render a
followed URL causes has to happen inside that await.** A render that lands
afterwards writes the wrong address as a new entry. Concretely: an `onclick`
that opens something must return its promise all the way up — `closeOpenFile`
firing `openFile` without returning it is what made Back toggle between the
last two files instead of walking back through them, and `pickTab` returns
its promise to the `onclick` for the same reason.

⚠️ The same rule the other way round: **anything that reaches a view in more
than one step wraps them in `urlAs('hold', …)`**, or each step leaves an entry
behind. Three places do it — `All files changed (n)`, a place opened from
inside a game (`openPlace`), and a
file chip under a reply — and each ends with `loadDiff(sha, {goTo: true})` so
the row it opened is the row you are looking at.

The address is also held while a dialog is open: that is what stops a Back
out of unsaved work from overwriting the entry it was going to. ⚠️ And it is
never written while signed out, or a deep link would be gone by the time the
sign-in form was answered.

Remembering a chat needs both halves. `openProject` resolves it — `view.chat`,
else `prefs('chat-<slug>')`, else the project's front door — and then **names
it to `applyView`**, which reads a missing chat as "the one the project opens
on". Without that the game appeared in the conversation you left it in and
switched itself to `Humans only` a beat later. Back and Forward still reset,
because there a missing `?chat=` is the address talking. `openProject`'s own
`applyView` passes `scene: undefined` rather than null, so a sidebar click
leaves parked story edits where the reader was while a followed address
resets to the first scene.

⚠️ Leaving a project for a page that is not a place — the wardrobe, the
tree, somebody's page — is `openProject(null, { paint: false })`, and the
page then renders itself at once, empty. With nothing open the centre is a
place's cards, and painting them for the moment before the page was a flash
of the Games page on every press of your own face (`test/arrive.test.js`
watches every render on the way).

⚠️ And `openProject` asks for the next project **before** it puts anything
of the open one away. It emptied the editors and moved the mode first, so a
dead link or a dropped connection left the game on screen with `S.slug`
its own and `S.story` null — Write read *Reading the story…* until the
game was opened again. A refusal now says why and leaves everything as it
was (the same test file).

⚠️ **The tab you are on, pressed again, goes back to how it opens**, and so
does a page asked for while it is up: no page inside the tab, no room (the
cards), no open file, no gallery thing, no diff, no verb, the first scene,
no point or body picked (`homeMode`, `main.js`; an editor's `home` hook,
else its `applyView(null)`). Questions and Controls are a file each, so
there the file stays. A new mode, or a new kind of thing to choose in one,
is cleared there too, or the tab stops being the way home.

⚠️ **A file belongs to its mode.** Leaving the mode by a tab, by a
notification into a chat, or by Back closes it — through the question the ✕
asks, so unsaved text is never lost; Back cannot stop to ask one, and leaves
unsaved text waiting behind instead. Left open behind the chat, a file was
re-read on every change to it, and a failed re-read said so from under a
conversation that had nothing to do with it (reported 2026-10-29).

### Overlapping work

⚠️ Opening a file is several awaits long — bytes, then for a picture a decode
and the palette, for a sound a second read — so clicks overlap. `openFile`
takes a token and every step after an await drops its result if a newer open
has started; `startDrawing` and `startSound` belong to the open that called
them. Without that, two clicks in the list left whichever request finished
last on screen, which is how one picture ended up under another one's name.

⚠️ **A save hears its own write.** A save's own `files.changed` lands around
the moment its PUT is answered — measured 8 ms after the headers, while the
editor was still reading the body and so still held the work as unsaved — and
was taken for somebody else's: "changed while you were working on it" after
every stroke of the pixel editor, seen 2026-10-02. Every save of the open file
goes through `putOpenFile` (`files.js`), which holds the path in `saving`
until the body is read, so the caller sets `savedAt` with no event able to
land between; the handler takes a write as its own while the path is there or
for five seconds after `savedAt`, and neither warns nor re-reads. Somebody
else's write in that window is still caught, because every save carries
If-Match and the next one is refused.

### Transport

⚠️ Nothing calls `fetch` directly. `send()` does, and answers with status 0
instead of throwing when there is no connection, so every `if (!res.ok)`
already written covers a dead network. A proxy's 502, 503 or 504 page counts
as no connection too — the studio's own refusals are JSON — and every failure
is worded by `problem(res, 'Could not …')`: the studio's own words when it
answered, else "Check your network connection or try again soon (could not
…)" when it could not be reached. `S.connected = false` paints a pill at the
top of the window until the **stream** reopens — the SSE is the only thing
holding a connection open, so it is what says whether there is one.
⚠️ Three rules keep the pill true (2026-12-29: it came up on every open and
every send for somebody plainly connected, cause never reproduced). Down is
said only once it has **lasted** `DOWN_MS`, 5 s (`setConnected`): a stream
drops and is back inside a browser's retry every time a phone brings the
studio to the front. A request that never arrived does not say down by
itself — it **asks** the stream afresh (`doubtStream`, at most once in 10 s),
which is back at once if the studio is there and an error, then the pill, if
it is not. And a stream the browser has **given up** on — one answered by a
proxy's own page, which is every deploy — is asked for again after 3 s, and
at once when the tab comes back on screen or the network returns; *Trying
again…* used to be on screen with nothing trying. A banner would have timed
out and left
somebody typing into a studio that could not hear them. Without it a dropped
connection looked like a picture pane blank with nothing said, a click that
did nothing, and a message wiped out of the composer.

The composer is emptied on send, but the words never rest on that alone: a
message paints into the pane the moment it is sent, pending, from
`S.pending` (`stream.js`'s `pendingMapFor`, the same per-chat-buffer shape as
a streaming reply's `liveMapFor`) — not waiting on the **stream** to echo it
back, which is what used to lose a message on a bad connection: the POST
could land and be broadcast while the SSE was mid-reconnect and missed it,
and nothing but a reload would show it again. `applyMessage` (`stream.js`)
now runs the moment the POST answers, from its own response, and a second
time — a no-op, guarded by id — if the SSE echo still arrives. A send that
truly fails is never removed either: the pending bubble turns to a marked
"could not send", pressed to try again in place. Nothing else in the studio
holds something git cannot recover.

### Panes

- **One pane, and on a phone the tabs along its foot.** The shell is the
  sidebar and the centre (since 2026-10-05, when the rail became Play — §6,
  the shell). At 860px and under the two take turns (`S.narrowPane`, `games`
  or `chat`), and ⚠️ the centre is what shows: with no game open it is a
  place's page (it was the sidebar until 2026-12-28, when an empty centre
  had nothing to say), and the sidebar is behind ☰ at the head of every bar
  (`menuButton`), with a ✕ of its own. (On a wide screen the same ☰ is
  there only while the sidebar has been put away by its «, `S.sidebar`,
  and brings it back.) A game's bar is one row — ☰, the
  name, which is what gives way, and the search as its icon — and its tabs
  are the same row of buttons the wide screen has, put at the foot of the
  pane by `order` (`narrow.css`): a tile over a word, the one you are in
  lit along its top. There is no phone header and no view changer any more
  (2026-10-05 to 2026-12-28: ‹ mode › under the bar). The search is a sheet
  the size of the screen. ⚠️ Nothing jumps to another pane: a pick's fields
  open in place, under the row or cards they belong to, and *Try* opens
  Test. ⚠️ No mode is taller than its pane: Write's guide, stage and steps
  were, and its bar hung off the foot of the screen, so on a phone that
  column is one scroller (`story-main`, named) with the bar held at its
  foot. `test/tabs.test.js` holds what each control says;
  `test/ui/narrow.ui.js` holds the geometry.
- `MEDIA_KINDS` in `public/files-tab.js` is the one list to extend when the
  studio should show a new kind of file.
- A picture opens on **one** click under Pics as it always did under Code, so
  `S.pick` is a *person* and nothing else, open under the cards; an open
  picture is `S.open` (§6).
- The preview reloads itself: every `files.changed` bumps `previewNonce`, which
  is in the iframe's `src`, so a helper's write, a save or an upload all
  restart the game — on the write, not on the commit, which for a save comes
  later (§5). There is no Reload button. Nothing else restarts it: the `src`
  is set only when that address changes (`showPreview`), and the frame never
  leaves the document (above). `version.new` is the other half — a commit
  landed — and it refreshes Versions and the open file's count, never the
  frame.
- The preview's **shape** (§6) is `placePreview`'s arithmetic rather than a
  CSS `aspect-ratio`: the placeholder's height and the frame's width are both
  written from the shape, Play's width and its height less `FOOT_ROOM` for
  the controls under the game, and the width goes on the wrap as `--frame-w`
  so the foot matches the frame.
  ⚠️ Both writes are guarded against writing the value they already hold —
  this runs on every scroll event in the window, and a style write before a
  rectangle read is a forced reflow each time.
- ⚠️ What a project wears (§6, *Dressing*) is held as object URLs in
  `S.worn`, replaced when the stream says a picture changed, never as a `src`
  pointed at the route — it sends `no-store`, and a background rebuilt by
  every render would refetch on every keystroke. `dressing` on the project
  list keeps the sidebar from probing every project for a picture it does
  not have. Ask `worn(slug, slot)`; nothing else reads the cache.
- ⚠️ `spotOf` answers null for a canvas of no size: the arithmetic gives NaN,
  and `drawLine` walks towards NaN forever — a frozen page rather than a
  missed stroke. See §6 for the three css rules that keep the canvas open.
- ⚠️ The syntax overlay is a `<pre>` behind a transparent-ink textarea, so a
  token style may change `color` only: a bold or italic glyph is a different
  width and the overlay shears off the text. It is also the one thing measured
  against a field, so it carries the touchscreen size below.
- ⚠️ **No field's text is under 16px on a touchscreen.** iOS Safari zooms the
  page in when it focuses one that is, and leaves it zoomed until somebody
  pinches back out — the studio's fields were 12 to 15px, so tapping the
  composer left the studio ~7% wider than the phone, on every message. One
  rule in `base.css` under `@media (pointer: coarse)`, `!important` because it
  has to beat every surface's own type scale including one written later, and
  the code editor's `<pre>` twin follows it in `code-editor.css` or the
  colours shear. Not `maximum-scale=1` in the viewport meta, which stops the
  same zoom by taking pinch zoom away from Android: the page stays zoomable on
  purpose. `test/ui/touch-fields.ui.js` holds it — the sign-in form, a game,
  and the editor and its twin — and asserts the coarse pointer before reading
  anything, because a check for a rule behind a media query that runs without
  the query passes while testing nothing.
- ⚠️ **A box with no words in it declares a `display`.** `width` and `height`
  do not apply to a non-replaced *inline* box, so a sized-and-coloured empty
  `<span>` is 0px wide and paints nothing — no background will save it. It
  works by accident inside a flex parent, which blockifies it: the unread dot
  showed in the sidebar (`.srow` is flex) and was invisible on a chat pill
  (a plain `<button>`) for three days in production. `.unread` says
  `display: inline-block` and `test/style.test.js` holds it there. The failure
  looks like nothing rather than like a mistake, which is the same reason the
  undefined-`var()` check exists.
- ⚠️ In the story editor a button's click bubbles to the row it was in *after*
  the button has already moved the line and rendered, so a row ignores button
  clicks; fields still select the row in place, because a render would close
  the select as it opened. A reload keeping the story on screen until the new
  file lands is the same discipline as above — §6 has the story editor's own
  case.
