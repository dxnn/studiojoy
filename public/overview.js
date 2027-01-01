// The Overview (spec/ §6): a game's first tab, and the map of the rest. At
// the top the game itself — its hero, what it says it is, its link and the
// way onto the games page. Then a card a thing, in the order they matter
// (Dann, 2027-01-01): a playtime that is coming; the Wizard, while it has a
// step left; what there is to earn in it and what has been, once it is
// published; what it is made of; its newest levels and who made them;
// Playtimes when nobody has picked one; its scores; who may change it — and
// the Wizard last, once every step is done. The rarer choices are at the
// foot, and ⚠️ anything red is there, last, whichever it is: Archive, or
// Unpublish on a published game. Everything here is somewhere else too, one
// press away.
//
// ⚠️ Kept short on purpose: a card says a state in a word or two and explains
// nothing.
//
// Nothing is greyed out: a choice somebody may not make is left out, by the
// one list every surface asks (chat.js, gameChoices).

import { h, icon, tile } from './dom.js';
import {
  S, api, say, problem, more, render, openMode, setPlaytimes, hasTree,
} from './main.js';
import { gameChoices } from './chat.js';
import { wizardCount } from './wizard.js';
import { askBuilder, openChat } from './chats.js';
import { refreshFiles, chooseFile } from './files.js';
import { WORDS_FILE } from './config-file.js';
import { avatarHead, avatarOf } from './avatar.js';
import { countIn } from './edit.js';
import { typeTitle } from './game-design-form.js';
import { pagesIn } from './game-types.js';
import { changedWhen, startedWhen, dayWhen } from './places.js';
import { scoresOn, showScore } from './scoreboard.js';
import { gameNumbers, loadCounts } from './achievements-form.js';
import { loadLevel } from './level-form.js';
import { toPerson } from './person.js';
import { worn } from './dressing.js';

// How many rows a card shows of what its page holds in full.
const ROWS = 3;
// server/playtimes.js's, which decides what a fresh look is sent; and how
// long before one its room is offered, which is when the first reminder goes.
export const LISTED_AFTER_MS = 60 * 60 * 1000;
const EARLY_MS = 10 * 60 * 1000;

// A choice as a button, when it is one this person may make.
function choice(choices, kind, attrs = {}) {
  const c = choices.find((x) => x.kind === kind);
  return c ? h('button', {
    class: c.danger ? 'danger' : 'quiet',
    text: c.text.replace(/…$/, ''), title: c.title, onclick: c.onPick, ...attrs,
  }) : null;
}

// A card: what it is about on its tile, a number beside its name when it has
// one — gold, as a number is — and whatever it holds.
// `beside` is that number, or a node of the card's own — a button, say.
const card = (glyph, name, beside, ...kids) => h('div', { class: 'panel overview-card' },
  h('div', { class: 'overview-card-head' },
    tile(glyph), h('h3', {}, name),
    beside === null || beside === undefined ? null
      : typeof beside === 'object' ? beside : h('span', { class: 'num', text: String(beside) })),
  ...kids);

// Looking at more of something is a link (CLAUDE.md, the three conventions).
// ⚠️ Returned: it opens a place.
const lookAt = (text, mode) => h('button', { class: 'link', text, onclick: () => openMode(mode) });

const MULTIPLAYER = 'studio/multiplayer.js';
export const hasMultiplayer = () => S.files.some((f) => f.path === MULTIPLAYER);

// What type of game it is, by the type's own name: the template it grew
// from. Beside the rest the title drops its article — "A racing game" is
// *Racing game*. Nothing while it is still in Game Design, which has not
// said yet, and nothing for a blank page, which is no type worth saying.
function typeName(p) {
  const title = p.type === 'design' || !p.type ? undefined : typeTitle(p.type);
  if (title === undefined) return null;
  const bare = title.replace(/^An? /, '');
  return bare.charAt(0).toUpperCase() + bare.slice(1);
}

export async function copyLink(p) {
  try {
    await navigator.clipboard.writeText(p.play_url);
    say('Copied the link.');
  } catch {
    say(`The link is ${p.play_url}`);
  }
}

