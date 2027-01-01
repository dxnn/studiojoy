// Unbridled Joy — the client's core. Vanilla, no build step, no framework.
// Structural changes re-render a pane; streaming text mutates live nodes in
// place so a long reply doesn't rebuild the thread on every chunk.
//
// This file holds what everything else leans on — the state, the transport,
// the URL and the boot sequence — plus render(), which composes the panes
// that live in the modules beside it: dom.js, sidebar.js, chat.js,
// versions.js, config-form.js, sound-form.js, dialogs.js, upload.js, and the
// feature modules a game's project state is split across: stream.js (the SSE
// connection and streaming replies), telemetry.js (what a running game
// reports), files.js (the file lifecycle), drawing.js (the pixel editor and
// the game's colours), sound-editor.js, files-tab.js (Code), pics-hear.js,
// history.js (Versions), scoreboard.js, chats.js and people.js.

import { h, icon } from './dom.js';
import { isFileDrag } from './upload.js';
import {
  loadAchievements, parkAchievements, renderAchievementsTab,
} from './achievements-form.js';
import { renderControlsEditor } from './controls-form.js';
import {
  editorsFor, modesFor, allEditors, firstEditor,
} from './game-types.js';
import { renderVersionsTab } from './versions.js';
import { renderChat } from './chat.js';
import { renderSidebar, wordmark, stampOpened } from './sidebar.js';
import { renderPlace, openPlace, isPlace } from './places.js';
import { renderSearch } from './search.js';
import { dialogFor } from './dialogs.js';
import {
  chooseFile, closeOpenFile, openControls, openQuiz,
} from './files.js';
import { syncDressing } from './dressing.js';
import {
  loadPalette, flushPalette, lookFileWith, LOOK_FILE, LOOK_ROLES,
} from './drawing.js';
import { renderFilesTab } from './files-tab.js';
import { renderPicsMode, renderHearMode } from './pics-hear.js';
import { renderGalleryMode, renderGalleryShare, wearLook } from './gallery.js';
import {
  loadHistory, loadDiff, historyNeedsLoad, keepDiffInView,
} from './history.js';
import {
  loadScores, bestScore, showScore, renderScoreboardTab,
} from './scoreboard.js';
import {
  readChat, openChat, stickToBottom, sendMessage, followAt, keyAt, closeAtMenu, placeAtMenu,
} from './chats.js';
import { renderProblems, renderMoments, resetGameNodes } from './telemetry.js';
import {
  renderPlayerControls, renderRobotNote, settlePlayer, tool,
} from './preview-player.js';
import { renderWardrobe, openWardrobe, closeWardrobe } from './wardrobe.js';
import { renderPerson, openPerson, closePerson } from './person.js';
import { renderDecorations, openDecorations, closeDecorations } from './decorations.js';
import { renderOverview, overviewNeeds } from './overview.js';
import { renderWizard } from './wizard.js';
import { renderEdit } from './edit.js';
import { renderTweaks } from './tweaks.js';
import { loadPeople } from './people.js';
import { loadQuests } from './quests.js';
import {
  connectStream, doubtStream, liveMapFor, pendingMapFor,
} from './stream.js';
import { listenForNotifications, renewPush } from './notify.js';

const root = document.getElementById('root');

/* Saved preferences -------------------------------------------------------- */

// Layout is a per-person, per-device choice, so it lives in localStorage
// rather than in the database.
export const prefs = {
  get(key, fallback) {
    try { return localStorage.getItem(`gs.${key}`) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`gs.${key}`, String(value)); } catch { /* private mode */ }
  },
};

/* State ------------------------------------------------------------------- */

export const S = {
  me: null,
  loading: true,
  authError: null,
  projects: [],
  agents: [],
  // The studio's people, for the Crew page.
  people: [],
  // Every playtime coming, whichever game's: the sidebar's rows (setPlaytimes).
  playtimes: [],
  // Every room somebody is playing in now, whichever game's (loadPlaying).
  playing: [],
  // Everything the admin panel shows, while it is open. Null until then: it
  // is the one part of the studio most accounts may not even read.
  admin: null,
  slug: null,
  project: null,
  // The conversation on screen, and every conversation this game has. A game
  // is born with two — the human-only one it opens on, and one where helpers
  // can be put — and can have as many as it wants (spec.md §3).
  chat: null,
  chats: [],
  // Which mode the centre pane is in (public/game-types.js, spec.md §6):
  // 'chat', an editor's id, 'code' or 'share'. S.chat is untouched by it: the
  // chat behind another mode is still the chat, filling and marking while
  // that mode is up.
  mode: 'chat',
  // Which ··· is open, if any: 'game' for the one beside the game's name.
  menu: null,
  // The story editor's state while the open game has one: {text, etag, model,
  // dirty, scene, step, person}, {grown: reason} when the file will not read
  // as a story, or null (story-form.js).
  story: null,
  // The adventure editor's, the same shape: {text, etag, model, dirty, scene,
  // spot, item, title}, {grown: reason}, or null (adventure-form.js).
  adventure: null,
  // The track editor's: {text, etag, model, play, dirty, selected}, {grown:
  // reason}, or null (track-form.js). Explicit Save, so `dirty` is what the
  // Save button reads.
  track: null,
  // Game Design's while the open game is still in it: {text, asking, other,
  // start, draft, busy, making}, SPEC.md being `text`, or null
  // (game-design-form.js).
  design: null,
  // The achievements editor's state once Share has been opened: {text, etag, model,
  // dirty}, {grown: reason} when the file will not read as achievements, or
  // null (achievements-form.js).
  achievements: null,
  // The studio's control scheme registry, once the Controls panel has asked
  // for it: what it offers, the families, and the words for each. The
  // studio's own rather than a game's, so it outlives opening another game.
  schemes: null,
  // Which verb is open in the Controls panel — `player1/fire` — and which,
  // if any, is waiting for a key to be pressed. One at a time, like a row's
  // changes in the versions list.
  controlsVerb: null,
  controlsKey: null,
  files: [],
  // What the game said when it ran, for the version of the files on disk now.
  errors: [],
  pinned: new Set(),
  open: null, // {path, content, etag, dirty, conflict}
  // The person Pics has open under its cards: {kind: 'person', key}. A
  // picture is not one of these — it opens in the editor on one click. Hear's
  // selection is the open sound itself.
  pick: null,
  // Set only while the open file is being drawn on, and thrown away with it:
  // {picture, undo, dirty}
  draw: null,
  // The same for a sound: the numbers the open .wav came off, while it is
  // open. {params, dirty}
  sound: null,
  // Which tool, how wide and which colours are a person's choice, not the
  // file's, so they outlive opening a different picture — and outlive the file
  // being re-read underneath the editor, which a save itself causes.
  //
  // `slot` is which colour square is chosen. The colours themselves are the
  // game's, not this browser's — see S.palette. `ghost` is whether a strip's
  // previous frame shows faintly under the one being drawn.
  // `zoom` is 'fit' — the whole picture, however big the pane is — or a whole
  // number of screen pixels per picture pixel. It is a standing choice like
  // the tool and the brush, so leaning into one sprite and opening the next
  // keeps the magnification you were working at.
  // `filled` belongs to the rectangle and the ellipse alone — whether the
  // middle is coloured in as well as the edge. `everywhere` is Fill's: every
  // pixel of the clicked colour, not only the joined ones. `eights` is the
  // brighter grid line every eighth square, once the grid is showing at all.
  drawPrefs: {
    tool: 'pencil', brush: 1, slot: 0, ghost: false, zoom: 'fit', filled: false,
    everywhere: false, eights: false,
  },
  // The open project's colours, read from its own config/look.js so that
  // changing one is a change to the game with a version behind it, rather than
  // a setting that lives in whichever browser happened to make it.
  // {colours, text, from} — text is null when the game has no look.js yet.
  palette: null,
  // The four colours the open game lends the studio, out of the same file.
  // Empty for a game that names none of them, which is a game wearing the
  // studio's own.
  look: {},
  // What every project wears, as object URLs: slug to { chat, hero, icon },
  // each there only while held (dressing.js, which is the one thing that
  // writes this and the one thing to ask).
  worn: new Map(),
  // Why a picture is not open for drawing on, or a sound not open for
  // changing, when they are not.
  drawRefused: null,
  soundRefused: null,
  history: [],
  // Every version there is, against the page of them in `history` — the list
  // is capped and the number is not.
  historyTotal: 0,
  diff: null,
  historyPath: null,
  // The open game's kept scores, for the Scoreboard tab. Null until the tab
  // loads them; refetched every time the tab opens.
  scores: null,
  // Whether the studio's boards show who is behind each alias. A way of
  // looking, held for the visit and never in the address.
  realNames: false,
  // Set when a commit lands, so the versions list reloads instead of showing
  // whatever it happened to fetch first.
  historyStale: false,
  unsent: new Map(), // slug -> unsent composer text
  live: new Map(), // the open game's map from liveBySlug; see connectStream
  pending: new Map(), // the open chat's map from pendingBySlug; see connectStream
  traces: new Map(), // message_id -> {text, open}; this session only
  // The one open receipt under a reply's token note: {id, breakdown,
  // promptHeld}. One at a time, like a row's changes in the versions list.
  receipt: null,
  // Which message's emoji palette is open, or null. One at a time, and in
  // state rather than only in the DOM so a background render reopens it.
  reactionPicker: null,
  dialog: null,
  banner: null,
  // A state, not an event: false from the moment something fails to reach the
  // studio until the live stream is back. A banner would time out and leave
  // somebody typing into a studio that cannot hear them.
  connected: true,
  previewNonce: 0,
  // What the preview player is doing (preview-player.js): its own clock, run
  // or paused, at a speed, and the robot playing or not. Per game — opening
  // one starts it running, with nobody but you at the keys.
  // `trying` is an editor's Try: where the preview is put on every new page
  // while that editor is showing. `broke` is what the robot found.
  player: { paused: false, speed: 1, robot: false, trying: null, broke: null },
  // The wardrobe (wardrobe.js), while it is the centre pane — no game open —
  // or null: {drawing, data}.
  wardrobe: null,
  // Your quests and rank as the studio last said them (quests.js), and your
  // own trophy case; null until asked.
  quests: null,
  trophies: null,
  // Somebody's page (person.js), while it is the centre pane, or null:
  // {id, data, gone}.
  person: null,
  // The tree (decorations.js), while it is the centre pane, or null:
  // {data, drawing}.
  decorations: null,
  // A gallery's thing open full width (gallery.js), by id, and whether How
  // it looks is open over its cards; and its picture being edited
  // (photo-editor.js), or null.
  galleryOpen: null,
  galleryDesign: false,
  photo: null,
  autoscroll: true,
  narrowPane: 'chat',
  // Whether the sidebar is beside the centre on a wide screen, or put away
  // by the « in its wordmark's row, per browser. A phone has one pane at a
  // time and does not ask.
  sidebar: prefs.get('sidebar', 'open') !== 'closed',
  // Which of the four places is the centre while nothing is open — games,
  // chats, galleries or crew (places.js). Always one: Games is the studio's
  // front door.
  place: 'games',
  // Whether the open game's chat is in one of its rooms — the thread and the
  // composer — or on the cards that lead to each (chat.js). A chat project
  // and a gallery have one room and are always in it.
  room: false,
  // The search over everything (search.js) while it is open: {text, at}, what
  // is typed and which hit is lit; or null. Never remembered.
  find: null,
  // Which shape the preview is trying the game in — see PREVIEW_SHAPES.
  // Remembered per browser: it is how you are working, not a step in the work.
  previewShape: prefs.get('preview-shape', 'normal'),
  // Whether the tweaks are put away beside the game, for a bigger one.
  // Remembered per browser, for the same reason as the shape.
  tweaksShut: prefs.get('tweaks-panel', 'open') === 'shut',
};

