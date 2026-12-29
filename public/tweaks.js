// Tweaks (ideas/dreams.md §3): the game's config files as fields under the
// preview, for trying numbers rather than changing them. A change goes into
// the running game at once — the preview player writes it into the live
// object, `PLAY.GRAVITY = 600` — and is kept in this browser for this game
// until Save writes it into the files or Undo drops it. Every new page of the
// preview is handed them before the game's own code runs, so a reload keeps
// them, and Back to a pin keeps them too, which is the point of both.
//
// Kept as values where they sit — a file, then the path to the value — never
// as a copy of the file: somebody else's change to the same file meanwhile is
// kept, because Save splices each tweak into the file as it is then.

import { h, icon, tile } from './dom.js';
import {
  S, api, send, say, render, frozen, prefs, encodePath, problem,
} from './main.js';
import {
  parseConfigFile, literalFor, spliceValue, isConfigPath, headingOver,
} from './config-file.js';
import { configRows, nodeAt } from './config-form.js';
import { settlePlayer } from './preview-player.js';
import { loadQuests } from './quests.js';

// The config files that are a game's content rather than its tuning: each has
// an editor of its own, or is a list nobody tunes a number in.
const CONTENT = new Set([
  'config/controls.js', 'config/achievements.js', 'config/story.js', 'config/scenes.js',
  'config/questions.js', 'config/track.js', 'config/bodies.js', 'config/level.js',
]);
const FIRST_OPEN = 'config/play.js';

export const tweakable = (path) => isConfigPath(path) && !CONTENT.has(path);

// The files as the tree has them, read when the rail first wants them, by
// game, and read again when one changes.
const texts = new Map(); // `${slug}:${path}` -> text
const reading = new Set();
const textOf = (path) => texts.get(`${S.slug}:${path}`);

async function readText(slug, path) {
  const key = `${slug}:${path}`;
  if (reading.has(key)) return;
  reading.add(key);
  const res = await send(`/api/projects/${slug}/files/${encodePath(path)}`);
  reading.delete(key);
  if (!res.ok) return;
  texts.set(key, await res.text());
  if (S.slug === slug) {
    refreshLive(slug, path);
    render();
  }
}

// This game's tweaks: `list` is {path: {key: {at, kind, raw}}}, what was
// changed where; `live` is {path: {NAME: value}}, the whole value of each
// declaration a tweak is in, as the preview player is handed it.
const KEY = (slug) => `tweaks-${slug}`;

function stored(slug = S.slug) {
  try {
    const got = JSON.parse(prefs.get(KEY(slug), '') || '{}');
    return { list: got.list ?? {}, live: got.live ?? {} };
  } catch {
    return { list: {}, live: {} };
  }
}

function keep(slug, tweaks) {
  for (const path of Object.keys(tweaks.list)) {
    if (!Object.keys(tweaks.list[path]).length) {
      delete tweaks.list[path];
      delete tweaks.live[path];
    }
  }
  prefs.set(KEY(slug), JSON.stringify(tweaks));
}

// What the preview player is handed: every tweaked declaration's whole value.
export const liveTweaks = () => stored().live;
const count = (tweaks = stored()) => Object.values(tweaks.list)
  .reduce((n, file) => n + Object.keys(file).length, 0);

// The file with every tweak of it spliced in, one at a time — each splice
// moves the offsets after it, so the file is read again before the next.
function tweakedText(text, fileTweaks) {
  let out = text;
  for (const t of Object.values(fileTweaks ?? {})) {
    const parsed = parseConfigFile(out);
    const node = parsed.ok ? nodeAt(parsed.decls, t.at) : null;
    const literal = node ? literalFor(t.kind, t.raw) : null;
    if (literal !== null) out = spliceValue(out, node, literal);
  }
  return out;
}

