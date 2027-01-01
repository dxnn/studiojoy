// The Wizard (spec/ §6, ideas/doneness.md): the arc of a game as somebody
// who walks you through it, a step at a time, on one page. It says what the
// step is for, in a speech bubble; under it are the things to ask the
// builder for — pressed, they are *sent*, to the builder's room, which is
// never opened — what the builder is doing about it, the game itself in a
// small player, and the one button that earns the step. A question of the
// Wizard's — *Hey, tell me a little about the game you want to make* — takes
// the person's own words and puts them on the end of the ask (arc.js).
//
// Until 2027-01-01 this was a line at the top of every builder room, which
// went to the Overview, whose asks went back to the room with words waiting
// in the box: three screens to say one thing (Dann).
//
// ⚠️ The step is `stepAt` (arc.js): the stamps a game holds, moved past any
// the tree says is done. Earning it writes the column (`setStage`); looking
// writes nothing. A stamp is still the person's call, and the checks hints.
//
// In the studio's own voice: cyan for an earned stamp and never gold, since
// a stamp is not a number.

import { h, icon } from './dom.js';
import {
  S, api, say, render, frozen, more, problem, openMode, previewPlace, hasPreview,
} from './main.js';
import { arcFor, checks, stepAt } from './arc.js';
import { sendMessage, openChat } from './chats.js';
import {
  liveMapFor, pendingMapFor, toolLabel, thinkingFor,
} from './stream.js';
import { gameChoices } from './chat.js';
import { DRESSING, fileOf } from './dressing.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...kids);
  return node;
};

// The Wizard themself: a hat with a bent tip and a spark on it, two eyes, a
// beard, and a wand. Drawn here, in the studio's own colours (wizard.css) —
// cyan, as the studio's voice is.
const figure = () => svg('svg', {
  class: 'wizard-figure', viewBox: '0 0 96 112', 'aria-hidden': 'true',
},
svg('path', { class: 'wizard-hat', d: 'M60 4c-9 3-17 15-24 42l38 4C70 32 62 20 58 14c2-3 3-6 2-10z' }),
svg('ellipse', { class: 'wizard-brim', cx: 48, cy: 50, rx: 34, ry: 8 }),
svg('path', { class: 'wizard-spark', d: 'M52 24l2 5 5 2-5 2-2 5-2-5-5-2 5-2z' }),
svg('circle', { class: 'wizard-face', cx: 48, cy: 64, r: 16 }),
svg('path', { class: 'wizard-beard', d: 'M31 66c0 26 11 40 17 43 6-3 17-17 17-43-5 7-11 9-17 9s-12-2-17-9z' }),
svg('circle', { class: 'wizard-eye', cx: 42, cy: 61, r: 2.4 }),
svg('circle', { class: 'wizard-eye', cx: 54, cy: 61, r: 2.4 }),
svg('path', { class: 'wizard-smile', d: 'M43 69c3 3 7 3 10 0' }),
svg('path', { class: 'wizard-wand', d: 'M76 100 88 72' }),
svg('path', { class: 'wizard-spark', d: 'M89 58l2 6 6 2-6 2-2 6-2-6-6-2 6-2z' }));

/* Where the game is ----------------------------------------------------------- */

const factsOf = (p) => ({ files: S.files ?? [], project: p });

// The step a game is on, and what the studio can see of it.
function where(p) {
  const arc = arcFor(p.type);
  const at = stepAt(arc, p.stage, factsOf(p));
  const step = arc[at] ?? null;
  return {
    arc, at, step, ticks: step ? checks(step, factsOf(p)) : [],
  };
}

// How far along it is, as the Overview's card says it.
export function wizardCount(p) {
  const { arc, at, step } = where(p);
  return { held: at, of: arc.length, next: step?.name ?? null };
}

