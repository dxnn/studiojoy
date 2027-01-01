// Quests, rank and the trophy case as the studio shows them
// (server/quests.js, spec/ §3, §6; Dann, 2026-12-28).
//
// A quest is a ladder of the right things to do — dress a game, then five —
// and many are open at once. The studio settles them when it is asked
// (GET /api/quests), so asking is also how one gets paid: after anything
// that could have finished one, and whenever your own page is opened. What a
// read has just paid is said once, in the banner.
//
// The **dot** is the one mark a quest leaves outside your page: cyan, the
// studio's own voice, on a game you started that is not dressed yet — in the
// sidebar, and on See once the game is open. Only games you started, and
// never an archived one or one still in Game Design.

import { h } from './dom.js';
import {
  S, api, say, render, openProject,
} from './main.js';
import { wears } from './dressing.js';
import { openPlace } from './places.js';

// Whether a game is one its dot belongs on: one you started that lacks the
// two pictures the games page shows it in. What it wears is the list's to
// say, kept current as its files change (dressing.js).
export function needsDressing(p) {
  if (!p || p.kind !== 'game' || !p.originator || p.archived || p.type === 'design') return false;
  return !(wears(p, 'hero') && wears(p, 'icon'));
}

export const questDot = (title) => h('span', {
  class: 'quest-dot', title, role: 'img', 'aria-label': title,
});

// What a read has just paid, in one line. `raised` is a step done a while
// ago that pays more now (server/quests.js): chips, and nothing newly done.
export function doneWords(fresh) {
  const chips = fresh.reduce((n, f) => n + f.chips, 0);
  if (fresh.every((f) => f.raised)) return `A quest you did pays more now. ${chips} chips for your stash.`;
  return fresh.length === 1
    ? `Quest done — ${fresh[0].name}. ${chips} chips for your stash.`
    : `${fresh.length} quests done. ${chips} chips for your stash.`;
}

// Never in the way: a studio that cannot say is one with the quests it last
// knew of, and no banner about it. `said` is what the banner has just said
// about the thing that was done — published, saved, a trophy — so a quest
// it finished is said after those words and not over them.
let asking = null;
export async function loadQuests(said = '') {
  if (!S.me) return;
  // One ask at a time: two at once would each say what the first one paid.
  if (asking) return asking;
  asking = (async () => {
    const res = await api('GET', '/api/quests');
    asking = null;
    if (!res.ok || !Array.isArray(res.body?.quests)) return;
    S.quests = res.body;
    if (S.me) S.me.stash = res.body.stash;
    if (S.wardrobe?.data) S.wardrobe.data.stash = res.body.stash;
    if (res.body.fresh?.length) say([said, doneWords(res.body.fresh)].filter(Boolean).join(' '));
    render();
  })();
  return asking;
}

// Where a quest is done: every one has somewhere (Dann, 2027-01-01). A game
// it is about, opened on the right page — the first of yours that fits, else
// a new game; a place of the studio; the games page, in a tab of its own
// (`href`); or somewhere on your own page, which is the page's to say
// (`ways`, wardrobe.js). Null only when that somewhere cannot be reached.
const EDITOR_OF = {
  questions: { quiz: 'quiz' },
  levels: { rollball: 'level', knockdown: 'world' },
  scenes: { 'visual-novel': 'story', adventure: 'adventure' },
};
// The page a game's levels are made on, or null for a game with none: its
// type's, or the level editor the grid library brings (`grid`, the list's
// word for a game that holds it).
const levelMode = (p) => EDITOR_OF.levels[p.type] ?? (p.grid ? 'level' : null);

// Where a level can be made in somebody else's game: the published games
// you did not start that have levels — the ones you may change, when there
// are any, and the rest to look at when there are none.
export function gamesToLevel() {
  const theirs = S.projects.filter((p) => p.kind === 'game' && p.published && !p.archived && !p.originator
    && levelMode(p));
  const can = theirs.filter((p) => p.mine || p.open_edit);
  return can.length ? can : theirs;
}

function wayTo(q, ways = {}) {
  const yours = S.projects.filter((p) => p.kind === 'game' && p.originator && !p.archived && p.type !== 'design');
  const open = (game, mode, where) => game && {
    title: `Open ${game.name} ${where}`, go: () => openProject(game.slug, { view: { mode } }),
  };
  const fresh = (what) => ({
    title: `Start a new game${what ? `: ${what}` : ''}`,
    go: () => { S.dialog = { kind: 'new-project', what: 'game' }; render(); },
  });
  const place = (id, title) => ({ title, go: () => openPlace(id) });
  const catalog = (title) => (S.me?.games_url ? { title: `${title}\nopens in its own tab`, href: `${S.me.games_url}/` } : null);
  const out = yours.find((p) => p.published);
  switch (q.id) {
    case 'dressed': return open(S.projects.find(needsDressing), 'pics', 'on Pictures, where it is dressed') ?? fresh();
    case 'published': return open(yours.find((p) => !p.published), 'overview', 'on its Overview, where Publish is') ?? fresh();
    case 'kinds': return fresh('a kind you have not made yet');
    case 'rules': return open(yours[0], 'achievements', 'on Achievements') ?? fresh();
    case 'questions': case 'levels': case 'scenes': {
      const game = yours.find((p) => EDITOR_OF[q.id][p.type]);
      return open(game, EDITOR_OF[q.id][game?.type], 'where they are made') ?? fresh('one with these in it');
    }
    case 'tweaked': return open(yours[0], 'play', 'on Test, where numbers are tried') ?? fresh();
    case 'players': return open(out ?? yours[0], 'overview', 'on its Overview, where its link is') ?? fresh();
    case 'put': case 'trophies': case 'silver': case 'gold':
      return open(out, 'achievements', 'on Achievements, where chips go on')
        ?? open(yours[0], 'overview', 'on its Overview: chips go on a published game') ?? fresh();
    case 'helped': return place('games', 'The games: the ones you can help with');
    case 'leveled': {
      // One of them, a different one each press.
      const from = gamesToLevel();
      return from.length ? {
        title: 'Somebody else’s game, where its levels are made\na different one each time',
        go: () => {
          const game = from[Math.floor(Math.random() * from.length)];
          return openProject(game.slug, { view: { mode: levelMode(game) } });
        },
      } : place('games', 'The games: none of anybody else’s has levels yet');
    }
    case 'gallery': return place('galleries', 'The galleries');
    case 'together': return catalog('The games page, where what is being played now is');
    case 'earned': case 'joy': return catalog('The games page, where everybody’s games are');
    default: return ways[q.id] ?? null;
  }
}

