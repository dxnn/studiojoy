// The rail's Achievements tab: config/achievements.js as a list, one open in
// its own row — name, how to get it, icon, and the moment and test it waits
// for — no code in sight. The model reading and file writing is
// achievements-editor.js; this is the form, and the loading, parking and
// saving around it, the way story-form.js holds the story's. Field edits mark
// the state dirty in place without a render (a render would replace the field
// under the fingers); opening a row, adding and removing render, because the
// shape changed.
//
// Two things the form knows that no field can: who holds each one, from the
// studio (GET /api/projects/:slug/achievements) — how many on its row, each
// of them by name once it is open — filled in place when the answer comes;
// and which moments there are to wait for — the ones the game's code says by
// name, read off its files by the same request, and the ones it has been
// heard to say this session (momentsFor in telemetry.js) — offered where a
// rule names one.
//
// Its state is S.achievements: {text, etag, model, dirty, saving, stale} while
// the file reads as achievements, {grown: reason} when it does not (missing:
// true when the game has no such file), or null before the tab has been
// opened. Under Files the same file opens as plain text and nothing else —
// this tab is the one surface that writes it.

import {
  ACHIEVEMENTS_FILE, achievementsModel, achievementsText, achievementChecks, freshId, TESTS,
} from './achievements-editor.js';
import { h, icon } from './dom.js';
import {
  S, render, send, say, api, frozen, encodePath, problem,
} from './main.js';
import { momentsFor } from './telemetry.js';
import { chooseFile, refreshFiles } from './files.js';
import { writeEditorFile, unreadState, grownLine } from './editor-file.js';
import { askForAchievements } from './chats.js';
import { loadQuests, trophyWords } from './quests.js';
import {
  MAX_TAG, MAX_TAGS, tagOf, isTag,
} from './tags.js';

// The way to a game's first achievements, beside the form and in the empty
// rail: a builder room about them with the ask waiting (chats.js). A button,
// because it makes a room rather than looking at one.
// ⚠️ Returned, not fired: it opens something (see syncUrl). Absent while the
// game is in Game Design, which has no builder until Make it.
export const makeAchievementsButton = () => (S.project?.type === 'design' ? null : h('button', {
  class: 'quiet tiny', text: 'Make some with the builder',
  title: 'Open a builder room about achievements, with the ask ready to send',
  onclick: () => askForAchievements(),
}));

// Which row is open, for which game — a different game opens closed.
let opened = { slug: null, index: null };
// Holders and joy per id, per game, and the reader's own stash of chips and
// whether they may put them here — fetched once a tab open, painted in place.
const counts = new Map(); // slug -> { players, holders, joy: Map(id -> n), stash, canPut, at }
const COUNTS_FRESH_MS = 30 * 1000;
let countNodes = new Map(); // id -> the span showing the count
let joyNodes = new Map(); // id -> the gold span showing the joy it gives
// The open row's own two, painted with the rest: what it gives as a bare
// number, and the list of who holds it.
let openNodes = null; // { id, joy, holders }
// Unsaved edits, parked per game on the way out and put back on return while
// the file is still the one they were made on — the story editor's bargain.
const parked = new Map(); // slug -> { model, etag }

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// What an achievement's joy can be set to here (Dann, 2026-10-04). The
// interface's steps only — the studio takes any whole number of chips — so
// changing them is this line. ⚠️ The last is the studio's own: fifty is the
// most joy an achievement gives, and what makes it a trophy (server/joy.js).
const JOY_LEVELS = [1, 5, 10, 20, 50];
// Past fifty, chips raise the trophy and make no more joy: the chips on it
// that make it each, and what can be put on toward the next at one press.
const TROPHY_AT = [['silver', 100], ['gold', 200]];
const TROPHY_STEPS = [5, 10, 20];

/* Loading and saving --------------------------------------------------------- */

