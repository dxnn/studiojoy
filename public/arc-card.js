// The arc, in its two places (spec.md §6, ideas/doneness.md). On the Overview
// it is one line — the step the game is on — which opens every step of the
// game's type under it, in order: the stamps it holds ticked, the next one
// open — its principle, what makers say, the checks the studio ticks from
// the tree, the things to ask the builder for and the one button that earns
// it — and the ones after it named. At the top of Building it is one line
// too, the dots and the step the game is on, which goes to the Overview with
// the steps open: a room being used for talking is not crowded by it
// (2026-12-21; it was a card that folded, there, and nowhere else). The
// stamp is the person's call; the checks are hints, never gates.
//
// In the studio's own voice: cyan for an earned stamp and never gold, because
// a stamp is not a number.

import { h } from './dom.js';
import {
  S, api, say, render, frozen, more, isChat, problem, openMode,
} from './main.js';
import { arcFor, checks } from './arc.js';
import { askBuilder, openChat } from './chats.js';

async function setStage(stage) {
  const slug = S.slug;
  const res = await api('POST', `/api/projects/${slug}/stage`, { stage });
  if (!res.ok) { say(problem(res, 'Could not change that.'), true); return; }
  // Another game opened meanwhile: the step is not written onto it.
  if (S.slug !== slug || !S.project) return;
  S.project.stage = stage;
  render();
}

const stageOf = (p, arc) => Math.min(p.stage ?? 0, arc.length);

// Whether the Overview shows every step, and of which game: closed until
// somebody asks — by its line there, or by the line at the top of Building —
// so the page stays short (overview.js). Another game starts closed.
let shownFor = null;
export const arcShown = () => shownFor !== null && shownFor === S.slug;
export function showArc(on = true) { shownFor = on ? S.slug : null; }

// The one line at the top of the builder's room. Pressed anywhere, it goes
// to the Overview. ⚠️ Returned: it opens a place (spec/ §17).
export function renderArcCard(p) {
  // Games only, and only in the builder's room: the arc is a list of things to
  // ask for, and Building is where asking happens.
  if (isChat() || !S.chat?.builder) return null;
  const arc = arcFor(p.type);
  const stage = stageOf(p, arc);
  const next = arc[stage] ?? null;
  // A done game has nothing left to guide, so the line goes.
  if (!next) return null;
  return h('div', { class: 'arc' }, h('button', {
    class: 'arc-head',
    title: 'Every step, and what this one asks for — on the Overview',
    onclick: () => { showArc(); return openMode('overview'); },
  },
  h('div', { class: 'arc-dots', 'aria-label': `${stage} of ${arc.length} stamps` },
    arc.map((s, i) => h('span', {
      class: `arc-dot${i < stage ? ' earned' : ''}`, title: s.name, text: i < stage ? '●' : '○',
    }))),
  // "Step 3: It loops!" — the number is this stamp's place in the arc, written
  // here rather than typed into its name (public/arc.js), so the words are
  // free to change and a stamp can move. `data-stamp` is the same identity in
  // a form a test can hold, since the words are not one.
  h('span', { class: 'arc-next', 'data-stamp': next.id, text: `Step ${stage + 1}: ${next.name}` }),
  h('span', { class: 'caret', text: '›' })));
}

// An ask goes to the builder's room with the request waiting in the box —
// the kid can change it or send it as it stands.
async function ask(text) {
  S.narrowPane = 'chat';
  await openChat(S.chats.find((c) => c.builder)?.id);
  askBuilder(text);
}

// The step the game is on, opened.
function stepBody(next, p, stage) {
  const editor = !frozen();
  const ticks = checks(next, { files: S.files ?? [], project: p });
  const asks = S.chats.some((c) => c.builder) ? next.asks : [];
  return h('div', { class: 'arc-body' },
    h('div', { class: 'arc-principle', text: next.principle }),
    h('div', { class: 'arc-makers muted', text: next.makers }),
    ticks.length
      ? h('ul', { class: 'arc-checks' }, ticks.map((t) => h('li', { class: t.ok ? 'ok' : null },
        h('span', { class: 'arc-tick', text: t.ok ? '✓' : '○' }), t.text)))
      : h('div', { class: 'arc-checks muted', text: 'Nothing to tick here — this one is yours to judge.' }),
    editor ? h('div', { class: 'arc-actions' },
      asks.length ? h('span', { class: 'muted', text: 'Ask the builder:' }) : null,
      asks.map((a) => h('button', {
        class: 'tiny', text: a.label, title: 'Goes to Building with the request in the box — change it, or send it as it is',
        onclick: () => ask(a.text),
      })),
      h('div', { class: 'spacer' }),
      // The studio's ordinary button size, not `tiny`: this is the one
      // button here a kid presses on a phone, and a thumb wants 32px.
      h('button', {
        class: 'filled', text: 'This one’s done ✓', title: `Give the game its “${next.name}” stamp`,
        onclick: () => setStage(stage + 1),
      })) : null);
}

// Every step, for the Overview. One way backwards, for a press by mistake:
// the last stamp earned has it in its ···, absent for anybody who may not
// press it.
export function renderArcSteps(p) {
  const arc = arcFor(p.type);
  const stage = stageOf(p, arc);
  return h('ol', { class: 'arc-steps' }, arc.map((s, i) => h('li', {
    class: `arc-step${i < stage ? ' earned' : i === stage ? ' next' : ''}`,
  },
  h('div', { class: 'arc-step-head' },
    h('span', { class: 'arc-tick', text: i < stage ? '✓' : `${i + 1}` }),
    h('span', { class: 'arc-next', 'data-stamp': s.id, text: s.name }),
    i === stage - 1 && !frozen() ? more(`arc:${S.slug}`, [
      { text: 'Take this stamp back', title: `Un-earn “${s.name}”`, onPick: () => setStage(stage - 1) },
    ], { label: 'More about this stamp' }) : null),
  i === stage ? stepBody(s, p, stage) : null)));
}

// How many of its stamps a game holds and the step it is on, as the
// Overview's card says them: its name, its principle, and its checks as the
// studio ticks them.
export const arcCount = (p) => {
  const arc = arcFor(p.type);
  const held = stageOf(p, arc);
  const step = arc[held] ?? null;
  return {
    held,
    of: arc.length,
    next: step?.name ?? null,
    principle: step?.principle ?? null,
    ticks: step ? checks(step, { files: S.files ?? [], project: p }) : [],
  };
};
