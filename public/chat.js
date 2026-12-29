// The chat pane: the thread, a streaming reply's live nodes, the tint on a
// bubble, and the composer's surroundings. The composer node itself and the
// sending of a message stay in main.js — the box outlives every render, and
// what happens to unsent words is state the whole studio shares.

import { h, icon, tile } from './dom.js';
import {
  S, render, isChat, hasTree, agentName, urlAs, openProject,
  composerBox, sendComposer, send, api, say, sizeText,
  openMode, showMode, renderModeBody, frozen, canTalk, nearQuota,
  more, placeMenu, problem, modeNow, inRoom,
} from './main.js';
import { toolLabel, thinkingFor } from './stream.js';
import { loadDiff, loadHistory, historyNeedsLoad } from './history.js';
import {
  toggleChatty, detachAgent, openChat, readMark, marked, retrySend, sendMessage,
} from './chats.js';
import { tabsFor, tabOpens } from './game-types.js';
import { avatarHead, avatarOf } from './avatar.js';
import { renderArcCard } from './arc-card.js';
import { needsDressing, questDot } from './quests.js';
import { lastSaid } from './sidebar.js';
import { agoWhen } from './places.js';
import { worn } from './dressing.js';
import { menuButton } from './person.js';
import { searchButton, litTab } from './search.js';

/* Render: chat ------------------------------------------------------------ */

// FNV-1a. Any stable scramble would do; this one is four lines and needs no
// seeding.
function hashOf(text) {
  let n = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    n = Math.imul(n ^ text.charCodeAt(i), 16777619);
  }
  return n >>> 0;
}

// A quiet wash of colour over a bubble, fixed per speaker: people land in the
// warm end, helpers in the green-to-blue end, and everyone gets their own hue
// and their own arrangement of blobs. Three low-alpha radial gradients over
// the usual bubble colour — enough that two helpers in one thread are told
// apart at a glance, not so much that it reads as decoration.
function tintStyle(agent, id) {
  const n = hashOf(`${agent ? 'a' : 'u'}:${id}`);
  // >>> and not >>: the hash fills 32 bits, and a signed shift would hand
  // back negative hues and off-canvas gradient origins.
  const pick = (shift, span) => (n >>> shift) % span;
  // Hue comes from a slot rather than a raw modulo, so two speakers either
  // share a hue or sit a clear step apart — never three degrees apart, which
  // reads as a rendering accident.
  const slot = pick(0, 6);
  const hue = agent ? 150 + slot * 15 : 20 + slot * 10;
  const hue2 = hue + 14 + pick(6, 20);
  return [
    `--th:${hue}`,
    `--th2:${hue2}`,
    `--ts:${agent ? 60 : 50}%`,
    `--x1:${6 + pick(9, 38)}%`, `--y1:${pick(13, 34)}%`,
    `--x2:${58 + pick(17, 38)}%`, `--y2:${64 + pick(21, 36)}%`,
    `--x3:${22 + pick(25, 56)}%`, `--y3:${38 + pick(3, 40)}%`,
  ].join(';');
}

// The small grey line under a reply. Plain language: the thread is long, so
// this helper was given the recent part of it and not the beginning. When the
// reply left a receipt, the token count is the link that opens it — a reply
// from before receipts existed stays a plain note, because a note that lights
// up must open something. A plan card's count is its pieces' cost and opens
// their receipts as one (spec.md §8): no fire was the card's own, so its flag
// is false and a landed piece is what says there is something to open.
// The last thing in the thread, which is where a warning about your own day
// belongs: on every reply it would be a drumbeat, and on an old one it would
// be about a number that has since moved.
const newest = (msg) => S.project?.messages?.at(-1)?.id === msg.id;

function footnote(msg) {
  const parts = [];
  if (msg.tokens) {
    const label = `${msg.tokens.toLocaleString()} tokens`;
    const opens = msg.receipt || Boolean(msg.plan?.pieces.some((p) => p.message_id));
    parts.push(opens
      ? h('button', {
        class: 'link',
        text: S.receipt?.id === msg.id ? `${label} — hide` : label,
        title: 'What this reply was given, and what it cost',
        onclick: () => toggleReceipt(msg),
      })
      : label);
  }
  if (msg.trimmed) {
    parts.push(msg.trimmed === 1
      ? 'did not see the first message'
      : `did not see the first ${msg.trimmed} messages`);
  }
  // Your own day, in the place the cost of a reply is already written. Shown
  // on the newest reply only, and only to the person whose day it is.
  const near = msg.agent_id !== null && newest(msg) ? nearQuota() : null;
  if (near) {
    parts.push(h('span', {
      class: 'low',
      text: near.left === 0
        ? 'that is all your tokens for today'
        : `${near.left.toLocaleString()} of your ${near.limit.toLocaleString()} tokens left today`,
    }));
  }
  if (parts.length === 0) return null;
  const children = [];
  parts.forEach((part, i) => {
    if (i > 0) children.push(' · ');
    children.push(part);
  });
  return h('div', { class: 'tokens' }, ...children);
}

/* The receipt --------------------------------------------------------------
   What one reply was given and what it cost, fetched when the token note is
   clicked and painted in the reply's own row. One open at a time; the same
   note closes it. */

async function toggleReceipt(msg) {
  if (S.receipt?.id === msg.id) {
    S.receipt = null;
    render();
    return;
  }
  const res = await send(`/api/messages/${msg.id}/receipt`);
  if (!res.ok) { say(problem(res, 'Could not read what this reply was given.'), true); return; }
  const { breakdown, prompt_held: promptHeld } = await res.json();
  S.receipt = { id: msg.id, breakdown, promptHeld };
  render();
}

async function openPrompt(id) {
  const res = await send(`/api/messages/${id}/prompt`);
  if (!res.ok) { say('The exact prompt is only kept for the newest reply.', true); return; }
  S.dialog = { kind: 'prompt', text: await res.text() };
  render();
}

