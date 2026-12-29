// The tweaks beside the preview, over the DOM stand-in (spec/ §6, §17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, element, withClass, textOf, press, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
const root = install();

// The one file the tweaks read: a game's config/play.js.
const PLAY = `// How the game plays.
const PLAY = {
  LIVES: 3, // how many times you can be hit
};
`;
// A game with more numbers than anybody tries at once, in two files.
const MANY = `// How the game plays: the numbers to change first.
// Every one does something you can feel.

const PLAY = {
  // Moving
  SPEED: 4,
  JUMP: 9, // how high a jump goes
  GRAVITY: 30,

  // The rest
  LIVES: 3,
  COINS: 12,
  TIME: 60,
  BOSS: { HEALTH: 20, SPEED: 2 },
  NAME: "Rocky",
};
`;
const LOOK = `const LOOK = {
  GLOW: 6,
};
`;
// What the studio was told somebody chose, newest last.
const told = [];
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith('/tweaks/chosen')) {
    told.push(JSON.parse(init.body).chosen);
    return new Response(init.body, { headers: { 'content-type': 'application/json' } });
  }
  return {
    ok: true, status: 200, headers: new Headers(),
    text: async () => (!String(url).includes('/many/') ? PLAY : String(url).includes('look.js') ? LOOK : MANY),
  };
};

const { S } = await import('../public/main.js');
const { renderTweaks, tweakName } = await import('../public/tweaks.js');
const { headingOver } = await import('../public/config-file.js');

test('a number left is lit in place, not by a render that takes the button being pressed', async () => {
  S.project = {
    slug: 'tank', can_edit: true, archived: false, type: null, agents: [],
  };
  S.slug = 'tank';
  S.files = [{ path: 'config/play.js', mime: 'text/javascript', size: PLAY.length, text: true }];
  renderTweaks();
  // The file is read on the first render and the fields come on the next.
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  const field = all(renderTweaks()).find((n) => n.attrs.id === 'tweak.config/play.js.PLAY.LIVES');
  assert.ok(field, 'LIVES is a field');

  // A number is left by pressing something else — Save, Undo — and its change
  // arrives between that press and its release. A render then replaces the
  // button under the pointer, and the click never happens.
  const onScreen = element('div');
  root.replaceChildren(onScreen);
  field.value = '5';
  field.handlers.get('change')({ currentTarget: field });
  assert.equal(root.children[0], onScreen, 'leaving a number did not render');
});

// A slider is laid out around the file's own number, not the one being tried:
// drawn again with a tweak on, its range has not moved under the thumb.
test('a tweak\'s slider keeps the file\'s range, and starts where the tweak is', () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const lives = all(renderTweaks()).find((n) => n.attrs.id === 'tweak.config/play.js.PLAY.LIVES');
  lives.value = '5';
  lives.handlers.get('change')({ currentTarget: lives });
  const slider = all(renderTweaks()).find((n) => n.attrs.id === 'tweak.config/play.js.PLAY.LIVES:slider');
  assert.ok(slider, 'LIVES has a slider');
  assert.deepEqual([slider.min, slider.max, slider.value], ['0', '6', '5'], 'LIVES is 3 in the file and 5 tried');
});

/* Which ones are shown --------------------------------------------------------- */

// A game has dozens of numbers and a person is trying three: the panel shows
// the ones somebody chose (since 2026-12-28; it was every number of every
// file, each file a section to open).
const fields = (tree) => all(tree).filter((n) => n.tag === 'input' && n.attrs.id?.startsWith('tweak.') && !n.attrs.id.endsWith(':slider'))
  .map((n) => n.attrs.id.replace('tweak.config/', ''));
const button = (tree, said) => all(tree).find((n) => n.tag === 'button' && (textOf(n) === said || n.attrs['aria-label'] === said));
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

async function many() {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  S.project = {
    slug: 'many', can_edit: true, archived: false, type: null, agents: [],
  };
  S.slug = 'many';
  S.files = ['config/play.js', 'config/look.js', 'config/level.js', 'js/game.js']
    .map((path) => ({ path, mime: 'text/javascript', size: 100, text: true }));
  renderTweaks();
  await settle();
  return kept;
}