// How many of the nearest quests show before the rest are asked for.
const NEAREST = 5;

// Your rank and your quests, on your own page: the nearest to done first,
// the rest and the finished ones behind the one button that opens them.
export function questSection(st, ways = {}) {
  const q = S.quests;
  if (!q) return null;
  const open = q.quests.filter((x) => !x.done)
    .sort((a, b) => b.have / b.need - a.have / a.need);
  const done = q.quests.filter((x) => x.done);
  const shown = st.allQuests ? open : open.slice(0, NEAREST);
  const more = open.length - NEAREST + done.length;
  // A quest that is done keeps its Go: where it was done is still a good
  // place to go (Dann, 2027-01-01). What says it is done is a green tick.
  const row = (x) => {
    const way = wayTo(x, ways);
    return h('div', { class: `quest${x.done ? ' done' : ''}` },
      x.done ? h('span', {
        class: 'quest-check', text: '✓', title: 'Done', role: 'img', 'aria-label': 'Done',
      }) : null,
      h('span', { class: 'quest-name', text: x.name }),
      x.done ? null
        : h('span', { class: 'hint muted mono', text: `${Math.min(x.have, x.need)} / ${x.need}` }),
      x.done ? null : h('span', { class: 'quest-pays hint', text: `${x.chips} chips` }),
      // A link where it is another page of the web, a button where it is a
      // place of the studio. ⚠️ Returned: it opens a place.
      !way ? null : way.href ? h('a', {
        class: 'button quiet tiny', text: 'Go', title: way.title, href: way.href, target: '_blank', rel: 'noopener',
      }) : h('button', {
        class: 'quiet tiny', text: 'Go', title: way.title, onclick: () => way.go(),
      }));
  };
  const span = q.next - q.from;
  return h('section', { class: 'quests' },
    h('div', { class: 'quests-head' },
      h('h3', { text: 'Quests' }),
      h('span', { class: 'rank', text: `Rank ${q.rank}` }),
      h('span', {
        class: 'rank-bar', role: 'img',
        title: `${q.experience} experience — rank ${q.rank + 1} at ${q.next}`,
        'aria-label': `${q.experience} experience, rank ${q.rank + 1} at ${q.next}`,
      }, h('span', { style: `width:${Math.round(((q.experience - q.from) / span) * 100)}%` }))),
    ...shown.map(row),
    ...(st.allQuests ? done.map(row) : []),
    more > 0 ? h('button', {
      class: 'quiet tiny',
      text: st.allQuests ? 'Show fewer' : `All ${q.quests.length} quests`,
      onclick: () => { st.allQuests = !st.allQuests; render(); },
    }) : null);
}

// A trophy's three, as a medal and a word. ⚠️ An emoji, never the studio's
// gold: gold is a number and nothing else (CLAUDE.md), and a gold trophy is
// not one.
const MEDAL = { bronze: '🥉', silver: '🥈', gold: '🥇' };
export const trophyWords = (trophy) => `${MEDAL[trophy]} ${trophy[0].toUpperCase()}${trophy.slice(1)} trophy`;
const BEST_FIRST = ['gold', 'silver', 'bronze'];

// Somebody's trophy case: every trophy they hold, the best first, each with
// the game it is from. Nothing at all for somebody with none.
export function trophyCase(trophies, heading) {
  if (!trophies?.length) return null;
  const sorted = [...trophies].sort((a, b) => BEST_FIRST.indexOf(a.rank) - BEST_FIRST.indexOf(b.rank));
  return h('section', { class: 'trophy-case' },
    h('h3', { text: heading }),
    h('div', { class: 'trophies' }, ...sorted.map((t) => h('div', {
      class: 'trophy',
      title: `${trophyWords(t.rank)} — earned ${new Date(t.got).toLocaleDateString()}`
        + (t.tags?.length ? ` — ${t.tags.join(' · ')}` : ''),
    },
    h('span', { class: 'trophy-medal', text: MEDAL[t.rank] }),
    h('span', { class: 'trophy-icon', text: t.icon ?? '🏆' }),
    h('span', { class: 'trophy-name', text: t.name }),
    h('span', { class: 'hint muted', text: t.game })))));
}

// Your own case is asked for with your page; anybody else's comes with theirs.
export async function loadTrophies() {
  const res = await api('GET', '/api/trophies');
  if (res.ok && Array.isArray(res.body?.trophies)) {
    S.trophies = res.body.trophies;
    render();
  }
}