function renderReceipt(msg, receipt) {
  const b = receipt.breakdown;
  const row = (label, value) => h('div', { class: 'rrow' },
    h('span', { text: label }), h('span', { class: 'rval', text: value }));

  const given = [];
  const sys = b.system ?? {};
  if (sys.preamble) given.push(row('the studio’s instructions', sizeText(sys.preamble)));
  if (sys.brief) {
    given.push(row('the project brief',
      sizeText(sys.brief) + (sys.brief_cut ? ' (cut for size)' : '')));
  }
  if (sys.description) given.push(row('who this helper is', sizeText(sys.description)));
  if (sys.files) {
    given.push(row('the game’s files',
      `${sizeText(sys.files.bytes)} — ${sys.files.shown} sent whole`
      + (sys.files.omitted ? `, ${sys.files.omitted} left out for size` : '')));
  }
  const t = b.transcript ?? {};
  if (t.messages) {
    given.push(row('the conversation',
      `${t.messages} message${t.messages === 1 ? '' : 's'}, ${sizeText(t.bytes)}`));
  }
  const extras = b.last_message ?? {};
  if (extras.errors) given.push(row('problems from playing the game', sizeText(extras.errors)));
  if (extras.pins) given.push(row('a note about pinned files', sizeText(extras.pins)));
  const loop = b.loop ?? {};
  if (loop.appended_bytes) {
    given.push(row('read and written while replying',
      `${sizeText(loop.appended_bytes)} over ${loop.tool_calls} tool call${loop.tool_calls === 1 ? '' : 's'}`));
  }

  const requests = b.requests ?? [];
  const cost = [];
  // A plan card's receipt is its pieces' as one, so say how many fires the
  // requests below belong to.
  if (b.pieces > 1) cost.push(row('pieces, one fire each', String(b.pieces)));
  // Why the "remembered" column can drop between requests: the loop told the
  // model to let go of its earlier thinking to keep the bill down.
  if (loop.sheds) {
    cost.push(row('earlier thinking set aside',
      `${loop.sheds} time${loop.sheds === 1 ? '' : 's'}, to keep the cost down`));
  }
  cost.push(...requests.map((u, i) => row(
    requests.length === 1 ? 'one request' : `request ${i + 1}`,
    `${u.miss.toLocaleString()} new + ${u.hit.toLocaleString()} remembered in, ${u.out.toLocaleString()} out`,
  )));
  const charged = requests
    .reduce((n, u) => n + u.miss + Math.ceil(u.hit / 30) + u.out * 3, 0);
  if (requests.length) {
    cost.push(h('div', {
      class: 'rsum muted',
      text: `remembered tokens count a thirtieth and tokens out count three times, so this reply cost ${charged.toLocaleString()} tokens`,
    }));
  }

  return h('div', { class: 'receipt' },
    h('div', { class: 'rhead', text: `What ${agentName(msg.agent_id)} was given` }),
    ...given,
    cost.length ? h('div', { class: 'rhead', text: 'What it cost' }) : null,
    ...cost,
    receipt.promptHeld
      ? h('button', {
        class: 'link tiny', text: 'See everything that was sent',
        onclick: () => openPrompt(msg.id),
      })
      : h('div', {
        class: 'rsum muted',
        text: 'The exact prompt is only kept for the newest reply.',
      }));
}

/* Working ------------------------------------------------------------------
   What a helper said on the way to its reply — every turn's words but the
   last — folded above the bubble the way the trace is, and fetched when the
   panel is first opened: it can run to tens of kilobytes, so the thread does
   not carry it. Kept here, not on the message, so a render mid-read does
   not close the panel or fetch it twice. Bounded like the traces. */

const MAX_KEPT_WORKINGS = 20;
const workings = new Map();

function workingPanel(msg) {
  if (!msg.working) return null;
  let kept = workings.get(msg.id);
  if (!kept) {
    kept = { text: null, loading: false, open: false };
    workings.set(msg.id, kept);
    while (workings.size > MAX_KEPT_WORKINGS) workings.delete(workings.keys().next().value);
  }
  return h('details', {
    class: 'working',
    open: kept.open,
    ontoggle: (event) => {
      kept.open = event.currentTarget.open;
      if (kept.open && kept.text === null && !kept.loading) loadWorking(msg, kept);
    },
  },
  h('summary', { text: 'Working' }),
  h('div', { class: 'folded', text: kept.text ?? 'Reading…' }));
}

async function loadWorking(msg, kept) {
  kept.loading = true;
  const res = await send(`/api/messages/${msg.id}/working`);
  kept.loading = false;
  if (!res.ok) { say(problem(res, 'Could not read what this helper said on the way.'), true); return; }
  kept.text = await res.text();
  render();
}

/* Reactions -----------------------------------------------------------------
   An emoji a person puts on a message — or on a thing in a gallery, which
   has the same row (gallery.js). The chips under a bubble are the
   reactions it has, each carrying who on its tooltip; + opens a fixed
   palette. A click is applied here first and the stream's echo lands on the
   same merge, which is idempotent — that is the whole correctness story for
   two tabs and a slow network. */

const REACTION_EMOJI = [
  '👍', '❤️', '😂', '🎉', '🔥', '👀', '✅', '🚀', '🤔', '😮',
  '😢', '🙏', '👋', '💪', '⭐', '🎮', '🤖', '🥳', '😍', '💡',
];

// The one merge for the optimistic click and the SSE echo alike. Adding
// somebody already there and removing somebody already gone are both no-ops,
// and an emoji whose last person leaves takes its chip with it.
export function applyReactionDelta(msg, {
  emoji, user_id: id, user_name: name, action,
}) {
  const list = msg.reactions ?? (msg.reactions = []);
  const entry = list.find((r) => r.emoji === emoji);
  if (action === 'add') {
    if (!entry) list.push({ emoji, users: [{ id, name }] });
    else if (!entry.users.some((u) => u.id === id)) entry.users.push({ id, name });
  } else if (entry) {
    entry.users = entry.users.filter((u) => u.id !== id);
    if (entry.users.length === 0) list.splice(list.indexOf(entry), 1);
  }
}

const myReaction = (msg, emoji) => (msg.reactions ?? [])
  .some((r) => r.emoji === emoji && r.users.some((u) => u.id === S.me.id));

// What a row of reactions is on, when it is a message: where its toggle
// goes, and what the open palette is held by. A gallery's thing hands
// reactionsRow its own (gallery.js) — a key no message id can be.
const onMessage = (msg) => ({ key: msg.id, url: `/api/messages/${msg.id}/reactions/toggle` });

async function toggleReaction(msg, emoji, on) {
  const action = myReaction(msg, emoji) ? 'remove' : 'add';
  const me = { user_id: S.me.id, user_name: S.me.display_name };
  applyReactionDelta(msg, { emoji, ...me, action });
  render();
  const res = await api('POST', on.url, { emoji });
  if (!res.ok) {
    // Put it back the way it was — only your own reaction can have moved.
    applyReactionDelta(msg, { emoji, ...me, action: action === 'add' ? 'remove' : 'add' });
    render();
    say(problem(res, 'The reaction did not go through.'), true);
  }
}

// The palette is open on one message at a time, held in state so a background
// render rebuilds it where it was. A click anywhere else closes it; the row's
// own buttons stop their clicks from counting as elsewhere.
document.addEventListener('click', () => {
  if (S.reactionPicker === null) return;
  S.reactionPicker = null;
  render();
});

