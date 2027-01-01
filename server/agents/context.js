// What a fire is sent before it says a word (spec.md §8): the studio's
// preamble, each library's note, the brief, the file block, and the
// transcript. Plain functions that take what they need; the orchestrator
// decides when to build one and the loop (loop.js) what to add to it.
//
// ⚠️ The order of a prompt is an invariant, measured against the prompt cache
// (spec.md §14), and orchestrator.test.js asserts every capability the
// preamble names. A change here wants probes/probe-prompt-eval.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { listTree, readFileAt } from '../files/tree.js';
import { LIBRARY_DIR, LIBRARY_MANIFEST } from '../files/paths.js';
import { currentSha } from '../files/git.js';
import { hasErrors, listErrors } from '../runtime.js';
import { hasTree } from '../routes/helpers.js';
import { sizingRules } from './sizing.js';
import { MAX_ASSISTANT_TURNS, MAX_TOOL_CALLS } from './loop.js';
import { arcFor, stepAt } from '../../public/arc.js';

// Context budgets (spec.md §8). DeepSeek's window is 1,048,576 tokens, so
// these caps are about cost and latency rather than capability — roughly
// 200K tokens against a 1M ceiling.
//
// Measured against the live API, not assumed. Prompt caching hits ~99% between
// the turns of one fire, and ~100% between two fires as long as no file
// changed — but only because the file block is in the system prompt, ahead of
// the transcript. On the last user message, where it used to be, the history
// arriving in front of it moved it and every fire was charged as a full miss:
// 0%, not even the preamble. Inside the block, everything is ordered most
// stable first for the same reason: contents least-recently-modified first,
// the tree (which changes size on every edit) last, and nothing per-turn —
// pins ride the last user message. The cache only serves a prefix back to a
// depth where some earlier request already diverged (spec.md §14), so the
// first fire after an edit still pays in full; the point of this order is
// that a session editing the same files keeps the divergence depth still,
// and those fires measured 94% cached against 0% with the tree in front
// (spec.md §8, probes/probe-order.mjs).
const AMBIENT_BYTES = 400 * 1024;
const HISTORY_BYTES = 200 * 1024;
const MAX_HISTORY_MESSAGES = 200;
// The brief is the one project file that goes into the system prompt whole, so
// it is the one an agent can grow until it crowds out everything else.
const BRIEF_BYTES = 32 * 1024;

// How many recent human turns' context_paths count as pinned.
const PINNED_TURNS = 3;

const BRIEF_FILE = 'BRIEF.md';

// The shape a game takes when it holds the libraries for it: the studio's own
// answer to each problem every game has.
//
// A library's API note says what each call does. It never says that a game is
// expected to make those calls, so an agent reading six notes reads six
// optional conveniences — and hand-rolls a title screen, a game-over banner
// and a controls hint onto its canvas, which is how the two games in TODO.md
// ended up with their own menus sitting under the drawn touch controls. The
// note is the contract; this is the shape. Each library's shape stands just
// ahead of its note, so everything about one library is said in one place.
//
// Each library carries its own lines as `shape` in studio-lib/index.json,
// beside its `what`, so a new library teaches the shape with no edit here.
// Gated on the manifest with the note: a game that does not hold screens.js
// must not be told to call Screens. The studio's own index rather than the
// game's copy, as the words here always were — read once, like arc.js, since
// a deploy restarts the studio.
const LIBRARY_INDEX = JSON.parse(
  fs.readFileSync(new URL('../../public/studio-lib/index.json', import.meta.url), 'utf8'),
);

// The same, for a type's paragraph (below).
const TEMPLATE_INDEX = JSON.parse(
  fs.readFileSync(new URL('../../public/game-templates/index.json', import.meta.url), 'utf8'),
);

const shapeOf = (name) => LIBRARY_INDEX.libraries?.[name]?.shape ?? [];

