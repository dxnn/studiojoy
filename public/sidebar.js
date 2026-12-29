// The sidebar (spec/ §6, the shell): New game, the four places, and Lately —
// the few things you were last in — with the tree while it is up and, at the
// foot, you. It lists nothing in full: every game, chat, gallery and person
// is on its place's page in the centre (places.js), and anything at all is
// found by the search over it (search.js).

import { h, icon, tile } from './dom.js';
import {
  S, render, openProject, TAB_OF, prefs,
} from './main.js';
import { readMark, marked } from './chats.js';
import { avatarHead } from './avatar.js';
import { openWardrobe } from './wardrobe.js';
import { openDecorations } from './decorations.js';
import { needsDressing, questDot } from './quests.js';
import { notifyState, toggleNotify, quietBell } from './notify.js';
import { PLACES, openPlace, changedWhen } from './places.js';

/* Render: sidebar --------------------------------------------------------- */

// The wordmark: two words with the studio's little controller lying between
// them at the slash angle. Three empty spans and the stylesheet draws it — a
// d-pad and four buttons — so it scales with the type and needs no image. The
// d-pad's span is `.dpad` and not `.pad`, which is a padding utility the mark
// would otherwise inherit.
export const wordmark = (first, second) => [
  first,
  h('span', { class: 'mark' }, h('span', { class: 'dpad' }), h('span', { class: 'abxy' })),
  h('span', { class: 'b2', text: second }),
];

// How many things Lately holds: what fits over the foot on a laptop.
const LATELY = 5;

// When something last happened in a project: a write to its tree or a change
// to its row, or the last thing said in it, whichever is later.
const recency = (p) => Math.max(Date.parse(p.updated_at) || 0, Date.parse(p.last_message_at) || 0);

// Lately: the things you have a hand in — started, may change, helped — or
// that hold something you have not read, the one that moved last first, and
// the one on screen always among them. Never an archived one: that is what
// putting it away means. The announcements head it on their own
// (announcementsRow). Exported for test/sidebar.test.js.
export function lately() {
  const yours = (p) => p.slug === S.slug || p.originator || p.mine || p.helped || marked(p);
  const all = S.projects
    .filter((p) => !p.archived && !p.announce && yours(p))
    .sort((a, b) => recency(b) - recency(a));
  const shown = all.slice(0, LATELY);
  const open = all.find((p) => p.slug === S.slug);
  if (open && !shown.includes(open)) shown[shown.length - 1] = open;
  return shown;
}

// Within a list, the published games first and then the rest, and in each
// half the game that changed last comes first: a write to its tree or a
// change to its row, never a message (`updated_at`, spec/ §3) — the stream
// moves it as writes land. Ties keep the server's order, newest made first.
// Exported for places.js and test/places.test.js.
export const byUpdated = (a, b) => Number(Boolean(b.published)) - Number(Boolean(a.published))
  || Date.parse(b.updated_at) - Date.parse(a.updated_at);

// The line under a row's name: who said the last thing, then what. You are
// You, as in the thread; every helper is Bot and the studio's own notices are
// Studio, so no helper's name has to be known for a game that is not open.
// Exported for test/sidebar.test.js.
export function lastSaid(p, empty) {
  if (!p.preview) return empty;
  const from = p.preview_from;
  const who = !from ? null
    : from.kind === 'system' ? 'Studio'
      : from.agent_id !== null ? 'Bot'
        : from.user_id === S.me.id ? 'You'
          : (from.user_name ?? 'Someone');
  return who ? `${who}: ${p.preview}` : p.preview;
}

const KIND_ICON = { game: 'pad', chat: 'chat', gallery: 'pictures' };

// What a thing's line says: the last thing said, when that is the latest
// thing to have happened in it, else when it last changed.
const lineOf = (p) => (p.preview && (p.kind !== 'game' || Date.parse(p.last_message_at) >= Date.parse(p.updated_at))
  ? lastSaid(p, '') : changedWhen(p.updated_at));