// The game itself: its hero, what it says it is, its link, and the way onto
// the games page, green — the dialog behind it saying what that means. The
// way off it is red, and at the foot with the rest of what is.
function top(p, choices) {
  const hero = worn(p.slug, 'hero');
  const pic = hero ?? worn(p.slug, 'icon');
  const facts = [
    typeName(p), hasMultiplayer() ? 'Multiplayer' : null,
    startedWhen(p.created_at),
    changedWhen(S.projects.find((x) => x.slug === p.slug)?.updated_at ?? p.updated_at),
  ].filter(Boolean);
  const publish = choices.find((c) => c.kind === 'publish');
  const words = p.can_edit && !p.archived && S.files.some((f) => f.path === WORDS_FILE);
  return h('div', { class: 'panel overview-top' },
    pic ? h('img', { class: hero ? 'overview-hero' : 'overview-icon', src: pic, alt: '' }) : null,
    h('div', { class: 'overview-about' },
      // What the game says it is, in its own words — the tagline of its
      // `config/words.js`, which its own title screen shows (read by the
      // server, and again when the file changes). The game's, so nothing is
      // here when it has said nothing. The pencil is the way to the file,
      // for whoever may change it. ⚠️ Returned: it opens a place.
      p.about ? h('div', { class: 'overview-sentence' }, p.about, words ? h('button', {
        class: 'icon tiny overview-pencil', 'aria-label': 'Change these words',
        title: 'Change these words\ngoes to words.js; closing it comes back\nsafe',
        onclick: () => chooseFile(WORDS_FILE, { back: 'overview' }),
      }, icon('pencil', 16)) : null) : null,
      h('div', { class: 'overview-facts', text: facts.join(' · ') }),
      h('div', { class: 'row wrap' },
        // A game still in Game Design has no game to link to.
        p.play_url && p.type !== 'design' ? h('button', {
          class: 'filled', title: `Anyone with this link can play this game\n${p.play_url}`,
          onclick: () => copyLink(p),
        }, icon('link', 20), 'Copy the link') : null,
        publish && !p.published ? h('button', { class: 'filled ok', text: 'Publish', onclick: publish.onPick }) : null,
        choice(choices, 'unarchive'),
        // A status, not a control: it does not light up and it does not click.
        p.archived ? h('span', { class: 'tag', text: 'Archived' })
          : p.published ? h('span', { class: 'pill', text: 'Published' }) : null)));
}

// The Wizard (wizard.js): how many steps the game holds, a segment a step,
// the one it is on, and the way to its page — where the step is done.
function wizard(p) {
  const { held, of, next } = wizardCount(p);
  if (!of) return null;
  return card('wand', 'Wizard', `${held} of ${of}`,
    h('div', { class: 'segments' }, Array.from({ length: of }, (_, i) => h('span', { class: i < held ? 'on' : null }))),
    h('div', { class: 'overview-strong', text: next ?? 'Every step done' }),
    lookAt(next ? 'Do this step' : 'See every step', 'wizard'));
}

// A row of a card: what it is, and its number — gold, as a number is. Its
// words are the studio's own, and counted as such (test/overview.test.js).
const numberRow = (label, n) => h('div', { class: 'overview-number' },
  h('span', { class: 'overview-row-name', text: label }), h('span', { class: 'num', text: showScore(n) }));

// What there is to earn in a published game, and what has been: how many
// achievements, the joy on them and how many are trophies; the joy it has
// given and the trophies anybody has won; and the top of its board. A zero
// is said. ⚠️ Nothing before it is published — no joy is paid until then
// (server/joy.js) — nor until the numbers have been read once. No way on of
// its own: the line under it, in What's inside, is the way to them.
function earned(p) {
  const n = p.published ? gameNumbers(p.slug) : null;
  if (!n) return null;
  return card('cup', 'Achievements', n.achievements,
    numberRow('Joy to earn', n.joy), numberRow('Trophies', n.trophies),
    numberRow('Joy given', n.paid), numberRow('Trophies won', n.won),
    scoresOn() ? numberRow('High score', S.scores?.[0]?.score ?? 0) : null);
}

// Who is winning. Each row is its alias, as everywhere, or the person behind
// it when the studio has asked — and the way to their page.
function scores() {
  if (!scoresOn()) return null;
  const all = S.scores ?? [];
  const players = new Set(all.map((s) => s.name)).size;
  return card('cup', 'Scores', players ? `${players} ${players === 1 ? 'player' : 'players'}` : null,
    all.length ? all.slice(0, ROWS).map((s) => h('div', { class: 'overview-row' },
      h('span', { class: 'overview-row-name' }, toPerson(s.by, S.realNames && s.real ? s.real : s.name)),
      h('span', { class: 'num', text: showScore(s.score) })))
      : h('div', { class: 'muted', text: 'None yet' }),
    lookAt('See everybody', 'scores'));
}

/* Levels --------------------------------------------------------------------- */

