// The four places (spec/ §6, the shell): Games, Chats, Galleries and the
// Crew, each a page in the centre with everything of its kind on it. The
// sidebar holds only the way to each and the few things you were last in
// (sidebar.js); this is where the whole list is.
//
// A place is where the studio is when nothing is open, so one is always
// chosen: Games to begin with, which is the studio's front door at `/`.

import { h, icon, tile } from './dom.js';
import {
  S, render, prefs, api, openProject, urlAs, loadMe,
} from './main.js';
import { readMark, marked } from './chats.js';
import { avatarFigure } from './avatar.js';
import { openWardrobe } from './wardrobe.js';
import { openPerson, pageBar } from './person.js';
import { needsDressing, questDot } from './quests.js';
import { worn } from './dressing.js';
import { byUpdated, lastSaid } from './sidebar.js';

export const PLACES = [
  { id: 'games', label: 'Games', icon: 'pad' },
  { id: 'chats', label: 'Chats', icon: 'chat' },
  { id: 'galleries', label: 'Galleries', icon: 'pictures' },
  { id: 'crew', label: 'Crew', icon: 'people' },
];

export const isPlace = (id) => PLACES.some((p) => p.id === id);

// Leaving whatever was open, the usual way, and arriving here — one step, so
// one Back undoes it. ⚠️ Returned all the way up: it opens a place (spec/ §17).
export async function openPlace(id) {
  await urlAs('hold', () => openProject(null, { paint: false }));
  S.place = isPlace(id) ? id : 'games';
  S.narrowPane = 'chat';
  render();
  // An admin's Crew says who is waiting to join: asked again on the way in,
  // and never waited for — somebody may have asked since the studio loaded.
  if (S.place === 'crew' && S.me?.admin) loadMe().then(render);
}

const DAY = 24 * 60 * 60 * 1000;
const dayOf = (t) => new Date(t).setHours(0, 0, 0, 0);

