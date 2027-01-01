// The wardrobe (ideas/dreams.md §6, server/gear.js): your avatar — hair, a
// head, a body and legs — and the gear to dress it in. Wear what you own; buy
// what other people made, for joy; and draw new pieces, five a week, in the
// pixel editor's gear mode, where every tool stays inside the slot's shape.
// Pressing a piece opens its own dialog: its versions, which one you keep,
// wearing it, buying it, and — yours — changing it, which is free.
// It is also your own page (person.js), the one place it is changed: your
// alias, what you say about yourself and the colours it wears, and your joy
// and chips. Opened from your face and name in the sidebar's foot, from your
// card on the Crew page, and at /wardrobe, so it is a place you can go back to.

import { h } from './dom.js';
import {
  S, render, api, send, say, openProject, urlAs, problem,
} from './main.js';
import {
  pageBar, publishedBy, gameLinks, openPerson,
} from './person.js';
import { pageLook } from './look.js';
import { lookFields } from './gallery.js';
import {
  SLOTS, SIZES, FIGURE_STYLE, hasShape, placeStyle,
} from './gear-shapes.js';
import { avatarFigure, gearSrc, bareOf } from './avatar.js';
import {
  renderDrawing, startGearDrawing, pictureBlob, lightPaper, mirrorPicture,
} from './drawing.js';
import { loadPeople } from './people.js';
import { signOut } from './places.js';
import { toPerson } from './person.js';
import {
  loadQuests, loadTrophies, questSection, trophyCase,
} from './quests.js';

const SLOT_WORDS = {
  hair: 'Hair', head: 'Head', body: 'Body', legs: 'Legs',
};
const ANOTHER = {
  hair: 'other hair', head: 'another head', body: 'another body', legs: 'other legs',
};
const DRAW_WORDS = {
  hair: 'Draw some hair', head: 'Draw a head', body: 'Draw a body', legs: 'Draw some legs',
};

// Leaving whatever game was open, the usual way, and arriving here.
// ⚠️ Returned all the way up: it opens a place (spec/ §17).
// `quests` is for somebody who asked to see their quests: every one of them
// open, and on screen (Dann, 2027-01-01).
export async function openWardrobe({ quests = false } = {}) {
  // Leaving the game and arriving here are one step, so one Back undoes it.
  await urlAs('hold', () => openProject(null, { paint: false }));
  S.wardrobe = {
    drawing: null, data: null, alias: null, looks: false, allQuests: quests,
  };
  S.narrowPane = 'chat';
  // Your page wears your colours, as somebody else's wears theirs.
  S.look = pageLook(S.me.look);
  // The page at once, empty, and never the place's cards on the way to it.
  render();
  await loadWardrobe();
  if (quests) document.querySelector('.wardrobe-body .quests')?.scrollIntoView?.({ block: 'start' });
}

export async function loadWardrobe() {
  const res = await api('GET', '/api/gear');
  if (!S.wardrobe) return;
  if (res.ok) {
    S.wardrobe.data = res.body;
    Object.assign(S.me, { joy: res.body.joy, stash: res.body.stash });
  } else say(problem(res, 'Could not open the wardrobe.'), true);
  render();
  // Your quests and your trophy case live on this page (quests.js). Asked
  // after the wardrobe has shown, and asking is what pays a quest done.
  loadQuests();
  loadTrophies();
}

// Leaving: a piece half drawn is let go with the wardrobe, and so are its
// colours.
export function closeWardrobe() {
  if (!S.wardrobe) return;
  S.wardrobe = null;
  S.look = {};
  if (S.draw?.gear) { S.draw = null; S.palette = null; }
}

// Your alias, words or colours: one door (PATCH /api/me), and what it
// answers is what the page shows.
async function changeMe(body) {
  const res = await api('PATCH', '/api/me', body);
  if (!res.ok) { say(problem(res, 'Could not change that.'), true); return false; }
  Object.assign(S.me, res.body);
  S.look = pageLook(res.body.look);
  render();
  return true;
}