export function reactionsRow(msg, on = onMessage(msg)) {
  const chips = (msg.reactions ?? []).map((r) => h('button', {
    class: `reaction${r.users.some((u) => u.id === S.me.id) ? ' mine' : ''}`,
    // Who, on the chip itself: the count says how many, this says which.
    title: r.users.map((u) => u.name).join(', '),
    onclick: (e) => { e.stopPropagation(); toggleReaction(msg, r.emoji, on); },
  }, `${r.emoji} `, h('span', { class: 'count', text: String(r.users.length) })));
  const palette = S.reactionPicker === on.key
    ? h('div', { class: 'reaction-palette' },
      REACTION_EMOJI.map((emoji) => h('button', {
        text: emoji, title: 'React with this',
        onclick: (e) => {
          e.stopPropagation();
          S.reactionPicker = null;
          toggleReaction(msg, emoji, on);
        },
      })))
    : null;
  const add = h('button', {
    class: 'reaction add', text: '+', title: 'React with an emoji',
    onclick: (e) => {
      e.stopPropagation();
      S.reactionPicker = S.reactionPicker === on.key ? null : on.key;
      render();
    },
  });
  // Fixed to the window beside its +, like a ··· menu: inside the scroller it
  // opened upward and the first message's palette lost its top row.
  if (palette) placeMenu(add, palette);
  return h('div', { class: 'reactions' }, chips, add, palette);
}

// A plan card: the Builder's one reply for a plan (spec.md §8) — a checklist
// that ticks as the pieces land, each line a piece's title, the files it
// changed and its headline. The words over it are the body's first line, and
// the list is the plan row, moved along by `plan.update`. A piece's own row
// lives behind the card and opens in its line.
// When a message was said, beside who said it: roughly, in words, and the
// moment itself under the pointer. Not on a reply still arriving or a send
// in flight, which are now.
const saidWhen = (msg) => (msg.created_at ? h('span', {
  class: 'when', title: new Date(msg.created_at).toLocaleString(), text: agoWhen(msg.created_at),
}) : null);

function renderPlanCard(msg) {
  const plan = msg.plan;
  const pieces = plan?.pieces ?? [];
  const done = pieces.filter((p) => p.status === 'done').length;
  const one = pieces.length === 1;
  // A draft, or a paused plan, is the person's to change while it waits — if
  // they may talk in this room at all (spec.md §8).
  const editable = Boolean(plan) && (plan.status === 'draft' || plan.status === 'paused') && canTalk();
  const state = {
    done: one ? 'Press play and tell me what breaks.' : 'All done — press play and tell me what breaks.',
    paused: editable
      ? `Paused with ${pieces.length - done} to go. Change anything, then press Carry on.`
      : `Paused with ${pieces.length - done} to go. Say “carry on” to keep going.`,
    dropped: 'Set aside.',
    queued: 'Starting…',
    running: one ? '' : `Working on piece ${Math.min(done + 1, pieces.length)} of ${pieces.length}`,
  }[plan?.status] ?? '';
  const live = S.live.get(msg.agent_id);
  return h('div', { class: 'msg from-agent' },
    h('div', { class: 'from' }, h('span', { text: agentName(msg.agent_id) }), saidWhen(msg)),
    h('div', { class: `pieces ${plan?.status ?? ''}` },
      h('div', { class: 'pieces-head', text: msg.body.split('\n')[0] }),
      planWords(msg, editable),
      pieces.length ? h('ol', { class: 'pieces-list' }, pieces.map((p) => renderPiece(msg, p, live, editable))) : null,
      editable ? h('div', { class: 'pieces-actions' },
        h('button', {
          text: 'Add a piece',
          onclick: () => savePlan(msg, { pieces: [...piecesLeft(pieces), { title: 'Another piece', files: [], what: '' }] }),
        }),
        h('button', {
          class: 'filled', text: plan.status === 'draft' ? 'Build it' : 'Carry on', onclick: () => buildPlan(msg),
        })) : null,
      state ? h('div', {
        class: `pieces-state${plan.status === 'running' || plan.status === 'queued' ? ' dots' : ''}`, text: state,
      }) : null),
    reactionsRow(msg),
    footnote(msg),
    // The pieces' receipts as one, opened from the note the way a reply's is.
    S.receipt?.id === msg.id ? renderReceipt(msg, S.receipt) : null);
}

// The plan's words over its pieces: what it is, and what the planner assumed
// where the request left things open. Fields while the plan is the person's
// to change — each saving as it is left — and plain lines after.
function planWords(msg, editable) {
  const { summary = '', assumptions = [] } = msg.plan ?? {};
  if (!editable) {
    return [
      summary ? h('p', { class: 'pieces-summary', text: summary }) : null,
      assumptions.length
        ? h('div', { class: 'pieces-assuming' }, h('span', { class: 'muted', text: 'Assuming: ' }), assumptions.join(' · '))
        : null,
    ];
  }
  const summaryBox = h('textarea', {
    class: 'plan-field', rows: '2', placeholder: 'What is it?',
    onchange: () => savePlan(msg, { summary: summaryBox.value.trim() }),
  });
  summaryBox.value = summary;
  const assumingBox = h('textarea', {
    class: 'plan-field', rows: String(Math.max(2, assumptions.length)), placeholder: 'One per line.',
    onchange: () => savePlan(msg, {
      assumptions: assumingBox.value.split('\n').map((s) => s.trim()).filter(Boolean),
    }),
  });
  assumingBox.value = assumptions.join('\n');
  return h('div', { class: 'plan-words' },
    h('label', { class: 'muted', text: 'What it is' }), summaryBox,
    h('label', { class: 'muted', text: 'I’m assuming' }), assumingBox);
}

// The pieces still to do, as the edit route takes them: the done ones are
// history and stay as they are.
const piecesLeft = (pieces) => pieces
  .filter((p) => p.status !== 'done')
  .map(({ title, files, what }) => ({ title, files: files ?? [], what: what ?? '' }));

async function savePlan(msg, patch) {
  const res = await api('PATCH', `/api/plans/${msg.id}`, patch);
  // The card follows plan.update; nothing to paint here.
  if (!res.ok) say(problem(res, 'Could not change the plan.'), true);
}

async function buildPlan(msg) {
  const res = await api('POST', `/api/plans/${msg.id}/build`);
  if (!res.ok) say(problem(res, 'Could not start building.'), true);
}

