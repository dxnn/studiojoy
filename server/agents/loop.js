// One tool loop (spec.md §8): the requests, the streaming, the tools, the
// thinking cap and the shed, and the guards a loop runs under. It knows the
// model and nothing of the studio: what a context holds is context.js's, and
// what is kept of a loop's outcome — the row, the commit, the charge — is the
// orchestrator's.
import {
  tokensCharged, tokensForChars, DEFAULT_MAX_TOKENS, HIT_DIVISOR, OUTPUT_WEIGHT,
} from '../llm/deepseek.js';
import { tunableNote } from './tunables.js';
import { handoffNote } from './sizing.js';

// Bytes the tool loop may add to a request before the fire has to stop.
// Everything in a context (context.js) is capped once per fire; the loop is
// the part that grows as it runs — 40 reads at 128 KB each, plus every file
// it writes echoed back in the assistant turn that wrote it.
const LOOP_GROWTH_BYTES = 512 * 1024;

// A whole small game is index.html, a stylesheet and four or five scripts,
// and the model reads a file or two before it patches. At 8 turns it ran out
// mid-build routinely, because DeepSeek usually emits one or two calls per
// turn — so turns bound first and 12 tool calls were never reached. These are
// runaway guards, not a work allowance; the daily token budget is what caps
// cost.
export const MAX_ASSISTANT_TURNS = 24;
export const MAX_TOOL_CALLS = 40;
// The budget of a *small* ask in the builder's room (spec.md §8): sized as
// one job, so it gets the room for one. The whole tree is already in its
// prompt, so a change is a patch, a read-back and a note — three turns — and
// six is twice that path. Past it the fire stops, what it did is kept, and
// what is left goes back to the sizing as a plan. The 24 above is for a room
// with no sizing in front of it; a real receipt showed a "small" ask running
// to 24 turns and carrying on, which is what the plan was for.
export const SMALL_TURNS = 6;
export const SMALL_TOOL_CALLS = 12;

// A tool call cut off mid-arguments wrote nothing at all — the JSON never
// parsed, so there was no path and no content. The model does not know that
// and its reply says the file was written, so it has to be told, or a game
// gets committed with a hole in it.
const CUT_NOTICE = '[studio] Your last reply was cut off before a tool call'
  + ' finished, so that file was NOT written and nothing was saved for it.'
  + ' Write it again, smaller: one file per call, and split a long file into'
  + ' several shorter ones.';

// DeepSeek re-attaches everything it has said in the current tool-call chain
// — reasoning included — to every continuation, and bills it as cached input,
// accumulating until a user-role message closes the chain (spec.md §14).
// This note is that message: pure housekeeping, appended mid-loop when
// carrying the pile costs more than shedding it. Loop messages are never
// persisted, so it exists only inside the fire that wrote it.
const SHED_NOTICE = '[studio] Housekeeping note; nothing is needed from you'
  + ' here — carry on with the task above.';
// Shed when carrying the pile for a conservative few more rounds costs more
// than the shed does: a shed re-pays the visible loop content since the last
// one at full price (the branch point moves), while carrying charges the hit
// price on the pile every request. The floor keeps short fires from shedding.
const SHED_HORIZON_ROUNDS = 4;
const SHED_FLOOR_TOKENS = 8000;

// ⚠️ A picture weighs what it costs, not what it measures. `look_at` hands
// back a data URI that is hundreds of kilobytes of base64 and at most 1,024
// prompt tokens (§14), so counting its bytes against LOOP_GROWTH_BYTES would
// stop a fire on its second look. The growth limit stands for context, and
// this is what the picture takes of it.
const PICTURE_WEIGHT_BYTES = 4 * 1024;

export function weigh(message) {
  if (!Array.isArray(message.content)) return JSON.stringify(message).length;
  const { content, ...rest } = message;
  return JSON.stringify(rest).length + content.reduce(
    (n, part) => n + (part.type === 'image_url'
      ? PICTURE_WEIGHT_BYTES
      : JSON.stringify(part).length),
    0,
  );
}

// A picture as the receipt should keep it: the label it came with and a note
// of what was there. ⚠️ Never the data URI — a receipt is a row in SQLite that
// `npm run backup` copies, and the picture is already on disk under the name
// printed right here.
function picturePlaceholder(parts) {
  return parts
    .map((part) => (part.type === 'image_url'
      ? `[picture: ${Math.round((part.image_url?.url?.length ?? 0) / 1024)} KB, not kept]`
      : part.text ?? ''))
    .join('\n');
}