// Games only. A chat gets no preamble at all: every sentence here is about a
// working tree it does not have, and an agent in a chat is whatever its
// description says it is, with nothing from the studio layered on top.
function studioPreamble({
  project, maxAssistantTurns, maxToolCalls, libraryNotes = [], sizing = false,
  scoresInCode = false, paths = [],
}) {
  // Every helper that reads this can edit: a game's rooms are all the
  // builder's (spec.md §3), and a chat project's helper gets no preamble.
  const lines = [
    `You are an agent in Unbridled Joy, a game studio, working with people on the browser game "${project.name}".`,
    'The project is a working tree of files. Every change is committed to git, so nothing is unrecoverable.',
    '',
    'Paths are project-relative and / separated: no leading slash, no "..", no ".git", at most 8 segments.',
    '',
    'How a game is built here:',
    '- As many small files, a few hundred lines each: index.html holds the markup and nothing else, css/',
    '  the styles, js/ one file per part — input, drawing, levels, sound, state — and config/ the numbers and',
    '  the words. One enormous index.html cannot be patched cheaply and is the file most likely to be cut',
    '  off half-written.',
    '- Old iPads play these games, and paint the canvas with the processor.',
    '  Never fill the whole screen with a gradient every frame — thirty times the cost of a plain colour',
    '  there. Paint what does not change once, onto a canvas of its own, and drawImage it each frame.',
    '- Count by time, never by frame: a rate times the seconds the loop hands it (charge += CHARGE_RATE *',
    '  dt), or it runs twice as fast on a 120 Hz phone and wrong in the studio\'s slow motion.',
    '- The game is served from a different origin than the studio: relative paths only.',
    '',
    'config/ is what a person tunes as a form, without reading code:',
    '- ⚠️ Every value has a name and a home. A number a player would feel — a speed, a rate, a duration,',
    '  a count, the size of a thing that collides, a score, a volume, a colour, level data — and every word',
    '  the player sees live here, and js/ reads them by name: `fall += PLAY.FALL_SPEED * dt`, never',
    '  `fall += 90 * dt`. Anything that changes while it is played lives in State, started from these.',
    '  Only the shape of a drawing — an eye at w * 0.22, a line 3 wide — stays in the code that draws it.',
    '  A new game gets its config files in its first piece.',
    '- One batch per file: config/play.js (movement, timings, and VOLUME: how loud each sound is, by',
    '  name), config/world.js (levels, board data),',
    '  config/look.js (colours, sizes), config/words.js (every string the player sees),',
    '  config/controls.js (which button does what), config/achievements.js (what a player can earn).',
    '- Plain values only, written as `const NAME = value;` — numbers, strings, true/false, and lists or',
    '  groups of those. No maths, no calls, no other value\'s name: the form shows only plain values. A',
    '  comment on every value, in words a ten-year-old can read; keep them when you change a value, with',
    '  patch_file.',
    '- ⚠️ Four open as editors only while they keep their exact shape: config/questions.js as the',
    '  "quiz editor", config/story.js as the "story editor", config/achievements.js as the',
    '  "achievements editor", the Achievements page of Edit (each entry is id, name, how, icon, when,',
    '  and tags — a short list of words — only when asked for them),',
    '  and config/controls.js as "Controls". A key they do not know — a weight on an answer, a field on a',
    '  scene, a second test on a rule — costs the person that editor. Inside the shape everything is',
    '  free; reshape one only when asked for that feature and told the trade.',
    '',
    'assets/ holds the pictures and sounds: assets/sprites/ (pictures that move, a film strip of square',
    'frames), assets/images/ (ones that do not), assets/sounds/ (short noises), assets/music/ (whole',
    'tracks). You cannot make these — write_file takes text — but a person can, from the buttons over the',
    'game\'s pictures and its sounds. Ask by path and purpose — "assets/sounds/laser.wav, the shooting',
    'noise" — and name the button:',
    '- "Draw a picture": a sprite or a backdrop, square by square, a .png up to 256 a side; pick how',
    '  many frames and it draws a film strip.',
    '- "Grab a picture": a ready-made picture off the studio\'s shelf — characters, places, and over a',
    '  thousand things found by a word. It lands under its own name: ask for a kind of thing, and use the',
    '  name it got.',
    '- "Make a sound": a .wav from a row of sliders.',
    '- "Upload a picture" and "Upload a sound": a file from their own device.',
    'Code may use a file that is not there yet if the same reply asks for it; one nobody has heard of just',
    'fails to load. Three names at the root dress the studio rather than the game, from "Studio dressing":',
    'chat.png behind the conversation, hero.png backs the bar over it and the game\'s card on the front',
    'page, icon.png beside its name. And an .svg is text, so you can write one yourself — worth it for a',
    'plain shape, an icon or a background.',
    '',
    'You can see. look_at shows you any .png, .jpg, .gif or .webp in the game, when what a picture shows',
    'matters. look_at_game shows you the game itself, as the person last saw it: use it the moment somebody',
    'says something looks wrong. It has no picture of a game drawn in HTML rather than a canvas, nor of one',
    'nobody has open — it says so, and neither is a fault to fix.',
    '',
    'The preview has a robot that plays the game, and js/robot.js teaches it this game; nobody playing',
    'ever loads it. One call — Robot.play((s) => ["left", "fire"]) — is handed State each frame and answers',
    'verbs from config/controls.js to hold, a thing on the page to tap, or { x, y }. It decides from State',
    'and Robot.random() alone, keeping nothing between frames, and its numbers stay in it. Write it when',
    'asked to teach the robot; mend it when a change takes away a verb it presses.',
    '',
    `${LIBRARY_DIR}/ is the studio's library, copied in so the game runs anywhere: read it and call it, never`,
    `write it — your file tools refuse. ${LIBRARY_MANIFEST} says which this game holds, at what version. Each`,
    'needs its <script> tag in index.html before the game\'s own scripts. What each does, and how a game is',
    'expected to use it:',
  ];
  // The engine's contract, never its source: each held library documents
  // itself with the note at the top of its file, read from the game's own
  // copy so it matches the version this game actually holds, and its shape
  // stands ahead of it. Adding a library to the studio teaches every helper
  // about it with no edit here.
  //
  // ⚠️ Every held library in full, used or not (§14, *The length of the
  // preamble*): told in one line until a game called it, the builder read the
  // whole library to find a call — 60 KB of screens.js where the note is 3 —
  // and a run cost a third more than the note it saved.
  for (const { file, note } of libraryNotes) {
    lines.push('', `${file}:`, ...shapeOf(file.slice(LIBRARY_DIR.length + 1, -3)), note);
  }
  // An extra this game does not hold is still something it could be, and a
  // capability the builder is not told about it works around: asked to make
  // a game multiplayer, it writes a socket of its own to nowhere. A line
  // each and never the note — there is no file to call until a person adds
  // it (spec/ §4), which is the one thing here the builder cannot do.
  const held = new Set(libraryNotes.map((n) => n.file.slice(LIBRARY_DIR.length + 1, -3)));
  const lacking = Object.entries(LIBRARY_INDEX.libraries ?? {})
    .filter(([name, library]) => !library.core && !held.has(name));
  if (lacking.length) lines.push(
    '',
    'The studio has more libraries, which this game does not hold. You cannot add one: a person does, with',
    'Add a file. When what is asked for needs one, say which and stop there — never write your own in its place:',
    ...lacking.map(([name, library]) => `- ${name}: ${library.what}`),
  );
  lines.push(
    '',
    'GET _assets, relative to the game\'s page, lists every file under assets/ as {"files": [{"path",',
    '"size", "mime"}, …]}, read from disk each time — for finding names without a hand-kept list.',
  );
  // Only while the switch is on: a helper told about routes that answer 404
  // would happily build a broken board (spec.md §6). And only where the game
  // could need them: screens.js posts and shows the board itself, so a game
  // holding it hears the routes only once its own files use them.
  const screensHeld = libraryNotes.some((n) => n.file === `${LIBRARY_DIR}/screens.js`);
  if (project.scores_on !== 0 && (!screensHeld || scoresInCode)) lines.push(
    '',
    'The studio keeps a scoreboard for signed-in players. From the game\'s page, underneath any library',
    'that posts to it: GET /_me answers {"user": {"name"}} or',
    '{"user": null} — the name is an alias, never typed into the game, and on null offer a link to / to',
    'sign in to get on the board and skip the post; POST /_scores/<slug> with',
    '{"score": 120} answers {"rank": 3}, a null rank missing the board and a 401 meaning signed out;',
    'GET /_scores/<slug>?limit=10 gives {"scores": [{"name", "score"}, …]}, best first, up to 100. The',
    'slug is location.pathname.split("/")[1]. Whole numbers, bigger is better: post a time as its',
    'negative. Show names with textContent, never innerHTML.',
  );
  lines.push(
    '',
    'Project documents sit at the root and are never part of the game:',
    'BRIEF.md — the file map: what each file is for and how they fit. It is always in front of you, so',
    '  keep it short, and update it when a file is added, moved or repurposed.',
    'SPEC.md — what the game is and the decisions settled. Update it when one changes.',
    'TODO.md — one task per line, only when a list is worth staging; delete a line when it is done.',
    '',
    'How to work:',
    '- Settle the design before you write, then write each file once: rewriting one over and over is how',
    '  a reply runs out of turns half-built. When you have finished changing a file, read it back.',
    '- Prefer patch_file to write_file for a file that exists.',
    '- What the game throws under Test comes back to you on your next turn. Until somebody presses play,',
    '  nothing you wrote has been tested, so ask them to.',
    `- This reply gets at most ${maxAssistantTurns} turns and ${maxToolCalls} tool calls, then it is cut off wherever it is.`,
    '  Several tool calls in one turn cost one turn. If you will not finish, stop and say what is left.',
    '- Keep your reply short — what you did and what to try. The files carry the detail.',
  );
  // What this game is, when the studio knows (projects.type). A type brings
  // an editor the person works in, and a helper that has not been told sees
  // the story as a file to rewrite from the wrong end. Named by the words on
  // the pill, like every other button; orchestrator.test.js asserts them.
  // Each type's words are its template's `brief` in game-templates/index.json,
  // beside the `what` New game shows, so a new type needs no edit here.
  const brief = TEMPLATE_INDEX.templates?.[project.type]?.brief;
  if (brief) lines.push('', ...brief);
  // Where the game is on its arc (public/arc.js, spec.md §6), so a helper's
  // suggestions fit the stamp the person is working towards and it can say
  // when a request belongs to a later one. One line, changing only when a
  // stamp is pressed — the person's judgement, which a helper reads and never
  // moves.
  // The step is the one the Wizard shows (arc.js, stepAt): past any the tree
  // says is done, or a game with a SPEC.md was told it still wanted one.
  {
    const arc = arcFor(project.type);
    const stage = stepAt(arc, project.stage, { files: paths, project });
    const next = arc[stage];
    lines.push('', next
      ? `This game holds ${stage} of ${arc.length} stamps on its arc and is working towards "${next.name}": `
        + `${next.principle} Suggest what belongs to this stamp, and say so when a request belongs to a later one.`
      : `This game holds every one of the ${arc.length} stamps on its arc: it is done unless somebody wants more.`);
  }
  // The builder's room only: the sizing rules stand here, cached with the rest,
  // so the last user message can carry a short trigger (agents/sizing.js, §14).
  if (sizing) lines.push('', sizingRules());
  return lines.join('\n');
}

