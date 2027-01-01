// The game types: what a template grows into once the studio knows what a
// game *is*. A type decides which editors the centre pane offers — a mode
// each, taking the whole pane the way the chat does — and this is the one
// place they are registered, so a second editor for a type, or a type with
// four, is one entry each. The type itself is `projects.type`, set at
// creation from the template and never a file in the tree (spec.md §3); the
// templates' index.json stays the manifest of what a type starts from.
//
// Around the editors sit the modes every game has (spec.md §6): the
// overview, the chat, pictures, sounds, controls, achievements, the tree and
// the game itself. `modesFor` is every page the centre can show, in order,
// and `tabsFor` the four that are the row over it — see the foot of this
// file.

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
      icon: 'level',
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

// A game has four **tabs** (spec/ §6, since 2026-12-28): Overview, Chat,
// Edit and Test, each in a colour of its own (`tab`, shell.css). A tab is the
// mode that carries its id; every other mode is a page inside one — Versions
// and Scores behind the Overview's cards, the editors, Pictures, Sounds,
// Controls, Achievements and Files behind Edit's — with the way back to its
// tab over it (chat.js, subBar).
//
// ⚠️ The ids are the code's words and did not move when the buttons did:
// `pics`, `hear`, `controls`, `code` and `versions` are Pictures, Sounds,
// Controls, Files and Versions on screen, and `play` is the tab called Test.
// The pills were named for the senses from 2026-09-04 until this — Speak,
// See, Hear, Touch, Recall — and that trial is over: every button says what
// is behind it now, which is also what a helper calls it.
//
// `what` is one line about what the page holds: the card that leads to it
// says it, and so does the search (search.js).
const OVERVIEW_MODE = {
  id: 'overview', tab: 'overview', label: 'Overview', icon: 'map',
  what: 'The whole game on one page — where it has got to, and its big choices',
};
const SCORES_MODE = {
  id: 'scores', tab: 'overview', label: 'Scores', icon: 'cup', what: 'Who is winning, and who has played',
};
// The arc of a game as a guide, a step at a time (wizard.js).
const WIZARD_MODE = {
  id: 'wizard', tab: 'overview', label: 'Wizard', icon: 'wand',
  what: 'What to do next to make this game better, one step at a time',
};
// A page of Edit since 2027-01-01 — the last of its cards — and of the
// Overview before that.
const VERSIONS_MODE = {
  id: 'versions', tab: 'edit', label: 'Versions', icon: 'versions',
  what: 'Every past version of this game, and a way back to one',
};
const CHAT_MODE = {
  id: 'chat', tab: 'chat', label: 'Chat', icon: 'chat', what: 'Talk with the people and helpers in this game',
};
// Edit itself: a card for each thing the game is made of (edit.js).
const EDIT_MODE = {
  id: 'edit', tab: 'edit', label: 'Edit', icon: 'edit', what: 'Everything the game is made of, a card each',
};
const PICS_MODE = {
  id: 'pics', tab: 'edit', label: 'Pictures', icon: 'pictures', what: 'Every picture in the game, by what it is',
};
const HEAR_MODE = {
  id: 'hear', tab: 'edit', label: 'Sounds', icon: 'sounds', what: 'The sounds and the music',
};
const CONTROLS_MODE = {
  id: 'controls', tab: 'edit', label: 'Controls', icon: 'pad', what: 'How the game is held, and what each button does',
};
const ACHIEVEMENTS_MODE = {
  id: 'achievements', tab: 'edit', label: 'Achievements', icon: 'cup', what: 'What a player can earn, and the joy on each',
};
const CODE_MODE = {
  id: 'code', tab: 'edit', label: 'Files', icon: 'files', what: 'Every file in the game — the code itself',
};
// The code's `play`, as it has been since it was the rail: the tab says Test,
// because that is what a maker does there.
const PLAY_MODE = {
  id: 'play', tab: 'play', label: 'Test', icon: 'play',
  what: 'The game, running — pause it, slow it down, let the robot play',
};

// A gallery (gallery.js) is itself first, then the room its people talk in,
// then its link: three tabs, each its own page, in the same row a game's are.
const GALLERY_MODE = {
  id: 'gallery', tab: 'gallery', label: 'Gallery', icon: 'pictures', tint: 'edit',
  what: 'Everything in it, and how it looks',
};
const GALLERY_CHAT_MODE = { ...CHAT_MODE, what: 'Talk with the people making this gallery' };
// A gallery's own page (gallery.js): the link anybody can open without
// signing in. A game's link is on its Overview.
const GALLERY_SHARE_MODE = {
  id: 'share', tab: 'share', label: 'Share', icon: 'share', tint: 'overview',
  what: 'A secret link anybody can open, without signing in',
};

// Every page a project's centre can show, in the order they are met. A chat
// project is one room; a game has its four tabs and the pages inside them. A
// game in Game Design has no Controls — how it is held is one of the cards,
// and Make it writes the file — and no Test, having no game yet. An editor
// is a page inside Edit, wearing its own icon when it has one.
export const modesFor = (project) => (!project || project.kind === 'chat'
  ? [CHAT_MODE]
  : project.kind === 'gallery' ? [GALLERY_MODE, GALLERY_CHAT_MODE, GALLERY_SHARE_MODE] : [
    OVERVIEW_MODE, WIZARD_MODE, SCORES_MODE, CHAT_MODE, EDIT_MODE,
    ...editorsFor(project.type).map((e) => ({ icon: 'edit', ...e, tab: 'edit' })),
    PICS_MODE, HEAR_MODE, project.type === 'design' ? null : CONTROLS_MODE,
    ACHIEVEMENTS_MODE, CODE_MODE, VERSIONS_MODE, project.type === 'design' ? null : PLAY_MODE,
  ].filter(Boolean));

// The row of tabs: the modes that are a tab themselves. One room has none.
export const tabsFor = (project) => modesFor(project).filter((m) => m.tab === m.id);

// The pages inside a tab, in order — Edit's cards, the Overview's two.
export const pagesIn = (project, tab) => modesFor(project).filter((m) => m.tab === tab && m.id !== tab);

// What a tab opens on when it is pressed: itself — its cards — but for one.
// A game still in Game Design has nothing to edit yet but its design, so
// there Edit is the design's cards, and the way back over them is to the
// rest of Edit.
export const tabOpens = (project, tab) => (project?.type === 'design' && tab === 'edit' ? 'design' : tab);