async function setStage(stage) {
  const slug = S.slug;
  const res = await api('POST', `/api/projects/${slug}/stage`, { stage });
  if (!res.ok) { say(problem(res, 'Could not change that.'), true); return; }
  // Another game opened meanwhile: the step is not written onto it.
  if (S.slug !== slug || !S.project) return;
  S.project.stage = stage;
  picked = null;
  render();
}

/* What is typed, and which ask is open ---------------------------------------- */

// A render rebuilds the page, and the words must outlive one: by game.
const typed = new Map();
// The ask whose question is up, as `${slug}:${stamp}:${index}`; another game
// or another step starts with none.
let picked = null;
// Whether every step is listed under the page, and of which game.
let listed = null;

const builderOf = () => S.chats.find((c) => c.builder) ?? null;

// Into the builder's room without going there: the same send as its own box.
async function tell(text) {
  const builder = builderOf();
  if (!builder || !text.trim()) return;
  picked = null;
  await sendMessage(text.trim(), builder.id);
}

// A box for the person's own words: Enter sends, and so does its button.
function box(key, placeholder, label, send) {
  const field = h('input', {
    id: `wizard-${key}`, placeholder, 'aria-label': label,
    oninput: (e) => { typed.set(`${S.slug}:${key}`, e.currentTarget.value); },
    onkeydown: (e) => (e.key === 'Enter' ? go() : undefined),
  });
  field.value = typed.get(`${S.slug}:${key}`) ?? '';
  function go() {
    const words = field.value.trim();
    if (!words) { field.focus(); return undefined; }
    typed.delete(`${S.slug}:${key}`);
    return send(words);
  }
  return h('div', { class: 'say' }, field, h('button', {
    class: 'filled send', title: 'Send it to the builder', 'aria-label': 'Send it to the builder', onclick: go,
  }, icon('up', 20)));
}

/* The builder, on this page ---------------------------------------------------- */

const PLAN_WORDS = { queued: 'About to start', running: 'Building', paused: 'Paused' };

// What the builder is doing about it: the send on its way, the reply being
// written, its plan — with Build it, when it waits for one — or the last
// thing it said. Its room is a link away, and nothing here needs it.
function builderNow(p, builder) {
  const sending = [...pendingMapFor(S.slug, builder.id).values()];
  const live = [...liveMapFor(S.slug, builder.id).values()];
  const plan = p.plan?.chat_id === builder.id ? p.plan : null;
  const last = builder.recent?.at(-1) ?? null;
  const lines = [];
  if (sending.some((m) => m.status === 'failed')) {
    lines.push(h('div', { class: 'busy error', text: 'That did not send. Try again.' }));
  } else if (sending.length) {
    lines.push(h('div', { class: 'busy dots', text: 'Sending' }));
  }
  for (const entry of live) {
    lines.push(entry.error
      ? h('div', { class: 'busy error', text: 'Something went wrong. Try asking again.' })
      : h('div', { class: 'busy dots', text: toolLabel(entry.tool) || thinkingFor(entry) }));
  }
  if (plan?.status === 'draft') {
    lines.push(
      h('div', { class: 'wizard-plan' },
        plan.summary ? h('div', { class: 'overview-strong', text: plan.summary }) : null,
        h('ol', {}, plan.pieces.map((x) => h('li', { text: x.title })))),
      frozen() ? null : h('div', { class: 'row wrap' },
        h('button', {
          class: 'filled ok', text: 'Build it', title: 'Build it\nstays here\nmakes a version a piece',
          onclick: async () => {
            const res = await api('POST', `/api/plans/${plan.message_id}/build`);
            if (!res.ok) say(problem(res, 'Could not start building.'), true);
          },
        }),
        // ⚠️ Returned: it opens a place.
        h('button', { class: 'link', text: 'Change the plan', onclick: () => openChat(builder.id) })),
    );
  } else if (plan) {
    const done = plan.pieces.filter((x) => x.status === 'done').length;
    lines.push(h('div', { class: 'plan-box' },
      h('span', { class: 'plan-box-line' },
        h('span', { text: PLAN_WORDS[plan.status] ?? plan.status }),
        h('span', { class: 'count', text: `${done} of ${plan.pieces.length}` })),
      h('span', { class: 'segments' }, plan.pieces.map((x) => h('span', { class: x.status === 'done' ? 'on' : null })))));
  }
  // The last thing said there, when it was the builder's and nothing newer
  // is on its way.
  if (!lines.length && last && last.agent_id !== null) {
    lines.push(h('div', { class: 'wizard-said' },
      h('span', { class: 'room-from helper', text: last.agent_name ?? 'Builder' }),
      h('span', { class: 'room-text', text: last.body })));
  }
  if (!lines.length) return null;
  return h('div', { class: 'wizard-builder' }, lines,
    h('button', { class: 'link', text: 'See the whole chat', onclick: () => openChat(builder.id) }));
}