// Read the file off the disk into S.achievements. Run when the tab is first
// opened and when the file changes underneath.
export async function loadAchievements() {
  const slug = S.slug;
  if (!S.files.some((f) => f.path === ACHIEVEMENTS_FILE)) {
    S.achievements = { grown: `${ACHIEVEMENTS_FILE} is not in this game`, missing: true };
    return;
  }
  const kept = parked.get(slug);
  parked.delete(slug);
  const res = await send(`/api/projects/${slug}/files/${encodePath(ACHIEVEMENTS_FILE)}`);
  if (S.slug !== slug) return;
  if (!res.ok) {
    S.achievements = unreadState(res, ACHIEVEMENTS_FILE);
    return;
  }
  const text = await res.text();
  if (S.slug !== slug) return;
  const etag = res.headers.get('etag');
  const read = achievementsModel(text);
  if (!read.ok) {
    S.achievements = { grown: read.reason };
    return;
  }
  if (kept && kept.etag === etag) {
    S.achievements = { text, etag, model: kept.model, dirty: true };
    return;
  }
  if (kept) {
    say(`${ACHIEVEMENTS_FILE} changed since you were last here, so the achievements you had not saved were dropped.`, true);
  }
  S.achievements = { text, etag, model: { entries: read.entries }, dirty: false };
}

// Called on the way out of a game, before the slug moves.
export function parkAchievements() {
  const st = S.achievements;
  if (!S.slug || !st?.model || !st.dirty) return;
  parked.set(S.slug, { model: st.model, etag: st.etag });
}

// The file changed on disk — a helper's commit, a version brought back, a save
// as text under Files. Re-read it, unless there is unsaved work here, in which
// case the work stays and Save will ask before overwriting. Our own save's
// commit arrives this way too, usually before the PUT answers: while a save is
// in flight the answer to it is the truth, so the event is left alone.
export function achievementsChanged() {
  const st = S.achievements;
  if (!st || st.saving) return;
  if (st.model && st.dirty) {
    st.stale = true;
    say(`${ACHIEVEMENTS_FILE} changed while you were working on it. What you have is still here — Save will ask before overwriting.`);
    render();
    return;
  }
  loadAchievements().then(render);
}

// True when it landed. A 409 opens the conflict dialog, which comes back here
// with force or through discardAchievements.
export async function saveAchievements({ force = false } = {}) {
  const st = S.achievements;
  if (!st?.model) return false;
  // The words are kept as typed, spaces and all, until here. A new one's id
  // comes from its whole name, here too: taken as the name was typed, every
  // achievement would be called `c`, and ⚠️ Chrome blurs the field a render
  // takes away, so leaving the field is no sign the name is finished.
  const { entries } = st.model;
  for (const a of entries) {
    a.name = a.name.trim();
    a.how = a.how.trim();
    a.icon = a.icon.trim();
    if (!a.id && a.name) a.id = freshId(a.name, entries.filter((x) => x !== a));
  }
  const text = achievementsText(st.model);
  // Typed and typed back: no commit that changes nothing.
  if (text === st.text && !force) {
    st.dirty = false;
    render();
    return true;
  }
  st.saving = true;
  const etag = await writeEditorFile(ACHIEVEMENTS_FILE, text, {
    etag: st.etag, force, editor: 'achievements', noun: 'achievements',
  });
  st.saving = false;
  if (etag === null) return false;
  // Only the tab that asked may finish the job: the commit is a files.changed,
  // and the game may have changed under it since.
  if (S.achievements === st) {
    st.etag = etag;
    st.text = text;
    st.dirty = false;
    st.stale = false;
  }
  S.previewNonce += 1;
  await refreshFiles();
  say(`Saved ${ACHIEVEMENTS_FILE}.`);
  return true;
}

// Keep theirs: the unsaved work goes, and the file on disk is read again.
export async function discardAchievements() {
  if (S.achievements) S.achievements.dirty = false;
  await loadAchievements();
  render();
}

/* The form ------------------------------------------------------------------- */

// ⚠️ Without a render, which would take the field from under the fingers: so
// Save and the words beside it are in the bar from the start, hidden, and
// this is what shows them.
function commit(st) {
  st.dirty = true;
  for (const id of ['ach-save', 'ach-status']) {
    const node = document.getElementById(id);
    if (node) node.hidden = false;
  }
}

// Into the model as it is typed, and found again by its id: a write to
// anybody's game renders the whole studio, and a field that only committed
// on `change` came back from that render empty-handed and without its caret.
const field = (id, value, placeholder, oninput, extra = {}) => {
  const input = h('input', { type: 'text', class: 'cfg-text', id, placeholder, oninput, ...extra });
  input.value = value;
  return input;
};