// How much of a piece's headline its line shows: its first sentence, or as
// far as its first dash, or fifteen words — whichever is least. `cut` says
// something was left off, which the line marks with an ellipsis. Exported
// for test/plan-line.test.js.
const PREVIEW_WORDS = 15;
export function previewOf(note) {
  const whole = String(note ?? '').trim();
  // A full stop inside a name — config/play.js — ends nothing: a sentence
  // ends where space or the end follows.
  let text = whole.match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0] ?? whole;
  const dash = text.search(/—|\s[–-]\s/);
  if (dash > 0) text = text.slice(0, dash);
  const words = text.trim().split(/\s+/);
  if (words.length > PREVIEW_WORDS) text = words.slice(0, PREVIEW_WORDS).join(' ');
  text = text.trim();
  const cut = text.length < whole.length;
  // The ellipsis takes the place of whatever the cut ended on.
  return { text: cut ? `${text.replace(/[.,;:]+$/, '')}…` : text, cut };
}

// To what a version changed, in its own row of Versions. The list has to be
// there for the row to open in — arriving from a chip used to skip loading
// it entirely. Getting there is one move however many steps it takes, so it
// is one entry in the history and it ends on the row it opened. ⚠️ Returned:
// it opens a place.
const seeChange = (sha) => async () => {
  await urlAs('hold', async () => {
    showMode('versions');
    render();
    if (historyNeedsLoad(null)) await loadHistory(null);
  });
  await loadDiff(sha, { goTo: true });
};

// One line of the card. Done: the tick, the title, the files it changed —
// each a link to what changed, and said this once — and the start of its
// headline (previewOf), with `more` after it only when there is more: the
// rest of the headline, or anything else its row says. `more` opens the
// whole of it in place of the start, one at a time, and is `less` while it
// is open. Running: the live reply, here rather than at the foot of the
// thread, so the entry is marked as placed and the thread leaves it out. To
// do on a plan the person may change: fields for the title and the words,
// and a ··· to move or remove it — Move up, Move down and Remove left out
// when they may not be pressed. To do otherwise: the title and the files it
// is to touch.
function renderPiece(card, p, live, editable) {
  if (editable && p.status !== 'done') return renderPieceFields(card, p);
  const running = p.status === 'running' && live ? live : null;
  if (running) running.placed = true;
  const files = p.writes?.length ? p.writes : (p.files ?? []);
  const changed = p.writes?.length && p.version ? seeChange(p.version) : null;
  return h('li', { class: `piece ${p.status}` },
    h('span', { class: `piece-mark${running ? ' dots' : ''}`, text: p.status === 'done' ? '✓' : (running ? '' : '○') }),
    h('span', { class: 'piece-title', text: p.title }),
    files.length ? h('span', { class: 'piece-files muted' }, changed
      ? files.flatMap((path, i) => [
        i ? ', ' : null,
        h('button', { class: 'link', text: path, title: 'See what changed', onclick: changed }),
      ])
      : files.join(', ')) : null,
    pieceNote(p),
    running ? h('div', { class: 'piece-live' }, renderLive(card.agent_id, running)) : null);
}

// What a done piece says for itself, and the one control on it.
function pieceNote(p) {
  if (!p.note) return null;
  const start = previewOf(p.note);
  const openable = Boolean(p.message_id) && (start.cut || p.more);
  const isOpen = openable && S.pieceOpen?.id === p.message_id;
  // Until its row has arrived the start stays where it is.
  const row = isOpen ? S.pieceOpen.msg : null;
  return h('div', { class: 'piece-note' },
    h('span', { class: row ? 'piece-whole' : null, text: row ? row.body : start.text }),
    openable ? h('button', {
      class: 'link piece-open',
      text: isOpen ? 'less' : 'more',
      'aria-expanded': String(isOpen),
      onclick: () => openPiece(p.message_id),
    }) : null,
    row ? workingPanel(row) : null);
}

function renderPieceFields(card, p) {
  const rest = piecesLeft(card.plan.pieces);
  const k = card.plan.pieces.filter((q) => q.status !== 'done').indexOf(p);
  const withPiece = (patch) => rest.map((q, j) => (j === k ? { ...q, ...patch } : q));
  const swap = (j) => {
    const next = rest.slice();
    [next[k], next[j]] = [next[j], next[k]];
    return savePlan(card, { pieces: next });
  };
  const title = h('input', {
    class: 'plan-field', value: p.title,
    onchange: () => savePlan(card, { pieces: withPiece({ title: title.value.trim() || p.title }) }),
  });
  const what = h('textarea', {
    class: 'plan-field', rows: '2', placeholder: 'What this piece makes.',
    onchange: () => savePlan(card, { pieces: withPiece({ what: what.value.trim() }) }),
  });
  what.value = p.what ?? '';
  return h('li', { class: `piece ${p.status} editing` },
    h('span', { class: 'piece-mark', text: '○' }),
    h('div', { class: 'piece-edit' },
      h('div', { class: 'piece-edit-row' },
        title,
        more(`piece:${card.id}:${k}`, [
          k > 0 && { text: 'Move up', onPick: () => swap(k - 1) },
          k < rest.length - 1 && { text: 'Move down', onPick: () => swap(k + 1) },
          rest.length > 1 && {
            text: 'Remove', danger: true, onPick: () => savePlan(card, { pieces: rest.filter((_, j) => j !== k) }),
          },
        ], { label: 'This piece' })),
      what,
      p.files?.length ? h('span', { class: 'piece-files muted', text: p.files.join(', ') }) : null));
}

async function openPiece(id) {
  if (S.pieceOpen?.id === id) {
    S.pieceOpen = null;
    render();
    return;
  }
  S.pieceOpen = { id, msg: null };
  render();
  const res = await send(`/api/messages/${id}`);
  if (!res.ok) {
    S.pieceOpen = null;
    say(problem(res, 'Could not open that piece.'), true);
    return;
  }
  S.pieceOpen = { id, msg: await res.json() };
  render();
}