test('until somebody chooses, the panel shows the first six numbers of the play file', async () => {
  await many();
  const tree = renderTweaks();
  assert.deepEqual(fields(tree), [
    'play.js.PLAY.SPEED', 'play.js.PLAY.JUMP', 'play.js.PLAY.GRAVITY',
    'play.js.PLAY.LIVES', 'play.js.PLAY.COINS', 'play.js.PLAY.TIME',
  ]);
  assert.deepEqual(conventionBreaks(tree), []);
  assert.equal(withClass(tree, 'tweaks-head').length, 1);
  assert.equal(textOf(all(tree).find((n) => n.tag === 'h3')), 'Tweaks');
  // Nothing tried yet, so nothing to save or to put back.
  assert.equal(button(tree, 'Save them').attrs.hidden, '');
  assert.equal(button(tree, 'Reset all').attrs.hidden, '');
});

// A key is read as words, less the group it is in: a person says *Plank
// shake*, and the file says PLAY.PLANK_SHAKE.
test('a tweak goes by its key read as words', () => {
  for (const [at, name] of [
    [['PLAY', 'PLANK_SHAKE'], 'Plank shake'], [['GRAVITY'], 'Gravity'], [['SOUND', 'jumpSound'], 'Jump sound'],
    [['PLAY', 'BOSS', 'HEALTH'], 'Boss health'], [['SPEEDS', 2], '#3'], [['LOOK', 'rows', 0, 'tile-size'], 'Rows #1 tile size'],
  ]) assert.equal(tweakName(at), name);
  const tree = renderTweaks();
  assert.deepEqual(withClass(tree, 'cfg-name').map(textOf).slice(0, 2), ['Speed', 'Jump']);
  assert.equal(withClass(tree, 'cfg-group').length, 0, 'one list, with no groups in it');
});

// The comment over a run of values is the run's name: one line, standing
// alone. The words at the top of a file are about the file.
test('a comment over a run of values names the run', () => {
  const at = (needle) => MANY.indexOf(needle);
  assert.equal(headingOver(MANY, at('SPEED: 4')), 'Moving');
  assert.equal(headingOver(MANY, at('JUMP: 9')), null, 'only the first of the run is under it');
  assert.equal(headingOver(MANY, at('LIVES: 3')), 'The rest');
  assert.equal(headingOver(MANY, at('const PLAY')), null);
  assert.equal(headingOver('// one\n// two\nconst A = 1;', 16), null, 'two lines are prose, not a name');
  assert.equal(headingOver('const A = 1;\n// not over a gap\nconst B = 2;', 32), null);
});

test('Choose lists every value there is under the name of its run, a tick each, found by name; Done goes back to the chosen', async () => {
  await many();
  told.length = 0;
  press(button(renderTweaks(), 'Choose'));
  renderTweaks();
  await settle(); // the other files are read once they are needed
  let tree = renderTweaks();
  assert.equal(textOf(all(tree).find((n) => n.tag === 'h3')), 'Choose tweaks');
  assert.deepEqual(withClass(tree, 'section-label').map(textOf), ['Moving', 'The rest', 'Look'], 'a run each, and a file with none by its own name');
  const ticks = () => all(tree).filter((n) => n.tag === 'input' && n.attrs.type === 'checkbox');
  assert.equal(ticks().length, 10, 'every value: a word can be tried too');
  assert.deepEqual(ticks().map((n) => n.checked), [true, true, true, true, true, true, false, false, false, false]);
  // The run's name is said once, over it, and is not the first value's line.
  assert.ok(!withClass(tree, 'hint').some((n) => ['Moving', 'The rest'].includes(textOf(n))));
  assert.ok(withClass(tree, 'hint').some((n) => /how high/i.test(textOf(n))), 'a value keeps its own');
  assert.equal(ticks()[6].attrs['aria-label'], 'Show Boss health beside the game');
  assert.equal(ticks()[8].attrs['aria-label'], 'Show Name beside the game');
  assert.deepEqual(conventionBreaks(tree), []);

  // Found by any part of its name, the group it is in included — or by
  // what its line says about it.
  const box = all(tree).find((n) => n.attrs.id === 'tweaks-find');
  const find = (text) => { box.handlers.get('input')({ currentTarget: { value: text } }); tree = renderTweaks(); };
  find('how high');
  assert.deepEqual(fields(tree), ['play.js.PLAY.JUMP']);
  find('boss');
  assert.deepEqual(fields(tree), ['play.js.PLAY.BOSS.HEALTH', 'play.js.PLAY.BOSS.SPEED']);
  assert.deepEqual(withClass(tree, 'section-label').map(textOf), ['The rest'], 'still under its run');
  ticks()[0].handlers.get('change')({ currentTarget: { checked: true } });
  find('zz');
  assert.match(textOf(tree), /Nothing by that name\./);
  find('glow');
  ticks()[0].handlers.get('change')({ currentTarget: { checked: true } });

  press(button(renderTweaks(), 'Done'));
  tree = renderTweaks();
  assert.deepEqual(fields(tree).slice(-2), ['play.js.PLAY.BOSS.HEALTH', 'look.js.LOOK.GLOW']);
  assert.equal(fields(tree).length, 8);
  assert.equal(withClass(tree, 'section-label').length, 0, 'the chosen are one list');
  // ⚠️ Kept by the studio, for this person and this game — a file and the
  // path to the value — and never in the browser.
  assert.equal(told.length, 2);
  assert.deepEqual(told[1].slice(-2), [
    { path: 'config/play.js', at: ['PLAY', 'BOSS', 'HEALTH'] }, { path: 'config/look.js', at: ['LOOK', 'GLOW'] },
  ]);
  assert.deepEqual(S.project.tweaks_chosen, told[1]);
});