// One thing in Lately: its icon, its name and one line, on its hero when it
// has one. Pressed anywhere, it opens. ⚠️ Returned: it opens a place.
function latelyRow(p, { glyph = KIND_ICON[p.kind], line = lineOf(p) } = {}) {
  const hero = S.heroes.get(p.slug);
  return h('button', {
    class: `lately-row${p.slug === S.slug ? ' on' : ''}${hero ? ' has-hero' : ''}${marked(p) ? ' marked' : ''}`,
    style: hero ? `--hero-image:url(${hero})` : null,
    title: p.name,
    onclick: () => { S.narrowPane = 'chat'; return openProject(p.slug); },
  },
  S.icons.get(p.slug)
    ? h('img', { class: 'lately-icon', src: S.icons.get(p.slug), alt: '' })
    : tile(glyph, { tint: p.kind === 'chat' ? 'chat' : null }),
  h('span', { class: 'lately-words' },
    h('span', { class: 'lately-name', text: p.name }),
    h('span', { class: 'lately-sub', text: line })),
  // The studio's own dot on a game you started that wears no hero or no
  // icon yet (quests.js): something worth doing, and where.
  needsDressing(p) ? questDot('Not dressed yet: a hero and an icon, under Pictures') : null,
  readMark(p));
}

// The studio's announcements (spec/ §6): over Lately while there is something
// new in them, or while they are the room open — the studio talking to
// everybody rather than one more conversation. They head the Chats page.
function announcementsRow() {
  const p = S.projects.find((x) => x.announce);
  if (!p || !(marked(p) || p.slug === S.slug)) return null;
  return latelyRow(p, { glyph: 'bell', line: lastSaid(p, 'Nothing said yet') });
}

// The decoration challenge (decorations.js): at the foot while the tree is
// up, and while it is the page open. ⚠️ Returned: it opens a place.
function treeRow() {
  if (!S.me.decorating && !S.decorations) return null;
  return h('button', {
    class: `tree-row${S.decorations ? ' on' : ''}`,
    title: 'Draw a decoration and hang it up',
    onclick: () => openDecorations(),
  }, icon('tree', 22), h('span', { class: 'lately-words' },
    h('span', { class: 'lately-name', text: 'The tree' }),
    h('span', { class: 'lately-sub', text: 'Draw a decoration, get joy' })));
}

// Which place is lit: the one on screen, or the one the thing on screen
// belongs to — a game's is Games, your own page's the Crew.
const placeLit = () => (S.decorations ? null
  : S.wardrobe || S.person ? 'crew'
    : S.project ? TAB_OF[S.project.kind] : S.place);

// The four places, two by two. A dot says something in that place is new.
// ⚠️ Returned: each opens a place.
const places = () => h('div', { class: 'places' }, PLACES.map((place) => h('button', {
  class: `place${placeLit() === place.id ? ' on' : ''}`,
  'aria-current': placeLit() === place.id ? 'page' : null,
  onclick: () => openPlace(place.id),
}, tile(place.icon), h('span', { text: place.label }),
S.projects.some((p) => TAB_OF[p.kind] === place.id && !p.archived && marked(p))
  ? h('span', { class: 'place-dot', title: 'Something new', 'aria-label': 'Something new' }) : null)));

