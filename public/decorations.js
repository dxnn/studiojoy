// The decoration challenge (server/decorations.js, spec/ §6): one tree,
// everybody's decorations on it. Draw up to five in the pixel editor's gear
// mode — a bauble, a star or a bell, every tool kept inside the shape — and
// each is joy the moment it is hung. Pressing one opens it: who made it, the
// joy it has brought them, and — for an admin — giving it more.
// The centre pane at /decorations, from the sidebar's row while the tree is up.

import { h } from './dom.js';
import {
  S, render, api, send, say, openProject, urlAs, problem,
} from './main.js';
import { pageBar } from './person.js';
import { renderDrawing, startDecorationDrawing, pictureBlob } from './drawing.js';
import { SHAPES, SIZE } from './decoration-shapes.js';

const A = { bauble: 'a bauble', star: 'a star', bell: 'a bell' };
const AWARDS = [5, 10, 20];

const pictureOf = (id) => `/api/decorations/${id}/picture`;

// Leaving whatever was open, the usual way, and arriving here — one step, so
// one Back undoes it. ⚠️ Returned all the way up: it opens a place (spec/ §17).
export async function openDecorations() {
  await urlAs('hold', () => openProject(null, { paint: false }));
  S.decorations = { data: null, drawing: null };
  // The studio's own colours: the game just left keeps its four to itself.
  S.look = {};
  S.narrowPane = 'chat';
  // The page at once, empty, and never the place's cards on the way to it.
  render();
  await loadDecorations();
}

async function loadDecorations() {
  const res = await api('GET', '/api/decorations');
  if (!S.decorations) return;
  if (res.ok) {
    S.decorations.data = res.body;
    S.me.joy = res.body.joy;
  } else say(problem(res, 'Could not open the tree.'), true);
  render();
}

// Leaving: a decoration half drawn is let go with the page.
export function closeDecorations() {
  if (!S.decorations) return;
  S.decorations = null;
  if (S.draw?.gear) { S.draw = null; S.palette = null; }
}

function startDrawing(shape) {
  S.decorations.drawing = { shape, name: '' };
  startDecorationDrawing(shape);
  render();
}

function stopDrawing() {
  S.decorations.drawing = null;
  S.draw = null;
  S.palette = null;
  render();
}

async function hangIt() {
  const drawing = S.decorations.drawing;
  // ⚠️ One at a time: a second press while the first was on its way hung the
  // same decoration twice — one of five, and none can be taken down.
  if (drawing.busy) return;
  if (!drawing.name.trim()) { say('Give it a name first.', true); return; }
  drawing.busy = true;
  const res = await send(`/api/decorations?shape=${drawing.shape}&name=${encodeURIComponent(drawing.name.trim())}`, {
    method: 'POST', headers: { 'content-type': 'image/png' }, body: await pictureBlob(S.draw.picture),
  });
  const answer = await res.json().catch(() => null);
  // Left while it was on its way: the tree it would be said on has gone.
  if (S.decorations?.drawing !== drawing) return;
  if (!res.ok) {
    drawing.busy = false;
    say(problem(res, answer?.error ?? 'Could not hang that.'), true);
    return;
  }
  stopDrawing();
  say(`“${answer.name}” is on the tree, and you have ${S.decorations.data.joy_each} more joy.`);
  await loadDecorations();
}

async function award(id, joy) {
  const res = await api('POST', `/api/decorations/${id}/award`, { joy });
  if (!res.ok) { say(problem(res, 'Could not give that.'), true); return; }
  await loadDecorations();
  // ⚠️ A new object, and only once the joy is here: main.js builds a dialog
  // once per S.dialog, so one swapped before the answer could be built on
  // the old number by any render in between, and never again.
  if (S.dialog?.kind === 'decoration') { S.dialog = { ...S.dialog }; render(); }
}