test('the chosen are what the studio says they are, and one whose value has left the file is skipped, not forgotten', async () => {
  await many();
  S.project.tweaks_chosen = [
    { path: 'config/look.js', at: ['LOOK', 'GLOW'] }, { path: 'config/play.js', at: ['PLAY', 'GONE'] },
    { path: 'config/play.js', at: ['PLAY', 'TIME'] },
  ];
  renderTweaks();
  await settle();
  const tree = renderTweaks();
  assert.deepEqual(fields(tree), ['play.js.PLAY.TIME', 'look.js.LOOK.GLOW']);
  told.length = 0;
  press(button(tree, 'Stop showing Time'));
  assert.deepEqual(told[0], [
    { path: 'config/look.js', at: ['LOOK', 'GLOW'] }, { path: 'config/play.js', at: ['PLAY', 'GONE'] },
  ], 'it may come back');
  // Chosen none is not the same as never having chosen.
  S.project.tweaks_chosen = [];
  assert.match(textOf(renderTweaks()), /None chosen\. Press Choose/);
});

test('in Choose, touching a tweak chooses it, and so does changing it', async () => {
  await many();
  told.length = 0;
  press(button(renderTweaks(), 'Choose'));
  renderTweaks();
  await settle();
  const row = (name) => withClass(renderTweaks(), 'pick').find((n) => textOf(withClass(n, 'cfg-name')[0]) === name);
  // Anywhere on it that is not a control of its own.
  const touch = (name, on) => row(name).handlers.get('click')({ target: { closest: () => on } });
  touch('Name', null);
  assert.deepEqual(told.at(-1).at(-1), { path: 'config/play.js', at: ['PLAY', 'NAME'] });
  touch('Name', null);
  assert.ok(!told.at(-1).some((c) => c.at.includes('NAME')), 'and touched again, lets it go');
  const before = told.length;
  touch('Name', {});
  assert.equal(told.length, before, 'its own field is its own');

  // A number tried is a number wanted beside the game.
  const health = all(row('Boss health')).find((n) => n.attrs.id === 'tweak.config/play.js.PLAY.BOSS.HEALTH');
  health.value = '50';
  health.handlers.get('change')({ currentTarget: health });
  assert.deepEqual(told.at(-1).at(-1), { path: 'config/play.js', at: ['PLAY', 'BOSS', 'HEALTH'] });
  // …and one already chosen is not chosen twice.
  const sent = told.length;
  health.value = '60';
  health.handlers.get('change')({ currentTarget: health });
  assert.equal(told.length, sent);

  // ⚠️ Let go while it is being tried — touched again, or unticked — it is
  // put back first: nothing stays changed out of sight.
  const changed = () => textOf(all(renderTweaks()).find((n) => n.attrs.id === 'tweaks-count'));
  assert.equal(changed(), '1 changed');
  touch('Boss health', null);
  assert.ok(!told.at(-1).some((c) => c.at.includes('HEALTH')));
  assert.equal(changed(), '');
  press(button(renderTweaks(), 'Done'));
});