function renderMessage(msg) {
  if (msg.kind === 'system') {
    return h('div', { class: 'msg system' }, h('div', { class: 'bubble', text: msg.body }));
  }
  if (msg.kind === 'plan') return renderPlanCard(msg);
  const isAgent = msg.agent_id !== null;
  // Your own messages say "You" — a thread full of your own name reads like
  // somebody else's. Everyone else is called what they are called, and
  // "Someone" is left for a message whose account has gone.
  const who = isAgent
    ? agentName(msg.agent_id)
    : (msg.user_id === S.me.id ? 'You' : (msg.user_name ?? 'Someone'));

  const chips = [];
  for (const p of msg.context_paths ?? []) {
    chips.push(h('button', { class: 'chip pin', text: `📎 ${p}`, disabled: true }));
  }
  for (const w of msg.writes ?? []) {
    const marks = { create: '＋', update: '✎', delete: '✕' };
    chips.push(h('button', {
      class: `chip ${w.action}`,
      text: `${marks[w.action] ?? ''} ${w.path}`,
      title: 'See what changed',
      onclick: seeChange(w.commit_sha),
    }));
  }

  // Present only for a reply this tab watched arrive.
  const kept = S.traces.get(msg.id);
  const thinking = kept
    ? h('details', {
      class: 'thinking',
      open: kept.open,
      ontoggle: (event) => { kept.open = event.currentTarget.open; },
    },
    h('summary', { text: 'Thinking' }),
    h('div', { class: 'folded', text: kept.text }))
    : null;

  return h('div', { class: `msg ${isAgent ? 'from-agent' : 'from-human'}` },
    // A person's avatar's head beside their name (avatar.js); a helper is
    // pink words, as it always was.
    isAgent
      ? h('div', { class: 'from' }, h('span', { text: who }), saidWhen(msg))
      : h('div', { class: 'from' }, avatarHead(avatarOf(S, msg.user_id)), h('span', { text: who }), saidWhen(msg)),
    thinking,
    workingPanel(msg),
    msg.body && h('div', {
      class: 'bubble',
      style: tintStyle(isAgent, isAgent ? msg.agent_id : msg.user_id),
      text: msg.body,
    }),
    chips.length ? h('div', { class: 'chips' }, chips) : null,
    reactionsRow(msg),
    // What this reply cost, and what it could not see. Both visible rather
    // than hidden: a reply that carried on from itself three times costs three
    // times as much, and a reply written without the start of a long
    // conversation explains itself much better if you know that.
    footnote(msg),
    S.receipt?.id === msg.id ? renderReceipt(msg, S.receipt) : null);
}

function renderLive(agentId, entry) {
  // ⚠️ Whether to follow the newest thought is kept on the entry, not read
  // off the box: a full render mid-stream builds a fresh box at scrollTop 0,
  // and a box measured there looks scrolled-up when it is simply new — which
  // would pin the trace to its first ten lines for the rest of the reply.
  const trace = h('div', {
    class: 'folded',
    text: entry.trace,
    onscroll: (event) => {
      const box = event.currentTarget;
      entry.traceFollow = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
    },
  });
  const thinking = h('details', {
    class: 'thinking',
    open: entry.open,
    ontoggle: (event) => { entry.open = event.currentTarget.open; },
  }, h('summary', { text: 'Thinking' }), trace);
  thinking.hidden = entry.trace === '';

  // What earlier turns said, folded away as they end (stream.js, agent.tool):
  // the bubble below holds only the latest thing said, so a long reply is a
  // short line that changes rather than a wall that grows.
  const working = h('div', { class: 'folded', text: entry.working });
  const workingPanel = h('details', {
    class: 'working',
    open: entry.workingOpen,
    ontoggle: (event) => { entry.workingOpen = event.currentTarget.open; },
  }, h('summary', { text: 'Working' }), working);
  workingPanel.hidden = entry.working === '';

  const reply = h('div', {
    class: 'bubble', style: tintStyle(true, agentId), text: entry.reply,
  });
  reply.hidden = entry.reply === '';

  const tool = h('div', {
    class: 'busy dots', text: toolLabel(entry.tool) || thinkingFor(entry),
  });

  entry.nodes = { trace, thinking, working, workingPanel, reply, tool };

  // Cancel (spec.md §8): stops this reply and puts back everything it wrote,
  // no question asked — what it throws away is unfinished. For whoever may
  // talk here, and gone once pressed while the reply winds itself down.
  const cancel = canTalk() && !entry.cancelling ? h('button', {
    class: 'quiet tiny live-cancel', text: 'Cancel',
    title: 'Stop, and put back everything it changed',
    onclick: (e) => cancelLive(agentId, entry, e.currentTarget),
  }) : null;

  return h('div', { class: 'msg from-agent' },
    h('div', { class: 'from', text: agentName(agentId) }),
    thinking,
    workingPanel,
    reply,
    entry.error
      ? h('div', { class: 'busy error', text: 'Something went wrong. Try asking again.' })
      : h('div', { class: 'live-foot' }, tool, cancel));
}

// Hidden in place rather than by a render, like everything else on a live
// reply. A 409 is the reply having finished first, which it says itself.
async function cancelLive(agentId, entry, button) {
  entry.cancelling = true;
  button.hidden = true;
  const res = await api('POST', `/api/projects/${S.slug}/chats/${S.chat.id}/agents/${agentId}/cancel`);
  if (!res.ok && res.status !== 409) {
    entry.cancelling = false;
    button.hidden = false;
    say(problem(res, 'Could not cancel it.'), true);
  }
}

// A send still in flight, or one that did not make it. Painted from S.pending
// rather than S.project.messages — the same reason a streaming reply is —
// so it survives however long the request takes and is never quietly
// dropped. A failed one stays exactly where it is and is pressed to try
// again, rather than being handed back into the composer to retype.
function renderPending(localId, entry) {
  const failed = entry.status === 'failed';
  const slug = S.slug;
  const chatId = S.chat.id;
  return h('div', {
    class: `msg from-human pending${failed ? ' failed' : ''}`,
    onclick: failed ? () => retrySend(slug, chatId, localId) : null,
  },
  h('div', { class: 'from', text: 'You' }),
  h('div', { class: 'bubble', style: tintStyle(false, S.me.id), text: entry.body }),
  h('div', {
    class: 'send-status',
    text: failed ? 'Could not send — tap to retry' : 'Sending…',
  }));
}

// A message only gets an answer if some agent attached to this project is
// eligible. Nothing in the interface used to say that, so an unanswered
// message looked like a broken app. Said now only where it is not obvious:
// helpers that are here but all waiting to be called. An empty room says
// nothing — every game's rooms come with the builder, and a chat with nobody
// in it is somebody's choice, the + and the @ being how to change it
// (decided 2026-10-05).
function helperGap() {
  if (!S.project || frozen()) return null;
  // The human-only chat is not missing its helpers; it is the room without
  // them. Nothing is said about it: the chat is called Humans only, which is
  // the whole of the explanation, and a standing notice under a name that
  // already says it is furniture.
  if (S.chat && !S.chat.bots) return null;
  // Attached, but every one of them is waiting to be called by name.
  if (S.project.agents.length === 0 || S.project.agents.some((a) => a.chatty)) return null;
  const names = S.project.agents.map((a) => `@${a.name.split(' ')[0]}`).join(' or ');
  return h('div', { class: 'notice' },
    `Your helpers only answer when you call them. Try starting your message with ${names}, `,
    'or click the helper’s "..." and pick "Answer everything".');
}

// The one item in that ··· with no dialog behind it: nothing is lost by
// pressing it, and what it undoes was confirmed on the way in. Said here
// rather than learnt from the refetch, the way archiving says it, and then the
// game is reopened so every control it froze comes back.
async function unarchiveProject() {
  const res = await api('POST', `/api/projects/${S.slug}/unarchive`);
  if (!res.ok) { say(problem(res, 'Could not unarchive it.'), true); return; }
  S.project.archived = false;
  // Unarchiving the game you are already in is not somewhere new to go Back
  // from, even though it changes what the bar offers.
  await urlAs('replace', () => openProject(S.slug));
}