/* The step ---------------------------------------------------------------------- */

// Things a step can be done with that are not the builder's to do, each
// where this page is: a picture the game does not wear yet, the link to hand
// a friend, the games page.
function ways(p, step) {
  const editor = !frozen();
  if (step.id === 'looks' && editor) {
    return ['hero', 'icon'].filter((slot) => !(S.files ?? []).some((f) => f.path === fileOf(slot)))
      .map((slot) => h('button', {
        class: 'quiet', text: `Add ${slot === 'hero' ? 'a hero' : 'an icon'}`,
        title: `${DRESSING[slot].name}\nasks how: draw it, upload one or grab one\n${DRESSING[slot].hint}`,
        onclick: () => { S.dialog = { kind: 'dressing', slot }; render(); },
      }));
  }
  if (step.id === 'played' && p.play_url) {
    return [h('button', {
      class: 'quiet', title: `Copy the link\nstays here\n${p.play_url}`,
      onclick: async () => {
        try { await navigator.clipboard.writeText(p.play_url); say('Copied the link.'); } catch { say(`The link is ${p.play_url}`); }
      },
    }, icon('link', 18), 'Copy the link')];
  }
  if (step.id === 'out' && !p.published) {
    const publish = gameChoices(p).find((c) => c.kind === 'publish');
    return publish ? [h('button', { class: 'filled ok', text: 'Publish', title: publish.title, onclick: publish.onPick })] : [];
  }
  return [];
}

// What to ask the builder for: a button an ask. One with a question of the
// Wizard's opens it in the bubble, with a box for the answer.
function asks(step, key) {
  return step.asks.map((a, i) => h('button', {
    class: picked === `${key}:${i}` ? 'quiet on' : 'quiet',
    text: a.label,
    title: a.question ? `${a.label}\nasks you first, then tells the builder\nsafe` : `${a.label}\ntells the builder now\nmakes a version`,
    'aria-pressed': a.question ? String(picked === `${key}:${i}`) : null,
    onclick: () => {
      if (!a.question) return tell(a.text);
      picked = picked === `${key}:${i}` ? null : `${key}:${i}`;
      render();
      return undefined;
    },
  }));
}