async function wear(slot, id) {
  const res = await api('PUT', '/api/me/avatar', { [slot]: id });
  if (!res.ok) { say(problem(res, 'Could not put that on.'), true); return; }
  S.me.avatar = res.body;
  if (S.wardrobe?.data) S.wardrobe.data.wearing = res.body;
  // The crew list and the chat draw everybody from it, you included.
  await loadPeople();
  render();
}

// A piece's dialog (dialogs.js asks gearDialog for it): opened on the piece
// as you see it, and filled in once it has been read. ⚠️ main.js builds a
// dialog once per S.dialog, so every change to it is a new object.
// ⚠️ Returned all the way up: it opens a place (spec/ §17).
export async function openGear(id) {
  S.dialog = { kind: 'gear', id, piece: null, at: null, keep: false };
  render();
  await readGear(id);
}

const gearOpen = (id) => S.dialog?.kind === 'gear' && S.dialog.id === id;
function redrawGear(change = {}) {
  if (S.dialog?.kind !== 'gear') return;
  S.dialog = { ...S.dialog, ...change };
  render();
}

async function readGear(id) {
  const res = await api('GET', `/api/gear/${id}`);
  if (!gearOpen(id)) return;
  if (!res.ok) { S.dialog = null; say(problem(res, 'Could not open that piece.'), true); render(); return; }
  const { at } = S.dialog;
  const still = res.body.versions.some((v) => v.version === at);
  redrawGear({ piece: res.body, at: still ? at : res.body.shows });
}

// Bought: the version looked at is kept when it is not the newest, or when the
// box says to keep it; otherwise it is always the newest.
async function buy() {
  const { piece: g, at, keep } = S.dialog;
  const version = at !== g.version || keep ? at : null;
  const res = await api('POST', `/api/gear/${g.id}/buy`, { version });
  if (!res.ok) { say(problem(res, 'Could not buy that.'), true); return; }
  S.me.joy = res.body.joy;
  say(`“${g.versions.find((v) => v.version === at)?.name ?? g.name}” is yours.`);
  await Promise.all([loadWardrobe(), readGear(g.id)]);
}

async function pin(id, version) {
  const res = await api('PUT', `/api/gear/${id}/pin`, { version });
  if (!res.ok) { say(problem(res, 'Could not keep that one.'), true); return; }
  S.me.avatar = res.body.avatar;
  await loadPeople();
  await Promise.all([loadWardrobe(), readGear(id)]);
}

function startDrawing(slot) {
  S.wardrobe.drawing = { slot, name: '', with: companions(slot) };
  startGearDrawing(slot);
  render();
}

const toGear = () => document.getElementById('wardrobe-gear')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

// Changing a piece you made: the drawing starts as it is now, and saving it
// makes its next version.
async function startChanging(g) {
  const res = await send(gearSrc(g.id), {});
  const bitmap = res.ok ? await createImageBitmap(await res.blob()).catch(() => null) : null;
  if (!bitmap) { say('Could not open that piece to change it.', true); return; }
  S.dialog = null;
  S.wardrobe.drawing = {
    slot: g.slot, name: g.name, with: companions(g.slot), changing: g.id,
  };
  startGearDrawing(g.slot, bitmap);
  render();
}

// The other pieces the one being drawn is seen with: what you wear in each
// place, else somebody's piece for it at random, else the bare shape.
function companions(slot) {
  const { gear, wearing } = S.wardrobe.data;
  const out = {};
  for (const other of SLOTS.filter((s) => s !== slot)) {
    const choices = gear.filter((g) => g.slot === other);
    out[other] = wearing[other] ?? choices[Math.floor(Math.random() * choices.length)]?.id ?? null;
  }
  return out;
}

// The next piece for that place, everybody's in turn and then the bare shape.
function tryNext(slot) {
  const ids = [...S.wardrobe.data.gear.filter((g) => g.slot === slot).map((g) => g.id), null];
  const at = ids.indexOf(S.wardrobe.drawing.with[slot]);
  S.wardrobe.drawing.with[slot] = ids[(at + 1) % ids.length];
  render();
}