const LEVEL_FILES = ['config/level.js', 'config/bodies.js'];
const hasLevels = () => S.files.some((f) => LEVEL_FILES.includes(f.path));

// Who made each level (server/levels.js): read from the level file's own
// history, so asked for on the way in and never waited for.
let made = { slug: null, list: [] };

async function loadLevelsMade() {
  const slug = S.slug;
  const res = await api('GET', `/api/projects/${slug}/levels`);
  if (!res.ok || S.slug !== slug) return;
  const same = made.slug === slug && JSON.stringify(made.list) === JSON.stringify(res.body.levels);
  made = { slug, list: res.body.levels ?? [] };
  if (!same && S.mode === 'overview') render();
}

// What the page shows that did not come with the game: who made its levels,
// and what a published one has given. ⚠️ Called on the way to the page and
// when a version lands (main.js, stream.js) — never by a render.
export function overviewNeeds() {
  if (S.mode !== 'overview' || !hasTree() || !S.project) return;
  if (hasLevels()) loadLevelsMade();
  if (S.project.published) {
    const slug = S.slug;
    loadCounts(slug).then((fresh) => { if (fresh && S.slug === slug && S.mode === 'overview') render(); });
  }
}

// The newest levels, the last made first: what each is called, and who made
// it — their face and their alias, the way to their page; a helper's name,
// plain — and when.
function levels(p) {
  if (made.slug !== p.slug || !made.list.length || !hasLevels()) return null;
  const page = pagesIn(p, 'edit').find((m) => m.id === 'level' || m.id === 'world');
  const newest = [...made.list].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.n - a.n).slice(0, ROWS);
  return card('level', 'Levels', made.list.length,
    newest.map((lv) => {
      const avatar = lv.by_id ? avatarOf(S, lv.by_id) : null;
      return h('div', { class: 'overview-row' },
        h('span', { class: 'overview-row-name', text: lv.name || `Level ${lv.n}` }),
        h('span', { class: 'overview-row-sub level-maker' }, toPerson(lv.by_id,
          avatar?.head || avatar?.hair ? avatarHead(avatar) : null,
          h('span', { text: lv.alias ?? lv.by }))),
        h('span', { class: 'overview-row-sub', text: dayWhen(lv.at) }));
    }),
    page ? lookAt('Make one', page.id) : null);
}

// A time, as this person's own clock and calendar say it.
export const timeOf = (at) => new Date(at).toLocaleString(undefined, {
  weekday: 'long', hour: 'numeric', minute: '2-digit',
});