function stepPanel(p, { at, step, ticks }) {
  const builder = builderOf();
  const editor = !frozen();
  const key = `${S.slug}:${step.id}`;
  // The ask whose question is up — or, on a step with one ask and that a
  // question, that one from the start: it is what the step is.
  const only = step.asks.length === 1 && step.asks[0].question ? 0 : null;
  const open = picked?.startsWith(`${key}:`) ? Number(picked.slice(key.length + 1)) : only;
  const asking = open === null ? null : step.asks[open];
  return [
    h('div', { class: 'wizard-top' },
      figure(),
      h('div', { class: 'wizard-bubble' },
        h('div', { class: 'wizard-step', 'data-stamp': step.id, text: `Step ${at + 1}: ${step.name}` }),
        h('div', { class: 'wizard-says', text: asking?.question ?? step.principle }),
        asking && editor && builder
          ? box(`${step.id}:${open}`, 'Tell me…', asking.question, (words) => tell(asking.text + words))
          : h('div', { class: 'wizard-tip muted', text: step.makers }))),
    h('div', { class: 'wizard-cols' },
      h('div', { class: 'panel wizard-do' },
        ticks.length ? h('ul', { class: 'arc-checks' }, ticks.map((t) => h('li', { class: t.ok ? 'ok' : null },
          h('span', { class: 'arc-tick', text: t.ok ? '✓' : '○' }), t.text))) : null,
        editor && builder ? h('div', { class: 'row wrap' }, asks(step, key), ways(p, step)) : null,
        builder ? builderNow(p, builder) : null,
        // Anything else, in the person's own words: still this page.
        editor && builder ? box('own', 'Or say what you want…', 'Say what you want to the builder', tell) : null,
        editor ? h('button', {
          class: 'filled wizard-done', text: 'This one’s done ✓', title: `Give the game its “${step.name}” stamp`,
          onclick: () => setStage(at + 1),
        }) : null),
      player(p)),
  ];
}

// The game, small, beside the step: the one preview frame, laid over this
// slot as it is over Test's (main.js). Its tools are on Test.
function player(p) {
  if (!hasPreview()) return null;
  return h('div', { class: 'panel wizard-player' },
    h('div', { class: 'preview-wrap' }, previewPlace()),
    // ⚠️ Returned: it opens a place.
    h('button', { class: 'link', text: 'Open Test', title: `${p.name}, with every tool`, onclick: () => openMode('play') }));
}

// Every step, named: the ones done ticked, the one it is on lit. One way
// backwards, for a press by mistake — on the last stamp somebody earned,
// absent for anybody who may not press it.
function everyStep(p, { arc, at }) {
  const held = Math.min(p.stage ?? 0, arc.length);
  return h('ol', { class: 'arc-steps' }, arc.map((s, i) => h('li', {
    class: `arc-step${i < at ? ' earned' : i === at ? ' next' : ''}`,
  },
  h('div', { class: 'arc-step-head' },
    h('span', { class: 'arc-tick', text: i < at ? '✓' : `${i + 1}` }),
    h('span', { class: 'arc-next', 'data-stamp': s.id, text: s.name }),
    i === held - 1 && held === at && !frozen() ? more(`arc:${S.slug}`, [
      { text: 'Take this stamp back', title: `Un-earn “${s.name}”`, onPick: () => setStage(held - 1) },
    ], { label: 'More about this stamp' }) : null))));
}

export function renderWizard() {
  const p = S.project;
  const now = where(p);
  const { arc, at, step } = now;
  const all = listed === S.slug;
  return h('div', { class: 'wizard scroll', 'data-scroll': 'wizard' },
    h('div', { class: 'segments', 'aria-label': `${at} of ${arc.length} steps` },
      arc.map((s, i) => h('span', { class: i < at ? 'on' : null, title: s.name }))),
    // A game still in Game Design has its cards to answer first.
    p.type === 'design' ? h('div', { class: 'wizard-top' }, figure(), h('div', { class: 'wizard-bubble' },
      h('div', { class: 'wizard-says', text: 'First, the design: answer its cards, then press Make it.' }),
      // ⚠️ Returned: it opens a place.
      h('button', { class: 'filled', text: 'Go to the design', onclick: () => openMode('design') })))
      : step ? stepPanel(p, now)
        : h('div', { class: 'wizard-top' }, figure(), h('div', { class: 'wizard-bubble' },
          h('div', { class: 'wizard-step', text: 'Every step done' }),
          h('div', { class: 'wizard-says', text: `${p.name} is out in the world. Nice work.` }))),
    h('button', {
      class: 'link', 'aria-expanded': String(all), text: all ? 'Hide the steps' : 'Every step',
      onclick: () => { listed = all ? null : S.slug; render(); },
    }),
    all ? everyStep(p, now) : null);
}
