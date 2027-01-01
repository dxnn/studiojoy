// The sidebar (spec/ §6, the shell): New game, the four places, and Lately —
// the few things you were last in — then who is playing together now and the
// playtimes coming, the tree while it is up and, at the foot, you. It lists nothing in full: every game, chat, gallery and person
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
import {
  going, timeOf, copyLink, LISTED_AFTER_MS,
} from './overview.js';
import { worn } from './dressing.js';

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

// How many things Lately holds; the list scrolls under the places.
const LATELY = 10;
// How many things this browser remembers having opened.
const OPENED = 40;

// When something last happened in a project: a write to its tree or a change
// to its row, or the last thing said in it, whichever is later.
const recency = (p) => Math.max(Date.parse(p.updated_at) || 0, Date.parse(p.last_message_at) || 0);

// When you last opened each thing, in this browser: slug to time.
function opened() {
  try {
    return JSON.parse(prefs.get('opened', '{}')) ?? {};
  } catch {
    return {};
  }
}

// Opening a thing is having been in it (main.js, openProject): the newest
// few are kept.
export function stampOpened(slug, now = Date.now()) {
  const kept = Object.entries({ ...opened(), [slug]: now }).sort((a, b) => b[1] - a[1]).slice(0, OPENED);
  prefs.set('opened', JSON.stringify(Object.fromEntries(kept)));
}

