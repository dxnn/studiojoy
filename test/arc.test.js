// The arc of a game (public/arc.js, spec.md §6): the stamps per type and the
// checks the studio ticks from names alone. Pure, so held here without a
// screen — what the card and the preamble both read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCS, arcFor, checks, stepAt,
} from '../public/arc.js';

const facts = (paths, project = {}) => ({ files: paths.map((path) => ({ path })), project });

test('every arc is whole stamps in a fixed order, ending with somebody else and out', () => {
  for (const [type, arc] of Object.entries(ARCS)) {
    assert.ok(arc.length >= 5, `${type} has an arc worth walking`);
    for (const s of arc) {
      assert.ok(s.id && s.name && s.principle && s.makers, `${type}/${s.id} says what it is`);
      assert.ok(Array.isArray(s.checks) && Array.isArray(s.asks), `${type}/${s.id} has checks and asks`);
      for (const a of s.asks) assert.ok(a.label && a.text, `${type}/${s.id} asks in words`);
      for (const c of s.checks) {
        assert.ok(c.text && typeof c.test === 'function', `${type}/${s.id} checks in words`);
      }
    }
    assert.deepEqual(arc.slice(-2).map((s) => s.id), ['played', 'out'], `${type} ends the same way`);
    assert.equal(new Set(arc.map((s) => s.id)).size, arc.length, `${type} repeats no stamp`);
  }
});

test('a game with no type takes the arcade’s arc with the `what` stamp in front', () => {
  const blank = arcFor(null);
  assert.equal(blank[0].id, 'what');
  assert.deepEqual(blank.slice(1), ARCS.arcade);
  assert.equal(arcFor('quiz'), ARCS.quiz);
  assert.equal(arcFor('no-such-type')[0].id, 'what');
});

test('checks tick from the tree and the row, and nothing else', () => {
  // Answers only, never the words: what a check *says* is on the card and
  // belongs to public/arc.js alone, and that each one says something is held
  // once, above, for every arc.
  const [moves, loops, looks] = ARCS.arcade;
  assert.deepEqual(checks(moves, facts([])).map((c) => c.ok), [false, false]);
  assert.deepEqual(
    checks(moves, facts(['js/game.js', 'config/controls.js'])).map((c) => c.ok),
    [true, true],
  );
  assert.deepEqual(checks(loops, facts(['config/play.js'])).map((c) => c.ok), [true]);
  assert.deepEqual(
    checks(looks, facts(['config/words.js', 'icon.png'])).map((c) => c.ok),
    [true, false, true, false],
  );
  // Plain paths work too — the server hands the tree as strings.
  assert.equal(checks(loops, { files: ['config/play.js'], project: {} })[0].ok, true);
  const out = ARCS.arcade.at(-1);
  assert.deepEqual(
    checks(out, facts([], { published: true, scores_on: false })).map((c) => c.ok),
    [true, false],
  );
});

// The step a game is on (Dann, 2027-01-01: *smart enough to skip steps
// you've obviously done, like making a SPEC.md file*).
test('a game is moved past a step the tree says is done, and past no other', () => {
  const blank = arcFor(null);
  assert.equal(stepAt(blank, 0, facts([])), 0);
  assert.equal(stepAt(blank, 0, facts(['SPEC.md'])), 1, 'the spec is written, so the question is answered');
  // ⚠️ Only a stamp whose checks are the whole of it: a script and the
  // controls being there do not say it feels good.
  const moves = blank.findIndex((s) => s.id === 'moves');
  assert.equal(stepAt(blank, 0, facts(['SPEC.md', 'js/game.js', 'config/controls.js'])), moves);
  assert.deepEqual(Object.values(ARCS).flat().filter((s) => s.auto).map((s) => s.id).filter((id, i, all) => all.indexOf(id) === i), ['looks']);
  assert.equal(blank[0].auto, true);
  // One after another, and never past the end; what is held is never undone.
  const looks = ARCS.quiz.findIndex((s) => s.id === 'looks');
  const dressed = facts(['config/words.js', 'config/look.js', 'icon.png', 'hero.png']);
  assert.equal(stepAt(ARCS.quiz, looks, dressed), looks + 1);
  assert.equal(stepAt(ARCS.quiz, looks, facts(['config/words.js', 'icon.png'])), looks, 'half dressed is not dressed');
  assert.equal(stepAt(ARCS.quiz, 0, dressed), 0, 'a step ahead is not reached by skipping one that is a judgement');
  assert.equal(stepAt(ARCS.quiz, ARCS.quiz.length, dressed), ARCS.quiz.length);
  assert.equal(stepAt(ARCS.quiz, 99, dressed), ARCS.quiz.length);
  assert.equal(stepAt(ARCS.quiz, undefined, facts([])), 0);
});

// What the Wizard asks in its own voice (wizard.js): an ask that wants the
// person's words first ends on the place they go.
test('an ask with a question ends where the answer goes', () => {
  const asks = [...Object.values(ARCS).flat(), arcFor(null)[0]].flatMap((s) => s.asks);
  const wanting = asks.filter((a) => a.question);
  assert.ok(wanting.length >= 4);
  for (const a of asks) assert.equal(Boolean(a.question), a.text.endsWith(': '), a.label);
  assert.match(arcFor(null)[0].asks[0].question, /^Hey, tell me a little about the game/);
});

test('a stamp with nothing to tick says so by having no checks', () => {
  const fair = ARCS.arcade.find((s) => s.id === 'fair');
  assert.deepEqual(checks(fair, facts([])), []);
  assert.ok(fair.asks.length > 0, 'and still has something to ask for');
});