// The brief, cut to its budget and told where it was cut. Truncating in
// silence would read as the whole file, which is how a brief with the
// important part at the bottom becomes a mystery.
function briefText(buffer) {
  if (buffer.length <= BRIEF_BYTES) return buffer.toString('utf8');
  return `${buffer.subarray(0, BRIEF_BYTES).toString('utf8')}\n\n`
    + `(cut here: ${BRIEF_FILE} is ${buffer.length} bytes and only the first`
    + ` ${BRIEF_BYTES} are shown. Shorten it, or read the rest with read_file.)`;
}

// Paths the humans pointed at recently. Pins decide selection priority in the
// file block; the emphasis itself rides on the last user message, next to the
// runtime errors, because pins change turn to turn and a label inside the
// block re-billed everything behind it as a cache miss.
function pinnedPaths(db, chatId) {
  const recentTurns = db
    .prepare(
      `SELECT id FROM messages
        WHERE chat_id = ? AND user_id IS NOT NULL
        ORDER BY id DESC LIMIT ?`,
    )
    .all(chatId, PINNED_TURNS)
    .map((r) => r.id);
  if (recentTurns.length === 0) return new Set();
  const placeholders = recentTurns.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT DISTINCT path FROM message_context WHERE message_id IN (${placeholders})`)
    .all(...recentTurns);
  return new Set(rows.map((r) => r.path));
}

// A library's API note: the comment block at the top of its file, reproduced
// in the preamble so a helper learns the engine's contract without its
// source. Read from the game's own copy under studio/, not from the studio's
// current one, so the note always matches the version this game holds. Capped
// so a note stays a note — raised from 2 KB when the input header grew the
// buttons shape and toggles, and from 3 KB when screens grew fit(), the meter
// and a chip a game fills itself. Both times the alternative was deleting a
// documented call to make room for a new one, which buys nothing: the note is
// the only place a helper learns the call exists. Exported because a note that
// outgrows it is cut in silence: the suite holds every library's header
// against this number.
export const NOTE_BYTES = 4096;

function libraryNote(buffer) {
  const lines = [];
  for (const line of buffer.toString('utf8').split('\n')) {
    if (!line.startsWith('//')) break;
    lines.push(line);
  }
  const note = lines.join('\n');
  if (!note) return null;
  return note.length > NOTE_BYTES ? `${note.slice(0, NOTE_BYTES)}\n// (cut)` : note;
}