// The piece being drawn in its place on a figure, with the others around
// it, so where a neck or a waist meets the next piece shows while it is
// drawn. The live one is a canvas the editor copies the picture into as it
// paints (drawing.js, mirrorPicture). The others are pressed to try the
// next piece in that place — hair with nothing in it too, wherever the
// figure leaves it showing. On the paper the canvas has.
function inContext(st) {
  const { slot } = st.drawing;
  const { width, height } = S.draw.picture;
  const live = h('canvas', {
    class: slot, width, height, style: placeStyle(slot),
  });
  mirrorPicture(live);
  const other = (s) => {
    const id = st.drawing.with[s];
    const g = S.wardrobe.data.gear.find((x) => x.id === id);
    return h('button', {
      class: 'gear-try',
      style: placeStyle(s),
      title: `${g ? `“${g.name}”` : 'Nothing'} — press to try ${ANOTHER[s]}`,
      onclick: () => tryNext(s),
    }, id || hasShape(s) ? h('img', { class: s, src: id ? gearSrc(id, g?.shows) : bareOf(s), alt: '' }) : null);
  };
  return h('div', { class: 'gear-context' },
    h('div', { class: `avatar-figure context${lightPaper() ? ' paper-light' : ''}`, style: FIGURE_STYLE },
      SLOTS.map((s) => (s === slot ? live : other(s)))),
    h('span', { class: 'hint muted', text: 'Press the others to try them' }));
}

function stopDrawing() {
  S.wardrobe.drawing = null;
  S.draw = null;
  S.palette = null;
  render();
}

// A new piece, or — `changing` — a piece you made, as its next version.
// Exported for test/wardrobe.test.js.
export async function makeIt() {
  const { drawing } = S.wardrobe;
  const { slot, name, changing } = drawing;
  // ⚠️ One at a time, as the tree's is (decorations.js): a second press while
  // the first was on its way made the piece twice — two of the week's five.
  if (drawing.busy) return;
  if (!name.trim()) { say('Give it a name first.', true); return; }
  drawing.busy = true;
  const body = await pictureBlob(S.draw.picture);
  const named = encodeURIComponent(name.trim());
  const res = await send(changing ? `/api/gear/${changing}?name=${named}` : `/api/gear?slot=${slot}&name=${named}`, {
    method: changing ? 'PUT' : 'POST', headers: { 'content-type': 'image/png' }, body,
  });
  const answer = await res.json().catch(() => null);
  // Left while it was on its way: the page it would be said on has gone.
  if (S.wardrobe?.drawing !== drawing) return;
  if (!res.ok) {
    drawing.busy = false;
    say(problem(res, answer?.error ?? 'Could not make that.'), true);
    return;
  }
  stopDrawing();
  say(changing
    ? `“${answer.name}” is changed. Everybody who has it sees this one now, except anybody who kept an older one.`
    : `“${answer.name}” is in the wardrobe — yours, and everybody else's to buy.`);
  await loadWardrobe();
}

// One piece: its picture, its name, who made it, and the version you keep if
// you keep one. Pressed anywhere, it opens.
const piece = (g, ...after) => h('button', {
  class: 'gear-piece', title: `“${g.name}” — press to open it`, onclick: () => openGear(g.id),
},
h('img', { class: `gear ${g.slot}`, src: gearSrc(g.id, g.shows), alt: '' }),
h('span', { class: 'gear-name', text: g.name }),
h('span', { class: 'hint muted', text: g.mine ? 'by you' : `by ${g.maker}` }),
g.pinned ? h('span', { class: 'hint muted', text: `keeping version ${g.pinned}` }) : null,
...after);

async function saveAlias() {
  if (!await changeMe({ alias: S.wardrobe.alias })) return;
  S.wardrobe.alias = null;
  say(`Every scoreboard calls you ${S.me.alias} now.`);
}