// What a request cancelled before its usage arrived is charged for the prompt
// it sent: the floor, what that prompt costs when the cache answers it, as it
// nearly always does inside a fire (§14). The model read it and the key paid;
// charged nothing, send-and-Cancel over and over ran up a bill no budget saw.
export const promptFloor = (text) => Math.ceil(tokensForChars(text.length) / HIT_DIVISOR);

// The prompt as readable text, one labelled part per message, verbatim
// content. Rendered rather than dumped as the JSON body so the person
// debugging reads what the model read; a tool call keeps its raw argument
// string, which is the exact thing that was sent.
export function promptText(system, messages) {
  const parts = [];
  if (system) parts.push(`[system]\n${system}`);
  for (const m of messages) {
    if (m.role === 'assistant' && m.tool_calls) {
      const calls = m.tool_calls
        .map((c) => `[tool call ${c.id}: ${c.function.name}]\n${c.function.arguments}`);
      parts.push([`[assistant]${m.content ? `\n${m.content}` : ''}`, ...calls].join('\n\n'));
    } else if (m.role === 'tool') {
      const body = Array.isArray(m.content) ? picturePlaceholder(m.content) : m.content;
      parts.push(`[tool result ${m.tool_call_id}]\n${body}`);
    } else {
      parts.push(`[${m.role}]\n${m.content}`);
    }
  }
  return parts.join('\n\n');
}