// Everything you can do to the whole game, behind one ··· beside its name
// (spec.md §6). One menu per thing, in one order, and anything you may not
// press left out rather than greyed: Fork is everybody's; Rename, Editors
// and Publish are an editor's; Archive is the originator's, and only
// while the game is unpublished. Nothing to offer, no ···. ⚠️ Add chat was
// one of them until 2026-12-28: a game's two rooms are the two it has.
// Every item asks in a dialog, so every item ends in an ellipsis — except
// Unarchive, which asks nothing because it undoes rather than does: pressed by
// mistake, Archive is right there again.
//
// Three of these were buttons at the end of the bar, and a drawer under the
// name before that. The rule that put them here is not the one that made the
// drawer — three buttons never needed hiding — but that every thing in the
// studio has one ···, and the game is a thing.
//
// The same list is the Overview's row of choices (overview.js), each by its
// `kind` — one list, so what may be pressed is decided once.
export function gameChoices(p) {
  const yours = Boolean(p.mine);
  // A game has all of these; a gallery has editors and archiving, which are
  // a project's, and none of what is about a game being played.
  const rooms = hasTree();
  const owned = rooms || p.kind === 'gallery';
  const what = rooms ? 'game' : 'gallery';
  const item = (text, kind, { danger = false, title = null } = {}) => ({
    text, title, danger, kind, onPick: () => { S.dialog = { kind }; render(); },
  });
  return [
    !frozen() && item('Rename…', 'rename'),
    rooms && !p.archived && item('Fork…', 'fork', {
      title: 'Start a new game from a copy of this one',
    }),
    // What it wears in the studio (dressing.js). A game's way in is under
    // Pictures, where its three are files; a chat and a gallery have no
    // files, so theirs is here.
    !rooms && !frozen() && item('Dressing…', 'add-dressing', {
      title: `The pictures this ${p.kind} wears in the studio`,
    }),
    owned && yours && item('Editors…', 'authors', {
      title: `Who can change this ${what}, and whether the whole studio can`,
    }),
    rooms && yours && !p.archived && item(
      p.published ? 'Unpublish…' : 'Publish…', 'publish',
    ),
    owned && p.originator && !p.archived && !p.published && item('Archive…', 'archive', {
      danger: true, title: `Put this ${what} away — you can unarchive it again`,
    }),
    p.originator && p.archived && {
      text: 'Unarchive', title: 'Bring this game back — everybody can change it again',
      danger: false, kind: 'unarchive', onPick: unarchiveProject,
    },
  ].filter(Boolean);
}

const renderMore = (p) => more('game', gameChoices(p), { label: `More about this ${p.kind}`, small: false });

// The row of tabs over the centre (spec.md §6, public/game-types.js): a
// game's four — Overview, Chat, Edit, Test — each its icon on a tile of its
// own colour over its name, the one you are in lit along its foot. A gallery
// has three; a chat project is one room with nothing to switch to, and no
// row. On a phone the same row is the foot of the screen (narrow.css).
// Chat's mark says somebody is waiting in a room that is not on screen.
// Exported for test/tabs.test.js.
export function renderTabs(p) {
  const tabs = tabsFor(p);
  if (tabs.length < 2) return null;
  const now = modeNow()?.tab;
  // Chat carries the game's mark only while no room is up: in front of you
  // it is being read, so there is nothing waiting to say.
  const away = (t) => t.id === 'chat' && !inRoom();
  // Edit carries the studio's dot while a game you started is not dressed,
  // and you are somewhere else in it (quests.js): the next step of the trail
  // the sidebar's dot begins, which Pictures' card ends.
  const dress = (t) => t.id === 'edit' && now !== 'edit' && needsDressing(p);
  // While the search is up, the tab its lit hit is in wears a ring: where
  // that thing is, before it is pressed.
  const ring = hasTree() ? litTab() : null;
  return h('nav', { class: 'tabs', 'aria-label': hasTree() ? 'Game' : 'Gallery' }, tabs.map((t) => h('button', {
    class: `tab tint-${t.tint ?? t.id}${now === t.id ? ' on' : ''}${away(t) && marked(p) ? ' marked' : ''}`
      + `${ring === t.id ? ' ring' : ''}`,
    title: t.what,
    'aria-current': now === t.id ? 'page' : null,
    // ⚠️ Returned, not fired: a page reads before it shows (see syncUrl).
    onclick: () => { S.narrowPane = 'chat'; return openMode(tabOpens(p, t.id)); },
  }, tile(t.icon, { tint: t.tint ?? t.id }),
  h('span', { class: 'tab-name', text: t.label }),
  away(t) ? readMark(p) : null,
  dress(t) ? questDot('Not dressed yet: a hero and an icon, under Pictures') : null)));
}

// Over a page inside a tab: the way back to the tab, and what the page is.
// The page's own controls sit under it, as they always have. Exported for
// test/tabs.test.js.
export function subBar(p) {
  const m = modeNow();
  const tab = m && tabsFor(p).find((t) => t.id === m.tab);
  if (!tab || tab.id === m.id) return null;
  return h('div', { class: `sub-bar tint-${tab.id}` },
    h('button', {
      class: 'icon back', title: `Back to ${tab.label}`, 'aria-label': `Back to ${tab.label}`,
      // ⚠️ Returned: it opens a place.
      onclick: () => openMode(tab.id),
    }, icon('chevron', 22)),
    tile(m.icon, { tint: tab.id }),
    h('h2', { class: 'sub-title', text: m.label }));
}

// The bar over whatever is open: its name on its hero, and the search. On a
// phone the way to the rest of the studio is at its head (person.js).
function gameBar(p) {
  // A game starts open to the studio, so the lock is the news: this one is
  // its editors' alone. Set in the same dialog the padlock's own button
  // opens, which is where its meaning is explained.
  // A gallery starts closed, so on one a lock would be no news at all.
  const locked = hasTree() && !p.open_edit;
  // Its hero, when it wears one (dressing.js), backs the bar under a dark
  // wash so the name stays readable — a game's, a chat's or a gallery's. An
  // object URL, so nothing user-typed is in the style.
  const hero = worn(p.slug, 'hero');
  return h('div', {
    class: `bar game-bar${hero ? ' has-hero-image' : ''}`,
    style: hero ? `--hero-image:url(${hero})` : null,
  },
    menuButton(),
    // A status, not a control: it does not light up and it does not click.
    locked && h('span', {
      class: 'lock', text: '🔒', 'aria-label': 'Closed',
      title: `Only ${p.name}’s editors can change it`,
    }),
    h('div', { class: 'title', text: p.name }),
    p.archived && h('span', { class: 'tag', text: 'archived' }),
    h('div', { class: 'spacer' }),
    // A game's choices are on its Overview. A gallery and a chat project
    // have none, so theirs stay behind the one ··· beside the name.
    hasTree() ? null : renderMore(p),
    searchButton());
}

