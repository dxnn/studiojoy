// When a helper answers, and what is kept of it: scheduling, the builder's
// sizing and plans, the row, the commit, the charge, and Cancel. What a fire
// is sent is context.js's; the tool loop it runs is loop.js's.
import path from 'node:path';
import { tx } from '../db.js';
import { readFileAt, writeFileAt } from '../files/tree.js';
import { commitPaths } from '../files/git.js';
import { versionNew } from '../files/pending.js';
import { latestShot } from '../shots.js';
import { tokensCharged } from '../llm/deepseek.js';
import {
  hasBudget, consumeBudget, DEFAULT_DAILY_TOKEN_BUDGET,
  studioLimit, userHasBudget, chargeUser,
} from '../budget.js';
import {
  messagePublic, agentAuthorFor, isArchived, hasTree,
} from '../routes/helpers.js';
import { parseMentions, agentEligible } from '../mentions.js';
import { createToolset } from './tools.js';
import { buildContext, freshCopies } from './context.js';
import {
  createLoop, promptFloor, promptText,
  MAX_ASSISTANT_TURNS, MAX_TOOL_CALLS, SMALL_TURNS, SMALL_TOOL_CALLS,
} from './loop.js';
import { joyRefusal } from '../achievements.js';
import {
  pausedPlan, draftPlan, queuedPlan, createPlan, planFor, setPiece, setPlanStatus, settlePieces,
  queuePlan, announcePlan as announcePlanRow,
} from '../plans.js';
import {
  sizingTrigger, parseSizing, pieceTurn, planBody, headline,
  notesForPlanner, begunNote, SIZING_MAX_TOKENS, CONFIRM_TRIGGER, resizeTrigger, specText,
  inOtherScript, SCRIPT_TRIGGER,
} from './sizing.js';

const DEFAULT_COOLDOWN_MS = 5_000;
// Times an agent may pick up where it left off after exhausting its turns,
// counted from the last human message. Without this a stall needs a human to
// type "keep going", which is the whole complaint.
const MAX_CONTINUATIONS = 3;

// The one user turn a small ask's fire adds on top of the sizing exchange in
// the builder's room (spec.md §8): short, since the conversation must end on a
// user turn for the model to answer, and everything it needs is above.
const GO_AHEAD = '[studio] Go ahead.';

const MAX_COMMIT_SUBJECT = 72;

function firstLine(text) {
  const line = String(text ?? '').trim().split('\n')[0] ?? '';
  return line.length > MAX_COMMIT_SUBJECT
    ? `${line.slice(0, MAX_COMMIT_SUBJECT - 1)}…`
    : line;
}

