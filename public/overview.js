// The Overview (spec/ §6): everything that can be done with a game, a click
// away, and nothing more on the page than that takes. At the top, Play. Then
// a short list, a line a thing — is it published, who may change it, what
// type of game it is, the step of its arc it is on, the plan the builder is
// in the middle of, when it is next played together — each with the one
// button that changes it.
// Then each chat with the last thing said in it, what the game is made of,
// and the rarer choices at the foot. A game's first pill. Everything here is
// somewhere else too — this is the map.
//
// ⚠️ Kept short on purpose (a person's ask, 2026-12-21): a line says a state
// in a word or two and explains nothing, and what takes room — every step of
// the arc — is closed until its line is pressed, and opens in place.
//
// Nothing is greyed out: a choice somebody may not make is left out, by the
// same list the ··· is made from (chat.js, gameChoices).

import { h } from './dom.js';
import {
  S, api, say, problem, more, render, openMode, showMode, urlAs,
} from './main.js';
import { gameChoices } from './chat.js';
import {
  renderArcSteps, arcCount, arcShown, showArc,
} from './arc-card.js';
import {
  askBuilder, openChat, readMark, marked,
} from './chats.js';
import { lastSaid } from './sidebar.js';
import { pictureInto } from './story-form.js';
import { chooseFile, refreshFiles } from './files.js';
import { plural } from './history.js';
import { avatarHead, avatarOf } from './avatar.js';
import { typeTitle } from './game-design-form.js';
import { editorsFor } from './game-types.js';
import { loadLevel } from './level-form.js';

const THUMBS = 8;
// server/playtimes.js's, which decides what a fresh look is sent.
const LISTED_AFTER_MS = 60 * 60 * 1000;

const section = (label, ...beside) => h('div', { class: 'section-row' },
  h('div', { class: 'section-label', text: label }), ...beside);

// A choice as a button, when it is one this person may make.
function choice(choices, kind) {
  const c = choices.find((x) => x.kind === kind);
  return c ? h('button', {
    class: c.danger ? 'danger' : null,
    text: c.text.replace(/…$/, ''), title: c.title, onclick: c.onPick,
  }) : null;
}

// One line of the list: what it is, a word about it, and what changes it.
const line = (name, about, beside = [], lit = false) => h('div', { class: `overview-line${lit ? ' on' : ''}` },
  h('span', { class: 'overview-line-name', text: name }),
  h('span', { class: 'overview-line-about' }, about),
  ...beside);

// The same, pressed anywhere: it goes somewhere, or opens what is under it.
const lineButton = (attrs, name, about, caret = '›') => h('button', { ...attrs, class: 'overview-line' },
  h('span', { class: 'overview-line-name', text: name }),
  h('span', { class: 'overview-line-about', text: about }),
  h('span', { class: 'caret', text: caret }));

// Play, which is what a game is for.
function top(p) {
  const icon = S.icons.get(p.slug);
  const play = p.type === 'design' ? null : h('button', {
    class: 'filled', text: '▶ Play', title: 'The game, running, here in the studio',
    onclick: () => openMode('play'),
  });
  // A game still in Game Design has no game to open, either.
  const tab = p.play_url && p.type !== 'design' ? h('a', {
    class: 'hint', href: p.play_url, target: '_blank', rel: 'noopener', text: 'Open in a tab',
  }) : null;
  return icon || play || tab ? h('div', { class: 'overview-top' },
    icon ? h('img', { class: 'overview-icon', src: icon, alt: '' }) : null, play, tab) : null;
}

// Whether the public can find it. Published is the studio saying so, in its
// own cyan.
const published = (p, choices) => line(
  p.archived ? 'Archived' : p.published ? 'Published' : 'Not published', null,
  [choice(choices, 'publish'), choice(choices, 'unarchive')], p.published,
);

// Who may change it: their head once they wear one, or hair, and their name.
const editors = (p, choices) => line(p.open_edit ? 'Open to the studio' : 'Editors only',
  p.authors.map((a) => {
    const avatar = avatarOf(S, a.id);
    return h('span', { class: 'overview-person' },
      avatar?.head || avatar?.hair ? avatarHead(avatar) : null, h('span', { text: a.display_name }));
  }),
  [choice(choices, 'authors')]);