// The composer is built once and reused by every render. render() replaces
// the whole tree, and an agent starting a reply, finishing one, or touching a
// file all trigger one — a textarea rebuilt each time would throw away
// whatever was being typed. Keeping the node keeps the text.
export const composerBox = h('textarea', {
  onkeydown: (event) => {
    // ⚠️ First: while the @ menu is open Enter picks a name, and sending on it
    // instead would send half a sentence (chats.js).
    if (keyAt(event)) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendComposer();
    }
  },
  oninput: () => {
    if (S.slug) S.unsent.set(S.slug, composerBox.value);
    followAt();
  },
  // The caret moves without the text changing too — an arrow, a click, a tap
  // — and the menu is about where the caret is.
  onkeyup: (event) => { if (event.key?.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') followAt(); },
  onclick: () => followAt(),
  onblur: () => closeAtMenu(),
});

export async function sendComposer() {
  const text = composerBox.value.trim();
  if (!text) return;
  // Emptied on the way out so the thread does not look stuck. The words are
  // the one thing in the studio that git cannot get back, but a send that
  // fails no longer needs to give them back here — the pane shows them
  // itself, pending or failed, until they are actually gone (chats.js).
  const slug = S.slug;
  composerBox.value = '';
  closeAtMenu();
  S.unsent.delete(slug);
  S.autoscroll = true;
  await sendMessage(text);
}

// The node surviving is not enough: removing it from the document blurs it
// and drops the caret. Both are put back after the tree is rebuilt.
export const EDITOR_AREA = 'editor-area';
// The search's box (search.js). Every keystroke in it re-renders the list
// under it, so without this it would lose the caret on its own second
// character.
export const SEARCH_BOX = 'search-box';

function focusSnapshot() {
  const el = document.activeElement;
  // A control inside the open dialog survives render() by identity — the
  // dialog node is re-appended, never rebuilt — so the element itself is the
  // way back to it. Only text fields have a selection to keep; a select, a
  // slider or a colour box just needs the focus returned.
  if (dialogShown.node?.contains(el)) {
    const canSelect = typeof el.selectionStart === 'number';
    return {
      el,
      start: canSelect ? el.selectionStart : null,
      end: canSelect ? el.selectionEnd : null,
      scroll: el.scrollTop,
    };
  }
  // Never a colour box's. Focus put back from code opens no picker on an
  // iPad, and left the box focused so the next tap on it opened nothing
  // either (2026-10-05); it would also start holding renders again (below).
  if (el?.type === 'color') return null;
  // Anything else with an id is found again by it. A background render — a
  // write to anybody's game anywhere in the studio, a helper's reply, the
  // banner going — must not take the caret out of what is being typed in, so a
  // field that has to survive one carries an id: the file editor, the filter
  // box, the story, adventure, track and config forms' fields.
  if (el !== composerBox && !el?.id) return null;
  return {
    composer: el === composerBox,
    id: el.id,
    start: el.selectionStart,
    end: el.selectionEnd,
    scroll: el.scrollTop,
  };
}

function restoreFocus(snap) {
  if (!snap) return;
  const el = snap.el ?? (snap.composer ? composerBox : document.getElementById(snap.id));
  // A remembered element that did not make it back into the tree — the render
  // that ran was the one closing its dialog — has nowhere to put the focus.
  if (!el || (snap.el && !el.isConnected)) return;
  // Without preventScroll, focus() scrolls the control into view — centred, in
  // Chrome — and restoreScroll has already put every scroller where it was:
  // the select just changed at the foot of a dialog pulled the dialog up to
  // meet it on every background render.
  el.focus({ preventScroll: true });
  if (snap.start !== null && snap.start !== undefined) el.setSelectionRange(snap.start, snap.end);
  el.scrollTop = snap.scroll;
}

// How far down a list you are is state, and it lived on nodes that render()
// throws away — so picking a file forty rows down rebuilt the list at the top
// and lost your place. Each scroller carries a name, and the name is what the
// position is remembered against. Missing names are simply not restored, so a
// list that only appears in one state costs nothing.
function scrollSnapshot() {
  const snap = new Map();
  for (const el of root.querySelectorAll('[data-scroll]')) {
    if (el.scrollTop > 0) snap.set(el.dataset.scroll, el.scrollTop);
  }
  return snap;
}

function restoreScroll(snap) {
  if (snap.size === 0) return;
  for (const el of root.querySelectorAll('[data-scroll]')) {
    const top = snap.get(el.dataset.scroll);
    if (top) el.scrollTop = top;
  }
}

// Restoring the offset is not enough for the file list: opening a file shrinks
// it to about five rows, so the row you just clicked can end up below the
// bottom of a list that is technically where you left it. `nearest` does
// nothing when the row is already on screen.
function keepOpenFileInView() {
  document.querySelector('.tree .file.open')?.scrollIntoView({ block: 'nearest' });
}

export const isChat = () => S.project?.kind === 'chat';
// The sidebar's list each kind of project is in (sidebar.js).
export const TAB_OF = { game: 'games', chat: 'chats', gallery: 'galleries' };
// Whether the open project has a working tree: a game does, a chat and a
// gallery do not. Ask this rather than !isChat(), which reads a gallery as a
// game (server/routes/helpers.js has its twin).
export const hasTree = () => S.project?.kind === 'game';
// The preview is a game's, under Play. A chat has no game, and a game in Game
// Design has none yet: a blank page saying to ask a helper who is not there
// would only mislead.
export const hasPreview = () => hasTree() && S.project.type !== 'design';

// Whether this game is yours to change: you are one of its authors, or it is
// open to the whole studio. Archived is the other half of the same question —
// everything that was disabled for an archived game is disabled for somebody
// else's, and for the same reason: the answer to a click would be a refusal.
export const frozen = () => !S.project || S.project.archived || !S.project.can_edit;

// Whether a message can be sent into the chat on screen. ⚠️ The chat's rule
// and not the game's: the human-only chat of every game is everyone's, so
// somebody who cannot change a thing here can still say something in it.
export const canTalk = () => {
  if (!S.project || S.project.archived) return false;
  // The announcements are an admin's to say: the one room with no helpers
  // that is not everyone's to talk in (server/announcements.js).
  if (S.project.announce) return S.project.can_edit;
  return S.chat?.bots === false || !frozen();
};

// A picture is the first file whose byte count nobody can read, so sizes are
// rounded once they leave kilobyte territory.
export const sizeText = (bytes) => (bytes < 1024
  ? `${bytes} bytes`
  : bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

export const agentName = (id) => S.project?.agents.find((a) => a.agent_id === id)?.name
  ?? S.agents.find((a) => a.id === id)?.name
  ?? 'Helper';

/* API --------------------------------------------------------------------- */

export const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

export const NO_CONNECTION = 'Check your network connection or try again soon.';

// ⚠️ `fetch` does not answer when there is no connection — it throws. A dropped
// wifi, a closed lid, the server restarting mid-request: every one of those
// used to come out as an exception nobody caught, which is why a picture could
// open blank with nothing said and a message could vanish out of the composer.
//
// So nothing in the studio calls `fetch` directly. This answers instead: status
// 0, never ok, empty body, and the same shape a Response has as far as any
// caller here uses one — so every `if (!res.ok)` already written handles a
// dead connection without knowing it was one.
// Only a change is worth a render: while the connection is down the stream
// retries every few seconds and would otherwise rebuild the tree each time.
//
// ⚠️ And down is said only once it has lasted (DOWN_MS). A stream drops and
// is back inside the three seconds a browser waits to retry — every time a
// phone brings the studio to the front again, every time a laptop wakes —
// and the note coming up each time said the studio was broken to somebody
// who was plainly connected. A note is for how things are, not for a blip.
export const DOWN_MS = 5000;
let down = null;

export function setConnected(on) {
  if (on) {
    clearTimeout(down);
    down = null;
    if (!S.connected) {
      S.connected = true;
      render();
    }
  } else if (S.connected && down === null) {
    down = setTimeout(() => {
      down = null;
      S.connected = false;
      render();
    }, DOWN_MS);
  }
}

const UNREACHED = () => ({
  ok: false,
  status: 0,
  headers: new Headers(),
  text: async () => '',
  blob: async () => new Blob(),
  json: async () => null,
});

// What a proxy in front of the studio answers with while the studio restarts:
// a page of its own, never the JSON every refusal of the studio's is. The
// studio's own 502 and 503 (a microhelper's) keep their words.
const GATEWAY = new Set([502, 503, 504]);

export async function send(url, opts) {
  let res;
  try {
    // The one place `fetch` is named. Everywhere else calls this.
    res = await fetch(url, opts);
  } catch {
    // This request did not reach the studio — which is evidence about this
    // request, and only a question about the connection. ⚠️ It used to raise
    // the note itself, and nothing took the note down but the stream opening
    // again: a browser that loses one request on a connection gone stale
    // (Safari, the first after a quiet minute) said *Not connected* over a
    // stream that had never dropped. So the stream is asked instead, and it
    // is the stream that says (stream.js, doubtStream).
    doubtStream();
    return UNREACHED();
  }
  // Not the studio either, but the stream is not told: a proxy timing out one
  // long upload says nothing about the connection, and a banner set here
  // would wait for a reconnect that never comes.
  if (GATEWAY.has(res.status) && !res.headers.get('content-type')?.includes('application/json')) {
    return UNREACHED();
  }
  return res;
}

// What to tell somebody a request failed with: the studio's own words when it
// answered, else what was being tried. When it could not be reached at all,
// that comes first and what was being tried rides along in brackets — the
// trouble is the connection, never the file.
export function problem(res, fallback) {
  if (res.status !== 0) return res.body?.error ?? fallback;
  const what = fallback.replace(/\.$/, '');
  return `${NO_CONNECTION.replace(/\.$/, '')} (${what.charAt(0).toLowerCase()}${what.slice(1)})`;
}

export async function api(method, path, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await send(path, opts);
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (res.status === 401 && S.me) {
    S.me = null;
    render();
  }
  // Every caller reads `body.error` for what went wrong, so the one failure
  // that has no body still has to have a message.
  const failed = res.status === 0 ? { error: NO_CONNECTION } : parsed;
  return { status: res.status, ok: res.ok, body: failed, headers: res.headers };
}

export function say(message, bad = false) {
  S.banner = message ? { message, bad } : null;
  render();
}

/* Boot ------------------------------------------------------------------- */

const slugFromUrl = () => {
  const match = location.pathname.match(/^\/p\/([a-z0-9-]+)/);
  return match ? match[1] : null;
};

// Addresses from before the mode row (spec.md §6): `?edit=` named an editor
// and `?tab=` a rail tab. Still read, never written; `?tab=play` and any
// other stranger fall back to the game's own default.
const modeFromOld = (edit, tab) => edit ?? (tab === 'files' ? 'code'
  : tab === 'versions' ? 'versions'
    : tab === 'scoreboard' ? 'scores'
      : tab === 'achievements' ? 'achievements' : null);

// The URL is the view: which game, which mode, which file, which version — so
// what someone is looking at is always the thing they can send to somebody
// else. `file` is whichever file the mode is about: the open one under Code,
// the filter on Versions' list. One name because it is one idea.
const viewFromUrl = () => {
  const q = new URLSearchParams(location.search);
  return {
    mode: q.get('mode') ?? modeFromOld(q.get('edit'), q.get('tab')),
    file: q.get('file'), version: q.get('version'),
    // The level editor's own name for the same one thing (game-types.js).
    chat: q.get('chat'), scene: q.get('scene') ?? q.get('level'),
  };
};

// The editors that save themselves, when they hold unsaved work: on leaving a
// mode, the game, or the page (`keepalive`). The rest keep their own button.
const saveAutosaved = (opts) => Promise.all(
  editorsFor(S.project?.type).map((e) => e.saveDirty?.(opts)),
);

// An editor id the open game's type actually brings, or null.
const editorOf = (id) => (editorsFor(S.project?.type).some((e) => e.id === id) ? id : null);
export const hasEditor = (id) => editorOf(id) === id;
// A mode the open project has, or null. An unknown one in an address falls
// back to the chat rather than to an empty pane. A game's Share was one page
// until 2026-12-28 — its link is on the Overview now, with the way to its
// scores, and its achievements are a page of Edit — so an address or a
// browser that remembers it means the Overview, which has the link.
const WAS = { share: 'overview' };
const modeOf = (id) => {
  const has = (x) => modesFor(S.project).some((m) => m.id === x);
  return has(id) ? id : has(WAS[id]) ? WAS[id] : null;
};
// The editor the centre is showing, when the mode is one.
export const editorShowing = () => editorsFor(S.project?.type).find((e) => e.id === S.mode) ?? null;
// The mode on screen, as game-types.js lists it, and the tab it is in.
export const modeNow = () => modesFor(S.project).find((m) => m.id === S.mode) ?? null;
// Whether a thread is on screen: the chat mode, and in a game one of its
// rooms rather than the cards that lead to them (chat.js).
export const inRoom = () => S.mode === 'chat' && (!hasTree() || S.room);

// Which mode the centre is in, remembered per game. Leaving one is where a
// version belongs: the last lines typed go in, and then the game's pending
// commit lands (spec.md §5). Not awaited — the surface changes now, and the
// timer lands it if this did not.
//
// The game under Play hears about it after the render, from placePreview: off
// its tab it waits, paused, still loaded — so the builder's shot is the frame
// last looked at — and carries on coming back, unless it was paused by hand
// (spec.md §6). A Try is held across Play and the editor that asked for it,
// and forgotten anywhere else.
export function showMode(id) {
  const mode = modeOf(id) ?? 'chat';
  if (S.slug && S.mode !== mode) {
    saveAutosaved().then(() => commitNow());
  }
  S.mode = mode;
  S.menu = null;
  if (S.slug) prefs.set(`mode-${S.slug}`, mode);
  if (S.player.trying && ![S.player.trying.mode, 'play'].includes(mode)) S.player.trying = null;
}

// Scores and Achievements show what the public holds, so arriving at either
// reads it: the scores, fresh every time because the public posts while the
// studio idles, and the achievements.
export async function loadShare() {
  await loadScores();
  if (!S.achievements || S.achievements.grown) await loadAchievements();
}

// The game owes history whatever has been saved since its last version
// (spec.md §5). Said on the way out — of the game, the editor, a scene, the
// tab — so a version is where the work stopped rather than 45 seconds later.
// `keepalive` is for the tab closing, where a plain fetch is cancelled.
export function commitNow(slug = S.slug, { keepalive = false } = {}) {
  // An archived game owes nothing — archiving landed it — and refuses the ask.
  // Nor does a chat or a gallery, which has no tree to commit (a 409).
  if (!slug || S.project?.archived || !hasTree()) return Promise.resolve();
  return send(`/api/projects/${slug}/commit`, { method: 'POST', keepalive })
    .catch(() => { /* the idle timer lands it if this did not */ });
}

// One ··· per thing (spec.md §6): the button, and while it is open, its menu
// — items in one order, each `{text, onPick, danger?, title?}`, with anything
// the reader may not press left out by the caller rather than greyed here.
// Which one is open is `S.menu`, keyed by the thing, so a render keeps it;
// the listener at the foot of this file closes it on a click anywhere else.
// Clicks stop here: the row a ··· sits in usually opens something on a click.
//
// One menu wears another face: Shape, among Test's controls, which opens the
// list of shapes to try the game in — `face` is its class and what it shows,
// and there an item can be `on`, the one chosen, and carry a `sub` saying
// what it is.
// ⚠️ Every red thing asks first (Dann, 2027-01-01; CLAUDE.md, *destructive
// actions confirm first*). One that opens a question of its own says so by
// ending on an ellipsis — *Delete…* — and is left alone; any other red item
// is asked about here, in one dialog (dialogs.js, `sure`), so a new one
// cannot forget to. `sure` is the same for a red button that is not in a
// menu: what it is called, what it will mean, and what to do on a yes.
export function sure(text, act, words = null) {
  S.dialog = {
    kind: 'sure', text, act, words,
  };
  render();
}

export function more(key, items, { label = 'More', small = true, face = null } = {}) {
  // What it will mean is the item's own hover line, when that is one line:
  // three lines are a hover's shape, and read as nonsense run together.
  const list = items.filter(Boolean).map((item) => (item.danger && !item.text.endsWith('…')
    ? { ...item, onPick: () => sure(item.text, item.onPick, item.title?.includes('\n') ? null : item.title ?? null) } : item));
  if (list.length === 0) return null;
  const open = S.menu === key;
  const button = h('button', {
    class: `${face ? face.class : `icon more-dots${small ? ' tiny' : ''}`}${open ? ' on' : ''}`,
    text: face ? null : '···',
    // A face says what it is in its own words; a ··· has none of its own.
    title: label, 'aria-label': face ? null : label,
    'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false',
    onclick: (e) => {
      e.stopPropagation();
      S.menu = open ? null : key;
      menuOpenedAt = performance.now();
      render();
    },
  }, face?.kids);
  const menu = open ? h('div', { class: 'menu', role: 'menu' }, list.map((item) => h('button', {
    class: `menu-item${item.danger ? ' danger' : ''}${item.on ? ' on' : ''}`,
    text: item.text, title: item.title, role: 'menuitem', 'aria-current': item.on ? 'true' : null,
    onclick: (e) => { e.stopPropagation(); S.menu = null; return item.onPick(); },
  }, item.sub ? h('span', { class: 'menu-sub', text: item.sub }) : null))) : null;
  if (menu) placeMenu(button, menu);
  return h('div', { class: 'more' }, button, menu);
}

// A menu is fixed to the viewport and put beside its button once both are on
// screen: inside a scrolling list an absolutely placed menu is clipped by the
// list, and a row near the foot of the pane opens upward instead of into the
// fold. Hidden until placed, so it never flashes at the corner first.
let menuOpenedAt = 0;
// The reaction palette is placed the same way, for the same reason: inside
// the thread it was cut off over the first message, where nothing scrolls.
export function placeMenu(button, menu) {
  requestAnimationFrame(() => {
    if (!button.isConnected || !menu.isConnected) return;
    const r = button.getBoundingClientRect();
    const height = menu.offsetHeight;
    const below = r.bottom + 4 + height <= window.innerHeight;
    menu.style.top = `${below ? r.bottom + 4 : Math.max(4, r.top - 4 - height)}px`;
    // Its right edge under the button's, unless that runs off the left of the
    // window — the game's ··· sits at the left of the bar on a phone.
    const width = menu.offsetWidth;
    menu.style.left = `${Math.max(4, Math.min(r.right - width, window.innerWidth - 4 - width))}px`;
    menu.style.right = 'auto';
    menu.classList.add('placed');
  });
}

// A pill pressed. Held and awaited: Share reads before it shows, and a render
// on the way there would write the mode's address without what it is about.
// ⚠️ The promise goes all the way up to the onclick (see syncUrl).
export async function openMode(id) {
  if ((modeOf(id) ?? 'chat') === S.mode) return homeMode();
  // Leaving a mode closes its file, through the question the ✕ asks: answer
  // it no and you stay where you were. A file is a mode's, never a game's —
  // left open behind another, it was read again on every change to it, and
  // said so from under a chat when the studio could not be reached.
  if (S.open) return closeOpenFile(() => openMode(id));
  await urlAs('hold', async () => {
    showMode(id);
    // A room come back to is the chat opened: what was waiting in it has
    // been seen. Without this its mark — on the tab and on the sidebar's row
    // — came back every time another mode was up, in a gallery most of all,
    // which opens on itself rather than on its room.
    if (inRoom()) readChat();
    // A gallery's Share is its link, which came with the gallery.
    if (['achievements', 'scores'].includes(S.mode)) await loadShare();
    if (S.mode === 'versions' && historyNeedsLoad(null)) await loadHistory(null);
    // Edit's last card shows the newest few: asked for and never waited
    // for, so the page is up first and the card fills in (versionsForEdit).
    versionsForEdit();
    // The same of what the Overview adds to what came with the game.
    overviewNeeds();
    // Questions is the quiz file: arriving opens it.
    if (S.mode === 'quiz') await openQuiz();
    if (S.mode === 'controls') await openControls();
  });
  render();
}

// The newest versions, for the card at the end of Edit (edit.js). ⚠️ Not
// awaited: on the Overview the card was absent until the log came back, a
// few seconds on a game with a long history, and a page that waits for its
// last card is a page that is late (Dann, 2027-01-01). The card is there at
// once and fills in when this lands, which renders for itself.
function versionsForEdit() {
  if (S.mode === 'edit' && hasTree() && historyNeedsLoad(null)) loadHistory(null);
}

// ⚠️ The pill you are on, pressed again, is the way back to how that mode
// opens, with nothing in it chosen (spec/ §17): no file, no gallery thing, no
// diff, no verb, the first scene, no point or body picked. Questions and
// Touch are a file each, so there the file stays and only what is chosen in
// it goes.
async function homeMode() {
  const editor = editorShowing();
  if (editor?.home) editor.home();
  else editor?.applyView?.(null);
  if (S.open && !['quiz', 'controls'].includes(S.mode)) await closeOpenFile();
  // Chat pressed from inside a room is the way back to the cards.
  if (S.mode === 'chat' && hasTree()) S.room = false;
  S.galleryOpen = null;
  S.galleryDesign = false;
  S.photo = null;
  S.controlsVerb = null;
  S.controlsKey = null;
  S.receipt = null;
  S.pieceOpen = null;
  if (S.mode === 'versions' && (S.diff || S.historyPath)) {
    S.diff = null;
    await loadHistory(null);
  }
  render();
}

// The inverse of applyView, and written in the same two branches so the pair
// can be read against each other.
function urlNow() {
  if (S.wardrobe) return '/wardrobe';
  if (S.person) return `/people/${S.person.id}`;
  if (S.decorations) return '/decorations';
  // Nothing open is one of the four places, and Games is the front door.
  if (!S.slug) return S.place === 'games' ? '/' : `/${S.place}`;
  const q = new URLSearchParams();
  // What the centre shows. A mode other than the chat, and what it is about —
  // the story's scene when it is not the first, Code's open file, Share's
  // filter and version; or which conversation, unless it is the one the
  // project opens on — a link to a game means its front door, and a chat is a
  // place inside it. Never both: a mode stands in front of whichever chat was
  // open, so Back to the chat is the address without ?mode=.
  if (S.mode !== 'chat') {
    q.set('mode', S.mode);
    const scene = editorShowing()?.view?.();
    if (scene) q.set(editorShowing().viewParam ?? 'scene', scene);
    if (['code', 'pics', 'hear'].includes(S.mode) && S.open) q.set('file', S.open.path);
    if (S.mode === 'versions') {
      if (S.historyPath) q.set('file', S.historyPath);
      if (S.diff) q.set('version', S.diff.sha);
    }
  } else if (S.chat && (hasTree() ? S.room : S.chats.length > 1 && S.chat.id !== S.chats[0].id)) {
    // A game's chat without one is the cards that lead to its rooms, so a
    // room there is always named.
    q.set('chat', String(S.chat.id));
  }
  const query = q.toString();
  return `/p/${S.slug}${query ? `?${query}` : ''}`;
}

// How render() writes the address. `push` — the default — is a navigation and
// gets an entry of its own. `replace` is for bringing the state into line with
// an address the browser already has: the first load, Back, a reopen nobody
// navigated to. `hold` is for a click that passes through a state on its way
// to another, where only where it ends up is somewhere to come back to.
let urlMode = 'push';
let urlModeToken = null;

// ⚠️ The mode is one global held across an await, so two of these can overlap
// — a Back pressed while a click is still working. Whoever set it last owns
// it, and only that one puts it back; restoring a saved value instead let an
// inner call finish first and leave `hold` standing, after which nothing ever
// wrote the address again. Going back to the default cannot get stuck: the
// worst an overlap costs now is one entry too many.
export async function urlAs(mode, fn) {
  const token = {};
  urlMode = mode;
  urlModeToken = token;
  try {
    await fn();
  } finally {
    if (urlModeToken === token) {
      urlMode = 'push';
      urlModeToken = null;
    }
  }
}

// Written from the state by render(), so no click has to remember to do it,
// and only when it differs — a streaming reply renders many times a second,
// and browsers throttle a history call made that often.
function syncUrl() {
  // ⚠️ Nothing is written before there is a session to write about: signed
  // out, S.slug is null, and rewriting the URL to / would throw away the deep
  // link somebody followed before they had finished answering the sign-in
  // form. render() returns early in that state too — this is the rule stated
  // where it can be read rather than left to the order of two statements.
  if (!S.me || S.loading || urlMode === 'hold') return;
  // A dialog is a decision in progress, not a view to link to. Holding the
  // address until it is answered is what keeps a Back out of unsaved work from
  // overwriting the entry it was going to: refuse the close and the file's own
  // address comes back as a new entry, accept it and the address that is
  // already there was right all along.
  if (S.dialog) return;
  const url = urlNow();
  if (url === location.pathname + location.search) return;
  // An entry per file, tab and version, so Back walks back through them the
  // way it walks back through games.
  if (urlMode === 'replace') history.replaceState({}, '', url);
  else history.pushState({}, '', url);
}

// Put the centre where a URL says, and take away what it does not say — Back
// out of a file has to close it. Every part is optional, and a part that is
// no longer there — a deleted file, a commit off the end of the list — simply
// does not open; the rest of the view still arrives.
async function applyView({
  mode, file, version, chat, scene,
}) {
  // The mode first: it is the only part of the view a chat-kind project has,
  // and switching it replaces the thread the rest of this is arranged around.
  // A mode other than the chat stands in front of whichever chat is open and
  // leaves it alone; the chat mode's chat is the address's, else the one the
  // project opens on.
  const want = modeOf(mode) ?? 'chat';
  // Back out of a mode closes its file too — unless there is unsaved text in
  // it, which is never thrown away without the question, and a Back cannot
  // stop to ask one. It waits behind until its mode comes back.
  if (S.open && want !== S.mode && !S.open.dirty) await closeOpenFile();
  if (want === 'chat') {
    const named = chat !== null && chat !== undefined;
    const wanted = named ? Number(chat) : S.chats[0]?.id;
    // In a game the address without a chat is the cards, and whichever room
    // was last open waits behind them as it was.
    if (hasTree() && !named) S.room = false;
    else {
      const there = inRoom();
      S.room = true;
      if (wanted && wanted !== S.chat?.id) await openChat(wanted);
      // Back to the room is opening it too (openMode).
      else if (!there) readChat();
    }
  }
  showMode(want);
  // The scene the address names, else the first: a missing ?scene= is the
  // address talking, the same as a missing ?file=. Undefined is no address at
  // all — a game opened from the sidebar — and leaves the reader where the
  // story was loaded, parked edits and their place included.
  if (scene !== undefined) editorShowing()?.applyView?.(scene);
  if (!hasTree()) return;
  const path = file ?? null;
  if (want === 'versions') {
    if (historyNeedsLoad(path)) await loadHistory(path);
    if (version !== (S.diff?.sha ?? null)) {
      // Arriving at a version is arriving at its row, which a link can drop
      // you thirty rows above.
      if (version) await loadDiff(version, { goTo: true });
      else S.diff = null;
    }
  } else if (want === 'edit') {
    versionsForEdit();
  } else if (want === 'overview') {
    overviewNeeds();
  } else if (want === 'achievements' || want === 'scores') {
    await loadShare();
  } else if (want === 'code' || want === 'pics' || want === 'hear') {
    // Back is a way out of a file as much as into one, and either way it goes
    // through the same question the ✕ asks when there is unsaved work. Answer
    // that no and the file stays open, so the next render puts its own address
    // back — a duplicate entry is a smaller price than losing what was typed.
    if (path && path !== S.open?.path) await chooseFile(path);
    else if (!path && S.open) closeOpenFile();
  } else if (want === 'quiz') {
    // The mode is the file.
    await openQuiz();
  } else if (want === 'controls') {
    await openControls();
  }
  render();
}

// Back, and the first load. Same game means the mode, the chat and the open
// file move on their own rather than the project being fetched again:
// openProject clears the pins, the open traces and anything mid-stream,
// which is far too much to throw away for a Back that only closed a file.
// One at a time. Two Backs pressed quickly both fetch, and interleaved they
// can settle in the other order — leaving the pane showing the address
// before last. Queued, the last address applied is the one showing.
let following = Promise.resolve();

const followUrl = () => {
  following = following.then(() => urlAs('replace', async () => {
    if (location.pathname === '/wardrobe') {
      if (!S.wardrobe) await openWardrobe();
      return;
    }
    const person = Number(location.pathname.match(/^\/people\/(\d+)$/)?.[1]);
    if (person) {
      if (S.person?.id !== person) await openPerson(person);
      return;
    }
    if (location.pathname === '/decorations') {
      if (!S.decorations) await openDecorations();
      return;
    }
    const place = location.pathname.slice(1);
    if (isPlace(place) && place !== 'games') {
      await openPlace(place);
      return;
    }
    const slug = slugFromUrl();
    // `/` is Games: on a phone the sidebar is over it to begin with
    // (openProject), which is where everything starts from.
    if (!slug) S.place = 'games';
    const view = viewFromUrl();
    if (slug && slug === S.slug && !S.wardrobe && !S.person && !S.decorations) await applyView(view);
    else await openProject(slug, { view });
  }));
  return following;
};

// Called by the shell rather than on the way in (index.html). ⚠️ Importing
// this file must not start the studio: a module that asks the server who you
// are and opens a stream the moment it is loaded cannot be imported by
// `npm test`, and that is what keeps every render function in here untested.
// The rest of what this file does at import — a listener, an iframe, reading
// what this browser remembers (`prefs`) — a fake DOM can stand in for; a
// fire cannot.
export async function start() {
  const me = await api('GET', '/api/me');
  // A studio that cannot be reached is not a studio you are signed out of, and
  // the sign-in form on its own says the wrong thing.
  if (me.status === 0) S.authError = problem(me, 'Could not load the studio.');
  if (me.ok) {
    S.me = me.body;
    await Promise.all([loadProjects(), loadAgents(), loadPeople(), loadPlaytimes(), loadPlaying()]);
    connectStream();
    // A notification pressed while the studio was already open arrives as a
    // message from the worker, and it has to be listened for before one can.
    listenForNotifications();
    renewPush();
    await followUrl();
    // Asked on the way in and never waited for: asking is what settles a
    // quest, so this is also when one done since last time is paid.
    loadQuests();
  }
  // In replace mode: nothing was written while S.loading held syncUrl off, so
  // this is the render that first writes the address — and an address arrived
  // at is never a new entry. Otherwise a link whose parameters were in another
  // order, or named a file that has since gone, would be canonicalised into a
  // second entry and Back could not leave the studio.
  await urlAs('replace', async () => {
    S.loading = false;
    render();
  });
}

export async function loadProjects() {
  const res = await api('GET', '/api/projects');
  if (res.ok) {
    S.projects = res.body;
    syncDressing();
  }
}

// Every playtime coming in the studio, soonest first (server/playtimes.js,
// comingPlaytimes): what the sidebar lists, which is about you and not about
// the game that is open.
export async function loadPlaytimes() {
  const res = await api('GET', '/api/playtimes');
  if (res.ok) S.playtimes = res.body;
}

// Who is playing together now: every room somebody is in, with who and the
// room's link (GET /api/playing) — the sidebar's *Playing now*. Asked again
// when the stream says somebody came or went (`playing.changed`); rooms are
// the studio's memory and nothing of them is a row. An ask that fails leaves
// the list as it was.
export async function loadPlaying() {
  const res = await api('GET', '/api/playing');
  if (res.ok) S.playing = res.body;
}

// One game's, replaced whole — by the answer to a press, or by the stream —
// in the studio's list and, when it is the game open, on its Overview.
export function setPlaytimes(slug, playtimes) {
  const name = S.projects.find((p) => p.slug === slug)?.name ?? slug;
  S.playtimes = [...S.playtimes.filter((x) => x.slug !== slug), ...playtimes.map((x) => ({ ...x, slug, name }))]
    .sort((a, b) => a.at.localeCompare(b.at));
  if (S.slug === slug && S.project) S.project.playtimes = playtimes;
}

export async function loadAgents() {
  const res = await api('GET', '/api/agents');
  if (res.ok) S.agents = res.body;
}

// Your own numbers, re-read after a reply that was billed to you. `/api/me`
// carries what you may spend in a day and what you have spent of it, so the
// warning under a reply is drawn from your own row and never from anybody
// else's — an allowance is not a thing to show the room.
export async function loadMe() {
  const res = await api('GET', '/api/me');
  if (res.ok) S.me = res.body;
}

// How close you are to your own daily limit, or null when there is nothing to
// say: no allowance, or not near it yet. Within a tenth of it is the line —
// far enough out that there is time to finish a thought.
export function nearQuota() {
  const limit = S.me?.daily_tokens;
  if (!limit) return null;
  const spent = S.me.spent_today ?? 0;
  const left = Math.max(0, limit - spent);
  if (left > limit * 0.1) return null;
  return { spent, limit, left };
}

// The address is render()'s to write — opening a game only sets the state.
// Wrap the call in urlAs('replace', …) when it is not a navigation.
// ⚠️ `paint: false` is for leaving a project on the way to a page that is not
// a place's — your wardrobe, somebody's page, the tree: with nothing open the
// centre is a place's cards, and painting them for the moment before the page
// arrives was a menu flashing up on every press of your own face.
export async function openProject(slug, { view = null, paint = true } = {}) {
  // Wherever this goes, it is out of the wardrobe — and a piece half drawn
  // there goes with it, before anything below asks the canvas to save. Out of
  // somebody's page too.
  closeWardrobe();
  closePerson();
  closeDecorations();
  // The names in the menu are this game's; the words under it are not even
  // the same words any more.
  closeAtMenu();
  // Story lines typed in the last two seconds go in now — the autosave is
  // that far behind the typing. Colours changed in the editor belong to the
  // game being left, so they go in before the slug does — and then the game's
  // version lands, with them in it.
  await saveAutosaved();
  await flushPalette();
  await commitNow(S.slug);

  // ⚠️ The next one is asked for before anything of this one is put away. A
  // project that would not open — a dead link, no connection — used to leave
  // the one behind it half closed: its editors emptied and its mode moved, so
  // Write said *Reading the story…* until the game was opened again.
  // Which conversation to open in: the one the address names, else the one
  // you were last in here, else the one the project opens on. A remembered id
  // that no longer exists falls back the same way, because the server answers
  // 404 and the retry carries no chat at all.
  let res = null;
  if (slug) {
    const wanted = view?.chat ?? prefs.get(`chat-${slug}`, null);
    res = await api('GET', `/api/projects/${slug}${wanted ? `?chat=${wanted}` : ''}`);
    if (res.status === 404 && wanted) res = await api('GET', `/api/projects/${slug}`);
    if (!res.ok) {
      say(res.status === 404 ? 'That game does not exist.' : problem(res, 'Could not open that game.'), true);
      return;
    }
  }

  // Half-typed text belongs to the game it was typed in, so it is parked
  // here on the way out and put back on the way in. What an editor still
  // holds unsaved — a save that failed, an edit made while the next game was
  // being asked for — is parked against the game being left too, and put
  // back on return while the file is still the one it was made on.
  if (S.slug) S.unsent.set(S.slug, composerBox.value);
  // Leaving is having been in it until now: what changes in it after this
  // is what Lately takes a press on it to (sidebar.js, changeIn).
  if (S.slug && S.slug !== slug) stampOpened(S.slug);
  composerBox.value = slug ? (S.unsent.get(slug) ?? '') : '';
  for (const e of editorsFor(S.project?.type)) e.park?.();
  parkAchievements();

  // The centre pane's mode and the two editors' state are the game's; all are
  // settled again below for the one being opened.
  S.mode = 'chat';
  S.menu = null;
  for (const e of allEditors()) e.reset?.();
  S.achievements = null;
  // Another game starts its preview running; the same one opened again —
  // Make it, another tab's change — keeps what it was doing.
  if (slug !== S.slug) S.player = { paused: false, speed: 1, robot: false, trying: null, broke: null };

  if (!slug) {
    // No game open is a place's page, on a phone as anywhere (places.js):
    // the centre is never empty now, so it is never the sidebar by default —
    // that is behind the bar's menu button.
    S.narrowPane = 'chat';
    S.slug = null;
    S.project = null;
    S.files = [];
    S.errors = [];
    S.open = null;
    S.palette = null;
    // The picture behind the conversation just left is let go.
    syncDressing();
    S.live = new Map();
    S.pending = new Map();
    S.receipt = null;
    S.pieceOpen = null;
    if (paint) render();
    return;
  }
  S.slug = slug;
  S.project = res.body;
  // Opened is been in: what keeps it in the sidebar's Lately (sidebar.js).
  stampOpened(slug);
  S.chats = res.body.chats ?? [];
  S.chat = res.body.chat ?? null;
  if (S.chat) prefs.set(`chat-${slug}`, S.chat.id);
  // Which mode the centre opens in: the address if it says — a mode by name,
  // or a chat, which is the chat mode — else what is remembered for this game,
  // else the type's first editor for a game that has one and the chat for a
  // game that does not. Settled before the first paint, so the address written
  // then is the one that stays rather than one entry on the way to it.
  const remembered = prefs.get(`mode-${slug}`, null);
  // A gallery opens on itself, the way a game with an editor opens on it —
  // an editor whose file the game still has (firstEditor).
  const first = res.body.kind === 'gallery' ? 'gallery' : firstEditor(res.body.type, res.body.files ?? []);
  const mode = view?.mode ?? (view?.chat !== null && view?.chat !== undefined
    ? 'chat'
    : (remembered ?? first ?? 'chat'));
  // ⚠️ The files before the mode: a library among them can bring an editor
  // (game-types.js, editorsFor), and a mode this game has is asked of them.
  S.files = res.body.files;
  S.mode = modeOf(mode) ?? 'chat';
  S.galleryOpen = null;
  S.photo = null;
  S.errors = res.body.errors ?? [];
  S.pinned = new Set();
  S.open = null;
  S.pick = null;
  S.history = [];
  S.scores = null;
  // Cleared as well as the list: a path from the game you just left would
  // filter this game's history by a file it may not even have.
  S.historyPath = null;
  S.diff = null;
  S.historyStale = false;
  // What an agent is saying right now exists nowhere but this tab, so leaving
  // a game must not throw it away: the live buffers are per game, the stream
  // keeps filling them while you are elsewhere, and coming back picks this
  // game's up again. Kept traces are bounded and keyed by message id, so they
  // survive the switch the same way.
  S.live = liveMapFor(slug, S.chat?.id);
  S.pending = pendingMapFor(slug, S.chat?.id);
  S.autoscroll = true;
  // A game's chat opens on its cards unless the address names a room; a chat
  // project and a gallery have the one, and are in it.
  S.room = res.body.kind !== 'game' || (view?.chat !== null && view?.chat !== undefined);
  // Opening a room is reading it. Behind another mode, or behind the cards,
  // it is not on screen, so its marks wait until it is.
  if (inRoom()) readChat();
  S.palette = null;
  // The last project's colours off too: a game puts its own back from
  // config/look.js below, a gallery from its row, and a chat wears none.
  S.look = {};
  // What this one wears where only an open project is seen — the picture
  // behind its conversation, an archived one's hero — is asked for, and the
  // last one's let go (dressing.js). Its card's and its row's it has already.
  syncDressing();
  // An open receipt belongs to a message in the game being left, and so
  // does an open piece on a plan card.
  S.receipt = null;
  S.pieceOpen = null;
  // And so does an open verb in Controls, and any question it was asking.
  S.controlsVerb = null;
  S.controlsKey = null;
  render();
  // The best score is on the preview now, so it is fetched with the game
  // rather than when the Scoreboard tab is opened. One small request, and the
  // tab still refetches on its own — the public posts while the studio idles.
  // The game's own four colours come out of config/look.js in the same
  // breath: the studio wears them from the first paint, not from whenever a
  // picture is opened.
  // A gallery's colours came with it.
  if (S.project.kind === 'gallery') wearLook();
  if (hasTree()) {
    await loadScores();
    if (!S.achievements || S.achievements.grown) await loadAchievements();
    await loadPalette();
    // And the story, when this game has the editor for it — before applyView,
    // so ?edit= and ?scene= have something to land on.
    for (const e of editorsFor(S.project?.type)) await e.load?.();
    render();
  }
  // A game remembered on Share has to fetch what Share shows now. Waiting for
  // the next click is what made the list look empty until you left it and
  // came back.
  // ⚠️ The chat is named explicitly, whatever the view says: it was settled
  // above, and applyView reads a missing chat as "the one the project opens
  // on". Left out, this call undid the remembered chat a beat after opening
  // it — the game appeared in the conversation you left it in and then
  // switched itself to Humans only. Back and Forward still reset, because
  // there the missing chat is the address talking. The mode is named for the
  // same reason.
  await applyView({
    ...(view ?? {}), chat: S.room ? S.chat?.id : null, mode: S.mode, scene: view?.scene,
  });
}

window.addEventListener('popstate', followUrl);

/* Render: sign in --------------------------------------------------------- */

function renderAuth() {
  const email = h('input', { type: 'email', autocomplete: 'username', id: 'email' });
  const password = h('input', { type: 'password', autocomplete: 'current-password', id: 'password' });
  const submit = async (event) => {
    event.preventDefault();
    S.authError = null;
    const res = await api('POST', '/api/login', {
      email: email.value, password: password.value,
    });
    if (res.ok) {
      S.loading = true;
      render();
      await start();
      return;
    }
    S.authError = problem(res, 'Could not sign in.');
    render();
  };

  return h('div', { class: 'auth-page' },
    h('form', { class: 'auth-card', onsubmit: submit },
      h('h1', { class: 'auth-title' }, wordmark('UNBRIDLED', 'JOY')),
      h('p', { class: 'auth-tag', text: 'Build games with your helpers.' }),
      h('label', { for: 'email', text: 'Email' }), email,
      h('label', { for: 'password', text: 'Password' }), password,
      S.authError && h('p', { class: 'error', text: S.authError }),
      h('div', { class: 'row' }, h('button', { class: 'filled', type: 'submit', text: 'Sign in' })),
      h('p', { class: 'auth-note', text: 'Ask whoever runs the studio to make you an account.' }),
    ),
  );
}

/* Render: Play — the preview ------------------------------------------------ */

// ⚠️ The game must not restart on every render. render() rebuilds the whole
// tree, and an <iframe> reloads the moment it leaves the document — so while
// the frame lived in the tree, every render was a reload: a banner arriving
// and leaving six seconds later, a line typed in the story editor, a file
// opened, all restarted the game (spec.md §17). So the one frame is appended
// to the body once and never moved. Play holds a placeholder of its size, and
// the frame is a fixed box laid over the placeholder's rectangle — measured
// again after every render, on resize and on any scroll — and hidden while
// the placeholder is hidden or gone. Off Play it stays loaded, paused
// (showMode), so the builder's shot is still there to take; it is unloaded
// (about:blank) only when no game is open.
const previewFrame = h('iframe', { class: 'preview-frame live', title: 'Game preview' });
document.body.append(previewFrame);
let previewSlot = null;
let previewSrc = '';

// The live preview's window, for the one thing anybody outside here needs of
// it: asking the game inside for a frame (telemetry.js). Null while it is
// unloaded — no game open.
export const previewWindow = () => (
  previewSrc && previewSrc !== 'about:blank' ? previewFrame.contentWindow : null
);

// Only an address that changed is set, so only a nonce bump — a commit — or
// a different game reloads the frame.
function showPreview(url) {
  if (previewSrc === url) return;
  previewSrc = url;
  previewFrame.src = url;
}

// The shapes the game can be tried in. A game decides its own size from the
// window it is given (studio/screens.js, Screens.fit), so the only way to find
// out what it does on a phone held upright is to give it that window — which
// is what these are. Named by the thing rather than the ratio: the numbers are
// in the title, where somebody who wants them will look.
export const PREVIEW_SHAPES = [
  { id: 'normal', label: 'Normal', title: '4 by 3, the shape it opens in', ratio: 4 / 3 },
  { id: 'wide', label: 'Wide', title: '16 by 9 — a laptop, or a phone held sideways', ratio: 16 / 9 },
  { id: 'phone', label: 'Phone', title: '9 by 16 — a phone held upright', ratio: 9 / 16 },
  { id: 'square', label: 'Square', title: 'As tall as it is wide', ratio: 1 },
];

const previewShape = () => PREVIEW_SHAPES.find((s) => s.id === S.previewShape) ?? PREVIEW_SHAPES[0];

// What Play keeps of its own height for the controls and the note under the
// game, so the game is as big as the pane allows with its foot still showing:
// the big pause button and a row of tools, a picture over a word each
// (preview.css).
const FOOT_ROOM = 140;
// How much of Play the game and its foot take with the tweaks under them,
// where Play is too narrow to put them beside (preview.css): the rest is the
// tweaks', so a number can be tried with the game still on screen.
const GAME_SHARE = 0.55;

// Whether Play is on screen: its mode, and its pane showing — on a phone the
// list can be up instead, the centre under display:none. The game runs only
// while it is (preview-player.js, settle), so a hidden one is never heard, or
// played by the robot, unseen. Scrolling Play is not this: the placeholder
// keeps its size, and while the game is scrolled wholly out of sight its frame
// is hidden (below) and the browser stops handing it frames by itself.
let playShown = false;
export const playOnScreen = () => playShown;
const seen = (on) => {
  if (on === playShown) return;
  playShown = on;
  settlePlayer();
};

function placePreview() {
  const slot = previewSlot?.isConnected ? previewSlot : null;
  // A placeholder under display:none measures as nothing, so a hidden
  // placeholder is a hidden frame: hidden, never unloaded, exactly as the
  // frame in the tree used to be.
  if (!slot) { seen(false); previewFrame.style.display = 'none'; return; }
  // The chosen shape, as big as Play's width and height allow. The height
  // goes on the placeholder so the layout keeps room for it;
  // the width goes on the wrap as a variable, so the foot under the frame is
  // exactly as wide as the frame — a bar wider than the game it belongs to
  // reads as a bar belonging to something else.
  //
  // ⚠️ Both writes are guarded: this runs on every scroll event in the
  // window, and writing a style before reading a rectangle is a forced reflow
  // each time if the value never changes.
  const { ratio } = previewShape();
  const room = slot.getBoundingClientRect().width;
  const scroller = slot.closest('[data-scroll]');
  // The tweaks put away take no room, at either width.
  const split = slot.closest('.play-split.has-tweaks:not(.tweaks-shut)');
  const pane = split && getComputedStyle(split).flexDirection === 'column'
    ? split.clientHeight * GAME_SHARE
    : scroller?.clientHeight ?? window.innerHeight;
  const tall = `${Math.round(Math.max(120, Math.min(room / ratio, pane - FOOT_ROOM)))}px`;
  if (slot.style.height !== tall) slot.style.height = tall;
  const box = slot.getBoundingClientRect();
  seen(box.width > 0 && box.height > 0);
  const wide = `${Math.round(Math.min(box.width, box.height * ratio))}px`;
  const wrap = slot.parentElement;
  if (wrap && wrap.style.getPropertyValue('--frame-w') !== wide) {
    wrap.style.setProperty('--frame-w', wide);
  }
  // The game's side of Play scrolls — under a long list of problems — and the
  // frame is fixed, so it is cut to the scroller's box: uncut, it slid up over
  // the pills and the bar with the placeholder and took their clicks. A
  // clip-path clips the pointer too.
  const view = scroller?.getBoundingClientRect();
  const above = view ? Math.max(0, Math.round(view.top - box.top)) : 0;
  const below = view ? Math.max(0, Math.round(box.bottom - view.bottom)) : 0;
  const shown = box.width > 0 && box.height > above + below;
  previewFrame.style.display = shown ? '' : 'none';
  if (!shown) return;
  Object.assign(previewFrame.style, {
    top: `${box.top}px`,
    left: `${Math.round(box.left + (box.width - parseFloat(wide)) / 2)}px`,
    width: wide,
    height: `${box.height}px`,
    clipPath: above || below ? `inset(${above}px 0 ${below}px 0)` : '',
  });
}

// The frame's place on a page that is not Test — the Wizard's small player
// (wizard.js). The same one frame, laid over this box as it is over Test's,
// as big as the box's own width lets it be; and since the game runs while
// its place is on screen (playOnScreen), it runs here too.
export function previewPlace() {
  previewSlot = h('div', { class: 'preview-frame slot' });
  return previewSlot;
}

// After a render: the open game's wrapper loaded whether or not Play is on
// screen — off it the game waits, paused — and nothing at all without one.
// The address is the game's and a version, nothing more: "Try this scene"
// goes through the preview player's State (preview-player.js, tryFrom).
function settlePreview() {
  showPreview(hasPreview() ? `${S.project.play_url}_studio.html?v=${S.previewNonce}` : 'about:blank');
  placePreview();
  // The other thing laid over the tree rather than in it: a notice appearing
  // over the composer moves the box the @ menu is sitting on.
  placeAtMenu();
}
window.addEventListener('resize', placePreview);
document.addEventListener('scroll', placePreview, true);

// Play (spec.md §6): the game as big as the pane allows in the shape
// chosen, its controls under it, what it reported, then the tweaks — its
// tuning files as fields that go into the running game and nowhere else until
// saved (tweaks.js). The game's side and the tweaks' each scroll on their
// own, on the game's own loud surface: this is where the game is.
//
// The frame loads the studio's wrapper — the game's own index.html with the
// reporter injected — while Open, and everyone playing, gets the untouched
// page. That is why no game carries a script tag for this and why every game
// already reports.
function renderPlayMode() {
  const best = bestScore();
  // The frame's place in the tree: a box of its size the live frame is laid
  // over (placePreview, above).
  previewSlot = h('div', { class: 'preview-frame slot' });
  // The tweaks are beside the game where Play is wide enough and under it
  // where it is not (preview.css), each side scrolling on its own, so the
  // number being tried and the game taking it are on screen together. Beside,
  // they can be put away for a bigger game; under, that gains nothing, so the
  // button that does it is only there beside.
  const tweaks = renderTweaks();
  const shut = Boolean(tweaks) && S.tweaksShut;
  return h('div', { class: 'play-mode' }, h('div', {
    class: `play-split${tweaks ? ' has-tweaks' : ''}${shut ? ' tweaks-shut' : ''}`,
  },
  h('div', { class: 'play-game scroll', 'data-scroll': 'play' },
    h('div', { class: 'preview-wrap' },
      previewSlot,
      h('div', { class: 'preview-foot' },
        // The preview is its own player (preview-player.js): its clock is the
        // studio's to stop, and nothing it scores reaches a board.
        ...renderPlayerControls(),
        tweaks ? tool('tweaks', 'Tweaks', {
          on: !shut,
          title: shut ? 'Put the tweaks back beside the game' : 'Put the tweaks away, for a bigger game',
          onclick: () => {
            S.tweaksShut = !shut;
            prefs.set('tweaks-panel', S.tweaksShut ? 'shut' : 'open');
            render();
          },
        }) : null,
        // The shape to try the game in, the one it is in now lit.
        more('preview', PREVIEW_SHAPES.map((shape) => ({
          text: shape.label,
          title: shape.title,
          on: shape.id === previewShape().id,
          onPick: () => {
            S.previewShape = shape.id;
            prefs.set('preview-shape', shape.id);
            render();
          },
        })), {
          label: 'What shape to try the game in',
          face: { class: 'tool', kids: [icon('shape', 22), h('span', { text: 'Shape' })] },
        }),
        h('a', {
          class: 'tool', href: S.project.play_url, target: '_blank', rel: 'noreferrer',
          title: 'Play it in its own tab',
        }, icon('open', 22), h('span', { text: 'Open' })),
        h('div', { class: 'spacer' }),
        best === null ? null : h('span', { class: 'best', text: `BEST ${showScore(best)}` })),
      // Said once, under the game, because a maker testing the board will
      // otherwise wonder where their score went — unless the robot has just
      // broken the game, which matters more.
      renderRobotNote() ?? h('p', {
        class: 'hint muted preview-note',
        text: 'The preview is its own player: its scores and achievements never count.',
      }),
      renderProblems(),
      renderMoments())),
  tweaks));
}

// The centre's body for every mode but the chat, whose thread and composer
// are chat.js's. An editor is its type's; Code is the file list with the open
// file's editor under it; Share is a page; Play is the game.
export function renderModeBody() {
  const editor = editorShowing();
  if (editor) return editor.render();
  if (S.mode === 'overview') return renderOverview();
  if (S.mode === 'wizard') return renderWizard();
  if (S.mode === 'edit') return renderEdit();
  if (S.mode === 'play') return renderPlayMode();
  if (S.mode === 'pics') return renderPicsMode();
  if (S.mode === 'hear') return renderHearMode();
  if (S.mode === 'controls') return renderControlsEditor();
  if (S.mode === 'code') return renderFilesTab();
  if (S.mode === 'versions') return renderVersionsTab();
  // What a player can earn, under Edit; and what players did with it, behind
  // the Overview's card. One page with the game's link until 2026-12-28,
  // which is on the Overview now (overview.js).
  if (S.mode === 'achievements') return renderAchievementsTab();
  if (S.mode === 'scores') return renderScoreboardTab();
  if (S.mode === 'share') return renderGalleryShare();
  if (S.mode === 'gallery') return renderGalleryMode();
  return null;
}

/* Render ------------------------------------------------------------------ */

// The open dialog's node, kept for as long as that dialog is open. A dialog
// is built once and every later render re-appends the same node, because a
// background render — a helper's commit landing, the banner timer firing —
// must never rebuild a form somebody is typing into: rebuilding is what wiped
// the name out of New file when a save's files.changed arrived a moment
// later. The state object is the key: every open makes a fresh object, so a
// new dialog is a new node, and closing clears both. Same bargain as the
// composer: the node surviving is what keeps the words.
let dialogShown = { for: null, node: null };

// ⚠️ A colour box's picker is the browser's own, over the page, and a render
// takes the box out from under it, which closes it: on an iPad, a second into
// dragging a slider (2026-10-05). So while a colour box has the focus a render
// is owed rather than run. A press anywhere else ends that, and so does the
// focus leaving the box; only the second pays at once, because a press may be
// the start of a stroke and a render would take the canvas from under it —
// the press renders for itself soon enough.
let picker = null;
let renderOwed = false;
document.addEventListener('focusin', (e) => { if (e.target.type === 'color') picker = e.target; });
document.addEventListener('pointerdown', (e) => { if (e.target !== picker) picker = null; }, true);
document.addEventListener('focusout', (e) => {
  if (e.target !== picker) return;
  // Once the focus has landed. Still on the box is the window losing it,
  // which a picker in a window of its own does, and the box keeps its hold.
  setTimeout(() => {
    if (picker !== e.target || document.activeElement === picker) return;
    picker = null;
    if (renderOwed) render();
  });
});

// A slider being dragged holds renders the same way, from the press to the
// release: a render takes it from under the pointer and the drag stops dead.
// ⚠️ Every release pays what is owed, a slider's or not: a press off a colour
// box ends its hold and was trusted to render for itself, and one on nothing
// at all never did — the colours picked sat unshown until something else
// happened to render. A box still holding puts it off again.
let sliding = null;
// When the press under way began, for payRunaway below.
let pressedAt = -Infinity;
document.addEventListener('pointerdown', (e) => {
  pressedAt = performance.now();
  if (e.target.type === 'range') sliding = e.target;
}, true);
for (const type of ['pointerup', 'pointercancel']) {
  document.addEventListener(type, () => {
    sliding = null;
    pressedAt = -Infinity;
    endRunaway();
    if (renderOwed) setTimeout(render);
  }, true);
}
document.addEventListener('keydown', () => {
  endRunaway();
  if (renderOwed) setTimeout(render);
}, true);

// A render that sets off the next one holds itself. The adventure's stage
// rendered when its picture loaded, and every render built the picture again:
// 1,100 renders a second, each taking the node from under the pointer before
// a press on it was let go, so no button in the studio did anything
// (2026-12-27). Nothing a render builds may ask for a render unless something
// changed — and since a rule gets broken, past RUNAWAY renders in a second
// with no release or key among them the rest are owed, like a colour box's,
// and paid one at a time: each wait twice the last, never under a press,
// until a wait goes by with nothing owed. A release or a key ends the hold at
// once, so what somebody does is shown as they do it. ⚠️ The console is told
// who asked: a loop is the studio's bug, and this only keeps it from being
// the bug of whoever is sitting there.
const RUNAWAY = 30;
const RUNAWAY_WAIT_MS = 1000;
const RUNAWAY_LONGEST_MS = 8000;
// How long a press is waited out. One let go over the preview never says so
// here, and would otherwise hold what is owed until the next press.
const PRESS_MS = 2000;
let runaway = { since: 0, renders: 0, wait: 0, timer: null };
let paying = false;

function endRunaway() {
  clearTimeout(runaway.timer);
  runaway = { since: 0, renders: 0, wait: 0, timer: null };
}

function ranAway() {
  if (runaway.wait) return true;
  const now = performance.now();
  if (now - runaway.since > 1000) {
    runaway.since = now;
    runaway.renders = 0;
  }
  runaway.renders += 1;
  if (runaway.renders <= RUNAWAY) return false;
  console.warn(new Error(`render() ran ${RUNAWAY} times in a second and is held. Asked for by:`));
  runaway.wait = RUNAWAY_WAIT_MS;
  runaway.timer = setTimeout(payRunaway, runaway.wait);
  return true;
}

function payRunaway() {
  if (performance.now() - pressedAt < PRESS_MS) {
    runaway.timer = setTimeout(payRunaway, 100);
    return;
  }
  if (!renderOwed) {
    endRunaway();
    return;
  }
  runaway.wait = Math.min(runaway.wait * 2, RUNAWAY_LONGEST_MS);
  runaway.timer = setTimeout(payRunaway, runaway.wait);
  paying = true;
  try {
    render();
  } finally {
    paying = false;
  }
}

// What the shell says of S.look: the four colours of whatever is open — a
// game's, a gallery's, a person's — as --look-*, the studio's own standing
// for any left out (base.css), and `own-look` when it has any, which a
// person's page asks before it dresses up (wardrobe.css).
export const lookStyle = () => LOOK_ROLES
  .filter((name) => S.look[name])
  .map((name) => `--look-${name}:${S.look[name]}`).join(';');

// The same, put on the shell that is already there. ⚠️ The one thing a held
// render still does: a colour box holds every render while it has the focus,
// and the colour just picked in it is exactly what has to show — a page that
// stays as it was reads as a button that did nothing.
function showLook() {
  const app = document.querySelector('.app');
  if (!app) return;
  app.setAttribute('style', lookStyle());
  app.classList.toggle('own-look', lookStyle() !== '');
}

export function render() {
  if (picker?.isConnected || sliding?.isConnected || (!paying && ranAway())) {
    renderOwed = true;
    showLook();
    return;
  }
  renderOwed = false;
  const focus = focusSnapshot();
  const scrolls = scrollSnapshot();
  // Rebuilt by the Play tab if it is on screen; cleared means an arriving
  // problem or moment has nothing live to paint into and needs a full render.
  resetGameNodes();
  // The live frame's placeholder is rebuilt with the tree, or not at all.
  previewSlot = null;
  root.replaceChildren();

  if (S.loading) {
    root.append(h('div', { class: 'auth-page' }, h('p', { class: 'muted', text: 'Loading…' })));
    settlePreview();
    return;
  }
  if (!S.me) {
    root.append(renderAuth());
    settlePreview();
    return;
  }

  // Two panes: the sidebar and the centre (spec.md §6), one at a time on a
  // phone, where the sidebar is a page of its own.
  // The open game lends the studio its four colours, as an inline style on the
  // shell — the chat pane, its buttons, the composer, the drawer and Play read
  // them and nothing else does. A game that names none of them leaves the
  // studio's own defaults standing, so a partial look is fine.
  const app = h('div', {
    class: `app${S.sidebar ? '' : ' side-closed'}${lookStyle() ? ' own-look' : ''}`,
    style: lookStyle(),
  }, renderSidebar(),
  S.wardrobe ? renderWardrobe() : S.person ? renderPerson() : S.decorations ? renderDecorations()
    : S.project ? renderChat() : renderPlace());
  root.append(app);
  // The search is over everything, the sidebar included.
  if (S.find) root.append(renderSearch());

  // At the top, where the banner is at the bottom: this one is not a thing
  // that just happened, it is how things are until they are not.
  if (!S.connected) {
    root.append(h('div', { class: 'offline' },
      h('strong', { text: 'Not connected.' }),
      ' Trying again — what you have typed is safe.'));
  }

  if (S.banner) {
    const banner = h('div', {
      class: `notice${S.banner.bad ? ' bad' : ''}`,
      style: 'position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:200;max-width:min(560px,92vw)',
      text: S.banner.message,
    });
    root.append(banner);
    clearTimeout(render.bannerTimer);
    render.bannerTimer = setTimeout(() => {
      S.banner = null;
      render();
    }, 6000);
  }

  if (S.dialog) {
    if (dialogShown.for !== S.dialog) {
      dialogShown = { for: S.dialog, node: dialogFor(S.dialog) };
    }
    if (dialogShown.node) root.append(dialogShown.node);
  } else if (dialogShown.node) {
    dialogShown = { for: null, node: null };
  }

  restoreScroll(scrolls);
  restoreFocus(focus);
  // After restoreScroll, both of them: sticking the thread to the bottom and
  // pulling the open file into view are deliberate overrides of where the list
  // used to be.
  stickToBottom();
  keepOpenFileInView();
  keepDiffInView();
  // The tree is on screen and laid out, so the live frame can be put over
  // its placeholder — or taken away with it.
  settlePreview();
  // Last, so the URL is written from the state that actually made it onto the
  // screen.
  syncUrl();
}

// A file dropped anywhere but the list would otherwise be opened by the
// browser, navigating away from the studio and taking any unsaved edit with it.
// Missing the list has to mean nothing happened.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (e) => { if (isFileDrag(e)) e.preventDefault(); });
}

// An open ··· closes when anything outside it is pressed, and on Escape. Its
// own items close it themselves on the way to their dialog. ⚠️ On click, not
// mousedown: a render between the two replaces the node under the pointer,
// and the click that was meant for a pill never fires.
document.addEventListener('click', (e) => {
  if (S.menu && !e.target.closest?.('.more')) { S.menu = null; render(); }
});
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (S.menu) { S.menu = null; render(); return; }
  // A dialog goes on Escape too, and by the one way every dialog already
  // goes: a press on what is behind it (`wrap`, dialogs.js). So nothing here
  // knows what closing one means. Not in the middle of composing a
  // character. (The search is never up over one: it does not open while a
  // dialog is, and whatever it opens closes it first.)
  if (S.dialog && !e.isComposing) document.querySelector('.backdrop')?.click();
});
// A menu is fixed to the viewport (placeMenu), so a list scrolling under it
// would leave it floating beside nothing: scrolling closes it. Not the scroll
// the opening render itself causes, putting every scroller back where it was.
document.addEventListener('scroll', () => {
  if (S.menu && performance.now() - menuOpenedAt > 200) { S.menu = null; render(); }
}, { capture: true, passive: true });

// Closing the tab is not a switch and nothing else would catch it, so the last
// chance to keep the colours and the last story lines is here, and then to
// land the game's version. `keepalive` is what lets a request outlive the
// page — a plain fetch is cancelled on unload, and sendBeacon cannot PUT.
window.addEventListener('pagehide', () => {
  if (!S.slug) return;
  if (S.palette?.dirty) {
    const text = lookFileWith(S.palette.colours);
    if (text !== null) {
      send(`/api/projects/${S.slug}/files/${encodePath(LOOK_FILE)}`, {
        method: 'PUT', body: text, keepalive: true,
      }).catch(() => { /* the page is going away regardless */ });
    }
  }
  saveAutosaved({ keepalive: true });
  commitNow(S.slug, { keepalive: true });
});