// The tree: a row for every row of it, one decoration in the first, two in
// the second, oldest at the top — so where one hangs never moves — and as
// many rows as it takes, four at least.
function tree(decorations) {
  let rows = 4;
  while (rows * (rows + 1) / 2 < decorations.length) rows += 1;
  const out = [];
  for (let r = 1, at = 0; r <= rows; at += r, r += 1) {
    out.push(h('div', { class: 'tree-row' }, ...decorations.slice(at, at + r).map((d) => h('button', {
      class: 'decoration',
      style: `width:${100 / rows}%`,
      title: `“${d.name}” by ${d.mine ? 'you' : d.maker} — press to open it`,
      onclick: () => { S.dialog = { kind: 'decoration', id: d.id }; render(); },
    }, h('img', { src: pictureOf(d.id), alt: d.name })))));
  }
  return h('div', { class: 'tree', style: `--rows:${rows}` }, h('div', { class: 'tree-rows' }, ...out), h('div', { class: 'tree-trunk' }));
}

export function renderDecorations() {
  const st = S.decorations;
  const d = st.data;
  const pane = (...kids) => h('div', { class: `pane chat wardrobe decorations${S.narrowPane === 'chat' ? ' show' : ''}` },
    pageBar(h('div', { class: 'title', text: 'The tree' }),
      d ? h('span', { class: 'wardrobe-joy', text: `${d.joy} joy` }) : null),
    ...kids);

  if (st.drawing) {
    // An id, so a render from somewhere else puts the caret back (spec/ §17).
    const name = h('input', {
      type: 'text', id: 'decoration-name', class: 'cfg-text gear-name-field', maxlength: '40',
      placeholder: 'What it is called', 'aria-label': 'Its name',
      oninput: (e) => { st.drawing.name = e.currentTarget.value; },
    });
    name.value = st.drawing.name;
    return pane(
      h('p', { class: 'hint pad', text: 'Draw inside the shape — outside it, nothing sticks.' }),
      h('div', { class: 'gear-drawing' },
        renderDrawing({
          bar: [
            name,
            h('button', { class: 'filled', text: 'Hang it on the tree', onclick: () => hangIt() }),
            h('button', { class: 'quiet tiny', text: 'Never mind', onclick: () => stopDrawing() }),
          ],
        })));
  }

  if (!d) return pane(h('p', { class: 'pad hint muted', text: 'Opening the tree…' }));

  const left = d.most - d.made;
  const making = !d.open
    ? h('p', { class: 'hint muted', text: 'The tree is put away until December.' })
    : left > 0
      ? h('div', { class: 'row wrap' },
        ...SHAPES.map((shape) => h('button', { text: `Draw ${A[shape]}`, onclick: () => startDrawing(shape) })),
        h('span', { class: 'hint muted', text: `${left} more to make — each one is ${d.joy_each} joy` }))
      : h('p', { class: 'hint muted', text: `You have made all ${d.most}. Happy Christmas!` });

  return pane(h('div', { class: 'scroll wardrobe-body', 'data-scroll': 'decorations' },
    making,
    tree(d.decorations)));
}

// One decoration's dialog, in dialogs.js's frame (`wrap`, `close`): big, who
// made it, the joy it has brought them, and an admin's way to give it more —
// to anybody's but their own, so those buttons are left out there.
export function decorationDialog(dialog, wrap, close) {
  const d = S.decorations?.data?.decorations.find((x) => x.id === dialog.id);
  if (!d) return wrap('It is not on the tree');
  return wrap(d.name,
    h('div', { class: 'gear-dialog' },
      h('img', { class: 'gear gear-big', src: pictureOf(d.id), alt: '', style: `width:${SIZE * 4}px` }),
      h('p', { class: 'hint muted', text: `${A[d.shape]} by ${d.mine ? 'you' : d.maker}` }),
      h('p', { class: 'wardrobe-joy', text: `${d.joy} joy` }),
      S.me.admin && !d.mine && !d.gone
        ? h('div', { class: 'row wrap' },
          h('span', { class: 'hint', text: `Give ${d.maker} more joy for it:` }),
          ...AWARDS.map((joy) => h('button', { text: `+${joy}`, title: `Give ${d.maker} ${joy} more joy`, onclick: () => award(d.id, joy) })))
        : null),
    h('div', { class: 'actions' }, h('button', { class: 'quiet', text: 'Done', onclick: close })));
}
