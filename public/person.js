// Somebody's page (spec/ §6, server/people.js): a person in the studio as
// everybody else sees them — what they say about themselves, in their own
// colours, their avatar, their joy and chips, the games they have published
// and the gear they made and own. The centre pane at /people/<id>, from their
// row in the Crew tab. Your own is your wardrobe, which is where you change
// it (wardrobe.js), so a press on your own row goes there instead.

import { h } from './dom.js';
import {
  S, render, api, say, problem, openProject, prefs, urlAs,
} from './main.js';
import { avatarFigure, gearSrc } from './avatar.js';
import { rgbaOf, hexOf } from './pixel-editor.js';

// A colour box's #rrggbb as linear light and back, and how bright that is
// (WCAG's relative luminance: 0 is black, 1 is white).
const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const boxed = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
const brightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// The colours a page wears (wardrobe.css, and loudly, once its owner has
// picked any — main.js says so on the shell): its owner's four, with the two
// that words depend on brought to where they can be read. The Background is
// under every word, and the studio's words are light and stay light, so it
// is a darker shade of itself — yellow is olive, never a white page. The
// Bright colour is what the headings are written in, so it is a paler one —
// black is grey. One already there is left alone, and so are the other two,
// which nothing is written on or in. 0.03 under 0.4 is 5.6 to 1, and the
// muted words on 0.03 are 4.5.
const DARK = 0.03;
const BRIGHT = 0.4;
export function pageLook(look = {}) {
  const worn = { ...look };
  const light = (role) => rgbaOf(look[role]).slice(0, 3).map(linear);
  if (look.deep) {
    const rgb = light('deep');
    const y = brightness(rgb);
    if (y > DARK) worn.deep = hexOf(rgb.map((c) => boxed(c * DARK / y)));
  }
  if (look.highlight) {
    const rgb = light('highlight');
    const y = brightness(rgb);
    const white = (BRIGHT - y) / (1 - y);
    if (y < BRIGHT) worn.highlight = hexOf(rgb.map((c) => boxed(c + white * (1 - c))));
  }
  return worn;
}

// Leaving whatever was open, the usual way, and arriving here — one step, so
// one Back undoes it. ⚠️ Returned all the way up: it opens a place (spec/ §17).
export async function openPerson(id) {
  await urlAs('hold', () => openProject(null));
  S.person = { id, data: null };
  S.narrowPane = 'chat';
  await loadPerson();
}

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
}, S.icons.get(p.slug) ? h('img', { class: 'item-icon', src: S.icons.get(p.slug), alt: '' }) : null,
h('span', { text: p.name }))));

export const gearGrid = (gear) => h('div', { class: 'gear-grid' }, ...gear.map((g) => h('div', { class: 'gear-piece' },
  h('img', { class: `gear ${g.slot}`, src: gearSrc(g.id, g.shows), alt: '' }),
  h('span', { class: 'gear-name', text: g.name }),
  h('span', { class: 'hint muted', text: `by ${g.maker}` }))));

// The centre pane's own shell, as the studio with no game open has it.
export const pageBar = (...kids) => h('div', { class: 'bar' },
  h('button', { class: 'quiet only-narrow', text: '☰ Games', onclick: () => { S.narrowPane = 'games'; render(); } }),
  !S.sidebar && h('button', {
    class: 'icon only-wide', text: '☰', title: 'Show games and helpers',
    onclick: () => { S.sidebar = true; prefs.set('sidebar', 'open'); render(); },
  }),
  ...kids);

export function renderPerson() {
  const st = S.person;
  const d = st.data;
  const name = d?.display_name ?? S.people.find((p) => p.id === st.id)?.display_name ?? 'Somebody';
  const pane = (...kids) => h('div', { class: `pane chat wardrobe person-page${S.narrowPane === 'chat' ? ' show' : ''}` },
    pageBar(h('div', { class: 'title', text: `${name}’s page` }),
      d ? h('span', { class: 'wardrobe-joy', text: `${d.joy} joy · ${d.stash} chips` }) : null),
    ...kids);
  if (st.gone) return pane(h('p', { class: 'pad hint muted', text: 'They are not in the studio now.' }));
  if (!d) return pane(h('p', { class: 'pad hint muted', text: 'Opening their page…' }));
  const games = publishedBy(d.id);
  return pane(h('div', { class: 'scroll wardrobe-body', 'data-scroll': 'person' },
    d.about ? h('p', { class: 'person-about', text: d.about }) : null,
    h('section', { class: 'wardrobe-you' }, avatarFigure(d.avatar, { size: 'big' })),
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
