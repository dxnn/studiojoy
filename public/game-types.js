// The game types: what a template grows into once the studio knows what a
// game *is*. A type decides which editors the centre pane offers — a mode
// each, taking the whole pane the way the chat does — and this is the one
// place they are registered, so a second editor for a type, or a type with
// four, is one entry each. The type itself is `projects.type`, set at
// creation from the template and never a file in the tree (spec.md §3); the
// templates' index.json stays the manifest of what a type starts from.
//
// Around the editors sit the modes every game has (spec.md §6): the chat
// first, then pictures, sounds, controls, the tree, the versions and the
// public face. `modesFor` is the row over the centre, in order.
//
// ⚠️ The **buttons are named for the senses** — Speak, See, Hear, Touch,
// Recall — and the code is not: every id, every comment and every route says
// chat, pics, hear, controls and versions, and so does the preamble a helper
// reads. Files, Share and Play are plainly named. Share is the code's word
// too; Files is still `code` underneath. Share was Smell and Files was Taste
// until 2026-10-29, when those two halves of the trial ended. Same split the studio already keeps
// between *helper* and `agent` (CLAUDE.md), and deliberate: it is here to be
// tried on the people who use the studio, and a word on a pill is the cheap
// half to change. ⚠️ Which means a helper will still say "open Controls" to
// somebody looking at a button that says Touch — the known price of trying
// it, and the first thing to fix if the names stay.

import {
  renderStoryEditor, loadStory, parkStory, saveStory, storyChanged,
  selectScene, dropStageImages,
} from './story-form.js';
import { renderQuizEditor } from './quiz-form.js';
import { isQuizPath } from './quiz-editor.js';
import {
  renderAdventureEditor, loadAdventure, parkAdventure, saveAdventure,
  adventureChanged, selectAdventureScene, dropAdventureSizes,
} from './adventure-form.js';
import {
  renderTrackEditor, loadTrack, parkTrack, trackChanged,
} from './track-form.js';
import {
  renderWorldEditor, loadWorld, parkWorld, worldChanged,
  worldView, selectWorldLevel,
} from './world-form.js';
import { isWorldPath } from './world-editor.js';
import {
  renderLevelEditor, loadLevel, parkLevel, levelChanged,
  levelView, selectLevel,
} from './level-form.js';
import { isLevelPath } from './level-editor.js';
import { isStoryPath } from './story-editor.js';
import { isAdventurePath } from './adventure-editor.js';
import { isTrackPath } from './track-editor.js';
import { renderGameDesign, loadDesign, designChanged } from './game-design-form.js';
import { DESIGN_FILE } from './game-design.js';
import { S } from './main.js';

// Beyond `render`, an editor over a file of its own says how the studio
// carries it, and main.js, stream.js and files-tab.js ask every editor the
// game's type brings rather than naming any (ideas/modularity.md):
//
//   isPath(p)      the file is this editor's — a change to it is `changed`,
//                  and under Code it opens as plain text only
//   holds(p)       the file under an editor with no `isPath` — the quiz's,
//                  which opens as its form under Code too. Asked one thing:
//                  whether the game still has it (firstEditor)
//   load()         read it into the editor's state, on opening the game
//   park()         keep unsaved work aside on leaving the game
//   saveDirty(opts)  write it if there is unsaved work, on leaving a mode, the
//                  game or the page — only an editor that saves itself has
//                  one; the rest keep their own button and are parked
//   changed()      the file changed on disk
//   reset()        the game is being left: its state, and anything cached
//   view / applyView(v)  the one thing it adds to the address — a scene —
//                  and landing on it; `applyView(null)` is the first
//   home()         its pill pressed while on it: nothing chosen (main.js,
//                  homeMode); without one, `applyView(null)` stands in
//   viewParam      that thing's name in the studio's address, when it is not
//                  `scene`: the level editor's is `level`. Never the game's —
//                  Try puts the preview there through State (tryFrom)
//
// ⚠️ Every hook reads its module's bindings when called, never when this
// table is built: those modules import main.js, which imports this one.
// A scene's key in the address, unless it is the first: a link to a story
// means its front door.
const sceneView = (st) => {
  const first = st?.model?.scenes[0]?.key;
  return st?.scene && st.scene !== first ? st.scene : null;
};