// Your alias as the page's name, and ✎ to change it in place: the field
// opens where the name was, and the same row puts it back.
function titleRow(st) {
  if (st.alias === null) {
    return h('div', { class: 'wardrobe-title' },
      h('div', { class: 'title', text: `${S.me.alias}’s wardrobe` }),
      h('button', {
        class: 'icon tiny', text: '✎', title: 'Change your alias — the name every scoreboard shows',
        'aria-label': 'Change your alias',
        onclick: () => {
          st.alias = S.me.alias ?? '';
          render();
          document.getElementById('alias-field')?.focus();
        },
      }));
  }
  const field = h('input', {
    id: 'alias-field', class: 'alias-field', maxlength: '24', 'aria-label': 'Your alias',
    oninput: (e) => { st.alias = e.currentTarget.value; },
    onkeydown: (e) => {
      if (e.key === 'Enter') saveAlias();
      if (e.key === 'Escape') { st.alias = null; render(); }
    },
  });
  field.value = st.alias;
  return h('div', { class: 'wardrobe-title' }, field,
    h('button', { class: 'filled tiny', text: 'Save', onclick: () => saveAlias() }),
    h('button', { class: 'quiet tiny', text: 'Never mind', onclick: () => { st.alias = null; render(); } }));
}

// What the page says and wears: your words, saved as they are left and held
// while typed so a background render cannot take them, and the four colours
// behind a button that opens them under it.
function yourPage(st) {
  const about = h('textarea', {
    id: 'about-me', rows: 3, maxlength: 500, 'aria-label': 'About you',
    placeholder: 'A few words about you, for everybody in the studio to read',
    oninput: (e) => { st.about = e.currentTarget.value; },
    onchange: async (e) => { if (await changeMe({ about: e.currentTarget.value })) st.about = undefined; },
  });
  about.value = st.about ?? S.me.about ?? '';
  return h('section', { class: 'gallery-design' },
    about,
    h('div', { class: 'row wrap' },
      h('button', {
        class: `quiet tiny${st.looks ? ' on' : ''}`,
        text: st.looks ? 'Done with how it looks' : 'How your page looks',
        title: 'The colours everybody sees your page in',
        onclick: () => { st.looks = !st.looks; render(); },
      }),
      h('a', {
        class: 'hint', href: `/people/${S.me.id}`,
        onclick: (e) => { e.preventDefault(); return openPerson(S.me.id); },
        text: 'See it as everybody does',
      })),
    st.looks ? lookFields(() => S.me.look ?? {}, (look) => changeMe({ look })) : null);
}