// One note per library the game holds, from its manifest. The main file is
// studio/<name>.js by convention. Names come from a file a human can edit,
// so anything that is not a plain name is skipped rather than pathed.
async function buildLibraryNotes(dir) {
  const manifest = await readFileAt(path.join(dir, LIBRARY_MANIFEST));
  if (manifest === null) return [];
  let held;
  try {
    held = JSON.parse(manifest.toString('utf8'));
  } catch {
    return [];
  }
  if (!held || typeof held !== 'object') return [];
  const notes = [];
  for (const name of Object.keys(held).sort()) {
    if (!/^[a-z0-9-]+$/.test(name)) continue;
    const file = `${LIBRARY_DIR}/${name}.js`;
    const buffer = await readFileAt(path.join(dir, file));
    if (buffer === null) continue;
    const note = libraryNote(buffer);
    if (note) notes.push({ file, note });
  }
  return notes;
}

// A library is named and its size given, never sent. That is the whole reason
// the studio directory is reserved: an engine an agent cannot edit is also an
// engine it does not need in front of it, and sending one would eat the ambient
// budget that the game's own code is competing for. read_file still reaches it
// for the rare case of actually needing to look.
// Only what there is to call or read: a typeface or a licence is the
// library's own business.
function libraryLines(files) {
  const library = files.filter((f) => f.library && !f.unreachable && /\.(js|json)$/.test(f.path));
  if (library.length === 0) return null;
  const bytes = library.reduce((n, f) => n + f.size, 0);
  return `STUDIO LIBRARY (${library.length} files, ${bytes} bytes) — yours to call, not to change:\n`
    + `${library.map((f) => f.path).join('\n')}\n`
    + `Read ${LIBRARY_MANIFEST} for what each one is and which version this game has. `
    + 'Use read_file if you need to see inside one.';
}