// What type of game it is, by the type's own name: the template it grew
// from, or a blank page. Beside a label the title drops its article — "A
// racing game" is *Racing game* — which is also a word this page has not got
// (the budget, below). No line while it is still in Game Design, which has
// not said yet, and no way to the type's editor: its pill is in the row above.
function type(p) {
  const title = p.type === 'design' ? undefined : typeTitle(p.type);
  if (title === undefined) return null;
  const bare = title.replace(/^An? /, '');
  return line('Type', bare.charAt(0).toUpperCase() + bare.slice(1));
}

// The step of its arc the game is on. Pressed, every step opens under it —
// the one it is on with its checks, its asks and the button that earns it —
// and pressed again they close.
function arc(p) {
  const { held, of, next } = arcCount(p);
  if (!of) return null;
  const open = arcShown();
  return [
    lineButton({
      'aria-expanded': String(open),
      title: open ? 'Hide the steps' : 'Every step, and what this one asks for',
      onclick: () => { showArc(!open); render(); },
    }, next ? `Step ${held + 1} of ${of}` : `All ${plural(of, 'step')} done`, next ?? '', open ? '⌄' : '›'),
    open ? renderArcSteps(p) : null,
  ];
}

const PLAN_WORDS = {
  draft: 'waiting for Build it', queued: 'about to start', running: 'being built', paused: 'paused',
};

// The plan the builder is in the middle of, wherever it is: how far it has
// got, and the way to its card. ⚠️ Returned: it opens a place.
function plan(p) {
  if (!p.plan) return null;
  const done = p.plan.pieces.filter((x) => x.status === 'done').length;
  return lineButton({
    title: 'Go to the plan, in its chat',
    onclick: () => { S.narrowPane = 'chat'; return openChat(p.plan.chat_id); },
  }, 'Plan', `${done} of ${p.plan.pieces.length} done — ${PLAN_WORDS[p.plan.status] ?? p.plan.status}`);
}

const MULTIPLAYER = 'studio/multiplayer.js';
// Voice is asked for too, since the studio has it on unless its operator
// says otherwise (spec/ §7) — and these are words in a box, a person's to
// take out before sending.
const MULTIPLAYER_ASK = 'Make this a game people play together, with the Multiplayer library: '
  + 'everybody in the room on screen as their avatar, the lobby as its start and its play-again, '
  + 'and voice, so they can talk.';