// The live values for one file, worked out again from its text as it is now.
function refreshLive(slug, path) {
  const tweaks = stored(slug);
  const text = texts.get(`${slug}:${path}`);
  if (!tweaks.list[path] || text === undefined) return;
  const parsed = parseConfigFile(tweakedText(text, tweaks.list[path]));
  if (!parsed.ok) return;
  const names = new Set(Object.values(tweaks.list[path]).map((t) => t.at[0]));
  tweaks.live[path] = Object.fromEntries(parsed.decls
    .filter((d) => names.has(d.name)).map((d) => [d.name, d.node.value]));
  keep(slug, tweaks);
}

// One value tried. Back to what the file says is no tweak at all.
function setTweak(path, at, kind, raw, input) {
  const text = textOf(path);
  const parsed = text === undefined ? null : parseConfigFile(text);
  const node = parsed?.ok ? nodeAt(parsed.decls, at) : null;
  if (!node || literalFor(kind, raw) === null) {
    if (input && node) input.value = String(tweakedValue(path, at, node));
    return;
  }
  const tweaks = stored();
  const key = at.join('.');
  tweaks.list[path] = tweaks.list[path] ?? {};
  if (String(raw) === String(node.value)) delete tweaks.list[path][key];
  else tweaks.list[path][key] = { at, kind, raw };
  keep(S.slug, tweaks);
  refreshLive(S.slug, path);
  settlePlayer();
  paintCount();
  // A value settled lights its row; one being typed waits, since a render
  // would replace the field under the keys. A box ticked renders — its change
  // comes with the click, once the press is over. ⚠️ A number left is lit in
  // place: it is left by pressing something else, and a render between that
  // press and its release replaced the button under it, so Save or Undo
  // pressed straight from a number did nothing (2026-10-05). The config form
  // under Code found the same (setConfigValue).
  if (input) paintRow(path, key, input);
  else if (kind === 'boolean') render();
}

// One number's row, patched as paintCount patches the total: the row is the
// field's.
function paintRow(path, key, input) {
  const changed = Boolean((stored().list[path] ?? {})[key]);
  input.closest('.cfg-row')?.classList.toggle('tweaked', changed);
  // What it was, and the way back to that, are in the row all along
  // (fileRows): shown while it is changed.
  for (const tool of input.closest('.tweak')?.querySelectorAll('.was, .tweak-back') ?? []) tool.hidden = !changed;
}

function tweakedValue(path, at, node) {
  const t = stored().list[path]?.[at.join('.')];
  return t ? t.raw : node.value;
}

// The count and the two buttons, patched rather than rendered: a render on
// every keystroke would replace the field being typed in.
function paintCount() {
  const n = count();
  const status = document.getElementById('tweaks-count');
  if (status) status.textContent = n ? `${n} changed` : '';
  for (const id of ['tweaks-save', 'tweaks-undo']) {
    const button = document.getElementById(id);
    if (button) button.hidden = n === 0;
  }
}

// Save: every tweak spliced into its file as the file is now, and written.
// The quests are asked about after: a tweak saved is one of them.
// The writes reload the preview, which then has no tweaks to be handed.
async function saveTweaks() {
  const tweaks = stored();
  for (const [path, fileTweaks] of Object.entries(tweaks.list)) {
    const res = await send(`/api/projects/${S.slug}/files/${encodePath(path)}`);
    if (!res.ok) { say(problem(res, `Could not read ${path} to save the tweaks into it.`), true); return; }
    const text = tweakedText(await res.text(), fileTweaks);
    // ⚠️ The header is how the studio knows this save was a tweak: a quest
    // counts it (server/quests.js), and a save says nothing else about
    // which tool made it.
    const put = await send(`/api/projects/${S.slug}/files/${encodePath(path)}`, {
      method: 'PUT', headers: { 'content-type': 'text/plain', 'x-studio-doing': 'tweak' }, body: text,
    });
    if (!put.ok) { say(problem(put, `Could not save the tweaks into ${path}.`), true); return; }
  }
  keep(S.slug, { list: {}, live: {} });
  settlePlayer();
  say('Saved — the tweaks are in the game now.');
  render();
  loadQuests('Saved — the tweaks are in the game now.');
}