// A list as it is said: Robin; Robin and Mika; Robin, Mika and you.
const said = (names) => (names.length < 3 ? names.join(' and ')
  : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// Who has said they are in: you last, as "you".
function goingWords(going) {
  const me = going.some((g) => g.id === S.me.id);
  const names = [...going.filter((g) => g.id !== S.me.id).map((g) => g.name), ...(me ? ['you'] : [])];
  if (names.length === 0) return 'Nobody yet';
  if (me) return names.length === 1 ? 'Only you so far' : said(names);
  return `${said(names)} ${names.length === 1 ? 'is' : 'are'} in`;
}

// Say you are in, or that you cannot make it after all — of the open game's
// playtime, or of any game's from the sidebar. From the answer: the stream
// says it too, when it is up.
export async function going(playtime, on, slug = S.slug) {
  const res = await api(on ? 'PUT' : 'DELETE', `/api/projects/${slug}/playtimes/${playtime.id}/going`);
  if (!res.ok) { say(problem(res, 'Could not change that.'), true); return; }
  setPlaytimes(slug, res.body.playtimes);
  render();
}

// A playtime: its day on a block, when, who set it up, who is in — and the
// one thing to do about it. Not joined, that is I'm in; joined, a way out;
// from ten minutes before, the way into the game, in a tab of its own.
function playtimeRow(p, playtime) {
  const mine = playtime.made_by === S.me.id;
  const at = new Date(playtime.at);
  const started = at.getTime() <= Date.now();
  const soon = at.getTime() - Date.now() <= EARLY_MS;
  const all = playtime.going ?? [];
  const me = all.some((g) => g.id === S.me.id);
  return h('div', { class: `overview-playtime${started ? ' on' : ''}` },
    h('div', { class: 'row' },
      h('div', { class: 'day-block' },
        h('span', { class: 'day-month', text: at.toLocaleString(undefined, { month: 'short' }) }),
        h('span', { class: 'day-number', text: String(at.getDate()) })),
      h('div', { class: 'lately-words' },
        h('span', { class: 'lately-name', text: started ? 'On now' : timeOf(playtime.at) }),
        h('span', { class: 'lately-sub', text: [started ? null : inDays(at), `${mine ? 'You' : playtime.maker} set it up`].filter(Boolean).join(' · ') })),
      mine || (p.can_edit && !p.archived) ? more(`playtime:${playtime.id}`, [{
        text: 'Call it off',
        danger: true,
        onPick: async () => {
          const slug = S.slug;
          const res = await api('DELETE', `/api/projects/${slug}/playtimes/${playtime.id}`);
          if (!res.ok) { say(problem(res, 'Could not call it off.'), true); return; }
          setPlaytimes(slug, res.body.playtimes);
          render();
        },
      }], { label: 'More about this playtime' }) : null),
    h('div', { class: 'row going' },
      all.map((g) => [g.id, avatarOf(S, g.id)]).filter(([, a]) => a?.head || a?.hair)
        .map(([id, a]) => toPerson(id, avatarHead(a))),
      h('span', { class: 'lately-sub', text: goingWords(all) })),
    h('div', { class: 'row wrap' },
      // The game itself: a playtime is played wherever the game is, so
      // however anybody comes to it they are in it (Dann, 2027-01-01).
      soon ? h('a', {
        class: 'button filled', href: p.play_url, target: '_blank', rel: 'noopener',
        title: 'Join them\nopens the game in a new tab\nsafe', text: 'Join them',
      }) : null,
      // In: said as a state, with the way out beside it.
      me ? [h('span', { class: 'pill', text: 'You’re in' }),
        h('button', { class: 'quiet', text: 'Can’t make it', onclick: () => going(playtime, false) })]
        : h('button', { class: soon ? 'quiet' : 'filled', text: 'I’m in', onclick: () => going(playtime, true) })));
}

// A playtime after the soonest: one line — when, how many are in — and its
// one button. Who is in, and the way to call it off, are on it once it is
// the soonest.
function playtimeLine(playtime) {
  const all = playtime.going ?? [];
  const me = all.some((g) => g.id === S.me.id);
  return h('div', { class: 'overview-row' },
    h('span', { class: 'grow', title: goingWords(all), text: `${timeOf(playtime.at)} · ${inDays(playtime.at)} · ${all.length} in` }),
    me ? h('button', { class: 'quiet tiny', text: 'Can’t make it', onclick: () => going(playtime, false) })
      : h('button', { class: 'quiet tiny', text: 'I’m in', onclick: () => going(playtime, true) }));
}

// How far off a day is, as it is said.
function inDays(at) {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / (24 * 60 * 60 * 1000));
  return days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
}

// The playtimes still to come, soonest first. Listed until an hour after
// one began, as the server lists them — here too, or a tab left open says
// yesterday's is on now.
const coming = (p) => (p.playtimes ?? []).filter((x) => Date.parse(x.at) > Date.now() - LISTED_AFTER_MS)
  .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

// When a game for more than one is next played: anybody's to set — the + in
// the card's corner, and by name while nobody has — and anybody's to say yes
// to. On a game that is not one yet, the card is the way to make it one, for
// whoever may change it; for anybody else it is not there.
function playtimes(p) {
  if (p.type === 'design' || !p.play_url) return null;
  if (!hasMultiplayer()) {
    return p.can_edit && !p.archived ? card('playtime', 'Playtimes', null,
      h('div', { class: 'muted', text: 'Not played together yet' }),
      h('button', {
        class: 'quiet', text: 'Add multiplayer',
        title: 'Up to 16 players over the network, each as their avatar — the builder is asked to use it',
        onclick: addMultiplayer,
      })) : null;
  }
  const soon = coming(p);
  const set = { title: 'Name a time to play together; everybody is reminded', onclick: () => { S.dialog = { kind: 'playtime' }; render(); } };
  return card('playtime', 'Playtimes',
    p.archived || !soon.length ? null : h('button', { class: 'icon', 'aria-label': 'Set a playtime', ...set }, icon('plus', 20)),
    // The soonest as a card of its own; any after it a line each.
    soon.length ? [playtimeRow(p, soon[0]), ...soon.slice(1).map(playtimeLine)]
      : h('div', { class: 'muted', text: 'Nobody has picked a time' }),
    p.archived || soon.length ? null : h('button', { class: 'quiet', ...set }, icon('plus', 18), 'Set a playtime'));
}