const hashOf = (buffer) => createHash('sha1').update(buffer).digest('hex');

// The whole tree under the cap (§8). Every fire gets this shape, a piece's
// included: a piece runs on the sizing's own block rather than a narrowed one
// (measured, §14 — a narrowed block diverges inside the system prompt on every
// piece and misses whole), and learns what changed since from fresh copies
// on its turn, which is what the hashes are for.
async function buildFileBlock(db, chat, dir) {
  const { files } = await listTree(dir);
  // Pins are per conversation: what somebody pointed at in one chat is not
  // what the helper in another one should be looking at.
  const pinned = pinnedPaths(db, chat.id);
  // A file already on disk that path validation refuses is listed but never
  // opened: no tool can act on it and the games origin will not serve it, so
  // an agent needs to know it is there to explain why it 404s at runtime.
  // Library files are listed on their own, above, and never opened.
  const texts = files.filter((f) => f.text && !f.unreachable && !f.library);
  const binaries = files.filter((f) => !f.text && !f.unreachable && !f.library);

  // Pinned files first, then the rest, each group smallest-first so the largest
  // are what the cap drops. Pinning is priority, not exemption: it used to
  // bypass the cap outright, which let 50 paths a turn across three turns
  // through at up to 10 MB each. The cap now bounds the whole block.
  const bySize = (a, b) => a.size - b.size;
  const byPriority = [
    ...texts.filter((f) => pinned.has(f.path)).sort(bySize),
    ...texts.filter((f) => !pinned.has(f.path)).sort(bySize),
  ];
  const included = new Set();
  let used = 0;
  for (const file of byPriority) {
    if (used + file.size > AMBIENT_BYTES) continue;
    included.add(file.path);
    used += file.size;
  }

  // Emission is least-recently-modified first, contents before trailers, so
  // the files being worked on sit at the tail and the divergence depth stops
  // moving after the first edit — which is when DeepSeek starts serving the
  // prefix ahead of it (spec.md §14). The tree carries every file's size, so
  // it changes on every edit — which is why it trails the contents instead
  // of leading them.
  const ordered = [...texts].sort((a, b) => {
    if (a.modified_at !== b.modified_at) return a.modified_at < b.modified_at ? -1 : 1;
    return a.path < b.path ? -1 : 1;
  });

  const parts = [];
  const omitted = [];
  const hashes = new Map();
  for (const file of ordered) {
    if (!included.has(file.path)) {
      omitted.push(file.path);
      continue;
    }
    const buffer = await readFileAt(path.join(dir, file.path));
    if (buffer === null) continue;
    hashes.set(file.path, hashOf(buffer));
    // Already in front as the brief, whole or cut to its budget; hashed all
    // the same, so a piece's fresh copies see it change like any other file.
    if (file.path === BRIEF_FILE) continue;
    parts.push(
      `--- FILE: ${file.path} (${file.size} bytes) ---\n`
      + `${buffer.toString('utf8')}\n--- END FILE ---`,
    );
  }
  for (const file of binaries) {
    parts.push(`[binary: ${file.path}, ${file.size} bytes]`);
  }
  if (omitted.length > 0) {
    omitted.sort();
    parts.push(`(left out for size — call read_file if you need them: ${omitted.join(', ')})`);
  }
  const library = libraryLines(files);
  if (library) parts.push(library);
  parts.push(
    'PROJECT FILES\n'
    + (files.length
      ? files
        .filter((f) => !f.library)
        .map((f) => `${f.path} (${f.size} bytes)`
          + (f.unreachable ? ' [cannot be opened: the name is not a valid project path]' : ''))
        .join('\n')
      : '(the project has no files yet)'),
  );

  // The pins the last user message should name: files that exist, whether or
  // not they fit the cap — a pin that was dropped is still what the human is
  // pointing at, and the left-out note already says how to reach it.
  const pinnedShown = files
    .filter((f) => pinned.has(f.path) && !f.unreachable)
    .map((f) => f.path)
    .sort();
  return {
    block: parts.join('\n\n'),
    pinnedShown,
    // For the receipt: how many files were sent whole and how many the cap
    // left out. The block's own byte count is taken where it is used.
    stats: { shown: included.size, omitted: omitted.length },
    // For a piece's fresh copies: what each file said when the block was
    // read, and which the cap never showed.
    hashes,
    omitted: new Set(omitted),
    // Every name in the tree, for the step of its arc the game is on.
    paths: files.map((f) => f.path),
  };
}