// The library first — the studio's bytes, a person's to add — and then the
// ask, waiting in the builder's box: the page's own code is the builder's.
async function addMultiplayer() {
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

const multiplayer = () => S.files.some((f) => f.path === MULTIPLAYER);

// The same for a game on squares: the grid library, which brings the level
// editor with it (game-types.js) and a first level to paint, and then the
// ask. The pill is there the moment the files land; the game uses the
// squares once the builder has been asked to.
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

// A time, as this person's own clock and calendar say it.
export const timeOf = (at) => new Date(at).toLocaleString(undefined, {
  weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});

// A playtime: pressed anywhere, it is the game in that playtime's own room,
// in a tab of its own — the way in, for everybody.
function playtimeRow(p, playtime) {
  const mine = playtime.made_by === S.me.id;
  return h('div', { class: 'overview-playtime' },
    h('a', {
      class: 'overview-line',
      href: `${p.play_url}?room=${playtime.room}`,
      target: '_blank',
      rel: 'noopener',
      title: 'Open the game in this playtime’s room',
    },
    h('span', { class: 'overview-line-name', text: timeOf(playtime.at) }),
    h('span', {
      class: 'overview-line-about',
      text: Date.parse(playtime.at) <= Date.now() ? 'On now — come and join' : `${mine ? 'You' : playtime.maker} set it up`,
    })),
    mine || (p.can_edit && !p.archived) ? more(`playtime:${playtime.id}`, [{
      text: 'Call it off',
      danger: true,
      onPick: async () => {
        const slug = S.slug;
        const res = await api('DELETE', `/api/projects/${slug}/playtimes/${playtime.id}`);
        if (!res.ok) { say(problem(res, 'Could not call it off.'), true); return; }
        // From the answer: the stream says it too, when it is up.
        if (S.slug !== slug || !S.project) return;
        S.project.playtimes = res.body.playtimes;
        render();
      },
    }], { label: 'More about this playtime' }) : null);
}

// When a game for more than one is next played: anybody's to set. A game
// that is not one has no line — making it one is a choice, at the foot.
function playtimes(p) {
  if (p.type === 'design' || !p.play_url || !multiplayer()) return null;
  // Listed until an hour after it began, as the server lists them — here
  // too, or a tab left open says yesterday's is on now.
  const coming = (p.playtimes ?? []).filter((x) => Date.parse(x.at) > Date.now() - LISTED_AFTER_MS);
  return [
    line('Playtime', coming.length ? null : 'None yet', [p.archived ? null : h('button', {
      text: 'Set a playtime',
      title: 'Name a time to play together; everybody is reminded',
      onclick: () => { S.dialog = { kind: 'playtime' }; render(); },
    })]),
    coming.map((playtime) => playtimeRow(p, playtime)),
  ];
}

// A chat: its name, the last thing said in it, and the mark if it is waiting
// for you. Pressed anywhere, it opens.
const chatRow = (c) => h('button', {
  class: `overview-row${marked(c) ? ' marked' : ''}`,
  title: c.builder ? `${c.name} — the Builder answers here` : `${c.name} — just the humans`,
  onclick: () => { S.narrowPane = 'chat'; return openChat(c.id); },
},
h('span', { class: 'overview-row-name' }, c.name, readMark(c)),
h('span', { class: 'overview-row-sub', text: lastSaid(c, 'Nothing said yet') }));

// A picture, small: pressed, it opens in See. One step, so one Back undoes it.
function thumb(f) {
  const img = h('img', { alt: '' });
  pictureInto(img, f.path);
  return h('button', {
    class: 'overview-thumb', title: f.path,
    // ⚠️ showMode, not openMode, which holds the address itself and lets go
    // of it on the way out: the mode would be one entry and the file another.
    onclick: async () => {
      await urlAs('hold', async () => {
        showMode('pics');
        await chooseFile(f.path);
      });
      render();
    },
  }, img);
}

// Looking at more of something is a link (CLAUDE.md, the three conventions).
const lookAt = (text, mode) => h('button', { class: 'link', text, onclick: () => openMode(mode) });

export function renderOverview() {
  const p = S.project;
  const choices = gameChoices(p);
  const files = S.files.filter((f) => !f.unreachable);
  const pictures = files.filter((f) => f.mime?.startsWith('image/'));
  const sounds = files.filter((f) => f.mime?.startsWith('audio/'));
  // Making it a game for more than one: whoever may change it, once.
  const together = p.type !== 'design' && p.play_url && p.can_edit && !p.archived && !multiplayer();
  // And a game on squares: one with no editor of its own yet, the same once.
  const squares = p.type !== 'design' && p.can_edit && !p.archived && editorsFor(p.type).length === 0;
  return h('div', { class: 'overview scroll', 'data-scroll': 'overview' },
    top(p),

    h('div', { class: 'overview-list' },
      published(p, choices), editors(p, choices), type(p), arc(p), plan(p), playtimes(p)),

    section('Chats', choice(choices, 'new-chat')),
    S.chats.map(chatRow),

    section('Inside'),
    pictures.length
      ? h('div', { class: 'overview-thumbs' }, pictures.slice(0, THUMBS).map(thumb))
      : null,
    h('div', { class: 'row wrap overview-counts' },
      lookAt(plural(pictures.length, 'picture'), 'pics'),
      lookAt(plural(sounds.length, 'sound'), 'hear'),
      lookAt(plural(files.length, 'file'), 'code'),
      lookAt('Versions', 'versions')),

    // The choices made once in a while, last.
    h('div', { class: 'row wrap overview-foot' },
      choice(choices, 'rename'), choice(choices, 'fork'),
      together ? h('button', {
        text: 'Add multiplayer',
        title: 'Up to 16 players over the network, each as their avatar — the builder is asked to use it',
        onclick: addMultiplayer,
      }) : null,
      squares ? h('button', {
        text: 'Add levels',
        title: 'A grid of squares to paint in a level editor — the builder is asked to use it',
        onclick: addLevels,
      }) : null,
      choice(choices, 'archive')));
}