// What is typed on a room's card and not yet sent, by game and room: a card
// is rebuilt by every render, and the words must outlive one.
const quick = new Map();

// The words go into the room and the room opens: what it says back is the
// next thing anybody wants to see.
async function quickSay(c) {
  const key = `${S.slug}:${c.id}`;
  const text = (quick.get(key) ?? '').trim();
  if (!text) return;
  await openChat(c.id);
  // The room could not be opened: the words stay on the card.
  if (S.chat?.id !== c.id) return;
  quick.delete(key);
  S.autoscroll = true;
  await sendMessage(text);
}

const PLAN_WORDS = {
  draft: 'Waiting for Build it', queued: 'About to start', running: 'Building', paused: 'Paused',
};

// The plan the builder is in the middle of, on its room's card: how far it
// has got, a piece a segment.
function planBox(plan) {
  const done = plan.pieces.filter((x) => x.status === 'done').length;
  return h('span', { class: 'plan-box' },
    h('span', { class: 'plan-box-line' },
      h('span', { text: PLAN_WORDS[plan.status] ?? plan.status }),
      h('span', { class: 'count', text: `${done} of ${plan.pieces.length}` })),
    h('span', { class: 'segments' }, plan.pieces.map((x) => h('span', { class: x.status === 'done' ? 'on' : null }))));
}

// A room, on its card: who answers in it, the last thing said, the plan
// under way, and a box that says something into it without going in first.
// The head is the button — pressed anywhere, it is the room. ⚠️ Returned.
// One of the last few things said in a room, on its card: whose, and the
// words. You are You, as in the thread; a helper is pink, as it always is.
function saidLine(m) {
  const who = m.kind === 'system' ? 'Studio'
    : m.agent_id !== null ? (m.agent_name ?? S.agents.find((a) => a.id === m.agent_id)?.name ?? 'Helper')
      : m.user_id === S.me.id ? 'You' : (m.user_name ?? 'Someone');
  return h('span', { class: 'room-said' },
    m.user_id === null ? null : avatarHead(avatarOf(S, m.user_id)),
    h('span', { class: 'room-said-words' },
      h('span', { class: `room-from${m.agent_id !== null ? ' helper' : ''}`, text: who }),
      h('span', { class: 'room-text', text: m.body })));
}

const roomHead = (c) => h('span', { class: 'room-head' },
  tile(c.builder ? 'robot' : 'people', { tint: 'chat' }),
  h('span', { class: 'lately-words' },
    h('span', { class: 'lately-name', text: c.name }),
    h('span', { class: 'lately-sub', text: c.builder ? 'Say it, and it gets built' : 'Just the people' })),
  readMark(c));

const roomTitle = (c) => (c.builder ? `${c.name} — the Builder answers here` : `${c.name} — just the humans`);

function roomCard(p, c) {
  const key = `${S.slug}:${c.id}`;
  const talkable = !p.archived && (c.bots === false || !frozen());
  const box = h('input', {
    id: `quick-${c.id}`,
    placeholder: c.builder ? 'What should change?' : 'Say something…',
    'aria-label': `Say something in ${c.name}`,
    oninput: (e) => { quick.set(key, e.currentTarget.value); },
    onkeydown: (e) => { if (e.key === 'Enter') return quickSay(c); return undefined; },
  });
  box.value = quick.get(key) ?? '';
  return h('div', { class: `panel room-card${marked(c) ? ' marked' : ''}` },
    h('button', { class: 'room-open', title: roomTitle(c), onclick: () => openChat(c.id) },
      roomHead(c),
      c.recent?.length
        ? h('span', { class: 'room-recent' }, c.recent.map(saidLine))
        : h('span', { class: 'room-last', text: lastSaid(c, 'Nothing said yet') }),
      p.plan?.chat_id === c.id ? planBox(p.plan) : null),
    talkable ? h('div', { class: 'say' }, box, h('button', {
      class: 'filled send', title: 'Send', 'aria-label': `Send to ${c.name}`, onclick: () => quickSay(c),
    }, icon('up', 20))) : null);
}

// A room somebody added while a game could have more than two (until
// 2026-12-28): its thread is kept, and it is a smaller card under the two —
// its name, the last thing said, the way in.
const oldRoom = (p, c) => h('button', {
  class: `panel room-open room-small${marked(c) ? ' marked' : ''}`, title: roomTitle(c), onclick: () => openChat(c.id),
}, roomHead(c),
h('span', { class: 'room-last', text: lastSaid(c, 'Nothing said yet') }),
p.plan?.chat_id === c.id ? planBox(p.plan) : null);

// Chat, in a game: two cards (spec/ §6) — the Builder's, where asking gets
// it built, and the humans' — side by side, one over the other on a phone.
// ⚠️ Nothing makes a third any more; a game that has more keeps them, under
// the two. Exported for test/chat-rooms.test.js.
export function renderRooms(p) {
  const builder = S.chats.find((c) => c.builder);
  const two = [builder, S.chats.find((c) => !c.bots)].filter(Boolean);
  const rest = S.chats.filter((c) => !two.includes(c));
  return h('div', { class: 'rooms scroll', 'data-scroll': 'rooms' },
    h('div', { class: 'room-cards' }, two.map((c) => roomCard(p, c))),
    rest.length ? h('div', { class: 'room-cards small' }, rest.map((c) => oldRoom(p, c))) : null);
}