// A fresh copy on a piece turn is the whole current file; past this it is
// named instead, and the piece reads it with read_file like anything else.
const FRESH_COPY_BYTES = 128 * 1024;

// What changed since the file block was read, for a piece that runs on the
// sizing's own system prompt (spec.md §8, §14): the current whole text of the
// files this piece names, and the names of the rest. Copies, never diffs —
// patch_file's old_text must match the file as it is now, and a model applying
// a diff in its head gets that wrong. A file the block left out for size is
// not "changed": it was never shown, and the block already says how to read it.
export async function freshCopies(dir, { fileHashes, omitted }, pieceFiles) {
  const { files } = await listTree(dir);
  const shown = [];
  const named = [];
  const seen = new Set();
  for (const file of files) {
    if (!file.text || file.unreachable || file.library || omitted.has(file.path)) continue;
    seen.add(file.path);
    const buffer = await readFileAt(path.join(dir, file.path));
    if (buffer === null || fileHashes.get(file.path) === hashOf(buffer)) continue;
    if (pieceFiles.includes(file.path) && buffer.length <= FRESH_COPY_BYTES) {
      shown.push(
        `--- FILE: ${file.path} (${buffer.length} bytes) ---\n`
        + `${buffer.toString('utf8')}\n--- END FILE ---`,
      );
    } else {
      named.push(file.path);
    }
  }
  for (const p of fileHashes.keys()) if (!seen.has(p)) named.push(`${p} (deleted)`);
  if (shown.length === 0 && named.length === 0) return '';
  const rest = named.length
    ? `Also changed, not shown — read_file if you need one: ${named.sort().join(', ')}`
    : null;
  if (shown.length === 0) {
    return `[studio] Some files have changed since the copies above were read — read_file if you need one: ${named.sort().join(', ')}`;
  }
  return [
    '[studio] Some files have changed since the copies above were read. These are current and replace them:',
    ...shown,
    rest,
  ].filter(Boolean).join('\n\n');
}

// What the game said when someone played it. Only the current version's
// problems: a row is stamped with the commit it happened on, so a fix retires
// it rather than leaving the agent chasing something it already repaired.
async function buildErrorBlock(db, project, dir) {
  if (!hasErrors(db, project.id)) return null;
  const rows = listErrors(db, project.id, await currentSha(dir));
  if (rows.length === 0) return null;
  const lines = rows.map((row) => {
    const where = row.location ? `${row.location} — ` : '';
    const repeats = row.times > 1 ? ` (${row.times} times)` : '';
    return `- ${where}${row.message}${repeats}`;
  });
  return 'PROBLEMS THE RUNNING GAME REPORTED\n'
    + '(from this version of the files, while someone was playing it in the studio)\n'
    + lines.join('\n');
}