// The set is a person's, on every device; what is being tried is one
// browser's. So another browser can drop a value this one has changed — and
// it stays beside the game here until it is put back, not ticked, not lost.
test('⚠️ a tweak being tried is beside the game whether it is chosen or not', async () => {
  await many();
  let tree = renderTweaks();
  const speed = all(tree).find((n) => n.attrs.id === 'tweak.config/play.js.PLAY.SPEED');
  speed.value = '7';
  speed.handlers.get('change')({ currentTarget: speed });
  S.project.tweaks_chosen = [{ path: 'config/play.js', at: ['PLAY', 'JUMP'] }]; // as the studio now says
  tree = renderTweaks();
  assert.deepEqual(fields(tree), ['play.js.PLAY.SPEED', 'play.js.PLAY.JUMP']);
  press(button(tree, 'Choose'));
  const ticks = all(renderTweaks()).filter((n) => n.tag === 'input' && n.attrs.type === 'checkbox');
  assert.deepEqual(ticks.slice(0, 2).map((n) => n.checked), [false, true], 'a tick says chosen, and it is not');
  press(button(renderTweaks(), 'Done'));
  // Dropped from the panel, it is put back, and gone.
  told.length = 0;
  press(button(renderTweaks(), 'Stop showing Speed'));
  assert.deepEqual(fields(renderTweaks()), ['play.js.PLAY.JUMP']);
  assert.equal(textOf(all(renderTweaks()).find((n) => n.attrs.id === 'tweaks-count')), '');
  assert.deepEqual(told[0], [{ path: 'config/play.js', at: ['PLAY', 'JUMP'] }]);
});

test('a chosen tweak says what it was, puts itself back, and can be taken off the panel', async () => {
  await many();
  let tree = renderTweaks();
  // What it was and the way back are in every row, shown while it is tried:
  // a number changed lights its row in place, with no render to add them.
  const shown = (cls) => withClass(tree, cls).filter((n) => n.attrs.hidden === undefined);
  assert.equal(withClass(tree, 'was').length, 6);
  assert.deepEqual(shown('was'), []);
  assert.deepEqual(shown('tweak-back'), []);
  const jump = () => all(tree).find((n) => n.attrs.id === 'tweak.config/play.js.PLAY.JUMP');
  const tryJump = () => { jump().value = '14'; jump().handlers.get('change')({ currentTarget: jump() }); };
  tryJump();
  tree = renderTweaks();
  assert.deepEqual(shown('was').map(textOf), ['was 9']);
  assert.deepEqual(shown('tweak-back').map((n) => n.attrs['aria-label']), ['Put Jump back']);
  assert.equal(textOf(all(tree).find((n) => n.attrs.id === 'tweaks-count')), '1 changed');
  assert.equal(button(tree, 'Save them').attrs.hidden, undefined);

  press(button(tree, 'Put Jump back'));
  tree = renderTweaks();
  assert.deepEqual(shown('was'), []);
  assert.equal(jump().value, '9');

  // ⚠️ Taken off while it is being tried, it is put back first: nothing
  // stays changed out of sight. And from the row as it was drawn *before*
  // the change, which is the row on screen (found in a browser: the button
  // remembered a value that was not yet tried, and put nothing back).
  tryJump();
  press(button(tree, 'Stop showing Jump'));
  tree = renderTweaks();
  assert.ok(!fields(tree).includes('play.js.PLAY.JUMP'));
  assert.equal(fields(tree).length, 5);
  assert.equal(textOf(all(tree).find((n) => n.attrs.id === 'tweaks-count')), '', 'and nothing is changed any more');
  for (const at of ['Speed', 'Gravity', 'Lives', 'Coins', 'Time']) press(button(renderTweaks(), `Stop showing ${at}`));
  assert.match(textOf(renderTweaks()), /None chosen\. Press Choose/);
});

test('a game that is not yours to change tries its tweaks and cannot save them', async () => {
  await many();
  S.project.can_edit = false;
  const tree = renderTweaks();
  assert.equal(button(tree, 'Save them'), undefined, 'left out, never greyed');
  assert.ok(button(tree, 'Choose'));
  S.project.can_edit = true;
});