export function renderWardrobe() {
  const st = S.wardrobe;
  const data = st.data;
  const pane = (...kids) => h('div', { class: `pane chat wardrobe${S.narrowPane === 'chat' ? ' show' : ''}` },
    pageBar(titleRow(st), data ? h('span', { class: 'wardrobe-joy', text: `${data.joy} joy · ${data.stash} chips` }) : null),
    st.alias === null ? null : h('p', {
      class: 'pad hint muted',
      text: 'Every scoreboard shows your alias instead of your name, and the games site never says your name at all. Anything but your real name — and nobody else can have the same one.',
    }),
    ...kids);

  if (st.drawing) {
    const { slot } = st.drawing;
    const name = h('input', {
      type: 'text', class: 'cfg-text gear-name-field', maxlength: '40', placeholder: 'What it is called',
      'aria-label': 'Its name',
      oninput: (e) => { st.drawing.name = e.currentTarget.value; },
    });
    name.value = st.drawing.name;
    return pane(
      h('p', {
        class: 'hint pad',
        text: hasShape(slot)
          ? `${SLOT_WORDS[slot]}: draw inside the shape — outside it, nothing sticks.`
          : `${SLOT_WORDS[slot]}: draw anywhere — it goes behind everything else.`,
      }),
      h('div', { class: 'gear-drawing' },
        renderDrawing({
          bar: [
            name,
            h('button', {
              class: 'filled', text: st.drawing.changing ? 'Save the change' : 'Put it in the wardrobe', onclick: () => makeIt(),
            }),
            h('button', { class: 'quiet tiny', text: 'Never mind', onclick: () => stopDrawing() }),
          ],
        }),
        inContext(st)));
  }

  if (!data) return pane(h('p', { class: 'pad hint muted', text: 'Opening the wardrobe…' }));

  const yours = data.gear.filter((g) => g.owned);
  const made = yours.filter((g) => g.mine);
  const bought = yours.filter((g) => !g.mine);
  const theirs = data.gear.filter((g) => !g.owned);
  const left = data.makes_a_week - data.made_this_week;

  // What you are wearing, and what else of yours could go in each place. The
  // piece worn is lit, because pressing it again takes it off.
  const wearRow = (slot) => {
    const worn = data.wearing[slot];
    const mine = yours.filter((g) => g.slot === slot);
    return h('div', { class: 'wear-row' },
      h('span', { class: 'cfg-name mono', text: SLOT_WORDS[slot] }),
      mine.length
        ? h('div', { class: 'row wrap' }, ...mine.map((g) => h('button', {
          class: `gear-pick${worn === g.id ? ' on' : ''}`,
          title: worn === g.id ? `Take off “${g.name}”` : `Wear “${g.name}”`,
          onclick: () => wear(slot, worn === g.id ? null : g.id),
        }, h('img', { class: `gear ${slot}`, src: gearSrc(g.id, g.shows), alt: '' }), h('span', { text: g.name }))))
        : h('span', { class: 'hint muted', text: 'Nothing yet — draw one, or buy one below.' }));
  };

  const games = publishedBy(S.me.id);
  // The gear in the order it is yours: what you made, what you bought, and
  // then what you could buy.
  const body = h('div', { class: 'scroll wardrobe-body', 'data-scroll': 'wardrobe' },
    yourPage(st),
    h('p', {
      class: 'hint muted',
      text: 'Chips come every Monday and from quests. Put them on your achievements, under Edit: fifty makes a trophy.',
    }),
    // Your rank and the quests nearest done (quests.js), then what you wear.
    // The two that are done on this very page say where on it (quests.js).
    questSection(st, {
      gear: left > 0 ? { title: 'Draw a head, here', go: () => startDrawing('head') } : { title: 'Your gear, further down', go: toGear },
      figure: { title: 'Your gear, further down', go: toGear },
      alias: {
        title: 'Your alias, at the top of this page',
        go: () => {
          st.alias ??= S.me.alias ?? '';
          render();
          const field = document.getElementById('alias-field');
          field?.scrollIntoView?.({ block: 'center' });
          field?.focus();
        },
      },
    }),
    h('section', { class: 'wardrobe-you' },
      avatarFigure(data.wearing, { size: 'big' }),
      h('div', { class: 'col' }, ...SLOTS.map(wearRow))),
    trophyCase(S.trophies, 'Your trophies'),

    games.length ? h('section', {}, h('h3', { text: 'Games you have published' }), gameLinks(games)) : null,

    h('section', { id: 'wardrobe-gear' },
      h('h3', { text: 'Gear you made' }),
      made.length ? h('div', { class: 'gear-grid' }, ...made.map((g) => piece(g))) : null,
      left > 0
        ? h('div', { class: 'row wrap' },
          ...SLOTS.map((slot) => h('button', { text: DRAW_WORDS[slot], onclick: () => startDrawing(slot) })),
          h('span', { class: 'hint muted', text: `${left} more this week — yours for nothing, and everybody else's to buy for ${data.price} joy` }))
        : h('p', { class: 'hint muted', text: `You have made ${data.makes_a_week} this week. More on Monday.` })),

    bought.length
      ? h('section', {},
        h('h3', { text: 'Gear you bought' }),
        h('div', { class: 'gear-grid' }, ...bought.map((g) => piece(g))))
      : null,

    h('section', {},
      h('h3', { text: 'Gear to buy' }),
      theirs.length
        ? h('div', { class: 'gear-grid' }, ...theirs.map((g) => piece(g,
          h('span', { class: 'hint muted', text: `${data.price} joy` }))))
        : h('p', { class: 'hint muted', text: 'Nothing here you do not already have — yet.' })),

    // Leaving is about you, so it is on your page — at its foot, where it
    // is not pressed by mistake. The search finds it too.
    h('div', { class: 'row wrap place-foot' },
      h('div', { class: 'spacer' }),
      h('button', { class: 'quiet', text: 'Sign out', onclick: signOut })));

  return pane(body);
}