const countText = (n) => (n === undefined ? '' : n === 0 ? 'nobody yet' : plural(n, 'player'));

const joyText = (n) => (n ? `${n} joy` : '');

function paintCounts(slug) {
  const have = counts.get(slug);
  if (!have) return;
  for (const [id, node] of countNodes) node.textContent = countText(have.players.get(id) ?? 0);
  for (const [id, node] of joyNodes) paintJoy(node, have.joy.get(id), have.trophy?.get(id));
  if (openNodes) {
    paintGives(openNodes.joy, have.joy.get(openNodes.id));
    paintHolders(openNodes.holders, have.holders.get(openNodes.id));
  }
}

// Gold only while there is a number in it: an achievement with no chips on
// it shows nothing there at all. A trophy wears its medal after the number.
function paintJoy(node, n, trophy = null) {
  node.textContent = joyText(n) + (trophy ? ` ${trophyWords(trophy).split(' ')[0]}` : '');
  node.className = n ? 'ach-joy' : '';
}

// In the open row the number alone, beside the word Joy — a 0 too, plain.
function paintGives(node, n = 0) {
  node.textContent = String(n);
  node.className = n ? 'ach-joy' : '';
}

// Who holds it, in the order they earned it: each their alias, as everywhere,
// or the person behind it when the studio has asked — the scoreboard's own
// switch (scoreboard.js), further down the same page.
function paintHolders(node, list) {
  node.replaceChildren(...(list?.length
    ? list.map((p) => h('li', { text: S.realNames && p.real ? p.real : p.name }))
    : [h('li', { class: 'muted', text: list ? 'nobody yet' : '' })]));
}

// The rail's default summary reads the same counts, snapshotted at game-open
// rather than repainted live — a glance, not the editor.
export const countsFor = (slug) => counts.get(slug)?.players;

export async function loadCounts(slug) {
  const have = counts.get(slug);
  if (have && Date.now() - have.at < COUNTS_FRESH_MS) return;
  counts.set(slug, {
    players: have?.players ?? new Map(), holders: have?.holders ?? new Map(), joy: have?.joy ?? new Map(),
    chips: have?.chips ?? new Map(), trophy: have?.trophy ?? new Map(),
    stash: have?.stash ?? null, canPut: have?.canPut ?? false, said: have?.said ?? [], at: Date.now(),
  });
  const res = await api('GET', `/api/projects/${slug}/achievements`);
  if (!res.ok || !Array.isArray(res.body?.achievements)) return;
  const could = have?.canPut;
  const said = Array.isArray(res.body.moments) ? res.body.moments.filter((m) => typeof m === 'string') : [];
  counts.set(slug, {
    said,
    players: new Map(res.body.achievements.map((a) => [a.id, a.players])),
    holders: new Map(res.body.achievements.map((a) => [a.id, a.holders ?? []])),
    joy: new Map(res.body.achievements.map((a) => [a.id, a.joy ?? 0])),
    // The chips on it — its joy until fifty, and past that what raises the
    // trophy it has become.
    chips: new Map(res.body.achievements.map((a) => [a.id, a.chips ?? a.joy ?? 0])),
    trophy: new Map(res.body.achievements.map((a) => [a.id, a.trophy ?? null])),
    stash: res.body.stash ?? null,
    canPut: res.body.can_put === true,
    at: Date.now(),
  });
  paintCounts(slug);
  // Whether chips can go on is a control, not a number: an open row grows
  // or loses it, and only a render does that. The moments the code names are
  // a list in the form and a say in its checks, so the same — and only when
  // they are not the ones it had.
  const changed = could !== (res.body.can_put === true) || said.join() !== (have?.said ?? []).join();
  if (changed && S.slug === slug) render();
}

