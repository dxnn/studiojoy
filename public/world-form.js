// The world editor: config/bodies.js as the centre pane of a knock-it-down
// game. The canvas is one level's world — the game's own 960 × 600, drawn flat
// by the studio from the unsaved model: drag a thing to move it, drag the
// handle on the selected one to size it, drag the sling. Beside it a column
// with the levels, adding things, the list of what is there and the checks;
// the selected thing's own numbers — its kind, place, size and turn — open
// under its row. The model, the file writing, the geometry and the checks are
// world-editor.js; the drag plumbing is plan-canvas.js; the file, the bar and
// the levels' rows are plan-editor.js, shared with the track and the level;
// this is what is drawn, what a drag does, and the column beside it.
//
// Explicit Save, like the track's: a pile half-built is a level that falls
// down on its own, and Save is what puts the preview on the new pile. Unsaved
// edits are parked per game on the way out and put back on return while the
// file is still the one they were made on.

import {
  worldModel, worldText, worldChecks, worldShape, hitAt, handleOf, corners,
  addBody, moveBody, resizeBody, setAngle, setKind, setSize, removeBody, moveSling,
  addLevel, duplicateLevel, moveLevel, deleteLevel,
  KINDS, ROUND, WORLD, WORLD_FILE,
} from './world-editor.js';
import { h, inspector, fieldRow } from './dom.js';
import { S, render, frozen, more } from './main.js';
import { chooseFile } from './files.js';
import { planCanvas } from './plan-canvas.js';
import {
  planEditor, planColours, clampAt, levelParam, levelRows,
} from './plan-editor.js';

export { WORLD_FILE };

const PLAY_FILE = 'config/play.js';
// The interface's words for each kind, since a kid drops "a crate" and never
// "a body of kind box".
const LABELS = { box: 'Crate', block: 'Stone', ball: 'Ball', target: 'Target' };
const WHAT = {
  box: 'falls, stacks and gets knocked about',
  block: 'never moves — the ground, a ledge, a wall',
  ball: 'round, and it rolls',
  target: 'what the player knocks down',
};

/* State --------------------------------------------------------------------- */

// The file and everything around the canvas (plan-editor.js). A fresh read
// keeps the level the person was on and nothing chosen in it.
const plan = planEditor({
  key: 'world',
  file: WORLD_FILE,
  noun: 'world',
  verb: 'build',
  parse: worldModel,
  write: worldText,
  keep: ['selected', 'at'],
  fresh: (read, { at }) => {
    const model = { levels: read.levels, old: read.old };
    return { model, selected: null, at: clampAt(at, model) };
  },
});
export const loadWorld = () => plan.load();
export const parkWorld = () => plan.park();
export const worldChanged = () => plan.changed();
export const saveWorld = (opts) => plan.save(opts);
export const discardWorld = () => plan.discard();
const markUnsaved = () => plan.unsaved();

export const worldView = () => levelParam(S.world);

export function selectWorldLevel(n) {
  const st = S.world;
  if (!st?.model) return;
  st.at = clampAt(Number(n) - 1 || 0, st.model);
  st.selected = null;
}

/* Drawing ------------------------------------------------------------------- */

const FILL = { box: '#c98b4f', block: '#5b6178', ball: '#9aa3c7' };