function postSystemMessage(db, broker, { project, chat, agentId, body }) {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO messages (project_id, chat_id, agent_id, kind, body, created_at)
       VALUES (?, ?, ?, 'system', ?, ?)`,
    )
    .run(project.id, chat.id, agentId, body, now);
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
  broker.broadcast('message.new', messagePublic(db, row, project.slug));
}

export function createOrchestrator({
  db,
  broker,
  mutex,
  llm,
  pending = null,
  gamesDir = 'games',
  dailyTokenBudget = DEFAULT_DAILY_TOKEN_BUDGET,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  maxAssistantTurns = MAX_ASSISTANT_TURNS,
  maxToolCalls = MAX_TOOL_CALLS,
  maxContinuations = MAX_CONTINUATIONS,
  smallTurns = SMALL_TURNS,
  smallToolCalls = SMALL_TOOL_CALLS,
}) {
  if (!llm) throw new Error('createOrchestrator requires an llm');
  // The loop's guards, as one value: a room's by default, a small ask's in
  // the builder's room. The preamble names them, so a context is built with
  // the pair its fire will run under.
  const roomLimits = { turns: maxAssistantTurns, tools: maxToolCalls };
  const smallLimits = { turns: smallTurns, tools: smallToolCalls };

  const timers = new Map();
  // Agents mid-fire. A message arriving now sets the dirty bit; the running
  // fire picks it up when it finishes.
  const firing = new Set();
  // chat_agents.id -> the AbortController Cancel presses, for each fire
  // running (spec.md §8). Beside `firing` and cleared with it.
  const stops = new Map();
  // chat_agents.id -> MAX(messages.id) when that agent last fired
  // successfully. Used to reorder context so a message that arrived
  // mid-stream is presented after the reply that never saw it. Lost on
  // restart, which only costs one turn of ordering.
  const lastFired = new Map();
  // chat_agents.id -> continuations spent since the last human message.
  // A fresh human turn is a fresh allowance, so this is cleared there.
  const continued = new Map();
  // chats.id -> the message id the transcript starts after, once it has
  // ever been trimmed (historyTurns). Holding the boundary still between
  // fires is what keeps the transcript prefix cacheable; in memory only,
  // like lastFired.
  const historyFloor = new Map();

  function schedule(projectAgentId, readyAtMs) {
    const now = Date.now();
    if (readyAtMs <= now) {
      fireAgent(projectAgentId).catch((err) => console.error('fireAgent failed', err));
      return;
    }
    if (timers.has(projectAgentId)) return;
    const timer = setTimeout(() => {
      timers.delete(projectAgentId);
      fireAgent(projectAgentId).catch((err) => console.error('fireAgent failed', err));
    }, readyAtMs - now);
    timer.unref?.();
    timers.set(projectAgentId, timer);
  }

  // Only human messages make agents eligible — bot-to-bot dampening. Agents
  // still see each other's replies as context.
  //
  // Only the helpers in *this chat* are woken. A helper in another one is not
  // listening here, and the human-only chat has none by construction: it can
  // hold no chat_agents rows at all (assertBotsAllowed), so this loop is empty
  // there rather than filtered there.
  function onHumanMessage(project, message, chat) {
    if (project.archived) return;
    const chatId = chat?.id ?? message.chat_id;
    if (!chatId) return;
    const mentions = parseMentions(message.body);
    const attached = db
      .prepare(
        `SELECT ca.id, ca.chatty, ca.cooldown_until, a.name
           FROM chat_agents ca
           JOIN agents a ON a.id = ca.agent_id
          WHERE ca.chat_id = ? AND a.deleted = 0`,
      )
      .all(chatId);

    for (const row of attached) {
      if (!agentEligible({ name: row.name, chatty: row.chatty === 1 }, mentions)) continue;
      continued.delete(row.id);
      db.prepare('UPDATE chat_agents SET response_pending = 1 WHERE id = ?').run(row.id);
      if (firing.has(row.id)) continue;
      const readyAt = row.cooldown_until ? new Date(row.cooldown_until).getTime() : 0;
      schedule(row.id, readyAt);
    }
  }

  // One tool loop, for this studio's model and a room's guards (loop.js).
  const runLoop = createLoop(llm, roomLimits);

  // The studio saying something in a fire's chat, beside its helper's name.
  const sayIn = ({ project, chat, agent }, body) => postSystemMessage(db, broker, {
    project, chat, agentId: agent.id, body,
  });
  // What a fire spent: off the studio's day and off whoever asked, and never
  // one without the other.
  const charge = (asker, tokens) => {
    consumeBudget(db, tokens);
    chargeUser(db, asker?.id, tokens);
  };
  // What a fire of the builder's works with: the game's own tree, the picture
  // the preview last took, and the one refusal a write can meet — taking away
  // an achievement that has joy on it (server/achievements.js).
  const toolsFor = ({ dir, row }) => createToolset({
    dir, mutex, slug: row.slug, pending, shot: () => latestShot(db, row.project_id),
    keeps: (rel, before, after) => joyRefusal(db, row.project_id, rel, before, after),
  });

  // What a loop left — prose, files, cost — kept as one message row, one
  // commit and one receipt, with the events that say so. `body` is the row's
  // text when it is not the reply itself: a piece with nothing to say still
  // gets its row. The working rides beside it in its own column, so the body
  // — what the thread shows and a later fire replays — is the reply alone.
  // `subject` heads the commit. Answers the row's id — null when nothing was
  // worth a row — and `nothing` when the loop died with nothing to show,
  // which is the one end that leaves no word behind.
  async function persistReply({
    row, project, chat, agent, dir, asker, context, emit, state, snapshot, toolset, outcome,
    subject, body = outcome.reply, kind = null, planMessageId = null,
  }) {
    charge(asker, outcome.charged);

    const changed = toolset ? toolset.changedPaths() : [];
    if (outcome.streamFailed && !body && changed.length === 0) {
      // Nothing said and nothing written: an error end and no message row,
      // same as before there was anything to salvage.
      emit('agent.stream.end', { error: true });
      state.live = false;
      return { messageId: null, commitSha: null, changed, nothing: true };
    }

    // The reply is written; from here on, anything newer than the snapshot
    // is something this agent has not seen.
    lastFired.set(row.id, snapshot);
    let commitSha = null;
    let commitFailed = false;
    if (changed.length > 0) {
      try {
        commitSha = await mutex.run(row.slug, async () => {
          // Anything a person saved while this fire ran is theirs first.
          if (pending) await pending.settleLocked(row.slug);
          return commitPaths(
            dir, changed, `${row.agent_name}: ${subject}`, agentAuthorFor(agent, row.slug),
          );
        });
      } catch (err) {
        // ⚠️ The files are already on disk; it is only history that failed.
        // Letting this throw carried the whole turn to the outer catch, which
        // wrote no message row at all — so the work was in the tree with
        // nothing naming it and nothing that would ever commit it. Reported
        // and carried on instead: the reply is still worth keeping, and the
        // person is told plainly which half succeeded.
        commitFailed = true;
        console.error(
          `commit for ${row.slug} failed; ${changed.length} file(s) left uncommitted`, err,
        );
      }
    }

    if (!body && changed.length === 0) {
      // Neither prose nor files: nothing worth a message row.
      emit('agent.stream.end');
      state.live = false;
      return { messageId: null, commitSha, changed, nothing: false };
    }

    const now = new Date().toISOString();
    const messageId = tx(db, () => {
      const info = db
        .prepare(
          `INSERT INTO messages
             (project_id, chat_id, agent_id, kind, body, working, created_at, tokens, trimmed,
              plan_message_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        // Null rather than 0 when nothing was trimmed: the column is a
        // report of something having happened, not a running total. Null
        // likewise for a reply said in one breath. A piece's row names its
        // card, which is what the thread shows in its place (spec.md §8).
        .run(
          project.id, chat.id, agent.id, kind, body, outcome.working || null, now,
          outcome.charged, context.trimmed || null, planMessageId,
        );
      const id = Number(info.lastInsertRowid);
      // A write of identical bytes produces no commit, so there is
      // nothing to record and nothing changed to report.
      if (commitSha) {
        for (const [filePath, change] of toolset.changes) {
          db.prepare(
            `INSERT INTO message_writes (message_id, path, action, bytes, commit_sha)
             VALUES (?, ?, ?, ?, ?)`,
          ).run(id, filePath, change.action, change.bytes, commitSha);
        }
      }
      // The receipt. The prompt is a debugging aid, not a record: this
      // fire's takes the place of whichever reply in the project held it.
      db.prepare(
        'UPDATE message_receipts SET prompt = NULL WHERE project_id = ? AND prompt IS NOT NULL',
      ).run(project.id);
      db.prepare(
        `INSERT INTO message_receipts (message_id, project_id, breakdown, prompt)
         VALUES (?, ?, ?, ?)`,
      ).run(id, project.id, JSON.stringify({
        ...context.breakdown,
        loop: {
          turns: outcome.turnsUsed,
          tool_calls: outcome.toolCallCount,
          appended_bytes: outcome.grown,
          sheds: outcome.sheds,
          // Tunables it typed into js/ by hand and was asked to move.
          tunables: outcome.tunables ?? 0,
        },
        requests: outcome.requests,
      }), outcome.sentPrompt);
      return id;
    });

    const stored = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    broker.broadcast('message.new', messagePublic(db, stored, row.slug));
    emit('agent.stream.end', { message_id: messageId });
    state.live = false;
    if (commitSha) {
      broker.broadcast('files.changed', { project_slug: row.slug, paths: changed });
      versionNew(broker, row.slug, commitSha, changed);
    }
    if (commitFailed) {
      // Said in the room rather than only to the log, because the difference
      // matters to the person: the game really did change, and Versions is
      // the part that is missing.
      broker.broadcast('files.changed', { project_slug: row.slug, paths: changed });
      sayIn({ project, chat, agent }, `${row.agent_name}'s changes are saved and the game is running them, `
        + 'but the studio could not add them to Versions. Nothing is lost.');
    }
    return { messageId, commitSha, changed, nothing: false };
  }

  // Cancel pressed (spec.md §8): what persistReply does for a fire that ends,
  // for one that was stopped. What it wrote goes back (toolset.putBack), what
  // it spent is charged, and a studio notice stands where the reply would
  // have — no row of its own and no commit, so it leaves nothing in history.
  const stopped = (fire) => fire.signal?.aborted === true;
  async function cancelFire(fire, { toolset = null, charged = 0, body = null } = {}) {
    const {
      row, project, chat, agent, asker, emit, state,
    } = fire;
    charge(asker, charged);
    const { paths, kept } = toolset ? await toolset.putBack() : { paths: [], kept: [] };
    if (state.live) {
      emit('agent.stream.end');
      state.live = false;
    }
    if (paths.length > 0) broker.broadcast('files.changed', { project_slug: row.slug, paths });
    // A file somebody saved while it worked stays as they saved it, the fire's
    // bytes in it included, so the notice names it rather than claim it went back.
    const others = paths.length > kept.length;
    const names = kept.length === 1 ? kept[0] : `${kept.slice(0, -1).join(', ')} and ${kept.at(-1)}`;
    const stays = kept.length === 0 ? ''
      : ` ${names} ${kept.length === 1 ? 'was' : 'were'} saved while ${row.agent_name} worked, `
        + `so ${kept.length === 1 ? 'it stays' : 'they stay'} as saved.`;
    sayIn(fire, (body ?? (others
      ? `Cancelled — everything${stays ? ' else' : ''} ${row.agent_name} changed is back how it was.`
      : 'Cancelled.')) + stays);
  }

  // Re-arm the agent to pick up where it stopped, if it still may: a fresh
  // fire rebuilds its context from disk, which is what clears the weight.
  // The 'system' row is not decoration: it enters the transcript as a user
  // turn, which is what gives the next fire something to answer — without it
  // the agent's own reply would be newest and the fire would no-op. Answers
  // whether it did; the caller says what happens when it may not.
  function carryOn({ row, project, chat, agent, asker }) {
    const used = continued.get(row.id) ?? 0;
    if (used >= maxContinuations
        || !hasBudget(db, studioLimit(db, dailyTokenBudget))
        || !userHasBudget(db, asker)) return false;
    continued.set(row.id, used + 1);
    sayIn({ project, chat, agent }, `${row.agent_name} is not finished yet — carrying on from where they stopped.`);
    db.prepare('UPDATE chat_agents SET response_pending = 1 WHERE id = ?').run(row.id);
    return true;
  }

  // Out of room and not carrying on: said with the number the fire ran under.
  function stopBanner({ row, project, chat, agent }, hitLimit, limits) {
    const why = {
      context: 'had too much to hold in one reply and stopped',
      tool: `stopped after ${limits.tools} tool calls in one turn`,
      turn: `stopped after ${limits.turns} turns without finishing`,
    }[hitLimit];
    sayIn({ project, chat, agent }, `${row.agent_name} ${why}. Ask them to keep going if you want more.`);
  }

  // The banners: how the reply was produced and how the loop stopped, said
  // in words a person can act on. `onLimit` is what running out of room
  // means here: 'continue' may re-arm the agent, 'stop' never does — a piece's
  // plan carries on by itself — and 'plan' is the builder's small ask, whose
  // caller sizes what is left (spec.md §8).
  function reportOutcome({
    row, project, chat, agent, asker, outcome, changed, onLimit = 'continue', limits = roomLimits,
  }) {
    const {
      cappedThinking, streamFailed, hitLength, reply, lastReasoning, lastOut,
      pendingCut, hitLimit,
    } = outcome;
    const banner = (body) => sayIn({ project, chat, agent }, body);

    // Said on its own rather than as another branch of the chain below:
    // this is about how the reply was produced, not about how the loop
    // stopped, and it reads correctly next to whichever of those follows.
    if (cappedThinking) {
      banner(`${row.agent_name} was thinking for a very long time, so the studio asked them to stop planning and start working. Ask for one piece at a time if you want them to think it through properly.`);
    }

    // Explain a missing file rather than leaving it looking like a backend
    // fault (spec.md §8). Only the final turn's cut matters: an earlier one
    // the model was told about and rewrote is not a missing file.
    if (streamFailed) {
      // First, not another else-if: the limit banners describe how the loop
      // chose to stop, and this loop did not choose. No continuation either
      // — a dead upstream retried automatically could loop on the failure.
      banner(`${row.agent_name} was cut off mid-reply; everything it said and saved up to then is kept.`);
    } else if (hitLength && !reply && changed.length === 0
        && lastReasoning > 0 && lastReasoning >= lastOut * 0.9) {
      // It never got past thinking. Nothing was cut in half, because
      // nothing was started: the trace filled the whole output allowance.
      // Naming that is the difference between "the studio is broken" and
      // "ask for less at once", and the second one is both true and
      // something a person can act on.
      banner(`${row.agent_name} spent the whole reply thinking and never got as far as writing anything. Ask for one piece at a time — one screen, one rule, one file.`);
    } else if (pendingCut || (hitLength && changed.length === 0)) {
      banner(`${row.agent_name} ran out of output budget mid-reply; a file may be missing or incomplete.`);
    } else if (hitLimit !== null && onLimit === 'plan') {
      // A small ask that used up a small budget was not small. What it did
      // is kept and committed; the caller hands what is left to the sizing.
      banner(`${row.agent_name} got this far, and it turned out bigger than one go. Working out what is left…`);
    } else if (hitLimit === 'tool') {
      banner(`${row.agent_name} stopped after ${limits.tools} tool calls in one turn.`);
    } else if (hitLimit === 'turn' || hitLimit === 'context') {
      // Out of room mid-build: out of turns, or the loop grew past what one
      // request may carry. Rather than making a human type "keep going",
      // re-arm the agent and let it pick up where it stopped.
      if (!(onLimit === 'continue' && carryOn({ row, project, chat, agent, asker }))) {
        stopBanner({ row, project, chat, agent }, hitLimit, limits);
      }
    } else if (!reply && changed.length === 0) {
      // Ended cleanly and produced nothing at all: no prose, no files, no
      // limit reached. The end event has already taken the live entry away,
      // so without this the row just vanishes and the person is left
      // wondering whether they were heard.
      banner(`${row.agent_name} finished without saying anything. Ask again if you were expecting a reply.`);
    }
  }

  // The words of the last thing a person said, whatever else rode with it: a
  // picture makes `content` an array of parts (§14), and only the text of it
  // is any use to a judge that is only reading the wording.
  function lastAsk(messages) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.role !== 'user') continue;
      const text = Array.isArray(m.content)
        ? m.content.filter((p) => p?.type === 'text').map((p) => p.text).join('\n')
        : String(m.content ?? '');
      if (text.trim()) return text.trim();
    }
    return '';
  }

  // The fire a chat project's helper gets: one loop, one reply, no tools —
  // there is no tree, and the helper is whatever its description says, at the
  // thinking level it was given. The thinking judge that used to go ahead of
  // this fire (§14, "the tiny judge") went with the open room it was for: a
  // game's rooms are all the builder's since 2026-09-15, and the cliff it
  // guarded against is thinking against tools.
  async function openFire(fire) {
    const { agent, context, emit } = fire;
    const outcome = await runLoop({
      agent, system: context.system, messages: context.messages, toolset: null,
      thinking: agent.thinking, emit, signal: fire.signal,
    });
    if (outcome.cancelled) {
      await cancelFire(fire, { charged: outcome.charged });
      return;
    }
    const kept = await persistReply({
      ...fire, toolset: null, outcome, subject: firstLine(outcome.reply) || 'update files',
    });
    if (kept.nothing) return;
    reportOutcome({ ...fire, outcome, changed: kept.changed });
  }

  // The sizing call (spec.md §8, §14; agents/sizing.js): one whole answer,
  // thinking off, no tools, the fire's own system prompt — small, or big with
  // the pieces. Fails open to small — today's fire, the cap behind it — on an
  // answer that will not parse or an upstream that will not answer. Charged to
  // the asker like the fire it goes ahead of.
  async function sizeRequest(fire, {
    paused = null, notes = null, begun = null, trigger = null,
  } = {}) {
    const { agent, context, asker, emit } = fire;
    // One whole answer streams nothing, so the line under the name says what
    // is happening itself (spec.md §9): not a tool, but the one word for it.
    emit('agent.tool', { tool: 'size', path: null });
    let messages = context.messages.map((m) => ({ ...m }));
    // Build it adds its own turn: the newest message is the card, the
    // builder's own, and the trigger goes on as a user turn after it.
    if (messages[messages.length - 1]?.role !== 'user') messages.push({ role: 'user', content: '' });
    const last = messages[messages.length - 1];
    // Notes ahead of the trigger, never after: a long attachment behind the
    // ask swamps it (§14). `begun` is what a small ask did before it ran out
    // of room, handed on the same way. The trigger itself is short on
    // purpose — the rules are in the preamble — because ⚠️ a last user
    // message over ~160 tokens costs the fire after it ~6,000 tokens of
    // prefix (§14); a note here still does, once.
    const noted = notes ? notesForPlanner(notes) : null;
    last.content = [
      last.content,
      noted,
      begun ? begunNote(begun) : null,
      trigger ?? sizingTrigger({ paused, begun: begun !== null }),
    ].filter(Boolean).join('\n\n');
    fire.exchange = null;
    try {
      // Cancelled mid-sizing, this falls open like any failure; every caller
      // asks `stopped` before acting on the answer.
      const opts = {
        system: context.system, thinking: 'none', maxTokens: SIZING_MAX_TOKENS, responseFormat: 'json_object',
        signal: fire.signal,
      };
      let answer = await llm.complete({ ...opts, messages });
      let charged = tokensCharged(answer.usage);
      let sized = parseSizing(answer.text);
      // ⚠️ A plan in a script the person did not write in is asked for once
      // more, on the same transcript with the first answer left in it — the
      // prefix is cached, so it costs the answer and little else. The rules
      // cannot fix it (§14). Once: a second slip is shown, not looped on, and
      // a re-ask that will not parse leaves the first answer standing.
      if (inOtherScript(sized, lastAsk(context.messages))) {
        const asked = [
          ...messages,
          { role: 'assistant', content: answer.text },
          { role: 'user', content: SCRIPT_TRIGGER },
        ];
        const again = await llm.complete({ ...opts, messages: asked }).catch(() => null);
        if (again) charged += tokensCharged(again.usage);
        const resized = again ? parseSizing(again.text) : null;
        if (resized) { messages = asked; answer = again; sized = resized; }
      }
      charge(asker, charged);
      // Kept for the fire that follows: it extends this exchange (below). The
      // notes are a trace, so the receipt masks them like a handed one.
      fire.exchange = {
        messages, answer: answer.text || '{"size":"small"}', masked: noted ? [noted] : [],
      };
      return sized ?? { size: 'small', resume: true };
    } catch (err) {
      if (stopped(fire)) {
        const floor = promptFloor(promptText(context.system, messages));
        charge(asker, floor);
      } else console.error('sizing failed', err);
      return { size: 'small', resume: true };
    }
  }

  // The fire's transcript in this room: the sizing's own messages, its answer
  // as the assistant turn, and one more user turn on top. Measured (§14): the
  // fire then reuses everything to the end of the system prompt, where a fire
  // that drops the trigger from the last message diverges at the tail of it
  // and reuses half. No exchange — the sizing failed — and the turn goes on
  // as a user message of its own.
  const extended = (fire, turn) => (fire.exchange
    ? [
      ...fire.exchange.messages,
      { role: 'assistant', content: fire.exchange.answer },
      { role: 'user', content: turn },
    ]
    : [...fire.context.messages, { role: 'user', content: turn }]);

  // The receipt's transcript half, recounted over what the fire really sent:
  // the exchange and the turn on top are not in the history's count.
  const receiptContext = (context, messages) => ({
    ...context,
    breakdown: {
      ...context.breakdown,
      transcript: {
        ...context.breakdown.transcript,
        messages: messages.length,
        bytes: messages.reduce((n, m) => n + Buffer.byteLength(m.content ?? '', 'utf8'), 0),
      },
    },
  });

  // The card moving along (plans.js): the checklist to every tab and the
  // card's own body rewritten from the same shape.
  const announcePlan = (fire, plan) => announcePlanRow(db, broker, fire.row.slug, plan);

  function pausePlan(fire, plan, body) {
    announcePlan(fire, setPlanStatus(db, plan.message_id, 'paused'));
    sayIn(fire, body);
  }

  function dropPlan(fire, plan, body = null) {
    announcePlan(fire, setPlanStatus(db, plan.message_id, 'dropped'));
    if (body) sayIn(fire, body);
  }

  // The builder's room (spec.md §8; ideas/planner.md): size first, then a
  // small fire for a small ask or one fire per piece for a big one. A plan
  // an earlier message paused is the sizing's to carry on, set aside or
  // replace. On a small ask the cap, on a first turn, hands its trace to the
  // sizing call rather than to a retry — a request that thought that long
  // wanted splitting — and only if that still says small does the retry run,
  // with the trace in hand. A small ask runs under the small budget, and one
  // that uses it up was not small: what it did is kept, and what is left
  // goes back to the sizing as a plan (planRest) rather than carrying on.
  async function builderFire(fire) {
    const { row, chat, agent, dir, asker, context, emit } = fire;
    // Build it was pressed: the plan is the whole of this fire.
    const queued = queuedPlan(db, chat.id);
    if (queued) {
      await runQueued(fire, queued);
      return;
    }
    const paused = pausedPlan(db, chat.id);
    const draft = draftPlan(db, chat.id);
    const request = db
      .prepare(
        `SELECT body FROM messages
          WHERE chat_id = ? AND user_id IS NOT NULL ORDER BY id DESC LIMIT 1`,
      )
      .get(chat.id)?.body ?? '';

    // A new plan takes the place of one paused and of one still waiting to
    // be built; a reply leaves both where they are.
    const replacePlans = () => {
      if (paused) dropPlan(fire, paused);
      if (draft) dropPlan(fire, draft);
    };
    let sized = await sizeRequest(fire, { paused });
    if (stopped(fire)) {
      await cancelFire(fire);
      return;
    }
    if (sized.size === 'pieces') {
      replacePlans();
      await runPlan(fire, { request, ...sized });
      return;
    }

    const toolset = toolsFor({ dir, row });
    let messages = extended(fire, GO_AHEAD);
    let outcome = await runLoop({
      agent, system: context.system, messages, toolset, masked: fire.exchange?.masked,
      thinking: agent.thinking, emit, capMode: 'return', limits: smallLimits, signal: fire.signal,
    });
    if (outcome.capped !== null) {
      const abandoned = outcome.charged;
      sized = await sizeRequest(fire, { paused, notes: outcome.capped });
      if (stopped(fire)) {
        await cancelFire(fire, { toolset, charged: abandoned });
        return;
      }
      if (sized.size === 'pieces') {
        charge(asker, abandoned);
        replacePlans();
        await runPlan(fire, { request, ...sized });
        return;
      }
      messages = extended(fire, GO_AHEAD);
      outcome = await runLoop({
        agent, system: context.system, messages, toolset, masked: fire.exchange?.masked,
        thinking: agent.thinking, emit, handoff: outcome.capped, limits: smallLimits, signal: fire.signal,
      });
      outcome.charged += abandoned;
    }
    if (outcome.cancelled) {
      await cancelFire(fire, { toolset, charged: outcome.charged });
      return;
    }
    const kept = await persistReply({
      ...fire, context: receiptContext(context, messages), toolset, outcome,
      subject: firstLine(outcome.reply) || 'update files',
    });
    if (kept.nothing) return;
    reportOutcome({
      ...fire, outcome, changed: kept.changed, onLimit: 'plan', limits: smallLimits,
    });
    if (outcome.hitLimit !== null) {
      await planRest(fire, { paused, request, changed: kept.changed, outcome });
      return;
    }

    if (!paused) return;
    if (sized.resume) await runPieces(fire, planFor(db, paused.message_id));
    else dropPlan(fire, paused, `${row.agent_name} set the plan aside.`);
  }

  // What is left of a small ask that outran its budget: sized again with what
  // was done as notes — the files it changed and what it said — and run as a
  // plan. The sizing's system prompt is the fire's, with the files as they
  // were before it wrote: that is the cache prefix, and the note names what
  // changed, so the planner is told rather than shown. Small again, or no
  // answer, and the builder carries on the way any room does, one more go at
  // a time and bounded by the same count; each go is sized again first, so
  // the next overrun gets another chance at a plan. A paused plan stays
  // paused through all of it; the next message decides its fate.
  async function planRest(fire, { paused, request, changed, outcome }) {
    const { emit, state } = fire;
    emit('agent.stream.start');
    state.live = true;
    const said = [outcome.working, outcome.reply].filter(Boolean).join('\n\n');
    const sized = await sizeRequest(fire, { paused, begun: { changed, said } });
    // What the small ask did is its own version already; this only stops.
    if (stopped(fire)) {
      await cancelFire(fire);
      return;
    }
    if (sized.size === 'pieces') {
      if (paused) dropPlan(fire, paused);
      await runPlan(fire, { request, ...sized, begun: true });
      return;
    }
    emit('agent.stream.end');
    state.live = false;
    if (!carryOn(fire)) stopBanner(fire, outcome.hitLimit, smallLimits);
  }

  // A plan: the card — a message of kind 'plan', the builder's own words in
  // the transcript and a checklist on screen — then the pieces. `begun` is a
  // plan for the rest of something a small fire started on.
  async function runPlan(fire, {
    request, pieces, summary = '', assumptions = [], begun = false, clear = null,
  }) {
    const { row, project, chat, agent, emit, state, snapshot } = fire;
    const now = new Date().toISOString();
    // A plan of two or more waits as a draft for Build it — nothing runs and
    // nothing is charged until the press; a plan of one runs at once.
    const status = pieces.length > 1 ? 'draft' : 'running';
    const messageId = tx(db, () => {
      const info = db
        .prepare(
          `INSERT INTO messages (project_id, chat_id, agent_id, kind, body, created_at)
           VALUES (?, ?, ?, 'plan', ?, ?)`,
        )
        .run(project.id, chat.id, agent.id, planBody(pieces, {
          begun, status, summary, assumptions,
        }), now);
      const id = Number(info.lastInsertRowid);
      createPlan(db, {
        messageId: id, projectId: project.id, chatId: chat.id, request, pieces, now,
        summary, assumptions, begun, status,
      });
      return id;
    });
    lastFired.set(row.id, snapshot);
    const stored = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    broker.broadcast('message.new', messagePublic(db, stored, row.slug));
    emit('agent.stream.end', { message_id: messageId });
    state.live = false;
    if (status === 'draft') return;
    // `clear` rides the call rather than the plan row: only a plan of one
    // runs straight away, and a draft's pieces are at `none` whatever the
    // sizing said. A resumed plan has no sizing of its own to carry, and
    // falls back to the level.
    await runPieces(fire, planFor(db, messageId), clear);
  }

  // Build it, pressed (spec.md §8): the plan is this fire, charged to whoever
  // pressed. A game with no SPEC.md gets one from the plan's words first — a
  // game's first Build is its spec moment — and the context is read again so
  // the block the pieces run on carries it. Then one request the pieces
  // extend (§14): a short confirmation for a plan built as written, the plan
  // being the card above in the transcript already; or, for a plan the person
  // changed, a sizing over their words, which may split a piece but is told
  // to keep the words, and whose answer becomes the pieces still to do.
  async function runQueued(fire, queued) {
    // Billed to whoever pressed: the fire's asker is already them (fireAgent).
    const { row, project, chat, agent, dir } = fire;
    if (await writeSpecIfAbsent(fire, queued)) {
      fire.context = await buildContext({
        db, project, chat, dir, agent, lastFiredMaxId: lastFired.get(row.id) ?? 0,
        maxAssistantTurns: smallLimits.turns, maxToolCalls: smallLimits.tools, historyFloor,
        sizing: true, lastMayBeOwn: true,
      });
    }
    let plan = queued;
    if (queued.edited === 1) {
      const left = queued.pieces.filter((p) => p.status !== 'done');
      const sized = await sizeRequest(fire, {
        trigger: resizeTrigger({ summary: queued.summary, assumptions: queued.assumptions, pieces: left }),
      });
      plan = settlePieces(db, queued.message_id, sized.size === 'pieces' ? sized.pieces : left);
    } else {
      await sizeRequest(fire, { trigger: CONFIRM_TRIGGER });
    }
    // Before any piece ran: the plan waits as a paused one, Carry on and all.
    if (stopped(fire)) {
      announcePlan(fire, setPlanStatus(db, plan.message_id, 'paused'));
      await cancelFire(fire);
      return;
    }
    await runPieces(fire, plan);
  }

  // SPEC.md from the plan's words, once, when the game has none (spec.md §8).
  // A template's spec stands; a later plan never touches it. Committed as
  // the builder's, under the mutex like any write of its own.
  async function writeSpecIfAbsent({ row, project, agent, dir }, plan) {
    const file = path.join(dir, 'SPEC.md');
    if (await readFileAt(file) !== null) return false;
    const text = specText({
      name: project.name, request: plan.request, summary: plan.summary,
      assumptions: plan.assumptions, pieces: plan.pieces,
    });
    const sha = await mutex.run(row.slug, async () => {
      if (pending) await pending.settleLocked(row.slug);
      await writeFileAt(file, Buffer.from(text, 'utf8'));
      return commitPaths(dir, ['SPEC.md'], `${row.agent_name}: SPEC.md from the plan`, agentAuthorFor(agent, row.slug));
    });
    broker.broadcast('files.changed', { project_slug: row.slug, paths: ['SPEC.md'] });
    if (sha) versionNew(broker, row.slug, sha, ['SPEC.md']);
    return true;
  }

  // Build it (routes/plans.js): the plan becomes the builder's next fire in
  // its room. Refused while the builder is mid-fire there, since the press
  // would otherwise land on a fire already running.
  function buildPlan(plan, user) {
    const row = db
      .prepare(
        `SELECT ca.id, ca.cooldown_until, p.slug
           FROM chat_agents ca
           JOIN agents a ON a.id = ca.agent_id
           JOIN chats c ON c.id = ca.chat_id
           JOIN projects p ON p.id = c.project_id
          WHERE ca.chat_id = ? AND a.builtin = 1`,
      )
      .get(plan.chat_id);
    if (!row) return { ok: false, reason: 'the builder is not in that room' };
    if (firing.has(row.id)) return { ok: false, reason: 'the builder is busy in that room — wait for it to finish' };
    // Said at the press, to whoever pressed, with the plan still waiting —
    // rather than as a note in the room after the plan had been taken.
    if (!hasBudget(db, studioLimit(db, dailyTokenBudget))) {
      return { ok: false, reason: 'the studio is out of tokens for today' };
    }
    if (!userHasBudget(db, user)) {
      return { ok: false, reason: "you have used up today's tokens — it starts again tomorrow" };
    }
    announcePlanRow(db, broker, row.slug, queuePlan(db, plan.message_id, user.id));
    db.prepare('UPDATE chat_agents SET response_pending = 1 WHERE id = ?').run(row.id);
    schedule(row.id, row.cooldown_until ? new Date(row.cooldown_until).getTime() : 0);
    return { ok: true };
  }

  // The pieces of a plan, one fire each, in order, thinking off (§14), each on
  // the sizing's own system prompt and exchange — the files as they were when
  // the turn began — with its turn and what changed since on top, so every
  // piece after the first reuses the whole prefix (§8, §14). Stops — paused,
  // the plan kept — when a message arrives (the dirty bit; the finally
  // re-fires, and that message's sizing picks the rest up), when a day's
  // tokens run out, or when a piece's stream dies with nothing to show. A
  // piece that hit a limit still counts as done: what it wrote is on disk and
  // the next piece builds on it. The preamble names the small budget; a piece
  // runs under the room's, and stopping early on the smaller number is fine.
  async function runPieces(fire, plan, clear = null) {
    const {
      row, project, chat, agent, dir, asker, emit, state, context,
    } = fire;
    const n = plan.pieces.length;
    // A plan of one is the common case, and no plan thought for it: it runs
    // at the builder's own level. The pieces of a bigger plan run at `none`,
    // where the plan already did the thinking (§14).
    //
    // Unless the sizing called the request **clear** — it named a value, a
    // thing, a name or a symptom — in which case there is nothing to work out
    // and the thinking is measurably worth nothing: `none` and `low` changed
    // the same one file by the same amount, `low` spending 106 tokens to get
    // there (§14). `clear: false`, or a sizing that left the key off, keeps
    // the level, so this only ever turns thinking *down* and never up.
    const thinking = n === 1 && clear !== true ? agent.thinking : 'none';
    let current = setPlanStatus(db, plan.message_id, 'running');
    announcePlan(fire, current);
    for (let i = 0; i < n; i += 1) {
      if (current.pieces[i].status === 'done') continue;
      const interrupted = db
        .prepare('SELECT response_pending FROM chat_agents WHERE id = ?')
        .get(row.id)?.response_pending === 1;
      if (interrupted) {
        pausePlan(fire, current, `${row.agent_name} paused after piece ${i} of ${n} to read your message.`);
        return;
      }
      if (!hasBudget(db, studioLimit(db, dailyTokenBudget)) || !userHasBudget(db, asker)) {
        pausePlan(fire, current, `${row.agent_name} paused the plan: out of tokens for today. Ask them to carry on tomorrow.`);
        return;
      }
      const piece = current.pieces[i];
      // Marked running before the start event, so the card is showing this
      // line as the live reply's place by the time there is one: the other
      // way round it was born at the foot of the thread and jumped up.
      current = setPiece(db, plan.message_id, i, { status: 'running' });
      announcePlan(fire, current);
      emit('agent.stream.start');
      state.live = true;
      const toolset = toolsFor({ dir, row });
      const turn = pieceTurn({
        request: current.request, pieces: current.pieces, index: i,
        summary: current.summary, assumptions: current.assumptions,
      });
      const fresh = await freshCopies(dir, context, piece.files);
      const messages = extended(fire, fresh ? `${turn}\n\n${fresh}` : turn);
      const outcome = await runLoop({
        agent, system: context.system, messages, toolset, thinking, emit,
        masked: fire.exchange?.masked, signal: fire.signal,
      });
      // Cancelled: this piece goes back and waits to be done again, the plan
      // paused — the pieces before it keep their versions (spec.md §8).
      if (outcome.cancelled) {
        setPiece(db, plan.message_id, i, { status: 'todo' });
        announcePlan(fire, setPlanStatus(db, plan.message_id, 'paused'));
        await cancelFire(fire, {
          toolset,
          charged: outcome.charged,
          body: `Cancelled — piece ${i + 1} of ${n} is back how it was, and the plan is paused.`,
        });
        return;
      }
      // The headline: the closing paragraph the piece was asked for, or the
      // piece's name when it said nothing. Its row goes behind the card.
      const note = headline(outcome.reply) || `Piece ${i + 1} of ${n}: ${piece.title}`;
      const kept = await persistReply({
        ...fire, context: receiptContext(context, messages), toolset, outcome,
        subject: `piece ${i + 1} of ${n} — ${piece.title}`,
        body: outcome.reply || note,
        planMessageId: plan.message_id,
      });
      if (kept.nothing) {
        pausePlan(fire, current, `${row.agent_name} was cut off during piece ${i + 1} of ${n}, so the plan is paused. Ask them to carry on.`);
        return;
      }
      reportOutcome({ ...fire, outcome, changed: kept.changed, onLimit: 'stop' });
      current = setPiece(db, plan.message_id, i, {
        status: 'done', message_id: kept.messageId, note,
      });
      announcePlan(fire, current);
    }
    announcePlan(fire, setPlanStatus(db, plan.message_id, 'done'));
  }

  async function fireAgent(chatAgentId) {
    const row = db
      .prepare(
        `SELECT ca.id, ca.chat_id, ca.agent_id, ca.response_pending,
                c.project_id, c.name AS chat_name,
                a.name AS agent_name, a.description, a.thinking,
                a.deleted, a.builtin,
                c.builder,
                p.slug, p.name AS project_name, p.kind, p.type, p.archived, p.scores_on, p.stage
           FROM chat_agents ca
           JOIN chats c ON c.id = ca.chat_id
           JOIN agents a ON a.id = ca.agent_id
           JOIN projects p ON p.id = c.project_id
          WHERE ca.id = ?`,
      )
      .get(chatAgentId);
    if (!row || row.response_pending !== 1 || row.deleted) return;

    const project = {
      id: row.project_id, slug: row.slug, name: row.project_name, kind: row.kind,
      type: row.type, scores_on: row.scores_on, stage: row.stage,
    };
    const chat = { id: row.chat_id, name: row.chat_name };
    // Said before there is a fire to say it in, and after one has failed.
    const tell = (body) => sayIn({ project, chat, agent: { id: row.agent_id } }, body);
    const clearPending = () => db
      .prepare('UPDATE chat_agents SET response_pending = 0 WHERE id = ?')
      .run(row.id);

    // A chat is never archived, whatever its row says (routes/helpers.js).
    if (isArchived(row)) {
      clearPending();
      return;
    }
    // ⚠️ A builder room's one seat is the builder's, and so is every fire in
    // one — sizing, pieces, file tools. Anybody else found sitting there
    // (intoBuilderRooms detaches them on every open) never answers, whatever
    // woke them.
    if (row.builder === 1 && row.builtin !== 1) {
      clearPending();
      return;
    }

    // Claim the flag before any await, so a message arriving mid-fire sets it
    // again rather than being swallowed.
    clearPending();
    firing.add(row.id);
    const stop = new AbortController();
    stops.set(row.id, stop);

    // Every event says which conversation it is about: a reply streaming into
    // a chat nobody is looking at must not paint itself into the open one.
    const emit = (event, data = {}) => broker.broadcast(event, {
      project_slug: row.slug, chat_id: chat.id, agent_id: row.agent_id, ...data,
    });
    // Whether a browser is holding a live entry for this fire: set by the
    // start event, cleared by whichever end event answers it. ⚠️ The catch
    // below reads it, and an error end sent when nothing is live *creates* a
    // live entry the client will never clear (spec.md §9). An object, because
    // the loop and the persisting are functions of their own now and both
    // move it.
    const state = { live: false };

    try {
      // A builder room sizes first (spec.md §8); a chat project's room is the
      // one fire it always was.
      const builderRoom = row.builder === 1 && hasTree(row);
      // Build it pressed: the newest turn is the builder's own card, and the
      // fire adds the turn there is to answer (runQueued).
      const queued = builderRoom ? queuedPlan(db, chat.id) : null;
      // Billed to whoever asked: the newest human message in this chat is
      // whose turn this reply answers. A continuation has no new human turn,
      // so it goes on the same person's day — it is the rest of their answer.
      // ⚠️ A plan somebody pressed Build it on is theirs, whoever spoke last:
      // asking the last speaker's day about it stopped Sam's build because
      // Robin was out of tokens, and ran it on Sam's empty day when Sam was.
      const asker = (queued?.built_by
        ? db.prepare('SELECT id, display_name, daily_tokens FROM users WHERE id = ?').get(queued.built_by)
        : null)
        ?? db
          .prepare(
            `SELECT u.id, u.display_name, u.daily_tokens
               FROM messages m JOIN users u ON u.id = m.user_id
              WHERE m.chat_id = ? AND m.user_id IS NOT NULL
              ORDER BY m.id DESC LIMIT 1`,
          )
          .get(chat.id) ?? null;
      // A pressed plan that cannot start goes back to waiting for the press,
      // as it does over a restart: left queued, the next thing anybody said
      // here would build it instead of being answered.
      const unpress = () => {
        if (queued) announcePlanRow(db, broker, row.slug, setPlanStatus(db, queued.message_id, 'draft'));
      };

      if (!hasBudget(db, studioLimit(db, dailyTokenBudget))) {
        unpress();
        tell(`${row.agent_name} could not reply: the studio is out of tokens for today.`);
        return;
      }
      // One person's day running out stops their helpers and nobody else's.
      if (!userHasBudget(db, asker)) {
        unpress();
        tell(`${row.agent_name} could not reply: ${asker.display_name} has used up today's tokens. It starts again tomorrow.`);
        return;
      }

      // null for a chat: there is no such directory, and nothing may go
      // looking for one.
      const dir = hasTree(row) ? path.join(path.resolve(gamesDir), row.slug) : null;
      const agent = {
        id: row.agent_id,
        name: row.agent_name,
        description: row.description,
        thinking: row.thinking,
      };
      // Snapshot before streaming: anything with a higher id arrived while
      // this reply was being written and was therefore unseen by it.
      const snapshot = db
        .prepare('SELECT COALESCE(MAX(id), 0) AS n FROM messages WHERE chat_id = ?')
        .get(chat.id).n;
      // A person's saves still waiting for their commit land now, as theirs:
      // the helper reads a tree that is history, its own commit cannot
      // swallow them, and the problems the preview filed against those saves
      // are HEAD's by the time the context reads them (files/pending.js).
      if (dir !== null && pending) await pending.settle(row.slug);
      // A builder room's context names the small budget, since that is what
      // a small ask there runs under and the sizing shares the prefix; a
      // piece builds its own.
      const limits = builderRoom ? smallLimits : roomLimits;
      const context = await buildContext({
        db, project, chat, dir, agent, lastFiredMaxId: lastFired.get(row.id) ?? 0,
        maxAssistantTurns: limits.turns, maxToolCalls: limits.tools, historyFloor,
        sizing: builderRoom, lastMayBeOwn: queued !== null,
      });
      if (!context) return;

      emit('agent.stream.start');
      state.live = true;

      const fire = {
        row, project, chat, agent, dir, asker, context, emit, state, snapshot, signal: stop.signal,
      };
      if (builderRoom) await builderFire(fire);
      else await openFire(fire);
    } catch (err) {
      // ⚠️ Nothing above this catches. fireAgent is called from a timer, and
      // its caller can only print, so every unexpected fault used to end as a
      // console line and a browser left saying "Thinking…" for ever: the start
      // event had gone out and nothing was ever going to answer it. A git
      // commit that cannot take the lock, a database that will not write, a
      // full disk — none of them are the stream failing, so none of them
      // reached the salvage path.
      //
      // The end event goes first because it is the part that cannot fail:
      // broadcast swallows a dead socket, while the database is one of the
      // things that plausibly just broke.
      console.error('agent fire failed', err);
      if (state.live) {
        emit('agent.stream.end', { error: true });
        state.live = false;
      }
      try {
        tell(`${row.agent_name} stopped: the studio ran into a problem. Anything already saved is kept.`);
      } catch (second) {
        // Said as plainly as it can be: the database is a candidate for what
        // failed in the first place, and a throw here would be the fault
        // taking the report with it.
        console.error('could not report the failure', second);
      }
    } finally {
      firing.delete(row.id);
      stops.delete(row.id);
      try {
        // Cooldown runs from the end of the response, not its start.
        const readyAt = Date.now() + cooldownMs;
        db.prepare('UPDATE chat_agents SET cooldown_until = ? WHERE id = ?')
          .run(new Date(readyAt).toISOString(), row.id);
        const fresh = db
          .prepare('SELECT response_pending FROM chat_agents WHERE id = ?')
          .get(row.id);
        if (fresh?.response_pending === 1) schedule(row.id, readyAt);
      } catch (err) {
        // A fire can outlive the process it belongs to — a test closing its
        // fixture, or a shutdown mid-reply. There is nothing to record
        // against a closed database, and anything else here is worth seeing.
        if (err.code !== 'ERR_INVALID_STATE') throw err;
      }
    }
  }

  // Cancel, pressed on a live reply (spec.md §8, routes/agents.js): stops that
  // helper's fire in that chat, which winds itself down from wherever it is.
  // Answers whether there was one to stop. The pending flag goes too —
  // cancelling is stopping, not asking again — and a message sent after the
  // press sets it afresh, so that one is still answered.
  function cancel(chatId, agentId) {
    const seat = db
      .prepare('SELECT id FROM chat_agents WHERE chat_id = ? AND agent_id = ?')
      .get(chatId, agentId);
    const stop = seat ? stops.get(seat.id) : null;
    if (!stop || stop.signal.aborted) return false;
    db.prepare('UPDATE chat_agents SET response_pending = 0 WHERE id = ?').run(seat.id);
    stop.abort();
    return true;
  }

  return {
    onHumanMessage,
    buildPlan,
    cancel,
    // Test seams.
    _fireAgent: fireAgent,
    _buildContext: buildContext,
    _isFiring: (id) => firing.has(id),
    _pendingTimers: () => timers.size,
  };
}