// A piece's dialog, in dialogs.js's frame (`wrap`, `close`): the version being
// looked at, big; every version, when it has had more than one; and what you
// can do with it — wear it or take it off, keep the version you are looking
// at or always have the newest, buy it, or change it if you made it.
export function gearDialog(d, wrap, close) {
  const g = d.piece;
  if (!g) return wrap('Opening it…');
  const data = S.wardrobe?.data;
  const newest = g.version;
  const at = d.at;
  const shown = g.versions.find((v) => v.version === at) ?? g.versions[0];
  const who = g.mine ? 'you' : g.maker;
  const versionWord = (n) => (n === newest ? `version ${n}, the newest` : `version ${n}`);

  const picture = h('img', {
    class: `gear gear-big ${g.slot}`, src: gearSrc(g.id, at), alt: '',
    style: `width: ${SIZES[g.slot].width * 3}px`,
  });
  const versions = g.versions.length > 1
    ? h('div', { class: 'row wrap gear-versions' }, ...g.versions.map((v) => h('button', {
      class: `gear-pick${v.version === at ? ' on' : ''}`,
      title: `“${v.name}”, ${versionWord(v.version)}`,
      onclick: () => redrawGear({ at: v.version }),
    }, h('img', { class: `gear ${g.slot}`, src: gearSrc(g.id, v.version), alt: '' }), h('span', { text: `${v.version}` }))))
    : null;

  const worn = g.owned && (data?.wearing ?? S.me.avatar)?.[g.slot] === g.id;
  const actions = [];
  let line = null;
  if (g.mine) {
    actions.push(h('button', { text: 'Change it', title: 'Draw over it — free, and everybody who has it sees the change', onclick: () => startChanging(g) }));
  } else if (g.owned) {
    line = g.pinned === null
      ? `You always have the newest: when ${who} changes it, yours changes too.`
      : `You keep version ${g.pinned}, whatever ${who} does to it next.`;
    if (g.pinned !== null) actions.push(h('button', { text: 'Always have the newest', onclick: () => pin(g.id, null) }));
    if (g.pinned !== at) actions.push(h('button', { text: `Keep version ${at}`, onclick: () => pin(g.id, at) }));
  }
  if (g.owned) {
    actions.push(h('button', {
      class: worn ? '' : 'filled', text: worn ? 'Take it off' : 'Wear it',
      onclick: async () => { await wear(g.slot, worn ? null : g.id); redrawGear(); },
    }));
  }

  // Buying: an older version is kept as it is bought; the newest is kept only
  // when the box says so, and otherwise changes when its maker changes it.
  let buying = null;
  if (!g.owned) {
    const price = data?.price ?? 20;
    const joy = data?.joy ?? S.me.joy ?? 0;
    const keep = h('input', {
      type: 'checkbox', id: 'gear-keep', checked: d.keep,
      // Read by buy, and nothing to redraw: the box already shows it.
      onchange: (e) => { S.dialog.keep = e.currentTarget.checked; },
    });
    if (joy < price) {
      buying = h('p', { class: 'hint muted', text: `It is ${price} joy, and you have ${joy}.` });
    } else {
      buying = at === newest
        ? h('label', { class: 'row gear-keep' }, keep, h('span', { text: `Keep this version, even when ${who} changes it` }))
        : h('p', { class: 'hint muted', text: `You would keep version ${at}, whatever ${who} does to it next.` });
      actions.push(h('button', {
        class: 'filled',
        text: at === newest ? `Buy it for ${price} joy` : `Buy version ${at} for ${price} joy`,
        onclick: () => buy(),
      }));
    }
  }

  return wrap(shown.name,
    h('div', { class: 'gear-dialog' },
      picture,
      // Whoever made it is the way to their page, when it is not you.
      h('p', { class: 'hint muted' }, `${SLOT_WORDS[g.slot]} by `,
        g.mine ? who : toPerson(g.made_by, h('span', { text: who })), ` · ${versionWord(at)}`),
      versions,
      // Its level is its owner's own (server/gear.js): a number, so gold.
      g.owned ? h('p', { class: 'hint' },
        'Level ', h('span', { class: 'wardrobe-joy', text: `${g.level ?? 1}` }),
        h('span', { class: 'muted', text: ' — it goes up as you play together wearing it.' })) : null,
      line ? h('p', { class: 'hint', text: line }) : null,
      buying),
    h('div', { class: 'actions' }, h('button', { class: 'quiet', text: 'Done', onclick: close }), ...actions));
}
