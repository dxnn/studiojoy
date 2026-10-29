// The wardrobe (ideas/dreams.md §6, server/gear.js): your avatar — hair, a
// head, a body and legs — and the gear to dress it in. Wear what you own; buy
// what other people made, for joy; and draw new pieces, three a week, in the
// pixel editor's gear mode, where every tool stays inside the slot's shape.
// It is also your own page (person.js), the one place it is changed: your
// alias, what you say about yourself and the colours it wears, and your joy
// and chips. Opened from your face and name in the sidebar's foot, from your
// row in the Crew tab, and at /wardrobe, so it is a place you can go back to.

import { h } from './dom.js';
import {
  S, render, api, send, say, openProject, urlAs, problem,
} from './main.js';
import {
  pageBar, publishedBy, gameLinks, openPerson,
} from './person.js';
import { lookFields } from './gallery.js';
import {
  SLOTS, FIGURE_STYLE, hasShape, placeStyle,
} from './gear-shapes.js';
import { avatarFigure, gearSrc, bareOf } from './avatar.js';
import {
  renderDrawing, startGearDrawing, pictureBlob, lightPaper, mirrorPicture,
} from './drawing.js';
import { loadPeople } from './people.js';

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
export async function openWardrobe() {
  // Leaving the game and arriving here are one step, so one Back undoes it.
  await urlAs('hold', () => openProject(null));
  S.wardrobe = {
    drawing: null, data: null, alias: null, looks: false,
  };
  S.narrowPane = 'chat';
  // Your page wears your colours, as somebody else's wears theirs.
  S.look = { ...(S.me.look ?? {}) };
  await loadWardrobe();
}

export async function loadWardrobe() {
  const res = await api('GET', '/api/gear');
  if (!S.wardrobe) return;
  if (res.ok) {
    S.wardrobe.data = res.body;
    Object.assign(S.me, { joy: res.body.joy, stash: res.body.stash });
  } else say(problem(res, 'Could not open the wardrobe.'), true);
  render();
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
  S.look = { ...res.body.look };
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

async function buy(piece) {
  const res = await api('POST', `/api/gear/${piece.id}/buy`);
  if (!res.ok) { say(problem(res, 'Could not buy that.'), true); return; }
  S.me.joy = res.body.joy;
  say(`“${piece.name}” is yours.`);
  await loadWardrobe();
}

function startDrawing(slot) {
  S.wardrobe.drawing = { slot, name: '', with: companions(slot) };
  startGearDrawing(slot);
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
    }, id || hasShape(s) ? h('img', { class: s, src: id ? gearSrc(id) : bareOf(s), alt: '' }) : null);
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

async function makeIt() {
  const { slot, name } = S.wardrobe.drawing;
  if (!name.trim()) { say('Give it a name first.', true); return; }
  const body = await pictureBlob(S.draw.picture);
  const res = await send(`/api/gear?slot=${slot}&name=${encodeURIComponent(name.trim())}`, {
    method: 'POST', headers: { 'content-type': 'image/png' }, body,
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok) { say(problem(res, answer?.error ?? 'Could not make that.'), true); return; }
  stopDrawing();
  say(`“${answer.name}” is in the wardrobe — yours, and everybody else's to buy.`);
  await loadWardrobe();
}

// One piece: its picture, its name, who made it.
const piece = (g, ...after) => h('div', { class: 'gear-piece' },
  h('img', { class: `gear ${g.slot}`, src: gearSrc(g.id), alt: '' }),
  h('span', { class: 'gear-name', text: g.name }),
  h('span', { class: 'hint muted', text: g.mine ? 'by you' : `by ${g.maker}` }),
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
    st.looks ? lookFields(S.me.look ?? {}, (look) => changeMe({ look })) : null);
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
            h('button', { class: 'filled', text: 'Put it in the wardrobe', onclick: () => makeIt() }),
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
        }, h('img', { class: `gear ${slot}`, src: gearSrc(g.id), alt: '' }), h('span', { text: g.name }))))
        : h('span', { class: 'hint muted', text: 'Nothing yet — draw one, or buy one below.' }));
  };

  const games = publishedBy(S.me.id);
  // The gear in the order it is yours: what you made, what you bought, and
  // then what you could buy.
  const body = h('div', { class: 'scroll wardrobe-body', 'data-scroll': 'wardrobe' },
    yourPage(st),
    h('p', {
      class: 'hint muted',
      text: 'Joy comes from earning achievements in published games — your own too. Chips are yours to put on your own games’ achievements, under Share: each chip is one joy for everybody who earns it. Ten more chips come every Monday, and your stash holds 50.',
    }),
    h('section', { class: 'wardrobe-you' },
      avatarFigure(data.wearing, { size: 'big' }),
      h('div', { class: 'col' }, ...SLOTS.map(wearRow))),

    games.length ? h('section', {}, h('h3', { text: 'Games you have published' }), gameLinks(games)) : null,

    h('section', {},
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
          data.joy >= data.price
            ? h('button', { class: 'quiet tiny', text: `Buy for ${data.price} joy`, onclick: () => buy(g) })
            : h('span', { class: 'hint muted', text: `${data.price} joy` }))))
        : h('p', { class: 'hint muted', text: 'Nothing here you do not already have — yet.' })));

  return pane(body);
}