// Who may change it: their head once they wear one, or hair, their name, and
// which of them started it. Whether the whole studio may is in the card's
// name — (open) or (closed) — and has no line of its own.
const editors = (p, choices) => card('people',
  ['Editors ', h('span', {
    class: 'muted',
    title: p.open_edit ? 'Anybody in the studio can change this game' : 'Only its editors can change this game',
    text: p.open_edit ? '(open)' : '(closed)',
  })], null,
  p.authors.map((a) => {
    const avatar = avatarOf(S, a.id);
    return h('div', { class: 'overview-row' },
      h('span', { class: 'overview-row-name' }, toPerson(a.id,
        avatar?.head || avatar?.hair ? avatarHead(avatar) : null,
        h('span', { text: a.display_name }))),
      h('span', { class: 'overview-row-sub', text: a.id === p.started_by ? 'started it' : 'can change it' }));
  }),
  choice(choices, 'authors', { text: 'Add somebody' }));

// What the game is made of: a page of Edit a line, how many of its thing it
// holds, each the way to it — underlined, as a link in a run of words is.
// ⚠️ Returned: each opens a place.
const inside = (p) => card('edit', 'What’s inside', null,
  h('div', { class: 'overview-counts' }, pagesIn(p, 'edit').map((m) => h('button', {
    class: 'link', title: m.what, onclick: () => openMode(m.id),
  }, icon(m.icon, 20), h('span', { text: countIn(m.id) ?? m.label })))),
  lookAt('Go to Edit', 'edit'));

// A game on squares: the grid library, which brings the level editor with it
// (game-types.js) and a first level to paint, and then the ask, waiting in
// the builder's box. The Level card is on Edit the moment the files land;
// the game uses the squares once the builder has been asked to. ⚠️ One of
// the things to do in the search (search.js), and nowhere on a page: it was
// a dashed card of Edit on every game with no editor of its own, which made
// no sense on a game of asteroids (Dann, 2027-01-01).
const LEVELS_ASK = 'Make this a game played on a grid of squares, with the Grid library: '
  + 'its levels in config/level.js, each kind of square drawn in its own colour, '
  + 'so I can paint them in the level editor.';

export async function addLevels() {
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

// Voice is asked for too, since the studio has it on unless its operator
// says otherwise (spec/ §7) — and these are words in a box, a person's to
// take out before sending.
const MULTIPLAYER_ASK = 'Make this a game people play together, with the Multiplayer library: '
  + 'everybody in the room on screen as their avatar, the lobby as its start and its play-again, '
  + 'and voice, so they can talk.';

// The library first — the studio's bytes, a person's to add — and then the
// ask, waiting in the builder's box: the page's own code is the builder's.
export async function addMultiplayer() {
  const slug = S.slug;
  const res = await api('POST', `/api/projects/${slug}/libraries`, { name: 'multiplayer' });
  if (!res.ok) { say(problem(res, 'Could not add multiplayer.'), true); return; }
  // ⚠️ Another game opened meanwhile: the ask is not put in its builder's box.
  if (S.slug !== slug) return;
  await refreshFiles();
  if (S.slug !== slug) return;
  S.narrowPane = 'chat';
  await openChat(S.chats.find((c) => c.builder)?.id);
  askBuilder(MULTIPLAYER_ASK);
}

export function renderOverview() {
  const p = S.project;
  const choices = gameChoices(p);
  // A playtime somebody has picked is what the page leads with; the card
  // with none on it waits further down.
  const picked = hasMultiplayer() && coming(p).length > 0;
  // The Wizard next while it has a step left, and last once it has none.
  const { held, of } = wizardCount(p);
  const left = held < of;
  const publish = choices.find((c) => c.kind === 'publish');
  return h('div', { class: 'overview scroll', 'data-scroll': 'overview' },
    top(p, choices),
    h('div', { class: 'overview-cards' },
      picked ? playtimes(p) : null,
      left ? wizard(p) : null,
      earned(p), inside(p), levels(p),
      picked ? null : playtimes(p),
      scores(), editors(p, choices),
      left ? null : wizard(p)),
    // The choices made once in a while, last. Making it a game for more
    // than one is on the Playtimes card. ⚠️ Whatever is red is the last
    // thing here, so it is always in the one place: Archive, or on a
    // published game — which cannot be archived — Unpublish. Each asks first.
    h('div', { class: 'row wrap overview-foot' },
      choice(choices, 'rename'), choice(choices, 'fork'),
      h('div', { class: 'spacer' }),
      choice(choices, 'archive'),
      publish && p.published ? h('button', { class: 'danger', text: 'Unpublish', onclick: publish.onPick }) : null));
}