// Lately: the things you have a hand in — started, may change, helped — or
// have opened, or that hold something you have not read; whichever moved or
// was opened last comes first. Never an archived one: that is what putting it
// away means. The announcements head it while something in them is new, and
// are one more thing in it otherwise.
//
// ⚠️ Looking at a thing never takes it, or anything else, off the list. It
// did twice over: the thing on screen was put in the last row's place, and
// one that was here for being unread left the moment it was read. Now opening
// is what keeps it — a stamp (stampOpened), which counts as moving — so the
// thing on screen is at the head, and ten newer things are what push one off.
// Exported for test/places.test.js.
export function lately() {
  const seen = opened();
  const heads = (p) => Number(Boolean(p.announce && marked(p)));
  const when = (p) => Math.max(recency(p), seen[p.slug] ?? 0);
  const yours = (p) => p.originator || p.mine || p.helped || marked(p) || p.slug in seen;
  return S.projects
    .filter((p) => !p.archived && yours(p))
    .sort((a, b) => heads(b) - heads(a) || when(b) - when(a))
    .slice(0, LATELY);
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

// How long after you left a game a write to it is still yours: leaving lands
// its pending version (main.js, openProject), a beat after the stamp.
const SETTLED_MS = 60 * 1000;

// Where a press on a thing in Lately lands (Dann, 2027-01-01): on what
// changed in it, rather than wherever it was last left — the view
// openProject is handed, or null for its own choice. Something said that you
// have not read is the room it was said in, straight into it: the one that
// named you, else the one with the newest thing (`unread_in`, which the
// studio says and the stream keeps). A game whose files have changed since
// you were last in it — in this browser, by its stamp, which leaving it
// renews — is its versions, newest first. Never the game on screen, whose
// changes are your own, nor one this browser has never been in, where
// nothing says what is new. Exported for test/places.test.js.
export function changeIn(p, seen = opened()) {
  if (marked(p)) return p.unread_in ? { chat: p.unread_in } : { mode: 'chat' };
  const since = seen[p.slug];
  if (p.kind === 'game' && p.type !== 'design' && p.slug !== S.slug && since !== undefined
    && Date.parse(p.updated_at) > since + SETTLED_MS) return { mode: 'versions' };
  return null;
}

// One thing in Lately: its icon, its name and one line, on its hero when it
// has one. Pressed anywhere, it opens — on what changed in it, when
// something has. ⚠️ Returned: it opens a place. The announcements wear the
// bell: the studio talking to everybody, not one more conversation.
function latelyRow(p) {
  const glyph = p.announce ? 'bell' : KIND_ICON[p.kind];
  const line = p.announce ? lastSaid(p, 'Nothing said yet') : lineOf(p);
  const hero = worn(p.slug, 'hero');
  return h('button', {
    class: `lately-row${p.slug === S.slug ? ' on' : ''}${hero ? ' has-hero' : ''}${marked(p) ? ' marked' : ''}`,
    style: hero ? `--hero-image:url(${hero})` : null,
    title: p.name,
    onclick: () => { S.narrowPane = 'chat'; return openProject(p.slug, { view: changeIn(p) }); },
  },
  worn(p.slug, 'icon')
    ? h('img', { class: 'lately-icon', src: worn(p.slug, 'icon'), alt: '' })
    : tile(glyph, { tint: p.kind === 'chat' ? 'chat' : null }),
  h('span', { class: 'lately-words' },
    h('span', { class: 'lately-name', text: p.name }),
    h('span', { class: 'lately-sub', text: line })),
  // The studio's own dot on a game you started that wears no hero or no
  // icon yet (quests.js): something worth doing, and where.
  needsDressing(p) ? questDot('Not dressed yet: a hero and an icon, under Pictures') : null,
  readMark(p));
}

// How many rooms *Playing now* lists. More than one at once is rare, and
// every row here is taken from Lately's height.
const PLAYING = 3;

// Where a game is played: its page on the games site, or null where the
// studio was not told of one.
const playUrl = (slug) => (S.me.games_url ? `${S.me.games_url}/${slug}/` : null);

// A game's icon, or the tile that stands for what the row is about.
const iconOr = (slug, glyph) => (worn(slug, 'icon')
  ? h('img', { class: 'lately-icon', src: worn(slug, 'icon'), alt: '' })
  : tile(glyph));

// Who is playing together now (spec/ §6): a row a room somebody is in,
// whichever game's — the game and who is in it, opening its Overview — and
// beside it the way in, then the room's link to hand to somebody else.
// ⚠️ That link carries the room's **invite**: somebody with no account who
// follows it plays as a guest (server/rooms.js). Join is the same link, so
// the studio's own people use one too: signed in on the games page they are
// themselves, and otherwise they are asked.
// ⚠️ Side by side, never one control inside another. The first is returned:
// it opens a place.
function playingRows() {
  if (!S.playing.length) return null;
  return [
    h('div', { class: 'section-label', text: 'Playing now' }),
    h('div', { class: 'playtime-rows' }, S.playing.slice(0, PLAYING).map((r) => h('div', { class: 'playtime-row' },
      h('button', {
        class: 'lately-row',
        title: `${r.name}: ${r.players.join(', ')}`,
        onclick: () => { S.narrowPane = 'chat'; return openProject(r.slug, { view: { mode: 'overview' } }); },
      },
      iconOr(r.slug, 'pad'),
      h('span', { class: 'lately-words' },
        h('span', { class: 'lately-name', text: r.name }),
        h('span', { class: 'lately-sub', text: r.players.join(', ') }))),
      r.mine ? h('span', { class: 'pill', text: 'You’re in' })
        : r.full ? h('span', { class: 'pill', text: 'Full' })
          : h('a', {
            class: 'button filled tiny', href: r.url, target: '_blank', rel: 'noopener',
            title: 'Join them\nopens the game in a new tab\nsafe', text: 'Join',
          }),
      h('button', {
        class: 'icon',
        title: 'Copy the link to this room\nstays here\nanybody who has it can play, as a guest',
        'aria-label': 'Copy the link to this room',
        onclick: () => copyLink({ play_url: r.url }),
      }, icon('link', 18))))),
  ];
}

// How many playtimes the sidebar lists, the soonest first.
const PLAYTIMES = 2;

// The playtimes coming, whichever games they are for (spec/ §6): everybody
// is asked to each, so each is here and not only on its game's Overview. A
// row a playtime — the game, when, how many are in — opening that Overview,
// with the one thing to say about it beside it: *I'm in*, or that you are —
// and, once it has begun, the way into the game, which is where it is played
// (a playtime has no room of its own, since 2027-01-01: however anybody
// comes to the game, they are in it). ⚠️ Not one that has begun with
// somebody already playing: that is a row of *Playing now*, over these.
// ⚠️ The row is two buttons side by side, never one inside the other. The
// first is returned: it opens a place.
function playtimeRows() {
  const on = (x) => Date.parse(x.at) <= Date.now() && S.playing.some((r) => r.slug === x.slug);
  const coming = S.playtimes
    .filter((x) => Date.parse(x.at) > Date.now() - LISTED_AFTER_MS && !on(x))
    .slice(0, PLAYTIMES);
  if (!coming.length) return null;
  return [
    h('div', { class: 'section-label', text: 'Playtimes' }),
    h('div', { class: 'playtime-rows' }, coming.map((x) => {
      const started = Date.parse(x.at) <= Date.now();
      const all = x.going ?? [];
      return h('div', { class: 'playtime-row' },
        h('button', {
          class: 'lately-row',
          title: `${x.name}: open its playtimes`,
          onclick: () => { S.narrowPane = 'chat'; return openProject(x.slug, { view: { mode: 'overview' } }); },
        },
        iconOr(x.slug, 'playtime'),
        h('span', { class: 'lately-words' },
          h('span', { class: 'lately-name', text: x.name }),
          h('span', { class: 'lately-sub', text: `${started ? 'On now' : timeOf(x.at)} · ${all.length} in` }))),
        // Begun, and nobody playing yet: the way in, which whoever follows
        // it first makes the room by following.
        started && playUrl(x.slug)
          ? h('a', {
            class: 'button filled tiny', href: playUrl(x.slug), target: '_blank', rel: 'noopener',
            title: 'Join this playtime\nopens the game in a new tab\nsafe', text: 'Join',
          })
          : all.some((g) => g.id === S.me.id)
            ? h('span', { class: 'pill', text: 'You’re in' })
            : h('button', { class: 'filled tiny', text: 'I’m in', onclick: () => going(x, true, x.slug) }));
    })),
  ];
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

// The four places, two by two. A dot says something in that place is new —
// and on the Crew, for an admin, that somebody has asked to join.
// ⚠️ Returned: each opens a place.
const dotFor = (place) => {
  if (place.id === 'crew' && S.me.admin && S.me.waiting > 0) return 'Somebody is waiting to join';
  return S.projects.some((p) => TAB_OF[p.kind] === place.id && !p.archived && marked(p)) ? 'Something new' : null;
};
const places = () => h('div', { class: 'places' }, PLACES.map((place) => h('button', {
  class: `place${placeLit() === place.id ? ' on' : ''}`,
  'aria-current': placeLit() === place.id ? 'page' : null,
  onclick: () => openPlace(place.id),
}, tile(place.icon), h('span', { text: place.label }),
dotFor(place) ? h('span', { class: 'place-dot', title: dotFor(place), 'aria-label': dotFor(place) }) : null)));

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
      onclick: () => { S.dialog = { kind: 'new-project', what: 'game' }; render(); },
    }, icon('plus', 22), 'New game'),
    places(),
    h('div', { class: 'section-label', text: 'Lately' }),
    h('div', { class: 'scroll lately', 'data-scroll': 'side-lately' },
      things.length ? things.map((p) => latelyRow(p))
        : h('div', { class: 'pad muted', text: 'Nothing yet. Make a game!' })),
    // Under Lately and over the tree's spot, where they do not scroll away:
    // who is playing now, then the two playtimes soonest to come.
    playingRows(),
    playtimeRows(),
    treeRow(),
    h('div', { class: 'who' }, you(), bell()));
}