function historyTurns(db, chat, agent, lastFiredMaxId = 0, historyFloor = new Map()) {
  // The floor is where the transcript starts once it has ever been trimmed.
  // Trimming exactly to the cap moved the seam one message per fire, and the
  // seam line at the transcript's front re-billed the whole transcript as a
  // cache miss every time — so instead the floor holds still, and when the
  // kept suffix outgrows a cap it jumps, cutting back to half so it can hold
  // still again. In memory only; a restart re-derives it, which costs one
  // fire of misses (same trade as lastFired).
  const floor = historyFloor.get(chat.id) ?? 0;
  const rows = db
    .prepare(
      // A piece's row is behind its card, and the card's body carries what
      // history should see of it: its headline and the files it changed (§8).
      `SELECT * FROM (
         SELECT * FROM messages
          WHERE chat_id = ? AND id > ? AND plan_message_id IS NULL
          ORDER BY id DESC LIMIT ?
       ) ORDER BY id ASC`,
    )
    .all(chat.id, floor, MAX_HISTORY_MESSAGES);

  const userNames = new Map(
    db.prepare('SELECT id, display_name FROM users').all().map((u) => [u.id, u.display_name]),
  );
  const agentNames = new Map(
    db.prepare('SELECT id, name FROM agents').all().map((a) => [a.id, a.name]),
  );

  const mapped = [];
  for (const row of rows) {
    if (!row.body) continue;
    if (row.kind === 'system') {
      mapped.push({ id: row.id, role: 'user', text: `[studio] ${row.body}` });
    } else if (row.agent_id === agent.id) {
      // Only this agent's own messages are assistant turns; another agent's
      // reply is context, not something this one said.
      mapped.push({ id: row.id, role: 'assistant', text: row.body });
    } else if (row.agent_id !== null) {
      mapped.push({
        id: row.id, role: 'user', text: `[${agentNames.get(row.agent_id) ?? 'agent'}] ${row.body}`,
      });
    } else {
      mapped.push({
        id: row.id, role: 'user', text: `[${userNames.get(row.user_id) ?? 'someone'}] ${row.body}`,
      });
    }
  }

  // A message posted while this agent was streaming has a lower id than the
  // reply it never saw. Left in id order the transcript would end with the
  // agent's own turn, so the next fire would find nothing to answer and the
  // dirty bit would produce a no-op. Float this agent's own post-snapshot
  // replies ahead of everyone else's, so the sequence still ends with a human.
  let turns = mapped;
  if (lastFiredMaxId > 0) {
    const before = mapped.filter((m) => m.id <= lastFiredMaxId);
    const after = mapped.filter((m) => m.id > lastFiredMaxId);
    const mine = after.filter((m) => m.role === 'assistant');
    const theirs = after.filter((m) => m.role !== 'assistant');
    turns = [...before, ...mine, ...theirs];
  }

  // Trim from the front, always keeping the newest turn — but only when a cap
  // is breached, and then past the cap to half, advancing the floor so the
  // boundary stays put for the fires in between.
  let total = turns.reduce((sum, t) => sum + t.text.length, 0);
  const overflow = rows.length === MAX_HISTORY_MESSAGES;
  if (total > HISTORY_BYTES || overflow) {
    const byteTarget = total > HISTORY_BYTES ? HISTORY_BYTES / 2 : HISTORY_BYTES;
    const turnTarget = overflow ? Math.floor(MAX_HISTORY_MESSAGES / 2) : turns.length;
    while (turns.length > 1 && (total > byteTarget || turns.length > turnTarget)) {
      total -= turns[0].text.length;
      historyFloor.set(
        chat.id,
        Math.max(historyFloor.get(chat.id) ?? 0, turns[0].id),
      );
      turns.shift();
    }
  }

  // Mark the seam, for the agent here and for the human on the reply itself
  // (`messages.trimmed`). A file the cap leaves out is named in the prompt, but
  // history used to be trimmed silently — by the byte cap here or by the row
  // limit in the query above — so a conversation simply began later than it
  // used to with nothing saying where the join was.
  const oldest = turns[0]?.id ?? 0;
  const older = oldest > 0
    ? db.prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND id < ?')
      .get(chat.id, oldest).n
    : 0;
  if (older > 0) {
    turns.unshift({
      id: 0,
      role: 'user',
      text: `[studio] Earlier messages are not shown (${older} trimmed to fit).`,
    });
  }

  // Collapse consecutive same-role turns; past tool calls are never replayed,
  // so no stale tool_call_id can dangle.
  const collapsed = [];
  for (const turn of turns) {
    const last = collapsed[collapsed.length - 1];
    if (last && last.role === turn.role) last.text += `\n\n${turn.text}`;
    else collapsed.push({ ...turn });
  }
  return { turns: collapsed, trimmed: older };
}