function paint(ctx, px, st) {
  const { selected } = st;
  const model = st.model.levels[st.at];
  const c = planColours();
  ctx.fillStyle = c.deep;
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= WORLD.width; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD.height); ctx.stroke(); }
  for (let y = 0; y <= WORLD.height; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD.width, y); ctx.stroke(); }

  model.bodies.forEach((b, i) => {
    ctx.fillStyle = b.kind === 'target' ? c.accent : FILL[b.kind];
    ctx.beginPath();
    if (ROUND.has(b.kind)) ctx.arc(b.at[0], b.at[1], b.size, 0, Math.PI * 2);
    else corners(b).forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = px(i === selected ? 3 : 1.5);
    ctx.strokeStyle = i === selected ? '#fff' : 'rgba(0,0,0,0.5)';
    ctx.stroke();
    if (b.kind === 'target') {
      ctx.fillStyle = c.deep;
      ctx.beginPath();
      ctx.arc(b.at[0] - b.size * 0.35, b.at[1] - b.size * 0.2, b.size * 0.16, 0, Math.PI * 2);
      ctx.arc(b.at[0] + b.size * 0.35, b.at[1] - b.size * 0.2, b.size * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // The sling, as the game draws it: two posts and a fork.
  const [sx, sy] = model.sling;
  ctx.strokeStyle = c.primary;
  ctx.lineWidth = px(4);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy + 70);
  ctx.lineTo(sx, sy + 18);
  ctx.lineTo(sx - 14, sy - 4);
  ctx.moveTo(sx, sy + 18);
  ctx.lineTo(sx + 14, sy - 4);
  ctx.stroke();
  ctx.fillStyle = c.primary;
  ctx.beginPath();
  ctx.arc(sx, sy, px(9), 0, Math.PI * 2);
  ctx.fill();

  // The selected thing's size handle, a thumb's size on screen.
  const sel = model.bodies[selected];
  if (sel) {
    const [hx, hy] = handleOf(sel);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = c.deep;
    ctx.lineWidth = px(2);
    ctx.beginPath();
    ctx.arc(hx, hy, px(9), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

/* The editor ----------------------------------------------------------------- */

export function renderWorldEditor() {
  const instead = plan.note();
  if (instead) return instead;

  const st = S.world;
  // `model` is the level being built: the body and sling calls take one
  // world, and a level is exactly that.
  const all = st.model;
  const model = all.levels[st.at];
  const ro = frozen();
  const checks = worldChecks(model);
  const shape = worldShape(model);
  const go = (at) => {
    if (at === null) return;
    st.at = at;
    st.selected = null;
    render();
  };
  const changed = (at) => { markUnsaved(); go(at); };

  const { canvas } = planCanvas({
    world: WORLD,
    className: 'plan-canvas',
    readOnly: ro,
    paint: (ctx, px) => paint(ctx, px, st),
    press: (p) => {
      const hit = hitAt(model, p.x, p.y, 14 * p.scale, st.selected);
      if (!hit) {
        st.selected = null;
        render();
        return null;
      }
      if (hit.kind === 'body') st.selected = hit.index;
      // Held by the middle: the offset keeps a big block from jumping to put
      // its middle under the finger.
      const b = model.bodies[hit.index];
      const from = hit.kind === 'sling' ? model.sling : b.at;
      return { ...hit, dx: from[0] - p.x, dy: from[1] - p.y, moved: false };
    },
    drag: (d, p) => {
      if (d.kind === 'size') resizeBody(model, d.index, p.x, p.y);
      else if (d.kind === 'sling') moveSling(model, p.x + d.dx, p.y + d.dy);
      else moveBody(model, d.index, p.x + d.dx, p.y + d.dy);
      d.moved = true;
    },
    lift: (d) => {
      if (d.moved) markUnsaved();
      render();
    },
    remove: () => {
      if (st.selected === null || S.world !== st) return false;
      removeBody(model, st.selected);
      st.selected = null;
      markUnsaved();
      render();
      return true;
    },
  });

  // Dropped in the middle of the sky, where it is easy to see and falls
  // wherever the person drags it.
  const drop = (kind) => {
    st.selected = addBody(model, kind, WORLD.width / 2, WORLD.height / 3);
    markUnsaved();
    render();
  };

  const bodyRow = (b, i) => h('div', {
    class: `canvas-row${st.selected === i ? ' on' : ''}`,
    onclick: (e) => {
      if (e.target.closest('button, select, input')) return;
      st.selected = i;
      render();
    },
  },
  h('span', { class: 'label', text: LABELS[b.kind] }),
  h('span', { class: 'hint muted mono', text: `${b.at[0]}, ${b.at[1]}` }),
  ro ? null : more(`body:${i}`, [{
    text: 'Delete', danger: true,
    onPick: () => { removeBody(model, i); st.selected = null; markUnsaved(); render(); },
  }], { label: `More about this ${LABELS[b.kind].toLowerCase()}` }));

  // The levels, in the order they are played (plan-editor.js): what a row
  // says of one here is what is in it. A game made before levels has its own
  // code reading one world, so its file stays one until the builder moves
  // both onto levels (world-editor.js).
  const levels = levelRows(st, {
    menu: 'world-level',
    problems: (lv) => worldChecks(lv).length,
    about: (lv) => {
      const { things, targets } = worldShape(lv);
      return h('span', { class: 'hint muted', text: `${things} things · ${targets} 🎯` });
    },
    go,
    changed,
    ops: {
      add: addLevel, duplicate: duplicateLevel, move: moveLevel, remove: deleteLevel,
    },
    addTitle: 'A new level after this one: the ground and one target, ready to build on',
    only: all.old
      ? 'This game was made before Knock it down had levels, so it has one. Ask the builder to give it levels, and every one will be here.'
      : null,
  });

  const side = h('div', { class: 'plan-side scroll', 'data-scroll': 'world-side' },
    h('div', { class: 'section-label', text: 'Levels' }),
    ...levels,
    h('div', { class: 'section-label', text: 'Put in' }),
    ro ? null : h('div', { class: 'row wrap' }, ...KINDS.map((kind) => h('button', {
      class: 'quiet tiny', text: `+ ${LABELS[kind]}`, title: `A ${LABELS[kind].toLowerCase()}: ${WHAT[kind]}`, onclick: () => drop(kind),
    }))),
    h('p', {
      class: 'hint muted',
      text: `${shape.things} things · ${shape.targets} to knock down`,
    }),
    h('p', { class: 'hint muted', text: ro ? '' : 'Drag a thing to move it, and the white dot on the chosen one to size it. Drag the sling to move where shots come from. Delete takes the chosen one out.' }),
    h('div', { class: 'section-label', text: all.old ? 'In the world' : `In level ${st.at + 1}` }),
    // The chosen thing's own numbers open under its row (spec.md §6).
    ...model.bodies.map((b, i) => [bodyRow(b, i), st.selected === i ? bodyFields(st, model) : null]),
    h('div', { class: 'section-label', text: 'The sling' }),
    slingFields(model),
    checks.length ? h('div', { class: 'section-label', text: 'To look at' }) : null,
    ...checks.map((line) => h('p', { class: 'hint warn problem', text: `⚠ ${line}` })),
    h('p', { class: 'hint muted' },
      'How it plays — gravity, bounce, the sling, shots — is ',
      h('button', { class: 'link tiny', text: PLAY_FILE, onclick: () => chooseFile(PLAY_FILE) }),
      '.'));

  return plan.frame({
    canvas,
    side,
    tryTitle: all.old ? 'Save, then play this world under Play' : 'Save, then play this level and the ones after it under Play',
    // The template's State: playing this level, never built — which is what
    // makes Knock it down build it fresh. A game from before levels knows
    // none of that, so it starts at its start.
    tryState: () => (all.old ? null : { playing: true, at: st.at, started: false }),
  });
}

/* The chosen thing's fields, and the sling's ----------------------------------- */

const numField = (id, value, onchange) => {
  const input = h('input', {
    type: 'number', class: 'cfg-num', id, step: '1', disabled: frozen(),
    onchange: (e) => { onchange(Number(e.currentTarget.value)); markUnsaved(); render(); },
  });
  input.value = String(value);
  return input;
};

// Where shots come from, as numbers, for a sling dragged too near the edge to
// drag again — always there, since the sling is always in the world.
function slingFields(model) {
  return h('div', { class: 'row wrap' },
    fieldRow('Across', numField('world-sx', model.sling[0], (v) => moveSling(model, v, model.sling[1]))),
    fieldRow('Down', numField('world-sy', model.sling[1], (v) => moveSling(model, model.sling[0], v))));
}

// The chosen thing's own numbers, in place under its row (spec.md §6).
// ⚠️ Handed the editor's state, not only the level: taking the thing out
// clears the choice, and until 2026-12-28 that line named a `st` this
// function did not have — the crate went and nothing after it ran.
function bodyFields(st, model) {
  const ro = frozen();

  const b = model.bodies[st.selected];
  if (b) {
    const i = st.selected;
    const kindPick = h('select', {
      id: 'world-kind', disabled: ro,
      onchange: (e) => { setKind(model, i, e.currentTarget.value); markUnsaved(); render(); },
    }, KINDS.map((k) => {
      const o = h('option', { value: k, text: LABELS[k] });
      if (k === b.kind) o.selected = true;
      return o;
    }));
    const round = ROUND.has(b.kind);
    return inspector(LABELS[b.kind], WHAT[b.kind],
      fieldRow('What it is', kindPick),
      fieldRow('Across', numField('world-x', b.at[0], (v) => moveBody(model, i, v, b.at[1]))),
      fieldRow('Down', numField('world-y', b.at[1], (v) => moveBody(model, i, b.at[0], v))),
      round
        ? fieldRow('Size', numField('world-r', b.size, (v) => setSize(model, i, v)))
        : [
          fieldRow('Wide', numField('world-w', b.size[0], (v) => setSize(model, i, v, b.size[1]))),
          fieldRow('Tall', numField('world-h', b.size[1], (v) => setSize(model, i, b.size[0], v))),
          fieldRow('Turned', numField('world-angle', b.angle, (v) => setAngle(model, i, v))),
        ],
      ro ? null : h('button', {
        class: 'link tiny danger', text: `Take the ${LABELS[b.kind].toLowerCase()} out`,
        onclick: () => { removeBody(model, i); st.selected = null; markUnsaved(); render(); },
      }));
  }
  return null;
}