// The loop, for one model and one room's guards: `roomLimits` is what a loop
// runs under when its caller names none.
export function createLoop(llm, roomLimits) {
  // A `[studio]` note onto the messages a loop is carrying: into the last
  // message when that is a user turn, as a user turn of its own after a tool
  // result — the shape the cut and shed notices already take.
  function noteOnto(messages, note) {
    const last = messages[messages.length - 1];
    if (last?.role === 'user' && typeof last.content === 'string') {
      last.content = `${last.content}\n\n${note}`;
    } else {
      messages.push({ role: 'user', content: note });
    }
  }

  // One tool loop: the requests, the streaming, the tools, the cap and the
  // shed. Everything it leaves behind comes back as one outcome, and what to
  // keep of it is persistReply's — the ordinary fire and a piece's run this
  // same loop over different prompts.
  //
  // `capMode` says what a thinking cap on the *first* turn does. 'retry' asks
  // the same turn again with thinking off and the trace handed on as notes —
  // measured (§14): dropped, the retry under-delivers; handed, it follows the
  // design. 'return' hands the trace back to the caller instead: the builder's
  // room, where a first turn that thought too long is a request that wanted
  // sizing. On any later turn the cap always retries. `handoff` starts a loop
  // already carrying a trace, thinking off — the retry a caller runs itself.
  //
  // `signal` is Cancel's (spec.md §8). Pressed, the request in flight is
  // aborted, no tool call starts after it, and the outcome comes back
  // `cancelled` for the caller to wind down rather than keep.
  async function runLoop({
    agent, system, messages: initial, toolset, thinking, emit, capMode = 'retry', handoff = null,
    limits = roomLimits, masked = [], signal = null,
  }) {
    const messages = initial.map((m) => ({ ...m }));
    // Everything the loop appends is counted, so a fire cannot grow past
    // LOOP_GROWTH_BYTES however many files it reads or writes.
    let grown = 0;
    const append = (message) => {
      messages.push(message);
      grown += weigh(message);
    };
    // ⚠️ The one place a trace enters a request: this fire, once, as text.
    // It never reaches the receipt — the prompt kept there carries a
    // placeholder for it — and never a later fire (spec.md §8, §12).
    let handed = null;
    const hand = (trace) => {
      handed = handoffNote(trace);
      noteOnto(messages, handed);
      grown += handed.length;
    };
    // Set once a turn's trace ran past the cap with nothing else produced.
    // Sticky for the rest of the fire: thinking goes off and stays off, so
    // the cap cannot trip twice and the retry cannot loop.
    let thinkingOff = false;
    let cappedThinking = false;
    if (handoff !== null) {
      hand(handoff);
      thinkingOff = true;
      cappedThinking = true;
    }
    // What each turn said, in order. The last of them is the **reply** — the
    // note a helper leaves once it stops calling tools — and everything
    // before it is its **working**: said on the way, kept on the row, never
    // shown as the reply and never replayed into a later fire (spec.md §8).
    // Joined into one body, twenty-four turns of "now I'll write…" were the
    // wall of text a real receipt traced to here.
    const said = [];
    let charged = 0;
    let toolCallCount = 0;
    let turnsUsed = 0;
    // One entry per request the fire made: what the cache remembered, what
    // was new, what came out. The other half of the receipt.
    const requests = [];
    // The reasoning DeepSeek is carrying for this chain, and where the
    // appended bytes stood at the last shed — the two sides of the rule.
    let pile = 0;
    let shedBase = 0;
    let sheds = 0;
    // What the last request actually carried, captured at the moment of
    // sending: the loop appends tool results it may never send.
    let sentPrompt = '';
    // Whether the turn that ended the loop left a cut-off call unanswered.
    // A cut that a later turn rewrote successfully is not worth reporting.
    let pendingCut = false;
    let hitLength = false;
    let hitLimit = null;
    let streamFailed = false;
    // The last turn's split between thinking and everything else. Measured
    // as this model's ordinary answer to an ambitious open request: the
    // whole allowance goes to the trace and no tool call is ever reached
    // (spec.md §14), which is a different failure from a file cut in half
    // and reads nothing like it.
    let lastReasoning = 0;
    let lastOut = 0;
    // The tunables this fire typed in by hand (agents/tunables.js), looked
    // for once, when it first means to stop. Its note at that moment is the
    // reply: what it says while moving them is working, so "moved 420 into
    // config" never stands where "here's your apple game" was.
    let tunables = 0;
    let replyAt = null;
    const outcome = (extra = {}) => {
      const at = replyAt ?? said.length - 1;
      return {
        reply: said[at] ?? '',
        working: said.filter((_, i) => i !== at).join('\n\n'),
        charged, requests, turnsUsed, toolCallCount, grown, sheds, sentPrompt, tunables,
        pendingCut, hitLength, hitLimit, streamFailed, lastReasoning, lastOut, cappedThinking,
        capped: null, cancelled: false, ...extra,
      };
    };

    for (let turn = 0; turn < limits.turns; turn += 1) {
      let text = '';
      const calls = [];
      let cutCalls = 0;
      // This turn's trace, held only until the turn ends: what a cap hands on.
      let trace = '';
      // Whether this turn's usage arrived. A stream cancelled before its end
      // sends none, so what it read and streamed is charged from an estimate,
      // the way an abandoned trace is (below).
      let billed = false;
      const cancelled = () => {
        if (!billed) {
          charged += promptFloor(sentPrompt) + tokensForChars(trace.length + text.length) * OUTPUT_WEIGHT;
        }
        return outcome({ cancelled: true });
      };
      if (signal?.aborted) return outcome({ cancelled: true });
      turnsUsed = turn + 1;
      sentPrompt = promptText(system, messages);
      // A trace is never kept (spec.md §8, §12): the one this fire hands on,
      // and one the sizing exchange this fire extends carried as notes.
      for (const text of handed !== null ? [handed, ...masked] : masked) {
        sentPrompt = sentPrompt.replace(
          text, `[studio] (a capped trace was handed on here: ${text.length} characters, not kept)`,
        );
      }
      try {
        const stream = llm.stream({
          system,
          messages,
          tools: toolset ? toolset.definitions : null,
          thinking: thinkingOff ? 'none' : thinking,
          maxTokens: DEFAULT_MAX_TOKENS,
          signal,
        });
        for await (const event of stream) {
          // Leaving the loop is what closes the request (deepseek.js).
          if (signal?.aborted) break;
          if (event.type === 'reasoning') {
            // Streamed for the UI, never persisted and never replayed.
            trace += event.text;
            emit('agent.stream.reasoning', { delta: event.text });
          } else if (event.type === 'delta') {
            text += event.text;
            emit('agent.stream.chunk', { delta: event.text });
          } else if (event.type === 'tool_start' || event.type === 'tool_progress') {
            // A call still arriving (spec.md §9): the line under the name says
            // which file and how much of it has come, while it is being
            // written rather than once it has been. The same event again
            // when the call runs, below.
            emit('agent.tool', { tool: event.name, path: event.path, bytes: event.bytes ?? null });
          } else if (event.type === 'tool_use') {
            calls.push(event);
          } else if (event.type === 'tool_use_failed') {
            cutCalls += 1;
          } else if (event.type === 'end') {
            if (event.finish_reason === 'length') hitLength = true;
            charged += tokensCharged(event.usage);
            billed = true;
            if (event.usage) {
              requests.push({
                hit: event.usage.prompt_cache_hit_tokens ?? 0,
                miss: event.usage.prompt_cache_miss_tokens
                  ?? event.usage.prompt_tokens ?? 0,
                out: event.usage.completion_tokens ?? 0,
              });
              lastReasoning = event.usage.completion_tokens_details?.reasoning_tokens ?? 0;
              lastOut = event.usage.completion_tokens ?? 0;
              pile += lastReasoning;
            }
          }
        }
      } catch (err) {
        // Cancel, landing while the request waited: not a failure at all.
        if (signal?.aborted) return cancelled();
        // Thinking ran away with the turn: nothing was produced and the
        // trace passed its ceiling, which left to itself ends in an empty
        // reply nine minutes later (spec.md §14). Not a failure to salvage
        // — the same turn is asked again with thinking off and the trace in
        // hand, or handed back to a caller that wanted to size the request.
        // The abandoned attempt does not count as a turn.
        //
        // ⚠️ It is charged, though, from an estimate: no usage frame
        // arrives for a stream nobody let finish, but the trace was
        // generated and the key is paying for it. Only the trace — the
        // prompt behind it was billed too and there is no count to put on
        // it, so this still undercounts, just by less.
        if (err.code === 'thinking_cap' && !thinkingOff) {
          charged += tokensForChars(err.reasoningChars) * OUTPUT_WEIGHT;
          if (capMode === 'return' && turn === 0) {
            cappedThinking = true;
            return outcome({ capped: trace, turnsUsed: 0 });
          }
          hand(trace);
          thinkingOff = true;
          cappedThinking = true;
          turn -= 1;
          continue;
        }
        // Salvage rather than discard. Earlier turns' prose and any files
        // already on disk are finished work; returning here threw them all
        // away, which is how a ten-minute reply used to vanish without a
        // trace when the stream died on its last turn.
        console.error('agent stream failed', err);
        streamFailed = true;
        if (text) said.push(text);
        break;
      }
      if (signal?.aborted) return cancelled();

      if (text) said.push(text);
      pendingCut = cutCalls > 0;

      // Nothing to run and nothing cut off: a plain reply, so the turn is
      // done. A cut call is not "done" — it is a file that never landed,
      // and the loop keeps going so the model can write it again.
      //
      // Unless it typed tunables into the game's code by hand: then one
      // [studio] turn to move them, once a fire, while a turn and a call are
      // left — inside the fire, before its commit, so Cancel still puts back
      // everything it wrote (spec.md §8).
      if (calls.length === 0 && cutCalls === 0) {
        const room = turn < limits.turns - 1 && toolCallCount < limits.tools;
        const stray = toolset && replyAt === null && tunables === 0 && room
          ? await toolset.strayTunables() : [];
        if (stray.length === 0) break;
        tunables = stray.length;
        replyAt = text ? said.length - 1 : null;
        if (text) append({ role: 'assistant', content: text });
        append({ role: 'user', content: tunableNote(stray) });
        continue;
      }

      if (calls.length > 0) {
        append({
          role: 'assistant',
          content: text || null,
          tool_calls: calls.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.name, arguments: JSON.stringify(c.input) },
          })),
        });

        for (const call of calls) {
          // Nothing starts after a press; a write already under way finishes,
          // and the caller's undo comes after it under the same mutex.
          if (signal?.aborted) return outcome({ cancelled: true });
          if (toolCallCount >= limits.tools) {
            hitLimit = 'tool';
            append({
              role: 'tool',
              tool_call_id: call.id,
              content: 'refused: this turn has reached its tool call limit',
            });
            continue;
          }
          emit('agent.tool', { tool: call.name, path: call.input?.path ?? null });
          const result = await toolset.run(call.name, call.input);
          append({ role: 'tool', tool_call_id: call.id, content: result });
          toolCallCount += 1;
        }
        if (hitLimit) break;
      } else if (text) {
        // No valid call to answer, so this turn's prose stands on its own.
        append({ role: 'assistant', content: text });
      }

      if (cutCalls > 0) append({ role: 'user', content: CUT_NOTICE });
      // Stop rather than truncate: dropping an earlier message would orphan
      // a tool_call_id, and a continuation resumes from a context built
      // fresh from disk, which is the recovery anyway.
      if (grown > LOOP_GROWTH_BYTES) hitLimit = 'context';
      if (turn === limits.turns - 1 && !hitLimit) hitLimit = 'turn';
      if (hitLimit) break;

      // Another round is coming: shed the reasoning pile if carrying it is
      // now dearer than re-paying the visible tail once (spec.md §8, §14).
      const shedCost = (grown - shedBase) / 4;
      if (pile >= SHED_FLOOR_TOKENS
        && (pile / HIT_DIVISOR) * SHED_HORIZON_ROUNDS > shedCost) {
        append({ role: 'user', content: SHED_NOTICE });
        pile = 0;
        shedBase = grown;
        sheds += 1;
      }
    }
    return outcome();
  }

  return runLoop;
}