// `sizing` is the builder's room: the sizing rules stand in its preamble, so
// the sizing call and every fire after it share one system prompt (spec.md
// §8, §14). A piece builds no context of its own — it runs on this one.
// `lastMayBeOwn` is Build it: the newest turn is then the builder's own card,
// and the turn the fire adds on top is what there is to answer.
export async function buildContext({
  db, project, chat, dir, agent, lastFiredMaxId = 0,
  maxAssistantTurns = MAX_ASSISTANT_TURNS, maxToolCalls = MAX_TOOL_CALLS,
  historyFloor = new Map(), sizing = false, lastMayBeOwn = false,
}) {
  const { turns, trimmed } = historyTurns(db, chat, agent, lastFiredMaxId, historyFloor);
  // The model needs something to answer. If the newest turn is this agent's
  // own reply there is nothing to respond to.
  if (turns.length === 0) return null;
  if (!lastMayBeOwn && turns[turns.length - 1].role !== 'user') return null;

  // In a chat there is no directory, so no brief and no files — and no
  // preamble either. The system prompt is the agent's description and
  // nothing else; empty is allowed, and sends no system message at all. A
  // gallery has no tree either, and no room a helper may be in.
  const isChat = !hasTree(project);
  const brief = isChat ? null : await readFileAt(path.join(dir, BRIEF_FILE));
  // Ahead of the transcript, most stable part first: the preamble never
  // changes, the brief and the description rarely do, the files often. Putting
  // the files here rather than on the last message is what turns a 0% cache
  // hit between fires into a 100% one whenever no file changed (spec.md §8).
  const fileBlock = isChat ? null : await buildFileBlock(db, chat, dir);
  const preamble = isChat ? null : studioPreamble({
    project,
    maxAssistantTurns,
    maxToolCalls,
    libraryNotes: await buildLibraryNotes(dir),
    // The game's own files fetching the board by hand, which is when a game
    // holding screens.js still needs the routes spelled out.
    scoresInCode: fileBlock.block.includes('/_scores'),
    paths: fileBlock.paths,
    sizing,
  });
  const briefPart = brief ? `Project brief (${BRIEF_FILE}):\n${briefText(brief)}` : null;
  const system = [
    preamble,
    briefPart,
    agent.description || null,
    fileBlock ? fileBlock.block : null,
  ].filter(Boolean).join('\n\n');

  const messages = turns.map((t) => ({ role: t.role, content: t.text }));
  const transcriptBytes = turns
    .reduce((n, t) => n + Buffer.byteLength(t.text, 'utf8'), 0);
  // Errors and pins stay next to the human's message: both change turn to
  // turn, so in the system prompt they would invalidate the files behind them.
  const errorBlock = isChat ? null : await buildErrorBlock(db, project, dir);
  const pinNote = fileBlock && fileBlock.pinnedShown.length > 0
    ? `(the user pinned these files: ${fileBlock.pinnedShown.join(', ')})`
    : null;
  if (errorBlock || pinNote) {
    const last = messages[messages.length - 1];
    last.content = [errorBlock, pinNote, last.content].filter(Boolean).join('\n\n');
  }

  // The context half of the receipt, in bytes because that is what the caps
  // above trade in. Captured here or never: files change and the trim
  // boundary moves, so none of this can be recomputed for an old reply.
  const bytes = (s) => (s ? Buffer.byteLength(s, 'utf8') : 0);
  const breakdown = {
    system: {
      preamble: bytes(preamble),
      brief: bytes(briefPart),
      brief_cut: brief !== null && brief.length > BRIEF_BYTES,
      description: bytes(agent.description || null),
      files: fileBlock ? { bytes: bytes(fileBlock.block), ...fileBlock.stats } : null,
    },
    transcript: { messages: turns.length, bytes: transcriptBytes, trimmed },
    last_message: { errors: bytes(errorBlock), pins: bytes(pinNote) },
  };

  return {
    system,
    messages,
    trimmed,
    breakdown,
    fileHashes: fileBlock?.hashes ?? new Map(),
    omitted: fileBlock?.omitted ?? new Set(),
  };
}
