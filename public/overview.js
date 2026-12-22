// The Overview (spec/ §6): one page saying what a game is and where it has
// got to, with its big choices on it rather than behind the ··· — whether it
// is published, who may change it, its name, a copy, putting it away. Under
// them the building of it: every step of its arc (arc-card.js) and the plan
// the builder is in the middle of; then each chat with the last thing said
// in it; then what the game is made of, its pictures as thumbnails. A game's
// first pill. Everything here is somewhere else too — this is the map.
//
// Nothing is greyed out: a choice somebody may not make is left out, by the
// same list the ··· is made from (chat.js, gameChoices).

import { h } from './dom.js';
import {
  S, render, openMode, showMode, urlAs,
} from './main.js';
import { gameChoices } from './chat.js';
import { renderArcSteps, arcCount } from './arc-card.js';
import { openChat, readMark, marked } from './chats.js';
import { lastSaid } from './sidebar.js';
import { pictureInto } from './story-form.js';
import { chooseFile } from './files.js';
import { plural } from './history.js';
import { avatarHead, avatarOf } from './avatar.js';

const THUMBS = 12;

const section = (label, ...beside) => h('div', { class: 'section-row' },
  h('div', { class: 'section-label', text: label }), ...beside);

// A choice as a button, when it is one this person may make.
function choice(choices, kind, { filled = false } = {}) {
  const c = choices.find((x) => x.kind === kind);
  return c ? h('button', {
    class: `${filled ? 'filled' : ''}${c.danger ? ' danger' : ''}`.trim() || null,
    text: c.text.replace(/…$/, ''), title: c.title, onclick: c.onPick,
  }) : null;
}

// What the game is, and the two things about it that are everybody's
// business: whether the public can find it, and who may change it.
function face(p, choices) {
  const icon = S.icons.get(p.slug);
  const state = p.archived ? 'Archived' : p.published ? 'Published' : 'Not published';
  return h('div', { class: 'overview-face' },
    icon ? h('img', { class: 'overview-icon', src: icon, alt: '' }) : null,
    h('div', { class: 'overview-facts' },
      h('div', { class: 'overview-cards' },
        h('div', { class: `overview-card${p.published ? ' on' : ''}` },
          h('div', { class: 'overview-state', text: state }),
          h('div', {
            class: 'hint muted',
            text: p.archived ? 'Put away. It can still be played.'
              : p.published ? 'On the games page, for everybody.'
                : 'Only somebody with the link can play it.',
          }),
          choice(choices, 'publish', { filled: !p.published }),
          choice(choices, 'unarchive', { filled: true })),
        h('div', { class: 'overview-card' },
          h('div', { class: 'overview-state', text: p.open_edit ? 'Open to the studio' : 'Editors only' }),
          h('div', { class: 'overview-people' }, p.authors.map((a) => {
            // Their head once they wear one, or hair; a bare circle says nothing.
            const avatar = avatarOf(S, a.id);
            return h('span', { class: 'overview-person' },
              avatar?.head || avatar?.hair ? avatarHead(avatar) : null, h('span', { text: a.display_name }));
          })),
          choice(choices, 'authors'))),
      h('div', { class: 'row wrap' },
        p.type === 'design' ? null : h('button', {
          class: 'filled', text: '▶ Play', title: 'The game, running, here in the studio',
          onclick: () => openMode('play'),
        }),
        p.play_url ? h('a', {
          class: 'hint', href: p.play_url, target: '_blank', rel: 'noopener', text: 'Open it in its own tab',
        }) : null,
        h('div', { class: 'spacer' }),
        choice(choices, 'rename'), choice(choices, 'fork'), choice(choices, 'archive'))));
}

const PLAN_WORDS = {
  draft: 'waiting for Build it', queued: 'about to start', running: 'being built', paused: 'paused',
};

// The plan the builder is in the middle of, wherever it is: how far it has
// got, and the way to its card. ⚠️ Returned: it opens a place.
function planLine(plan) {
  const done = plan.pieces.filter((x) => x.status === 'done').length;
  return h('button', {
    class: 'overview-row',
    title: 'Go to the plan, in its chat',
    onclick: () => { S.narrowPane = 'chat'; return openChat(plan.chat_id); },
  },
  h('span', { class: 'overview-row-name', text: 'The plan' }),
  h('span', {
    class: 'overview-row-sub',
    text: `${done} of ${plural(plan.pieces.length, 'piece')} done — ${PLAN_WORDS[plan.status] ?? plan.status}`,
  }));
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
  const { held, of } = arcCount(p);
  const files = S.files.filter((f) => !f.unreachable);
  const pictures = files.filter((f) => f.mime?.startsWith('image/'));
  const sounds = files.filter((f) => f.mime?.startsWith('audio/'));
  return h('div', { class: 'overview scroll', 'data-scroll': 'overview' },
    face(p, choices),

    of ? [
      section('Building it', h('span', { class: 'hint muted', text: `${held} of ${plural(of, 'step')}` })),
      p.plan ? planLine(p.plan) : null,
      renderArcSteps(p),
    ] : null,

    section('Chats', choice(choices, 'new-chat')),
    S.chats.map(chatRow),

    section('What is in it'),
    pictures.length
      ? h('div', { class: 'overview-thumbs' }, pictures.slice(0, THUMBS).map(thumb))
      : null,
    h('div', { class: 'row wrap overview-counts' },
      lookAt(plural(pictures.length, 'picture'), 'pics'),
      lookAt(plural(sounds.length, 'sound'), 'hear'),
      lookAt(plural(files.length, 'file'), 'code'),
      lookAt('Every version', 'versions')));
}