// Chips from the stash onto one achievement, for good (server/joy.js).
async function putChips(slug, a, chips) {
  const res = await api('POST', `/api/projects/${slug}/achievements/${encodePath(a.id)}/chips`, { chips });
  if (!res.ok) { say(problem(res, 'Could not put chips on that achievement.'), true); return; }
  const have = counts.get(slug);
  const was = have?.trophy.get(a.id) ?? null;
  if (have) {
    have.joy.set(a.id, res.body.joy);
    have.chips.set(a.id, res.body.chips ?? res.body.joy);
    have.trophy.set(a.id, res.body.trophy ?? null);
    have.stash = res.body.stash;
  }
  if (S.me) S.me.stash = res.body.stash;
  // A new trophy is the news; chips toward the next one are only chips.
  const said = res.body.trophy && res.body.trophy !== was
    ? `“${a.name}” is a ${res.body.trophy} trophy now, in the case of everybody who earns it.`
    : res.body.trophy
      ? `${chips} more ${chips === 1 ? 'chip is' : 'chips are'} on “${a.name}”.`
      : `“${a.name}” gives ${res.body.joy} joy now, to everybody who earns it.`;
  say(said);
  render();
  // Putting chips on, and making a trophy, are quests (quests.js): what one
  // pays is said after this, not over it.
  loadQuests(said);
}

// The tab's body: the form, or the reason there is not one.
export function renderAchievementsTab() {
  const st = S.achievements;
  const note = (...nodes) => [h('div', { class: 'pad hint muted' }, ...nodes)];
  if (!st) return note(h('p', { text: 'Reading the achievements…' }));
  if (st.grown) {
    return note(
      h('p', {
        text: st.missing
          ? `${st.grown} — npm run sweep gives it one.`
          : grownLine(st, ACHIEVEMENTS_FILE, 'achievements'),
      }),
      st.missing ? null : h('p', {}, h('button', {
        class: 'link', text: 'Show the text', onclick: () => chooseFile(ACHIEVEMENTS_FILE),
      })),
    );
  }
  // One editor for the file at a time: while its text is open under Files,
  // this one waits rather than saving over what is typed there.
  if (S.open?.path === ACHIEVEMENTS_FILE) {
    return note(h('p', {
      text: `${ACHIEVEMENTS_FILE} is open as text under Files. Close it there to change the achievements here.`,
    }));
  }
  return [h('div', { class: 'editor' }, ...renderAchievementsForm(st))];
}