export const GAME_TYPES = {
  // Not a template: a game born in Game Design, until Make it gives it one
  // (server/design.js). Its one editor is the cards, over SPEC.md.
  design: {
    editors: [{
      id: 'design',
      label: 'Game Design',
      what: 'A few questions before anything is built, and then how it is made',
      render: renderGameDesign,
      isPath: (p) => p === DESIGN_FILE,
      load: () => loadDesign(),
      changed: () => designChanged(),
      reset: () => { S.design = null; },
    }],
  },
  'visual-novel': {
    editors: [{
      id: 'story',
      label: 'Write',
      what: 'The whole story as scenes and lines — no code needed',
      render: renderStoryEditor,
      isPath: (p) => isStoryPath(p),
      load: () => loadStory(),
      park: () => parkStory(),
      saveDirty: (opts) => (S.story?.dirty ? saveStory(opts) : null),
      changed: () => storyChanged(),
      reset: () => { S.story = null; dropStageImages(); },
      view: () => sceneView(S.story),
      applyView: (scene) => selectScene(scene ?? S.story?.model?.scenes[0]?.key),
    }],
  },
  quiz: {
    editors: [{
      id: 'quiz',
      label: 'Questions',
      what: 'Every question, its answers and the endings — no code needed',
      render: renderQuizEditor,
      holds: (p) => isQuizPath(p),
    }],
  },
  adventure: {
    editors: [{
      id: 'adventure',
      label: 'Scenes',
      what: 'Every scene and the spots on its picture — draw a box to make one, no code needed',
      render: renderAdventureEditor,
      isPath: (p) => isAdventurePath(p),
      load: () => loadAdventure(),
      park: () => parkAdventure(),
      saveDirty: (opts) => (S.adventure?.dirty ? saveAdventure(opts) : null),
      changed: () => adventureChanged(),
      reset: () => { S.adventure = null; dropAdventureSizes(); },
      view: () => sceneView(S.adventure),
      applyView: (scene) => selectAdventureScene(scene ?? S.adventure?.model?.scenes[0]?.key),
    }],
  },
  racing: {
    editors: [{
      id: 'track',
      label: 'Track',
      what: 'The track, drawn by dragging its points, and what sits on the road — no code needed',
      render: renderTrackEditor,
      isPath: (p) => isTrackPath(p),
      load: () => loadTrack(),
      // Saved on its own button, so what is unsaved is parked whole.
      park: () => parkTrack(),
      changed: () => trackChanged(),
      reset: () => { S.track = null; },
      home: () => { if (S.track) S.track.selected = null; },
    }],
  },
  knockdown: {
    editors: [{
      id: 'world',
      label: 'World',
      what: 'Everything in the world — drag crates, stone and targets about, no code needed',
      render: renderWorldEditor,
      isPath: (p) => isWorldPath(p),
      load: () => loadWorld(),
      // Saved on its own button, like the track, so what is unsaved is parked.
      park: () => parkWorld(),
      changed: () => worldChanged(),
      reset: () => { S.world = null; },
      home: () => { if (S.world) S.world.selected = null; },
      viewParam: 'level',
      view: () => worldView(),
      applyView: (n) => selectWorldLevel(n),
    }],
  },
  rollball: {
    editors: [{
      id: 'level',
      label: 'Level',
      what: 'The maze from above — paint walls, holes, coins, the start and the goal, no code needed',
      render: renderLevelEditor,
      isPath: (p) => isLevelPath(p),
      load: () => loadLevel(),
      // Saved on its own button, like the track, so what is unsaved is parked.
      park: () => parkLevel(),
      changed: () => levelChanged(),
      reset: () => { S.level = null; },
      viewParam: 'level',
      view: () => levelView(),
      applyView: (n) => selectLevel(n),
    }],
  },
};

// Every editor any type brings, for the studio's own bookkeeping — leaving a
// game resets them all, whatever the game being left was.
export const allEditors = () => Object.values(GAME_TYPES).flatMap((t) => t.editors);

// The level editor is the one editor a **library** brings as well as a type
// (spec/ §4, since 2026-12-28): a game that holds the grid library keeps its
// squares in the same file, whatever it was made from — Tag, Sky Bridge, the
// next game built on a blank page. ⚠️ Asked of the file in studio/, which no
// helper can write (server/files/paths.js), so still no write_file changes
// which editors somebody sees (spec/ §12); a person adds it, as they add
// multiplayer. A template that names the library has the editor from birth.
export const GRID_LIBRARY = 'studio/grid.js';
const [LEVEL_EDITOR] = GAME_TYPES.rollball.editors;
const GRID_LEVEL_EDITOR = {
  ...LEVEL_EDITOR, what: 'Every level from above — pick a kind of square and paint, no code needed',
};