// Over a room's thread, the things that are about this conversation rather
// than about the game: in a game the way back to the rooms and the room's
// name, and everywhere the helpers listening in it, with the + that calls
// another in.
//
// ⚠️ The chips are their own scroller. Two rows of helpers will not fit on a
// phone, and something has to give sideways rather than push the name off
// the end.
//
// Nothing here is ever greyed out: a button you cannot press is a question,
// and the answer — somebody else's game, an archived one, a room that takes
// no helpers — is not one a bar can give. What cannot be done is not offered.
export function renderChatTabs(p) {
  if (!S.chat) return null;
  // A helper's chip is its name, lit when it answers everything, and its ···:
  // whether it answers everything or waits to be called, and taking it out.
  // Both are a change to the game, so neither is offered on a game that is
  // archived or somebody else's — the server refuses them there, and a chip
  // that answers with a red banner is worse than a chip that stays still.
  // The Builder's chip has no ··· at all: nothing about it is anybody's.
  const first = (a) => a.name.split(' ')[0];
  const chips = p.agents.map((a) => h('span', { class: `hchip${a.chatty ? ' on' : ''}` },
    h('span', {
      class: 'hchip-name', text: a.name,
      title: a.builtin ? `${a.name} — the studio's own helper, always listening here`
        : a.chatty ? `${a.name} answers everything` : `${a.name} waits to be called by @${first(a)}`,
    }),
    frozen() || a.builtin ? null : more(`helper:${a.agent_id}`, [
      a.chatty
        ? { text: 'Wait to be called', title: `Answer only when somebody types @${first(a)}`, onPick: () => toggleChatty(a) }
        : { text: 'Answer everything', title: 'Answer every message in this chat', onPick: () => toggleChatty(a) },
      { text: 'Take out of this chat', danger: true, onPick: () => detachAgent(a) },
    ], { label: `More about ${a.name}` })));
  // A chat project is one room: there are no pills to switch between. Who is
  // listening in it is the whole of this row there.
  const rooms = hasTree();
  // A person's helper goes in a chat project and nowhere in a game: every
  // room there is the humans' or the Builder's, so the + is a chat project's
  // alone (spec.md §3). A gallery's one room is its people's.
  // Not into the announcements, whose one room takes no helper at all.
  const addHelper = !frozen() && isChat() && !p.announce;
  // The Building a game is born with is furniture — the words the studio uses
  // for it, no rename — like Humans only; a builder room somebody added is
  // named by them and renamed by them.
  const born = rooms && S.chats.find((c) => c.builder)?.id === S.chat.id;
  if (!rooms && !addHelper && chips.length === 0) return null;
  // Another room with something waiting in it says so on the way back.
  const waiting = S.chats.some((c) => c.id !== S.chat.id && marked(c));
  return h('div', { class: `chat-tabs${rooms ? ' sub-bar tint-chat' : ''}` },
    rooms ? [
      h('button', {
        class: 'icon back', title: 'Back to Chat', 'aria-label': 'Back to Chat',
        // ⚠️ Returned: Chat pressed from a room is its cards (main.js, homeMode).
        onclick: () => openMode('chat'),
      }, icon('chevron', 22), waiting ? h('span', { class: 'unread', title: 'Something new in another room' }) : null),
      tile(S.chat.builder ? 'robot' : 'people', { tint: 'chat' }),
      h('h2', { class: 'sub-title', text: S.chat.name }),
    ] : null,
    // The chat you are in. Humans only and the born Building keep their names
    // — furniture, and the words the studio uses for them — so they have
    // nothing to offer and no ···.
    rooms && S.chat.builder && !born && !frozen() ? more(`chat:${S.chat.id}`, [
      { text: 'Rename…', onPick: () => { S.dialog = { kind: 'rename-chat', chat: S.chat }; render(); } },
    ], { label: `More about ${S.chat.name}` }) : null,
    h('div', { class: 'spacer' }),
    chips.length ? h('div', { class: 'hchips' }, chips) : null,
    // Outside the chips and never scrolled away with them: the way to add
    // somebody has to stay put whether the row holds nobody or nine.
    addHelper ? h('button', {
      class: 'hchip-add', text: '+',
      title: 'Put a helper in this chat', 'aria-label': 'Put a helper in this chat',
      onclick: () => { S.dialog = { kind: 'add-helper' }; render(); },
    }) : null);
}

export function renderChat() {
  const p = S.project;

  // A live reply that is a running piece is drawn on its card's line
  // (renderPiece marks it placed); the rest go at the foot of the thread.
  for (const entry of S.live.values()) entry.placed = false;
  const items = p.messages.map(renderMessage);
  for (const [agentId, entry] of S.live) if (!entry.placed) items.push(renderLive(agentId, entry));
  for (const [localId, entry] of S.pending) items.push(renderPending(localId, entry));

  // The picture behind the conversation, when it wears one (dressing.js),
  // tiles behind the thread — on the scroller rather than the messages, so
  // it stays put while they move.
  const wallpaper = worn(S.slug, 'chat');
  const scroller = h('div', {
    class: `scroll${wallpaper ? ' has-chat-image' : ''}`,
    style: wallpaper ? `--chat-image:url(${wallpaper})` : null,
    'data-scroll': 'chat',
    onscroll: (e) => {
      const el = e.currentTarget;
      S.autoscroll = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    },
  }, h('div', { class: 'messages' }, items));

  // ⚠️ The composer follows the chat, not the game — see canTalk().
  const talkable = canTalk();
  const box = composerBox;
  box.placeholder = p.announce
    ? (talkable ? 'Tell the whole studio something…' : 'Only an admin writes here. You can still react.')
    : p.archived
      ? 'This game is finished (archived).'
      : (talkable ? 'Ask for something…' : `Only ${p.name}’s editors can write here.`);
  box.disabled = !talkable;

  // Said only when there is something to say. The standing tip that used to
  // live here was a line of instructions under every message anybody ever
  // typed; what pinning is for is discoverable from the checkbox itself.
  const pinNote = hasTree() && S.pinned.size
    ? `Sending ${S.pinned.size} pinned file${S.pinned.size === 1 ? '' : 's'}.`
    : '';

  // Without an attached helper nothing is eligible to answer, and a message
  // just sits there. Say so before it happens rather than leaving silence to
  // be interpreted.
  const gap = helperGap();

  // The body of the pane is whatever the mode says (spec.md §6). The bar over
  // it and the row of tabs stay whatever is showing; a room's own row, its
  // thread and the composer are the chat mode's, and every other mode — and a
  // game's chat while it is on its cards — takes their whole space.
  const body = inRoom() ? null : S.mode === 'chat' ? renderRooms(p) : renderModeBody();

  // A gallery's pane says so: it wears its colours as a game's does not (gallery.css).
  return h('div', {
    class: `pane chat tab-${modeNow()?.tab ?? 'chat'}${p.kind === 'gallery' ? ' gallery' : ''}`
      + `${S.narrowPane === 'chat' ? ' show' : ''}`,
  },
    gameBar(p),
    renderTabs(p),
    body ? subBar(p) : renderChatTabs(p),
    // The arc, at the top of the builder's room only (arc-card.js).
    body ? null : renderArcCard(p),
    body ?? scroller,
    // Send sits beside the box rather than under it: the strip it used to have
    // to itself was a whole row of studio for one button, and the box is wide
    // enough to give the width up.
    body ? null : h('div', { class: 'composer' },
      gap,
      pinNote ? h('div', { class: 'hint pins', text: pinNote }) : null,
      h('div', { class: 'say' },
        box,
        h('button', { class: 'filled', text: 'Send', disabled: !talkable, onclick: sendComposer }))));
}