// Whether the studio may tell you things while you are away — about you
// rather than about any game, which is why it is in the row that is also
// about you and nowhere else (ideas/notifications.md). Absent in a browser
// that cannot do it at all: a control that can never be pressed is left out.
// Blocked is still offered, because there the press has something to say, and
// so is an iPhone or iPad in a Safari tab, where it says to use the Home Screen.
// Three presses round — everything, your name alone, off — and each says what
// the next press does. `mentions` wears the @ a mark wears when it counts
// the messages that named you (chats.js), since it is the same thing asked for.
const BELL = {
  on: { glyph: 'bell', title: 'The studio tells you when somebody says something. Press to hear only your name.' },
  mentions: { glyph: 'bell', title: 'The studio tells you only when somebody calls you by name. Press to stop.' },
  off: { glyph: 'bell-off', title: 'Tell me when somebody says something while I am away' },
  // Off in a browser that has said yes: the announcements still come.
  quiet: { glyph: 'bell-off', title: 'Only the announcements reach you while you are away. Press to hear everything.' },
  blocked: { glyph: 'bell-off', title: 'This browser is blocking notifications' },
  install: { glyph: 'bell-off', title: 'Add the studio to your Home Screen to be told things' },
};

function bell() {
  const state = notifyState();
  if (state === 'unsupported') return null;
  const { glyph, title } = BELL[quietBell() ? 'quiet' : state];
  return h('button', {
    class: `bell${state === 'on' || state === 'mentions' ? ' on' : ''}`,
    title,
    'aria-label': title,
    // Part of the way on is what `mixed` is for.
    'aria-pressed': { on: 'true', mentions: 'mixed' }[state] ?? 'false',
    onclick: toggleNotify,
  }, icon(glyph, 22), state === 'mentions' ? h('span', { class: 'bell-at', text: '@' }) : null);
}

// You: your face, your name and your two numbers, one button to your
// wardrobe — your page, your alias, your joy and chips. ⚠️ Returned: it opens
// a place.
const you = () => h('button', {
  class: 'you',
  title: `Your wardrobe. Scoreboards call you ${S.me.alias}.`,
  onclick: () => openWardrobe(),
},
// Your avatar's head once it wears one, or hair; until then, your initial.
S.me.avatar?.head || S.me.avatar?.hair
  ? avatarHead(S.me.avatar)
  : h('span', { class: 'avatar', text: (S.me.display_name ?? '?').trim().charAt(0).toUpperCase() }),
h('span', { class: 'lately-words' },
  h('span', { class: 'name-text', text: S.me.display_name }),
  h('span', { class: 'you-numbers', text: `${S.me.joy ?? 0} joy, ${S.me.stash ?? 0} chips` })));

export function renderSidebar() {
  const things = lately();
  return h('div', { class: `pane side${S.narrowPane === 'games' ? ' show' : ''}` },
    h('div', { class: 'bar brand-bar' },
      h('div', { class: 'brand' }, wordmark('UNBRIDLED', 'JOY')),
      h('div', { class: 'spacer' }),
      // Putting the whole sidebar away, on a screen wide enough to have it
      // beside the centre: the button at the head of every bar brings it
      // back (person.js, menuButton).
      h('button', {
        class: 'icon only-wide side-away', title: 'Put this away', 'aria-label': 'Put this away',
        onclick: () => { S.sidebar = false; prefs.set('sidebar', 'closed'); render(); },
      }, icon('chevron', 20)),
      // On a phone this pane is a page over the centre, and this the way back
      // to whatever is under it.
      h('button', {
        class: 'icon only-narrow', title: `Back to ${S.project?.name ?? 'where you were'}`,
        'aria-label': `Back to ${S.project?.name ?? 'where you were'}`,
        onclick: () => { S.narrowPane = 'chat'; render(); },
      }, icon('close', 22))),
    h('button', {
      class: 'filled new-game',
      onclick: () => { S.dialog = { kind: 'new-project' }; render(); },
    }, icon('plus', 22), 'New game'),
    places(),
    h('div', { class: 'section-label', text: 'Lately' }),
    h('div', { class: 'scroll lately', 'data-scroll': 'side-lately' },
      announcementsRow(),
      things.length ? things.map((p) => latelyRow(p))
        : h('div', { class: 'pad muted', text: 'Nothing yet. Make a game!' })),
    treeRow(),
    h('div', { class: 'who' }, you(), bell()));
}