// The editors a project brings, in row order: its type's, then the level
// editor when it holds the grid library. A free-form game — null type, or one
// the studio has no entry for — that holds none brings none. `files` is the
// open game's unless another's is handed in; `[]` asks about the type alone.
export const editorsFor = (type, files = S.files) => {
  const own = GAME_TYPES[type]?.editors ?? [];
  const grid = type !== 'design' && !own.includes(LEVEL_EDITOR)
    && (files ?? []).some((f) => f.path === GRID_LIBRARY);
  return grid ? [...own, GRID_LEVEL_EDITOR] : own;
};

// The mode a game opens on when neither the address nor the browser says:
// its type's first editor, while the file under it is in the game. A quiz
// somebody made into a racer is a quiz for good (its type is a column, spec/
// §12) with no questions: it keeps the pill, which says so, and opens on the
// chat rather than on a pane with nothing in it. Game Design writes its own
// file, so it has none to lose. Its *type's*: an editor a library brought is
// a pill, never where the game opens.
export const firstEditor = (type, files) => {
  const [e] = editorsFor(type, []);
  const held = e?.isPath ?? e?.holds;
  return !held || type === 'design' || files.some((f) => held(f.path)) ? e?.id : undefined;
};

// ⚠️ `what` is doing more work than a tooltip usually does: Recall says
// nothing about what is behind it, and the senses little more, so the words under the pointer
// are the whole of the explanation. Keep them saying what the surface holds.
// Plainly named, like Play: it is the map of the rest (overview.js).
const OVERVIEW_MODE = {
  id: 'overview', label: 'Overview', what: 'The whole game on one page — where it has got to, and its big choices',
};
const CHAT_MODE = { id: 'chat', label: 'Speak', what: 'Talk with the people and helpers in this game' };
const PICS_MODE = { id: 'pics', label: 'See', what: 'Every picture in the game, by what it is' };
const HEAR_MODE = { id: 'hear', label: 'Hear', what: 'The sounds and the music' };
const CONTROLS_MODE = {
  id: 'controls', label: 'Touch', what: 'How the game is held, and what each button does',
};
const CODE_MODE = { id: 'code', label: 'Files', what: 'Every file in the game — the code itself' };
const VERSIONS_MODE = {
  id: 'versions', label: 'Recall', what: 'Every past version of this game, and a way back to one',
};
const SHARE_MODE = {
  id: 'share', label: 'Share', what: 'The link people play it on, the scoreboard and the achievements',
};
// Plainly Play: no sense was left that meant it (spec.md §6), and the
// senses are on trial anyway. Share and Files went the same way.
const PLAY_MODE = {
  id: 'play', label: 'Play', what: 'The game, running — pause it, slow it down, let the robot play',
};

// A gallery (gallery.js) is itself first, then the room its people talk in.
// Plainly named, like Play: the senses on trial are a game's.
const GALLERY_MODE = {
  id: 'gallery', label: 'Gallery', what: 'Everything in it, and how it looks',
};
const GALLERY_CHAT_MODE = { ...CHAT_MODE, what: 'Talk with the people making this gallery' };
// The same id as a game's Share, its own page (gallery.js): the link anybody
// can open without signing in.
const GALLERY_SHARE_MODE = { ...SHARE_MODE, what: 'A secret link anybody can open, without signing in' };

// The row of modes over a project's centre pane. A chat project is one room
// and has only the chat; a game has its Overview (since 2026-12-21), the
// chat, its type's editors, then Pics,
// Hear, Controls, Code, Versions, Share and, last, Play — the game itself,
// which was the rail beside all of them until 2026-10-05. Controls sits after
// the two that are about what a game is made of and before the tree, because
// it is about how the game is played rather than what is in it. A game in
// Game Design has no Controls — how it is held is one of the cards, and Make
// it writes the file — and no Play, having no game yet.
export const modesFor = (project) => (!project || project.kind === 'chat'
  ? [CHAT_MODE]
  : project.kind === 'gallery' ? [GALLERY_MODE, GALLERY_CHAT_MODE, GALLERY_SHARE_MODE] : [
    OVERVIEW_MODE, CHAT_MODE, ...editorsFor(project.type),
    PICS_MODE, HEAR_MODE, project.type === 'design' ? null : CONTROLS_MODE,
    CODE_MODE, VERSIONS_MODE, SHARE_MODE, project.type === 'design' ? null : PLAY_MODE,
  ].filter(Boolean));
