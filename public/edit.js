// Edit (spec/ §6): everything a game is made of, a card each — its type's
// editor first, then pictures, sounds, controls, achievements and the files
// themselves. A card shows a little of what is behind it over one line about
// it, and pressed anywhere it is that page, with the way back over it
// (chat.js, subBar). The cards are the pages game-types.js puts in this tab,
// so a game with no level editor has no Level card.

import { h, icon, tile } from './dom.js';
import {
  S, api, say, problem, openMode,
} from './main.js';
import { pagesIn, editorsFor } from './game-types.js';
import { refreshFiles } from './files.js';
import { loadLevel } from './level-form.js';
import { askBuilder, openChat } from './chats.js';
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

// A game on squares: the grid library, which brings the level editor with it
// (game-types.js) and a first level to paint, and then the ask, waiting in
// the builder's box. The Level card is here the moment the files land; the
// game uses the squares once the builder has been asked to.
const LEVELS_ASK = 'Make this a game played on a grid of squares, with the Grid library: '
  + 'its levels in config/level.js, each kind of square drawn in its own colour, '
  + 'so I can paint them in the level editor.';

async function addLevels() {
  const slug = S.slug;
  const res = await api('POST', `/api/projects/${slug}/libraries`, { name: 'grid' });
  if (!res.ok) { say(problem(res, 'Could not add levels.'), true); return; }
  if (S.slug !== slug) return;
  await refreshFiles();
  if (S.slug !== slug) return;
  // Read here as well as when the stream says so: it may be down.
  await loadLevel();
  if (S.slug !== slug) return;
  S.narrowPane = 'chat';
  await openChat(S.chats.find((c) => c.builder)?.id);
  askBuilder(LEVELS_ASK);
}

// The card that is not there yet, dashed: for a game with no editor of its
// own, and whoever may change it.
const levelsCard = () => h('button', {
  class: 'panel edit-card dashed',
  title: 'A grid of squares to paint in a level editor — the builder is asked to use it',
  onclick: addLevels,
},
h('span', { class: 'edit-preview bare' }, icon('plus', 44)),
h('span', { class: 'edit-foot' },
  tile('level', { tint: 'edit' }),
  h('span', { class: 'lately-words' },
    h('span', { class: 'lately-name', text: 'Add levels' }),
    h('span', { class: 'lately-sub', text: 'Squares to paint' }))));

export function renderEdit() {
  const p = S.project;
  const squares = p.type !== 'design' && p.can_edit && !p.archived && editorsFor(p.type).length === 0;
  return h('div', { class: 'edit scroll', 'data-scroll': 'edit' },
    h('div', { class: 'edit-cards' }, pagesIn(p, 'edit').map((m) => card(p, m)), squares ? levelsCard() : null));
}
