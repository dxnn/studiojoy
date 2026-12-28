// The config form, and the quiz form beside it, over the DOM stand-in. A
// write to anybody's game renders the whole studio, these forms included, so
// a field has to survive being rebuilt while somebody types in it: an id for
// render() to put the caret back by, and what was typed already in the open
// file (spec/ §17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { install, all } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S } = await import('../public/main.js');
const { parseConfigFile } = await import('../public/config-file.js');
const { renderConfigForm } = await import('../public/config-form.js');
const { renderQuizForm } = await import('../public/quiz-form.js');
const { quizModel } = await import('../public/quiz-editor.js');

const PLAY = `// How the ball moves.
const SPEED = 300; // how fast it rolls
const NAME = "Zoom"; // what it is called
const SPOTS = [{ x: 1, y: 2 }]; // where things start
`;

// The form as a render would build it from whatever the open file says now.
function form() {
  return renderConfigForm(parseConfigFile(S.open.content).decls);
}

function open(content) {
  S.project = { slug: 'ball', can_edit: true, archived: false, type: null, agents: [] };
  S.open = { path: 'config/play.js', content, dirty: false };
  return form();
}

const field = (nodes, id) => all(nodes).find((n) => n.attrs?.id === id);

function type(input, value) {
  input.value = value;
  input.handlers.get('input')({ currentTarget: input });
}

test('every field carries an id made from where its value sits', () => {
  const nodes = open(PLAY);
  for (const id of ['cfg.SPEED', 'cfg.NAME', 'cfg.SPOTS.0.x', 'cfg.SPOTS.0.y']) {
    assert.ok(field(nodes, id), `${id} is found again after a render`);
  }
});

test('a number is in the file as it is typed, so a rebuilt field still shows it', () => {
  type(field(open(PLAY), 'cfg.SPEED'), '35');
  assert.match(S.open.content, /const SPEED = 35;/);
  assert.equal(S.open.dirty, true);
  assert.equal(field(form(), 'cfg.SPEED').value, '35', 'a background render keeps what was typed');
});

test('a half-typed number writes nothing, and leaving puts the file\'s back', () => {
  const input = field(open(PLAY), 'cfg.SPEED');
  // What a number box reports for "1e" or "-" on the way to a number.
  type(input, '');
  assert.equal(S.open.content, PLAY);
  input.handlers.get('change')({ currentTarget: input });
  assert.equal(input.value, '300');
});

test('words are in the file as they are typed', () => {
  type(field(open(PLAY), 'cfg.NAME'), 'Zoom zoom');
  assert.match(S.open.content, /const NAME = "Zoom zoom";/);
  assert.equal(field(form(), 'cfg.NAME').value, 'Zoom zoom');
});

// An idle "Saved" over a greyed Save was a claim about nothing and a button
// that did nothing (2026-12-27): the bar says nothing about saving until
// something changed, and then says it where it is, without a render.
test('the bar says nothing about saving until something changed, and a reader has no Save', (t) => {
  const find = document.getElementById;
  t.after(() => { document.getElementById = find; });
  const nodes = open(PLAY);
  assert.equal(field(nodes, 'cfg-status').attrs.hidden, '');
  assert.equal(field(nodes, 'save-btn').attrs.hidden, '');
  assert.equal(field(nodes, 'save-btn').disabled, undefined, 'hidden, never greyed');
  assert.ok(!all(nodes).some((n) => n.textContent === 'Saved'));

  document.getElementById = (id) => field(nodes, id) ?? null;
  type(field(nodes, 'cfg.SPEED'), '35');
  assert.equal(field(nodes, 'cfg-status').hidden, false);
  assert.equal(field(nodes, 'cfg-status').textContent, 'Not saved yet');
  assert.equal(field(nodes, 'save-btn').hidden, false);
  assert.equal(field(form(), 'save-btn').attrs.hidden, undefined, 'and after a render too');

  // Somebody who may not save has no Save, changed or not.
  S.project.archived = true;
  assert.equal(field(form(), 'save-btn'), undefined);
});

// A slider beside every number: around the file's value, both ways round zero
// for a negative one, in that value's own steps (D2, 2026-11-30).
const slider = (nodes, id) => field(nodes, `${id}:slider`);

test('every number has a slider around its value, both ways for a negative one', () => {
  const nodes = open('const SPEED = 300;\nconst DRAG = 0.72;\nconst FALL = -5;\nconst NONE = 0;\n');
  const range = (id) => { const s = slider(nodes, id); return [s.min, s.max, s.step, s.value]; };
  assert.deepEqual(range('cfg.SPEED'), ['0', '600', '1', '300']);
  assert.deepEqual(range('cfg.DRAG'), ['0', '1.44', '0.01', '0.72']);
  assert.deepEqual(range('cfg.FALL'), ['-10', '10', '1', '-5'], 'zero in the middle');
  assert.deepEqual(range('cfg.NONE'), ['0', '10', '1', '0']);
});

test('a slider dragged is a number typed, and a number typed past its end widens it', () => {
  const nodes = open(PLAY);
  const s = slider(nodes, 'cfg.SPEED');
  s.value = '450.00000000000006';
  s.handlers.get('input')({ currentTarget: s });
  assert.match(S.open.content, /const SPEED = 450;/);
  assert.equal(field(nodes, 'cfg.SPEED').value, '450', 'the box follows, rounded to the step');

  type(field(nodes, 'cfg.SPEED'), '900');
  assert.deepEqual([s.min, s.max, s.value], ['0', '900', '900'], 'wider to fit');
  type(field(nodes, 'cfg.SPEED'), '-50');
  assert.deepEqual([s.min, s.max, s.value], ['-900', '900', '-50'], 'as far below zero as above');
  type(field(nodes, 'cfg.SPEED'), '2.5');
  assert.deepEqual([s.min, s.max, s.step], ['-900', '900', '0.1'], 'finer for a finer number, never narrower');
  type(field(nodes, 'cfg.SPEED'), '-');
  assert.equal(s.value, '2.5', 'a half-typed number leaves it where it was');
});

const QUIZ = fs.readFileSync(new URL('../public/game-templates/quiz/config/questions.js', import.meta.url), 'utf8');

test('a quiz field is in the file as it is typed, found again by its id', (t) => {
  S.project = { slug: 'quiz', can_edit: true, archived: false, type: 'quiz', agents: [] };
  S.open = { path: 'config/questions.js', content: QUIZ, dirty: false };
  // The form saves itself two seconds on; with nothing open by then it does not.
  t.after(() => { S.open = null; });
  const model = quizModel(QUIZ);
  const nodes = renderQuizForm(model);
  for (const id of ['quiz-ask-0', 'quiz-answer-0-0', 'quiz-counts-0-0', 'quiz-ending-0', 'quiz-tell-0']) {
    assert.ok(field(nodes, id), `${id} is found again after a render`);
  }
  type(field(nodes, 'quiz-ask-0'), 'A sunny Sunday?');
  assert.match(S.open.content, /ask: "A sunny Sunday\?"/);
  assert.equal(field(renderQuizForm(model), 'quiz-ask-0').value, 'A sunny Sunday?');
});
