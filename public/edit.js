// Edit (spec/ §6): everything a game is made of, a card each — its type's
// editor first, then pictures, sounds, controls, achievements and the files
// themselves, three of its files by name, and last its versions. A card
// shows a little of what is behind it over one line about it, and pressed
// anywhere it is that page, with the way back over it (chat.js, subBar). The
// cards are the pages game-types.js puts in this tab, so a game with no
// level editor has no Level card. ⚠️ And nothing here offers one: *Add
// levels* was a dashed card on every game with no editor of its own until
// 2027-01-01, which made no sense on a game of asteroids; it is one of the
// things to do in the search (overview.js, addLevels).

import { h, icon, tile } from './dom.js';
import { S, openMode } from './main.js';
import { pagesIn } from './game-types.js';
import { chooseFile } from './files.js';
import { WORDS_FILE } from './config-file.js';
import { plural } from './history.js';
import { pictureInto } from './story-form.js';
import { MUSIC_DIR } from './upload.js';
import { needsDressing, questDot } from './quests.js';

// How many a card's preview shows before it would crowd its line.
const SHOWN = 6;

const files = () => S.files.filter((f) => !f.unreachable);
const pictures = () => files().filter((f) => f.mime?.startsWith('image/'));
const sounds = () => files().filter((f) => f.mime?.startsWith('audio/'));
const earned = () => S.achievements?.model?.entries ?? [];

// A count out of an editor's state, when it has been read: `list` is what it
// holds and `word` one of them.
const counted = (list, word) => (Array.isArray(list) ? plural(list.length, word) : null);

// One line about what is behind a card, said from what the studio holds —
// never fetched for. An editor with nothing to count says what it is.
const COUNTS = {
  level: () => counted(S.level?.model?.levels, 'level'),
  world: () => counted(S.world?.model?.levels, 'level'),
  story: () => counted(S.story?.model?.scenes, 'scene'),
  adventure: () => counted(S.adventure?.model?.scenes, 'scene'),
  pics: () => plural(pictures().length, 'picture'),
  hear: () => plural(sounds().length, 'sound'),
  achievements: () => `${earned().length} to earn`,
  code: () => plural(files().length, 'file'),
};
const LINES = {
  ...COUNTS,
  hear: () => {
    const all = sounds();
    const music = all.filter((f) => f.path.startsWith(`${MUSIC_DIR}/`)).length;
    return `${plural(all.length - music, 'sound')}, ${music ? plural(music, 'tune') : 'no music yet'}`;
  },
  controls: () => 'Keys, buttons and touch',
  code: () => 'The code itself',
};

// How many of its thing a page holds, for the Overview's *What's inside* —
// null for a page with nothing to count.
export const countIn = (id) => COUNTS[id]?.() ?? null;

// What a card shows of what is behind it.
const PREVIEWS = {
  pics: () => pictures().slice(0, 3).map((f) => {
    const img = h('img', { alt: '' });
    pictureInto(img, f.path);
    return img;
  }),
  // A sound is not a picture: the same few bars every time, which say sound.
  hear: () => h('span', { class: 'bars' }, [3, 7, 9, 5, 8, 4, 6, 2].map((n) => h('span', { style: `--n:${n}` }))),
  achievements: () => earned().slice(0, SHOWN).map((a) => h('span', { class: 'earns', text: a.icon || '★' })),
  code: () => h('span', { class: 'names mono' }, files().slice(0, 4).map((f) => h('span', { text: f.path }))),
};

// ⚠️ Returned: it opens a place.
function card(p, m) {
  const preview = PREVIEWS[m.id]?.();
  const shown = Array.isArray(preview) ? preview.length > 0 : Boolean(preview);
  return h('button', { class: 'panel edit-card', title: m.what, onclick: () => openMode(m.id) },
    h('span', { class: `edit-preview${shown ? '' : ' bare'}` }, shown ? preview : icon(m.icon, 44)),
    h('span', { class: 'edit-foot' },
      tile(m.icon, { tint: 'edit' }),
      h('span', { class: 'lately-words' },
        h('span', { class: 'lately-name', text: m.label }),
        h('span', { class: 'lately-sub', text: LINES[m.id]?.() ?? m.what })),
      // Where the trail the sidebar's dot begins ends (quests.js).
      m.id === 'pics' && needsDressing(p) ? questDot('Not dressed yet: a hero and an icon') : null));
}

// A file of the game's that has no page of its own, as a card (Dann,
// 2027-01-01): the numbers it plays by beside Controls, which is a file's
// card too; and at the end its words — where the line at the top of its
// Overview is — and what it is meant to be. Named by the file, which is what
// the builder calls it. Only a file the game has.
const FILE_CARDS = [
  { path: 'config/play.js', icon: 'tweaks', line: 'The numbers it plays by', after: 'controls' },
  { path: 'SPEC.md', icon: 'files', line: 'What the game is meant to be' },
  { path: WORDS_FILE, icon: 'words', line: 'Every word a player reads' },
];

// ⚠️ Returned: it opens a place — the file, under Files, and closing it
// there comes back here (files.js, openFile).
const fileCard = (f) => h('button', {
  class: 'panel edit-card', 'data-file': f.path,
  title: `Change ${f.path}\ngoes to the file; closing it comes back\nsafe`,
  onclick: () => chooseFile(f.path, { back: 'edit' }),
},
h('span', { class: 'edit-preview bare' }, icon(f.icon, 44)),
h('span', { class: 'edit-foot' },
  tile(f.icon, { tint: 'edit' }),
  h('span', { class: 'lately-words' },
    h('span', { class: 'lately-name', text: f.path.split('/').at(-1) }),
    h('span', { class: 'lately-sub', text: f.line }))));

// Versions, the last card: there from the start, with the newest few once
// the log has come back (main.js, versionsForEdit) — never waited for. ⚠️
// Not while the list is one file's (Versions' filter): that is not the
// game's history. How many is gold, as a version is.
function versionsCard(m) {
  const own = S.historyPath ? [] : S.history.slice(0, 3);
  return h('button', { class: 'panel edit-card', title: m.what, onclick: () => openMode(m.id) },
    h('span', { class: `edit-preview${own.length ? '' : ' bare'}` }, own.length
      ? h('span', { class: 'names' }, own.map((c) => h('span', { text: c.subject })))
      : icon(m.icon, 44)),
    h('span', { class: 'edit-foot' },
      tile(m.icon, { tint: 'edit' }),
      h('span', { class: 'lately-words' },
        h('span', { class: 'lately-name', text: m.label }),
        h('span', { class: 'lately-sub', text: 'See all versions' })),
      own.length && S.historyTotal ? h('span', { class: 'num', text: String(S.historyTotal) }) : null));
}

export function renderEdit() {
  const p = S.project;
  const has = (path) => S.files.some((f) => f.path === path && !f.unreachable);
  const files = FILE_CARDS.filter((f) => has(f.path));
  const pages = pagesIn(p, 'edit');
  return h('div', { class: 'edit scroll', 'data-scroll': 'edit' },
    h('div', { class: 'edit-cards' },
      pages.filter((m) => m.id !== 'versions').flatMap((m) => [
        card(p, m), ...files.filter((f) => f.after === m.id).map(fileCard),
      ]),
      // A file whose page the game does not have goes with the rest.
      files.filter((f) => !pages.some((m) => m.id === f.after)).map(fileCard),
      pages.filter((m) => m.id === 'versions').map(versionsCard)));
}
