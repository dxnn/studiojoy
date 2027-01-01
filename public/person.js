// Somebody's page (spec/ §6, server/people.js): a person in the studio as
// everybody else sees them — what they say about themselves, in their own
// colours, their avatar, their joy and chips, the games they have published
// and the gear they made and own. The centre pane at /people/<id>, from their
// card on the Crew page. Your own is your wardrobe, which is where you change
// it (wardrobe.js), so a press on your own card goes there instead.

import { h, icon } from './dom.js';
import {
  S, render, api, say, problem, openProject, urlAs, prefs,
} from './main.js';
import { avatarFigure, gearSrc } from './avatar.js';
import { openWardrobe } from './wardrobe.js';
import { pageLook } from './look.js';
import { trophyCase } from './quests.js';
import { searchButton } from './search.js';
import { worn } from './dressing.js';

// Leaving whatever was open, the usual way, and arriving here — one step, so
// one Back undoes it. ⚠️ Returned all the way up: it opens a place (spec/ §17).
export async function openPerson(id) {
  await urlAs('hold', () => openProject(null, { paint: false }));
  S.person = { id, data: null };
  S.narrowPane = 'chat';
  // The page at once, empty, and never the place's cards on the way to it.
  render();
  await loadPerson();
}

// Somebody, as the way to their page (Dann, 2027-01-01): their head, their
// alias or their name, wherever the studio shows one — a link, since it
// looks at something. Yourself is your wardrobe. With nobody to go to — a
// helper, an account that has left — what was handed in, as it was.
// ⚠️ Returned, and the click goes no further: the row it is in may open
// something of its own. Never on the games origin, which has no such page.
export const toPerson = (id, ...kids) => (id ? h('a', {
  class: 'person-link', href: id === S.me?.id ? '/wardrobe' : `/people/${id}`,
  title: 'See their page',
  onclick: (e) => {
    e.preventDefault();
    e.stopPropagation();
    // Out of a dialog it was pressed in — a piece of gear's, say — and out
    // of a menu: the page is what is being looked at now.
    S.dialog = null;
    S.menu = null;
    return id === S.me?.id ? openWardrobe() : openPerson(id);
  },
}, ...kids) : kids);

export async function loadPerson() {
  const { id } = S.person;
  const res = await api('GET', `/api/users/${id}`);
  if (S.person?.id !== id) return;
  if (res.ok) {
    S.person.data = res.body;
    S.look = pageLook(res.body.look);
  } else {
    S.person.gone = res.status === 404;
    if (!S.person.gone) say(problem(res, 'Could not open their page.'), true);
  }
  render();
}

export function closePerson() {
  if (!S.person) return;
  S.person = null;
  S.look = {};
}

// What somebody has published, read from the list the sidebar already holds,
// each opening in a new tab on the games site.
export function publishedBy(userId) {
  return S.projects.filter((p) => p.kind === 'game' && p.published && !p.archived
    && p.authors.some((a) => a.id === userId));
}

export const gameLinks = (games) => h('div', { class: 'person-games' }, ...games.map((p) => h('a', {
  class: 'person-game', href: `${S.me.games_url}/${p.slug}/`, target: '_blank', rel: 'noreferrer',
}, worn(p.slug, 'icon') ? h('img', { class: 'item-icon', src: worn(p.slug, 'icon'), alt: '' }) : null,
h('span', { text: p.name }))));

export const gearGrid = (gear) => h('div', { class: 'gear-grid' }, ...gear.map((g) => h('div', { class: 'gear-piece' },
  h('img', { class: `gear ${g.slot}`, src: gearSrc(g.id, g.shows), alt: '' }),
  h('span', { class: 'gear-name', text: g.name }),
  // Whoever made it, as the way to their page.
  h('span', { class: 'hint muted' }, 'by ', toPerson(g.made_by, h('span', { text: g.maker }))))));

// The centre pane's own shell, as the studio with no game open has it: the
// way to the rest of the studio on a phone, what the page is, and the search
// at the end of it, as over a game.
export const pageBar = (...kids) => h('div', { class: 'bar' }, menuButton(), ...kids, searchButton());

// On a phone the sidebar is a page of its own, and this the way to it from
// whatever is in the centre (narrow.css shows it there and nowhere else).
// ⚠️ On a phone always, and on a wide screen only while the sidebar is put
// away, which this brings back.
export const menuButton = () => h('button', {
  class: `icon menu-button${S.sidebar ? ' only-narrow' : ''}`,
  title: 'Games and the rest of the studio', 'aria-label': 'Games and the rest of the studio',
  onclick: () => {
    S.narrowPane = 'games';
    if (!S.sidebar) { S.sidebar = true; prefs.set('sidebar', 'open'); }
    render();
  },
}, icon('menu', 24));

export function renderPerson() {
  const st = S.person;
  const d = st.data;
  const name = d?.display_name ?? S.people.find((p) => p.id === st.id)?.display_name ?? 'Somebody';
  const pane = (...kids) => h('div', { class: `pane chat wardrobe person-page${S.narrowPane === 'chat' ? ' show' : ''}` },
    pageBar(h('div', { class: 'title', text: `${name}’s page` }),
      d?.rank ? h('span', { class: 'rank', text: `Rank ${d.rank}` }) : null,
      d ? h('span', { class: 'wardrobe-joy', text: `${d.joy} joy · ${d.stash} chips` }) : null),
    ...kids);
  if (st.gone) return pane(h('p', { class: 'pad hint muted', text: 'They are not in the studio now.' }));
  if (!d) return pane(h('p', { class: 'pad hint muted', text: 'Opening their page…' }));
  const games = publishedBy(d.id);
  return pane(h('div', { class: 'scroll wardrobe-body', 'data-scroll': 'person' },
    d.about ? h('p', { class: 'person-about', text: d.about }) : null,
    h('section', { class: 'wardrobe-you' }, avatarFigure(d.avatar, { size: 'big' })),
    // Their trophy case (quests.js): nothing at all while it is empty.
    trophyCase(d.trophies, 'Their trophies'),
    h('section', {},
      h('h3', { text: 'Games they have published' }),
      games.length ? gameLinks(games) : h('p', { class: 'hint muted', text: 'None yet.' })),
    h('section', {},
      h('h3', { text: 'Gear they made' }),
      d.made.length ? gearGrid(d.made) : h('p', { class: 'hint muted', text: 'None yet.' })),
    h('section', {},
      h('h3', { text: 'Gear they have bought' }),
      d.owned.length ? gearGrid(d.owned) : h('p', { class: 'hint muted', text: 'None yet.' }))));
}