// When something happened, in the words a person would use: today,
// yesterday, a few days ago, then the date.
export function dayWhen(at, now = Date.now()) {
  const then = Date.parse(at);
  if (!then) return '';
  const days = Math.round((dayOf(now) - dayOf(then)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(then).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// How long ago something was said, roughly, which is all a conversation
// needs: recently, then hours, then days, then the date. ⚠️ Nothing under an
// hour is counted: a thread is not redrawn as the minutes pass, and "2
// minutes ago" still on screen at ten past would be wrong where "recently"
// is only vague.
const HOUR = 60 * 60 * 1000;
export function agoWhen(at, now = Date.now()) {
  const then = Date.parse(at);
  if (!then) return '';
  const hours = Math.floor((now - then) / HOUR);
  if (hours < 1) return 'recently';
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return days === 1 ? '1 day ago' : `${days} days ago`;
  const date = new Date(then);
  return date.toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
  });
}

// When a thing last changed, and when it was started.
const dated = (word) => (at, now) => (dayWhen(at, now) ? `${word} ${dayWhen(at, now)}` : '');
export const changedWhen = dated('Changed');
export const startedWhen = dated('Started');

// Five groups, in the order you care about them: the games you made; the
// ones somebody else made that you have had a hand in — one of their
// editors, or somebody who has asked their builder for something (`helped`,
// server routes/projects.js); the ones anybody may work on and you have not
// yet; everyone else's — which you can read, play and talk about, and not
// change — and the ones somebody has put away. A group with nothing in it
// says nothing.
//
// The first three are the page; the last two are `shut` — a button at the
// foot with how many it holds, which opens them in place, where *Hide* in
// their heading shuts them again — because neither is what you came for. Archived is its own group
// rather than rows scattered through the rest, because that is what archiving
// a game means. Galleries are grouped the same way, for the same reasons:
// they have authors, an open flag and archiving because a game does.
const hand = (p) => p.mine || p.helped;
export const GAME_GROUPS = [
  { id: 'mine', label: () => 'You started', of: (p) => p.originator },
  { id: 'helped', label: () => 'You helped', of: (p) => !p.originator && hand(p) },
  { id: 'open', label: () => 'You can help', of: (p) => !p.originator && !hand(p) && p.open_edit },
  {
    id: 'others', label: (things) => `Other ${things}`, of: (p) => !p.originator && !hand(p) && !p.open_edit, shut: true,
  },
  {
    id: 'archived', label: () => 'Archived', of: () => true, archived: true, shut: true,
  },
];

// Whether a shut group is showing. Remembered per browser and per list:
// opening the archived games is not opening the archived galleries.
const groupKey = (group, kind) => `group-${kind === 'game' ? '' : `${kind}-`}${group.id}`;
const groupOpen = (group, kind) => !group.shut || prefs.get(groupKey(group, kind), 'closed') === 'open';

// A game with no hero wears a colour of its own, the same one every time.
const hueOf = (slug) => [...slug].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('');

// What a card says under its name: when yours last changed, and whose
// somebody else's is — the thing you want to know about a game you did not
// start.
function cardLine(p) {
  if (p.originator) return changedWhen(p.updated_at);
  const others = p.authors.filter((a) => a.id !== S.me.id).map((a) => a.display_name);
  if (others.length === 0) return changedWhen(p.updated_at);
  return `${hand(p) ? 'With' : 'By'} ${others.join(', ')}`;
}

// One game or gallery: its hero, or its own colour and initials; its icon,
// its name and one line. Pressed anywhere, it opens. ⚠️ Returned.
function card(p) {
  const hero = worn(p.slug, 'hero');
  const pic = worn(p.slug, 'icon');
  return h('button', {
    class: `panel thing-card${p.archived ? ' archived' : ''}${marked(p) ? ' marked' : ''}`,
    title: p.name,
    onclick: () => { S.narrowPane = 'chat'; return openProject(p.slug); },
  },
  h('span', {
    class: `thing-hero${hero ? ' has-hero' : ''}`,
    style: hero ? `--hero-image:url(${hero})` : `--hue:${hueOf(p.slug)}`,
  },
  hero || pic ? null : h('span', { class: 'thing-initials', text: initials(p.name) }),
  // A status, not a control: it does not light up and it does not click.
  p.published && !p.archived
    ? h('span', { class: 'thing-badge', title: 'Published', 'aria-label': 'Published' }, icon('globe', 18)) : null),
  h('span', { class: 'thing-foot' },
    pic ? h('img', { class: 'thing-icon', src: pic, alt: '' }) : null,
    h('span', { class: 'lately-words' },
      h('span', { class: 'lately-name', text: p.name }),
      h('span', { class: 'lately-sub', text: cardLine(p) })),
    needsDressing(p) ? questDot('Not dressed yet: a hero and an icon, under Pictures') : null,
    readMark(p)));
}

const heading = (text, count, ...more) => h('h2', { class: 'place-heading' },
  text, count === undefined ? null : h('span', { class: 'count', text: String(count) }), ...more);

// The top of a place: what it is, the search, and the one thing it makes.
const placeBar = (place, make) => pageBar(
  tile(place.icon), h('h1', { class: 'title', text: place.label }),
  h('div', { class: 'spacer' }),
  make ? h('button', {
    text: make.label, onclick: () => { S.dialog = { ...make.dialog }; render(); },
  }) : null,
);

const page = (place, make, ...kids) => h('div', {
  class: `pane chat place${S.narrowPane === 'chat' ? ' show' : ''}`,
}, placeBar(place, make), h('div', { class: 'scroll place-body', 'data-scroll': `place-${place.id}` }, ...kids));

// Games, and galleries the same way: the three groups that are yours to do
// something with, then the two that are not, shut at the foot.
function thingsPage(place, kind, { things, make, empty }) {
  const all = S.projects.filter((p) => p.kind === kind);
  const found = GAME_GROUPS.map((group) => ({
    group,
    list: all.filter((p) => Boolean(p.archived) === Boolean(group.archived)).filter(group.of).sort(byUpdated),
  })).filter((x) => x.list.length);
  const turn = (group, to) => () => { prefs.set(groupKey(group, kind), to); render(); };
  // A group that was opened is shut again from its own heading, where it is.
  const section = ({ group, list }) => [
    heading(group.label(things), list.length, group.shut ? h('button', {
      class: 'link', text: 'Hide', 'aria-expanded': 'true', onclick: turn(group, 'closed'),
    }) : null),
    h('div', { class: 'card-grid' }, list.map(card)),
  ];
  // ⚠️ A group is its button at the foot or its cards on the page, never
  // both: the button of one that was open stayed at the foot, saying what it
  // said shut, and read as a second group nobody had opened.
  const shut = found.filter((x) => !groupOpen(x.group, kind));
  return page(place, make,
    found.length ? null : h('p', { class: 'muted', text: empty }),
    found.filter((x) => groupOpen(x.group, kind)).map(section),
    // Its count on it: a shut group with no number is a question.
    shut.length ? h('div', { class: 'row wrap place-foot' }, shut.map(({ group, list }) => h('button', {
      class: 'quiet', 'aria-expanded': 'false', onclick: turn(group, 'open'),
    }, group.label(things), h('span', { class: 'count', text: String(list.length) })))) : null);
}

// A chat is a game with the game taken out: the same thread and the same
// helpers, no files and no preview. The announcements head the list.
function chatsPage(place) {
  const said = (p) => Date.parse(p.last_message_at) || 0;
  const chats = S.projects.filter((p) => p.kind === 'chat')
    .sort((a, b) => Number(Boolean(b.announce)) - Number(Boolean(a.announce)) || said(b) - said(a));
  return page(place, { label: 'New chat', dialog: { kind: 'new-project', what: 'chat' } },
    // Dressed as a row of Lately is (dressing.js): its icon for the tile, its
    // hero behind its words.
    chats.length ? h('div', { class: 'card-rows' }, chats.map((p) => {
      const hero = worn(p.slug, 'hero');
      const pic = worn(p.slug, 'icon');
      return h('button', {
        class: `panel chat-card${hero ? ' has-hero' : ''}${marked(p) ? ' marked' : ''}`,
        style: hero ? `--hero-image:url(${hero})` : null,
        title: p.announce ? `${p.name} — what the studio says to everybody` : p.name,
        onclick: () => { S.narrowPane = 'chat'; return openProject(p.slug); },
      }, pic ? h('img', { class: 'lately-icon', src: pic, alt: '' }) : tile(p.announce ? 'bell' : 'chat', { tint: 'chat' }),
      h('span', { class: 'lately-words' },
        h('span', { class: 'lately-name', text: p.name }),
        h('span', { class: 'lately-sub', text: lastSaid(p, 'Nothing said yet') })),
      readMark(p));
    }))
      : h('p', { class: 'muted', text: 'No chats yet.' }));
}

// The crew is everyone in the studio, in two kinds: the people, then the
// helpers. Both belong to the studio rather than to one game.
function crewPage(place) {
  const aliasOf = (p) => (p.id === S.me.id ? S.me.alias : p.alias) ?? '';
  const settings = () => { S.dialog = { kind: 'studio' }; render(); };
  return page(place, { label: 'New helper', dialog: { kind: 'new-agent' } },
    // Somebody has asked to join from the games page: an admin's to answer,
    // in Studio settings, and said here because nothing else ever did — the
    // list is in a dialog behind a button at the foot of this page, and is
    // not even there until somebody is on it.
    S.me.admin && S.me.waiting > 0 ? h('div', { class: 'card-rows' }, h('button', {
      class: 'panel chat-card marked', title: 'Let them in, or turn them away', onclick: settings,
    }, tile('people'),
    h('span', { class: 'lately-words' },
      h('span', { class: 'lately-name', text: 'Waiting to join' }),
      h('span', { class: 'lately-sub', text: S.me.waiting === 1 ? '1 person asked' : `${S.me.waiting} people asked` })))) : null,
    heading('Humans', S.people.length),
    // Lined up, each their whole avatar over both their names — the alias
    // they chose, which is who they are on every scoreboard, and under it
    // the one the studio calls them: the one place in the studio everybody
    // is seen together, and where the two names are matched up.
    h('div', { class: 'crew-line' }, S.people.map((p) => {
      const you = p.id === S.me.id;
      const [first, under] = aliasOf(p) ? [aliasOf(p), p.display_name] : [p.display_name, null];
      // Their figure, and on a click their page (person.js) — yours being
      // your wardrobe, where it is changed. ⚠️ Returned: it opens a place.
      return h('div', { class: 'crew-card' },
        h('button', {
          class: 'hname',
          title: you ? 'You — your wardrobe' : `${p.display_name}’s page`,
          onclick: () => (you ? openWardrobe() : openPerson(p.id)),
        }, avatarFigure(you ? S.me.avatar : p.avatar, { size: 'crew' }),
        h('span', { text: first }),
        under ? h('span', { class: 'crew-under', text: under }) : null),
        you ? h('span', { class: 'tag', text: 'you' }) : null);
    })),
    heading('Helpers', S.agents.length),
    // A helper belongs to the studio; which chat it is in is shown and
    // changed in that chat. Pressed, it is the helper to change.
    S.agents.length ? h('div', { class: 'card-rows' }, S.agents.map((agent) => h('button', {
      class: 'panel chat-card', title: `Change ${agent.name}`,
      onclick: () => { S.dialog = { kind: 'edit-agent', agent }; render(); },
    }, tile('robot', { tint: 'chat' }),
    h('span', { class: 'lately-words' }, h('span', { class: 'lately-name', text: agent.name })))))
      : h('p', { class: 'muted', text: 'No helpers yet.' }),
    // Only an admin has anything to open here, so only an admin is offered
    // it. The server refuses the routes behind it either way.
    S.me.admin ? h('div', { class: 'row wrap place-foot' }, h('button', {
      class: 'quiet', text: 'Studio settings',
      title: 'People, passwords and what each of them may spend',
      onclick: settings,
    })) : null);
}

// Leaving: from the foot of your wardrobe, and from the search.
export async function signOut() {
  await api('POST', '/api/logout');
  location.href = '/';
}

export function renderPlace() {
  const place = PLACES.find((p) => p.id === S.place) ?? PLACES[0];
  if (place.id === 'chats') return chatsPage(place);
  if (place.id === 'crew') return crewPage(place);
  if (place.id === 'galleries') {
    return thingsPage(place, 'gallery', {
      things: 'galleries',
      make: { label: 'New gallery', dialog: { kind: 'new-project', what: 'gallery' } },
      empty: 'No galleries yet. Make one for your pictures, movies and music!',
    });
  }
  return thingsPage(place, 'game', { things: 'games', make: null, empty: 'No games yet. Make one!' });
}