function renderAchievementsForm(st) {
  const { model } = st;
  const { entries } = model;
  const slug = S.slug;
  const heard = momentsFor(slug);
  // Every moment there is to wait for: the ones the game's code names (read
  // off its files by the studio) and the ones this browser has heard it say.
  const said = counts.get(slug)?.said ?? [];
  const moments = [...new Set([...said, ...heard.keys()])];
  const checks = achievementChecks(model, heard, counts.get(slug)?.players, said);
  if (opened.slug !== slug) opened = { slug, index: null };
  countNodes = new Map();
  joyNodes = new Map();
  openNodes = null;
  loadCounts(slug);

  const ruleText = (a) => {
    if (!a.when) return 'from the code';
    const words = TESTS.find(([key]) => key === a.when.test)[1];
    if (a.when.test === 'any') return `${a.when.moment} happens`;
    if (a.when.test === 'times') return `${a.when.moment} happens ${a.when.value} times`;
    return `${a.when.moment} ${words} ${a.when.value}`;
  };
  // The checks about one row, for its marker.
  const own = (a) => checks.filter((c) => c.includes(a.name ? `“${a.name}”` : 'no name yet'));

  const whenRow = (a, i) => {
    const moment = field(`ach-moment-${i}`, a.when?.moment ?? '', 'a moment the game says', (e) => {
      const name = e.currentTarget.value.trim();
      const had = Boolean(a.when);
      if (!name) a.when = null;
      else if (a.when) a.when.moment = name;
      else a.when = { moment: name, test: 'any', value: undefined };
      commit(st);
      // A rule appearing or going is a shape change: the test box beside it
      // wakes or sleeps with it, and only a render does that.
      if (had !== Boolean(a.when)) render();
    }, { list: 'ach-moments' });
    const test = h('select', {
      id: `ach-test-${i}`,
      disabled: !a.when,
      onchange: (e) => {
        const key = e.currentTarget.value;
        a.when = { moment: a.when.moment, test: key, value: key === 'any' ? undefined : key === 'is' ? '' : 1 };
        commit(st);
        render();
      },
    }, TESTS.map(([key, words]) => {
      const option = h('option', { value: key, text: words });
      if (key === (a.when?.test ?? 'any')) option.selected = true;
      return option;
    }));
    const numeric = a.when && a.when.test !== 'is' && a.when.test !== 'any';
    // A half-typed number is never kept: it waits for the next keystroke, and
    // is put back to the rule's own when the field is left.
    const setValue = (e, leaving) => {
      const raw = e.currentTarget.value;
      if (numeric) {
        const n = Number(raw);
        if (raw.trim() === '' || !Number.isFinite(n)) {
          if (leaving) e.currentTarget.value = String(a.when.value);
          return;
        }
        a.when.value = n;
      } else {
        a.when.value = /^-?\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : raw;
      }
      commit(st);
    };
    const value = !a.when || a.when.test === 'any' ? null : h('input', {
      class: 'cfg-text ach-value',
      id: `ach-value-${i}`,
      type: numeric ? 'number' : 'text',
      step: numeric ? 'any' : null,
      placeholder: numeric ? 'a number' : 'a word or a number',
      oninput: (e) => setValue(e, false),
      onchange: (e) => setValue(e, true),
    });
    if (value) value.value = String(a.when.value);
    return h('div', { class: 'row ach-when' },
      h('span', { class: 'cfg-name mono', text: 'Happens when' }),
      moment, test, value);
  };

  // Its tags (tags.js): words the game makes up — "boss", "secret" — which a
  // game reading its player's trophies is told (Achievements.trophies()).
  // Each is the button that takes it off, and a field adds one. ⚠️ The field
  // is emptied as its word is taken, as the level editor's is: the redraw
  // takes the field away, and a browser then says it changed.
  const tagsRow = (a, i) => {
    const mine = a.tags ?? [];
    const add = (e) => {
      const tag = tagOf(e.currentTarget.value);
      e.currentTarget.value = '';
      if (!isTag(tag) || mine.includes(tag) || mine.length >= MAX_TAGS) return;
      a.tags = [...mine, tag];
      commit(st);
      render();
    };
    // Somebody who may not change the game reads them, with nothing to press.
    if (frozen()) {
      return mine.length ? h('div', { class: 'row wrap ach-tags-row' },
        h('span', { class: 'cfg-name mono', text: 'Tags' }),
        h('span', { text: mine.join(' · ') })) : null;
    }
    return h('div', { class: 'row wrap ach-tags-row' },
      h('span', { class: 'cfg-name mono', text: 'Tags' }),
      ...mine.map((tag) => h('button', {
        class: 'quiet tiny', text: `${tag} ✕`, title: `Take “${tag}” off`,
        onclick: () => { a.tags = mine.filter((t) => t !== tag); commit(st); render(); },
      })),
      mine.length >= MAX_TAGS ? null : h('input', {
        type: 'text', class: 'cfg-text ach-tag-field', id: `ach-tag-${i}`, maxlength: String(MAX_TAG),
        placeholder: 'A new tag', 'aria-label': 'A new tag for this achievement',
        onkeydown: (e) => { if (e.key === 'Enter') add(e); },
        onchange: add,
      }));
  };

  // What it gives, and — for one of a published game's editors with chips in
  // their stash — the way to raise it (server/joy.js). Chips stay where they
  // are put, so the words say so before a button is pressed.
  const joyRow = (a) => {
    const have = counts.get(slug);
    const gives = have?.joy.get(a.id) ?? 0;
    const on = have?.chips.get(a.id) ?? gives;
    const trophy = have?.trophy.get(a.id) ?? null;
    const note = (text) => h('span', { class: 'hint muted', text });
    const chipsWord = (n) => `${n} ${n === 1 ? 'chip' : 'chips'}`;
    const put = (n, text, and = '') => h('button', {
      class: 'quiet tiny', text,
      title: `Puts ${chipsWord(n)} on it from your stash${and}`,
      onclick: () => putChips(slug, a, n),
    });
    // Who may put chips here is the server's rule — an editor of a published
    // game — asked of the game as it is now, so pressing Publish opens this
    // row at once and not when the counts are next read. The stash is your
    // own row's, which a quest paying out moves while this page is open.
    const mayPut = have?.stash != null && S.project.published && S.project.mine;
    const stash = S.me?.stash ?? have?.stash ?? 0;
    let more = [];
    if (!a.id) {
      more = [note('Save it first, and then chips can go on it.')];
    } else if (!S.project.published) {
      more = [note('Publish to add joy')];
    } else if (mayPut && trophy) {
      // A trophy gives its fifty and no more: chips now go toward the next
      // one, a few at a time or all that is left of the way.
      const next = TROPHY_AT.find(([, at]) => at > on);
      if (!next) more = [note('It takes no more chips.')];
      else {
        const [name, at] = next;
        const left = at - on;
        more = [
          note(`${chipsWord(left)} to ${name}`),
          ...TROPHY_STEPS.filter((n) => n < left && n <= stash).map((n) => put(n, `+${n}`)),
          left <= stash ? put(left, `Make it ${name}`) : null,
          note(`${stash} in your stash`),
        ];
      }
    } else if (mayPut) {
      // The levels above where it is now that the stash can reach, each
      // putting on exactly the chips it takes to get there. The last is the
      // most joy there is, and the one that makes a trophy of it.
      const top = JOY_LEVELS.at(-1);
      const higher = JOY_LEVELS.filter((level) => level > gives);
      const reachable = higher.filter((level) => level - gives <= stash);
      more = reachable.length
        ? [
          note('Make it'),
          ...reachable.map((level) => put(level - gives, `${level} joy`,
            level === top ? ', and makes it a bronze trophy' : '')),
          note(`${stash} in your stash · they stay on it for good`),
        ]
        : [note(`${stash} in your stash — not enough for ${higher[0]} joy yet.`)];
    }
    // The number alone (Dann, 2026-12-27): what it means is in the words
    // under it, for whoever can change it. A trophy says which, beside it.
    const value = h('span');
    paintGives(value, gives);
    // Who holds it, once it has an id to be held by.
    const holders = h('ul', { class: 'ach-players' });
    paintHolders(holders, have?.holders.get(a.id));
    openNodes = a.id ? { id: a.id, joy: value, holders } : null;
    return [
      h('div', { class: 'row ach-joy-row' },
        h('span', { class: 'cfg-name mono', text: 'Joy' }),
        value,
        trophy ? h('span', { class: 'ach-trophy', text: trophyWords(trophy) }) : null),
      more.length ? h('div', { class: 'row wrap ach-chips-row' }, ...more) : null,
      a.id ? h('div', { class: 'row ach-players-row' },
        h('span', { class: 'cfg-name mono', text: 'Players' }),
        holders,
        // A link: it changes how the list reads, as the scoreboard's does.
        have?.holders.get(a.id)?.length ? h('button', {
          class: 'link', text: S.realNames ? 'Show aliases' : 'Show real names',
          onclick: () => { S.realNames = !S.realNames; render(); },
        }) : null) : null,
    ];
  };

  const card = (a, i) => {
    const isOpen = opened.index === i;
    const problems = own(a);
    const count = h('span', { class: 'hint muted ach-count', text: countText(counts.get(slug)?.players.get(a.id)) });
    if (a.id) countNodes.set(a.id, count);
    // What it gives whoever earns it, in gold: a number worth looking at.
    const joy = h('span');
    paintJoy(joy, counts.get(slug)?.joy.get(a.id), counts.get(slug)?.trophy.get(a.id));
    if (a.id) joyNodes.set(a.id, joy);
    const head = h('div', {
      class: 'ach-row',
      onclick: () => { opened.index = isOpen ? null : i; render(); },
    },
    h('span', { class: 'ach-icon', text: a.icon || '·' }),
    h('span', { class: `aname${a.name ? '' : ' muted'}`, text: a.name || '(no name yet)' }),
    problems.length ? h('span', { class: 'hint warn', text: '⚠', title: problems.join('\n') }) : null,
    h('span', { class: 'hint muted', text: ruleText(a) }),
    joy,
    count);
    if (!isOpen) return h('div', { class: 'ach-card' }, head);

    // A row like the ones over it (Dann, 2026-12-28): its small grey line of
    // code type was the one thing here dressed like nothing else.
    const idNode = [
      h('span', { class: 'cfg-name mono', text: 'Id' }),
      h('span', { class: a.id ? '' : 'muted', text: a.id || 'from the name, on Save' }),
    ];
    const body = h('div', { class: 'ach-open' },
      h('div', { class: 'row' },
        h('span', { class: 'cfg-name mono', text: 'Name' }),
        // As typed, and trimmed on Save: trimmed as it is typed, a render
        // landing just after a space would take the space.
        field(`ach-name-${i}`, a.name, 'What it is called', (e) => {
          a.name = e.currentTarget.value;
          commit(st);
        }, { maxlength: 60 })),
      h('div', { class: 'row' },
        h('span', { class: 'cfg-name mono', text: 'How to get it' }),
        field(`ach-how-${i}`, a.how, 'What a player does to earn it, in their words', (e) => {
          a.how = e.currentTarget.value;
          commit(st);
        }, { maxlength: 200 })),
      h('div', { class: 'row' },
        h('span', { class: 'cfg-name mono', text: 'Icon' }),
        field(`ach-icon-${i}`, a.icon, '🏆', (e) => { a.icon = e.currentTarget.value; commit(st); }, { maxlength: 8, class: 'cfg-text ach-icon-field' })),
      tagsRow(a, i),
      whenRow(a, i),
      h('p', {
        class: 'hint muted',
        text: moments.length
          ? `The game says: ${moments.join(' · ')}`
          : 'This game says no moments yet. Ask the builder to add some.',
      }),
      ...joyRow(a),
      h('div', { class: 'row' },
        ...idNode,
        h('div', { class: 'spacer' }),
        // Left out rather than greyed where it cannot be pressed: on a game
        // that is not yours to change, and on one that gives joy — chips put
        // on an achievement stay there for good, so the achievement does too
        // (decided 2026-10-05).
        frozen() ? null : (counts.get(slug)?.joy.get(a.id) ?? 0) > 0
          ? h('span', { class: 'hint muted', text: 'It gives joy, so it stays.' })
          : h('button', {
            class: 'quiet tiny danger ach-delete',
            onclick: () => {
              S.dialog = {
                kind: 'remove-achievement',
                name: a.name,
                players: counts.get(slug)?.players.get(a.id) ?? 0,
                remove: () => {
                  entries.splice(i, 1);
                  opened.index = null;
                  commit(st);
                },
              };
              render();
            },
          }, icon('trash', 14), 'Delete')));
    return h('div', { class: 'ach-card on' }, head, body);
  };

  return [
    h('div', { class: 'scroll cfg', 'data-scroll': 'cfg' },
      h('datalist', { id: 'ach-moments' },
        ...moments.map((name) => h('option', { value: name }))),
      // No heading of its own: Share's section says Achievements over it.
      ...entries.map(card),
      h('div', { class: 'row wrap' },
        h('button', {
          class: 'quiet tiny', text: '+ Add an achievement', disabled: frozen(),
          onclick: () => {
            entries.push({
              id: '', name: '', how: '', icon: '', when: null, tags: [],
            });
            opened.index = entries.length - 1;
            commit(st);
            render();
          },
        }),
        entries.length || frozen() ? null : makeAchievementsButton()),
      ...checks.map((say) => h('p', { class: 'hint warn', text: `⚠ ${say}` }))),
    // The way to the file itself, on the left, and nothing else until
    // something here has changed: a Save that cannot be pressed and a "Saved"
    // nobody asked for were two things to wonder about (Dann, 2026-12-27).
    // Save and its words are in the bar all the same, hidden, because
    // `commit` shows them without a render.
    h('div', { class: 'editor-bar row' },
      // Saves first: the text opening on the Files tab is the file on disk,
      // and what was typed here must not be a second, unsaved version of it.
      h('button', {
        class: 'link',
        // Somebody who may not change the game can still read it.
        text: frozen() ? 'Show the text' : 'Edit the achievements.js file directly',
        onclick: async () => {
          if (st.dirty && !(await saveAchievements())) return;
          await chooseFile(ACHIEVEMENTS_FILE);
        },
      }),
      h('div', { class: 'spacer' }),
      st.stale ? h('span', { class: 'hint warn', text: 'changed underneath — Save will ask' }) : null,
      h('span', {
        class: 'hint muted', id: 'ach-status', text: 'Not saved yet', hidden: !st.dirty,
      }),
      frozen() ? null : h('button', {
        class: 'filled', id: 'ach-save', text: 'Save', hidden: !st.dirty,
        onclick: () => saveAchievements(),
      })),
  ];
}
