// Tunables typed into a game's code by hand (server/agents/tunables.js): the
// four kinds that are never the shape of a drawing, in the lines a fire added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strayTunables, isGameCode, tunableNote } from '../server/agents/tunables.js';

test('a rate, a State value, a volume and a timer typed in by hand are caught', () => {
  const after = [
    'c.vy += 420 * dt;',
    'State.basketVX *= Math.max(0, 1 - dt * 8);',
    'State.flashTime = 0.6;',
    'State.reset({ lives: 3, score: 0 });',
    'Sound.play("laser", 0.4);',
    'setTimeout(next, 1500);',
  ].join('\n');
  assert.deepEqual(strayTunables('', after), after.split('\n'));
});

test('names, arithmetic, drawings and lines already there are not', () => {
  const before = 'x += 90 * dt;\n';
  const after = [
    'x += 90 * dt;',                          // the fire did not add it
    'fall += PLAY.FALL_SPEED * dt;',          // by name
    'State.score = 0;',                       // arithmetic
    'State.t += dt;',
    'pos += speed * dt * 0.5;',               // ½ is arithmetic
    'ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);', // the shape of a drawing
    'ctx.lineWidth = 3;',
    'Sound.play("laser");',                   // VOLUME's
    'Sound.play("hit", force);',              // worked out as it runs
    '// slows by 420 * dt',                   // a comment
    'say("420 * dt");',                       // a string
  ].join('\n');
  assert.deepEqual(strayTunables(before, after), []);
});

test("the game's own code is its js/, and the robot's numbers are the robot's", () => {
  assert.ok(isGameCode('js/game.js'));
  assert.ok(isGameCode('js/parts/flies.mjs'));
  assert.ok(!isGameCode('js/robot.js'));
  assert.ok(!isGameCode('config/play.js'));
  assert.ok(!isGameCode('index.html'));
});

test('the note names the lines, says where they go, and leaves the reply alone', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `js/game.js: x += ${i + 3} * dt;`);
  const note = tunableNote(lines);
  assert.match(note, /^\[studio\] /);
  assert.ok(note.includes('js/game.js: x += 3 * dt;'));
  assert.ok(!note.includes('x += 12 * dt'), 'eight are shown');
  assert.match(note, /…and 2 more like them\./);
  assert.match(note, /config\/play\.js unless another\s+file fits/);
  assert.match(note, /Your note above is what the person reads/);
});