// Undo: nothing tried any more. The preview player puts every value it
// changed back to the file's at once, where the game is — no fresh page.
function undoTweaks() {
  keep(S.slug, { list: {}, live: {} });
  settlePlayer();
  render();
}

// A config file changed in the tree — a save from Code, a helper, another
// tab: read again, and the tweaks' values worked out over what it says now.
export function tweaksChanged(paths) {
  for (const path of paths) {
    if (!tweakable(path)) continue;
    texts.delete(`${S.slug}:${path}`);
    readText(S.slug, path);
  }
}

/* Which ones are shown ------------------------------------------------------- */

// The panel shows the tweaks somebody chose and no others (spec/ §6, since
// 2026-12-28): a game has dozens of numbers and a person is trying three.
// ⚠️ Theirs for that game wherever they open it, so the studio keeps it
// (`tweaks_chosen` on the open project, server/routes/tweaks.js) — unlike
// what is being tried, which is this browser's. Each is a file and the path
// to the value in it; one whose value has left the file is not shown and
// not forgotten. Until somebody chooses, a game shows the first few numbers
// of its play file, so the panel is never empty the first time it is seen.
const STARTER = 6;
const idOf = (path, at) => `${path}#${at.join('.')}`;

// Every plain number in a file's declarations, in the file's order.
const numbersIn = (node, at) => (node.kind === 'number' ? [at]
  : node.kind === 'object' ? node.props.flatMap((p) => numbersIn(p.node, [...at, p.key]))
    : node.kind === 'array' ? node.items.flatMap((item, i) => numbersIn(item, [...at, i])) : []);

function starter() {
  const text = textOf(FIRST_OPEN);
  const parsed = text === undefined ? null : parseConfigFile(text);
  if (!parsed?.ok) return [];
  return parsed.decls.flatMap((d) => numbersIn(d.node, [d.name])).slice(0, STARTER)
    .map((at) => ({ path: FIRST_OPEN, at }));
}

const chosen = () => (Array.isArray(S.project?.tweaks_chosen) ? S.project.tweaks_chosen : starter());
// What this browser is trying, as the chosen are kept: a file and where.
const trying = () => Object.entries(stored().list)
  .flatMap(([path, tweaks]) => Object.values(tweaks).map((t) => ({ path, at: t.at })));
// What is beside the game: the chosen — ⚠️ and whatever is being tried,
// chosen or not, so nothing stays changed out of sight. The set is a
// person's, on every device, and what is tried is one browser's: another
// browser can drop a value this one has changed.
const beside = () => [...chosen(), ...trying()];
const shown = () => new Set(beside().map((c) => idOf(c.path, c.at)));

// Shown at once and then told to the studio: a tick is not worth waiting
// for, and one that could not be kept says so.
function choose(path, at, on, { quiet = false } = {}) {
  const id = idOf(path, at);
  const list = chosen().filter((c) => idOf(c.path, c.at) !== id);
  if (on) list.push({ path, at });
  S.project.tweaks_chosen = list;
  if (!quiet) render();
  return api('PUT', `/api/projects/${S.slug}/tweaks/chosen`, { chosen: list }).then((res) => {
    if (!res.ok) say(problem(res, 'Could not keep that choice.'), true);
  });
}

// A key read as words — `PLANK_SHAKE` is *Plank shake*, `jumpSound` *Jump
// sound*, the third of a list *#3* — less the name of the group it is in,
// which a file has one of and a person never says.
const asWords = (key) => (typeof key === 'number' ? `#${key + 1}`
  : String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase());
const titled = (words) => words.charAt(0).toUpperCase() + words.slice(1);
export const tweakName = (at) => titled((at.length > 1 ? at.slice(1) : at).map(asWords).join(' '));

// Choosing: every tweak there is, a tick beside each, and a box that finds
// one by name. By game, for this visit.
const choosing = new Set();
const finding = new Map();

// One file's rows: the chosen ones, each with the way to put it back and to
// stop showing it — or, while choosing, every one that answers the box, with
// its tick. Null when it has none to show, or has not been read yet.
function fileRows(path, { pick, find }) {
  const text = textOf(path);
  if (text === undefined) return null;
  const fileTweaks = stored().list[path] ?? {};
  const tried = tweakedText(text, fileTweaks);
  const parsed = parseConfigFile(tried);
  if (!parsed.ok) return null;
  const own = parseConfigFile(text);
  const ownAt = (at) => (own.ok ? nodeAt(own.decls, at) : null);
  // Beside the game is the chosen and the tried; a tick says chosen alone.
  const set = shown();
  const picked = new Set(chosen().map((c) => idOf(c.path, c.at)));
  // What the rows being walked are under, while choosing: the comment over
  // their run of values (`// Jumping`), else the group they are in, else the
  // file — *Play*, for config/play.js. Said once, over the first row shown.
  let group = titled(asWords(path.replace(/^.*\//, '').replace(/\.js$/, '')));
  let said = null;
  const how = {
    flat: true,
    label: tweakName,
    // The comment over a run is the run's name, said once over it (below):
    // it is not also the line of the value it happens to sit on.
    comment: (node) => {
      const over = headingOver(tried, node.start);
      return over && node.comment?.endsWith(over) ? null : node.comment;
    },
    // ⚠️ Changing one chooses it: a number tried is a number wanted beside
    // the game. Its tick is set in place, since a render would take the
    // field out from under the hand that is on it.
    set: (at, kind, raw, input) => {
      setTweak(path, at, kind, raw, input);
      if (!pick || chosen().some((c) => idOf(c.path, c.at) === idOf(path, at))) return;
      choose(path, at, true, { quiet: Boolean(input) });
      const tick = input?.closest('.tweak')?.querySelector('input[type=checkbox]');
      if (tick) tick.checked = true;
    },
    typing: () => {},
    id: (at) => `tweak.${path}.${at.join('.')}`,
    marked: (at) => Boolean(fileTweaks[at.join('.')]),
    // The file's own number, which a slider is laid out around: never the
    // one being tried, or the range would move each time the rows are drawn.
    base: (at) => (ownAt(at)?.kind === 'number' ? ownAt(at).value : null),
    wrap: (at, row, node) => {
      const id = idOf(path, at);
      const key = at.join('.');
      const name = tweakName(at);
      const was = ownAt(at);
      // ⚠️ Asked when it is pressed, never remembered from when the row was
      // drawn: a number changed lights its row in place (paintRow), with no
      // render in between to tell a closure about it.
      const back = () => {
        const tweak = stored().list[path]?.[key];
        if (tweak && was) setTweak(path, at, tweak.kind, String(was.value));
      };
      // ⚠️ Out of the set, and one being tried is put back first: nothing
      // stays changed out of sight.
      const drop = () => { back(); return choose(path, at, false); };
      group = headingOver(tried, node.start) ?? group;
      if (pick) {
        if (find && !`${name} ${at.join(' ')} ${node.comment ?? ''}`.toLowerCase().includes(find)) return null;
        const on = picked.has(id);
        const box = h('input', {
          type: 'checkbox', 'aria-label': `Show ${name} beside the game`,
          onchange: (e) => (e.currentTarget.checked ? choose(path, at, true) : drop()),
        });
        box.checked = on;
        const label = group === said ? null : h('div', { class: 'section-label', text: group });
        said = group;
        // Touching one chooses it — anywhere on it that is not a control of
        // its own, which does what it does.
        return [label, h('div', {
          class: `tweak pick${on ? ' on' : ''}`,
          onclick: (e) => {
            if (e.target?.closest?.('input, select, textarea, button')) return undefined;
            return on ? drop() : choose(path, at, true);
          },
        }, box, row)];
      }
      if (!set.has(id)) return null;
      // What the file says and the way back to it: in every row, and shown
      // only while the value is being tried — which paintRow does in place.
      const changed = Boolean(fileTweaks[key]);
      return h('div', { class: 'tweak' }, row, h('div', { class: 'tweak-tools' },
        was ? h('span', { class: 'hint muted was', text: `was ${was.value}`, hidden: !changed }) : null,
        was ? h('button', {
          class: 'icon tweak-back', title: `Put ${name} back`, 'aria-label': `Put ${name} back`, hidden: !changed,
          onclick: () => { back(); render(); },
        }, icon('reset', 18)) : null,
        h('button', {
          class: 'icon', title: `Stop showing ${name}`, 'aria-label': `Stop showing ${name}`, onclick: drop,
        }, icon('close', 18))));
    },
  };
  const rows = parsed.decls.flatMap((d) => {
    if (d.node.kind === 'object' || d.node.kind === 'array') group = titled(asWords(d.name));
    return configRows(d.name, d.node, [d.name], how) ?? [];
  }).flat(Infinity).filter(Boolean);
  return rows.length ? rows : null;
}

// Beside the game under Test, or under it where there is no room beside
// (preview.css): the tweaks somebody chose, and Choose for the rest.
export function renderTweaks() {
  const files = S.files.map((f) => f.path).filter(tweakable).sort((a, b) => (
    (a === FIRST_OPEN ? -1 : b === FIRST_OPEN ? 1 : a.localeCompare(b))));
  if (!files.length) return null;
  const n = count();
  const pick = choosing.has(S.slug);
  const find = (finding.get(S.slug) ?? '').trim().toLowerCase();
  // Only the files that are needed are read: all of them to choose from, and
  // otherwise the ones a chosen tweak is in, or one being tried — the play
  // file until one is.
  const held = beside();
  const needed = files.filter((path) => pick || path === FIRST_OPEN || held.some((c) => c.path === path));
  const unread = needed.filter((path) => textOf(path) === undefined);
  for (const path of unread) readText(S.slug, path);
  const groups = needed.map((path) => ({ path, rows: fileRows(path, { pick, find }) })).filter((g) => g.rows);
  const box = h('input', {
    id: 'tweaks-find', type: 'search', placeholder: 'Find a tweak', 'aria-label': 'Find a tweak',
    oninput: (e) => { finding.set(S.slug, e.currentTarget.value); render(); },
  });
  box.value = finding.get(S.slug) ?? '';
  return h('div', { class: `scroll tweaks${pick ? ' picking' : ''}`, 'data-scroll': 'tweaks' },
    h('div', { class: 'tweaks-head' },
      tile('tweaks', { tint: 'play' }),
      h('h3', { text: pick ? 'Choose tweaks' : 'Tweaks' }),
      h('div', { class: 'spacer' }),
      h('button', {
        class: pick ? 'filled' : 'quiet',
        title: pick ? 'Back to the ones you chose' : 'Everything the game can be tuned by: tick the ones to show here',
        // What was typed to find one goes with Done: a filter left behind is
        // a list with things missing the next time.
        onclick: () => {
          if (pick) { choosing.delete(S.slug); finding.delete(S.slug); } else choosing.add(S.slug);
          render();
        },
      }, pick ? null : icon('plus', 18), h('span', { text: pick ? 'Done' : 'Choose' }))),
    pick ? box : null,
    groups.length
      // `cfg` for the config form's own layout: these are its rows.
      ? groups.map((g) => h('div', { class: 'tweaks-body cfg' }, g.rows))
      : h('p', {
        class: 'hint muted',
        text: unread.length ? 'Reading…'
          : pick ? 'Nothing by that name.' : 'None chosen. Press Choose, and tick the ones you want beside the game.',
      }),
    h('div', { class: 'row tweaks-bar' },
      h('span', { class: 'hint muted', id: 'tweaks-count', text: n ? `${n} changed` : '' }),
      h('div', { class: 'spacer' }),
      h('button', {
        class: 'quiet', id: 'tweaks-undo', text: 'Reset all', hidden: n === 0,
        title: 'Back to the numbers the files say', onclick: undoTweaks,
      }),
      frozen() ? null : h('button', {
        class: 'filled', id: 'tweaks-save', text: 'Save them', hidden: n === 0,
        title: 'Write these numbers into the game for good', onclick: saveTweaks,
      })));
}
