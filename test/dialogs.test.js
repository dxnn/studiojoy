// What a dialog does with an answer it did not want (public/dialogs.js). A
// dialog that closes on a refusal has told somebody the thing was done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, textOf, press, fireWindow,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.requestAnimationFrame = () => 0;

const { S } = await import('../public/main.js');
const { dialogFor, DIALOGS } = await import('../public/dialogs.js');

const button = (tree, words) => all(tree).find((n) => n.tag === 'button' && textOf(n) === words);

/* The table ------------------------------------------------------------------ */

// A dialog is a function of what is being asked about and, if it places one
// itself, the Cancel button. ⚠️ One that uses either without taking it throws
// when it is opened and not before, and nothing else here would say so. A
// mention of the word anywhere in it counts, which errs towards taking it.
test('every dialog takes what it uses, and a kind nobody made is no dialog', () => {
  for (const [kind, make] of Object.entries(DIALOGS)) {
    const body = make.toString().replace(/^[^)]*\)/, '');
    if (/\bcancel\b/.test(body)) assert.equal(make.length, 2, `${kind} places cancel and is not handed it`);
    if (/\bd\b/.test(body)) assert.ok(make.length >= 1, `${kind} reads d and does not take it`);
  }
  // One dialog under two names, twice.
  assert.equal(DIALOGS['stop-sharing'], DIALOGS['new-link']);
  assert.equal(DIALOGS['edit-agent'], DIALOGS['new-agent']);
  // Asked by its own key only: `toString` is on every object and is no dialog.
  for (const kind of ['no-such-dialog', 'toString', 'constructor', undefined]) {
    assert.equal(dialogFor({ kind }), null, String(kind));
  }
});

// It ignored the answer to its DELETE and closed, so a helper the studio had
// refused to delete was gone from the dialog and still in every game.
test('a helper that could not be deleted is still asked about, and it is said', async () => {
  S.me = { id: 1, display_name: 'Dann' };
  S.agents = [{ id: 3, name: 'Pip' }];
  S.projects = [];
  S.project = null;
  S.dialog = { kind: 'delete-agent', agent: S.agents[0] };
  const asked = [];
  globalThis.fetch = async (url, opts = {}) => {
    asked.push(`${opts.method ?? 'GET'} ${url}`);
    return new Response(JSON.stringify({ error: 'only whoever made a helper can delete it' }), {
      status: 403, headers: { 'content-type': 'application/json' },
    });
  };

  await press(button(dialogFor(S.dialog), 'Delete helper'));
  assert.deepEqual(asked, ['DELETE /api/agents/3'], 'and the list is not read again as if it had worked');
  assert.equal(S.dialog?.kind, 'delete-agent', 'the question stays open');
  assert.equal(S.banner.bad, true);
  assert.match(S.banner.message, /only whoever made a helper/);
  S.dialog = null;
});

/* Escape --------------------------------------------------------------------- */

// It closed the ··· menu and nothing else, so a dialog had two ways out and
// the keyboard had neither. It is a press on what is behind the dialog, so a
// dialog that ever minds being put away minds this the same.
test('Escape puts a dialog away, after a menu in front of it', () => {
  game();
  const open = () => {
    S.dialog = { kind: 'delete-file', path: 'js/game.js' };
    const tree = dialogFor(S.dialog);
    document.querySelector = (sel) => (sel === '.backdrop' ? tree : null);
  };
  const escape = (more = {}) => fireWindow('keydown', { key: 'Escape', ...more });

  open();
  fireWindow('keydown', { key: 'Enter' });
  assert.equal(S.dialog?.kind, 'delete-file', 'no other key');
  escape({ isComposing: true });
  assert.equal(S.dialog?.kind, 'delete-file', 'nor one that is finishing a character');
  escape();
  assert.equal(S.dialog, null);

  // A menu is in front of it, and goes first.
  open();
  S.menu = 'file:js/game.js';
  escape();
  assert.equal(S.menu, null);
  assert.equal(S.dialog?.kind, 'delete-file');
  escape();
  assert.equal(S.dialog, null);
  document.querySelector = () => null;
});

/* A new project -------------------------------------------------------------- */

// One dialog for the three kinds, told which by `what` — the kind the server
// is sent, where it used to be two flags and their absence. ⚠️ And a game is
// always sent `design: true`: a template and a scheme are Make it's to choose
// and the route refuses both (spec/ §6), so this is the one way a game starts.
test('New game, New chat and New gallery are one dialog, told which by `what`', async () => {
  S.me = { id: 1, display_name: 'Dann' };
  S.projects = [];
  S.project = null;
  const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    sent.push([`${opts.method} ${url}`, JSON.parse(opts.body)]);
    return new Response(JSON.stringify({ error: 'that name is taken' }), {
      status: 409, headers: { 'content-type': 'application/json' },
    });
  };
  for (const [what, title, go, body] of [
    ['game', 'New game', 'Start designing', { name: 'Zap', kind: 'game', design: true }],
    ['chat', 'New chat', 'Make it', { name: 'Zap', kind: 'chat' }],
    ['gallery', 'New gallery', 'Make it', { name: 'Zap', kind: 'gallery' }],
  ]) {
    S.dialog = { kind: 'new-project', what };
    const tree = dialogFor(S.dialog);
    assert.equal(textOf(all(tree).find((n) => n.tag === 'h2')), title);
    all(tree).find((n) => n.tag === 'input').value = ' Zap ';
    await press(button(tree, go));
    assert.deepEqual(sent.pop(), ['POST /api/projects', body]);
    assert.equal(S.dialog?.kind, 'new-project', 'a refusal leaves it open');
    assert.equal(textOf(withClass(tree, 'error')[0]), 'that name is taken');
  }
  S.dialog = null;
});

/* A question with one answer ------------------------------------------------- */

// Nine dialogs are one shape (`ask`): what it will mean, Cancel, and the
// button that does it — crimson where something goes, the studio's own where
// nothing is lost. Pressed, the question goes first and the doing after.
// ⚠️ Every red thing asks first (Dann, 2027-01-01). One with a question of
// its own ends on an ellipsis and opens it; any other red item of a ··· is
// asked about in the one dialog every such item shares (main.js, `sure`), so
// a new red item cannot forget to.
test('⚠️ a red item of a ··· asks first, in one dialog, and does nothing until it is answered', async () => {
  const { more, sure } = await import('../public/main.js');
  S.project = { slug: 'tank', kind: 'game', can_edit: true };
  let gone = 0;
  let renamed = 0;
  let asked = 0;
  S.menu = 'thing';
  const menu = more('thing', [
    { text: 'Rename', onPick: () => { renamed += 1; } },
    { text: 'Delete', danger: true, title: 'Take it out of the story', onPick: () => { gone += 1; } },
    { text: 'Delete…', danger: true, onPick: () => { asked += 1; } },
    { text: 'Hide', danger: true, title: 'Hide\nstays here\nnothing is lost', onPick: () => {} },
  ]);
  const item = (words) => all(menu).find((n) => n.tag === 'button' && textOf(n) === words);
  // A plain item does what it does, and one with a question of its own
  // opens it, as before.
  press(item('Rename'));
  press(item('Delete…'));
  assert.deepEqual([renamed, asked, S.dialog], [1, 1, null]);

  press(item('Delete'));
  assert.equal(gone, 0, 'not until it is answered');
  assert.equal(S.dialog.kind, 'sure');
  let tree = dialogFor(S.dialog);
  assert.equal(textOf(all(tree).find((n) => n.tag === 'h2' || n.tag === 'h3')), 'Delete?');
  assert.deepEqual(all(tree).filter((n) => n.tag === 'p').map(textOf), ['Take it out of the story'], 'what it will mean');
  assert.deepEqual(all(tree).filter((n) => n.tag === 'button').map((b) => [b.className, textOf(b)]),
    [['quiet', 'Cancel'], ['danger', 'Delete']]);
  // Cancel: nothing happened.
  press(button(tree, 'Cancel'));
  assert.deepEqual([S.dialog, gone], [null, 0]);
  // Yes: it closes, and then it is done.
  press(item('Delete'));
  await press(button(dialogFor(S.dialog), 'Delete'));
  assert.deepEqual([S.dialog, gone], [null, 1]);

  // A hover's three lines are not a sentence: the dialog says the name alone.
  press(item('Hide'));
  tree = dialogFor(S.dialog);
  assert.equal(all(tree).filter((n) => n.tag === 'p').length, 0);
  S.dialog = null;

  // The same question for a red button that is in no menu.
  sure('Take the crate out', () => { gone += 1; }, 'It goes from this level.');
  assert.deepEqual([S.dialog.kind, S.dialog.text, S.dialog.words], ['sure', 'Take the crate out', 'It goes from this level.']);
  await press(button(dialogFor(S.dialog), 'Take the crate out'));
  assert.equal(gone, 2);
  S.menu = null;
});

test('a confirm is its sentences, Cancel and one button; pressed, it closes and then does it', async () => {
  const asked = game();
  const shape = (d) => {
    S.dialog = d;
    const tree = dialogFor(d);
    const buttons = all(tree).filter((n) => n.tag === 'button');
    return { tree, said: all(tree).filter((n) => n.tag === 'p').map((n) => n.className), buttons };
  };

  const file = shape({ kind: 'delete-file', path: 'js/game.js' });
  assert.deepEqual(file.buttons.map((b) => [b.className, textOf(b)]), [['quiet', 'Cancel'], ['danger', 'Delete it']]);
  assert.deepEqual(file.said, [''], 'one plain sentence');
  await press(file.buttons[1]);
  assert.equal(S.dialog, null);
  assert.deepEqual([asked[0].method, asked[0].url], ['DELETE', '/api/projects/tank/files/js/game.js']);

  // Nothing is lost by bringing a version back, so it is not crimson.
  const back = shape({ kind: 'rollback', short: 'abc1234', sha: 'abc' });
  assert.deepEqual(back.buttons.map((b) => b.className), ['quiet', 'filled']);
  assert.deepEqual(back.said, ['', '']);
  S.dialog = null;

  // A hint is the small one, and the answer may be the caller's own.
  let removed = 0;
  const gone = shape({ kind: 'remove-achievement', name: 'Frog friend', players: 2, remove: () => { removed += 1; } });
  // ⚠️ It said "2 players have have already earned" until 2026-12-29.
  assert.match(textOf(gone.tree), /2 players have already earned this achievement\./);
  assert.match(textOf(shape({ kind: 'remove-achievement', name: '', players: 1, remove() {} }).tree), /One player has already earned/);
  await press(gone.buttons[1]);
  assert.equal(removed, 1);
  assert.equal(S.dialog, null);

  // Archive asks the studio after the question has gone, so a second press
  // has nothing to land on; refused, it says so and the game is as it was.
  asked.length = 0;
  const archive = shape({ kind: 'archive' });
  assert.deepEqual(archive.said, ['', 'hint muted']);
  globalThis.fetch = async (url, opts = {}) => {
    asked.push({ method: opts.method, url });
    return new Response(JSON.stringify({ error: 'a published game cannot be archived' }), {
      status: 409, headers: { 'content-type': 'application/json' },
    });
  };
  await press(archive.buttons[1]);
  assert.deepEqual(asked, [{ method: 'POST', url: '/api/projects/tank/archive' }]);
  assert.equal(S.dialog, null);
  assert.match(S.banner.message, /published game cannot be archived/);
  assert.notEqual(S.project.archived, true);
});

/* Naming a file -------------------------------------------------------------- */

// Rename, Duplicate and Upload name a file the same way (`nameField`): the
// name alone in the box, its folder before it and its ending after it shown
// but fixed, and one link that opens the box up to the whole path.

const inputs = (tree) => all(tree).filter((n) => n.tag === 'input');
const fixed = (tree) => withClass(tree, 'fixed').map(textOf);
const type = (input, text) => { input.value = text; input.handlers.get('input')?.(); };
const link = (tree) => withClass(tree, 'link')[0];

// A game with two files, and every request the dialog makes written down.
function game() {
  S.me = { id: 1, display_name: 'Dann' };
  S.slug = 'tank';
  S.project = { slug: 'tank', kind: 'game', name: 'Tank', can_edit: true };
  S.projects = [];
  S.files = [{ path: 'assets/hero.png' }, { path: 'js/game.js' }];
  S.open = null;
  const asked = [];
  globalThis.fetch = async (url, opts = {}) => {
    asked.push({ method: opts.method ?? 'GET', url, body: typeof opts.body === 'string' ? JSON.parse(opts.body) : null });
    return new Response(JSON.stringify({ files: S.files }), { status: 200, headers: { 'content-type': 'application/json', etag: '"1"' } });
  };
  return asked;
}

test('renaming a file asks for the name alone, its folder and its ending fixed around it', async () => {
  const asked = game();
  S.dialog = { kind: 'rename-file', path: 'assets/hero.png' };
  const tree = dialogFor(S.dialog);
  const [box] = inputs(tree);
  const rename = button(tree, 'Rename it');
  assert.equal(box.value, 'hero');
  assert.deepEqual(fixed(tree), ['assets/', '.png']);
  assert.equal(textOf(all(tree).find((n) => n.tag === 'label')), 'New name');
  assert.equal(textOf(link(tree)), 'Change the folder or the ending too');
  assert.equal(rename.disabled, true, 'the name it has is not a new one');

  // The ending typed anyway is not doubled.
  type(box, 'villain.PNG');
  assert.equal(rename.disabled, false);
  await press(rename);
  assert.deepEqual(asked[0], {
    method: 'POST', url: '/api/projects/tank/files/move', body: { from: 'assets/hero.png', to: 'assets/villain.png' },
  });
  assert.equal(S.dialog, null);
});

test('one link opens a name up to its whole path, and the name carries across both ways', () => {
  game();
  S.dialog = { kind: 'rename-file', path: 'assets/hero.png' };
  const tree = dialogFor(S.dialog);
  const [box] = inputs(tree);
  type(box, 'villain');
  press(link(tree));
  assert.equal(box.value, 'assets/villain.png', 'the whole of it, as it stood');
  assert.deepEqual(fixed(tree), ['', '']);
  assert.equal(textOf(all(tree).find((n) => n.tag === 'label')), 'New name (use / for folders)');
  assert.equal(textOf(link(tree)), 'Just the name');
  assert.equal(box.focused, true);

  // Somewhere else, with another ending: closed again, those are the fixed ones.
  type(box, 'art/boss.gif');
  press(link(tree));
  assert.equal(box.value, 'boss');
  assert.deepEqual(fixed(tree), ['art/', '.gif']);
  assert.equal(textOf(link(tree)), 'Change the folder or the ending too');

  // An empty box opened up is the name the file has.
  type(box, '');
  assert.equal(button(tree, 'Rename it').disabled, true, 'nothing typed is no name');
  press(link(tree));
  assert.equal(box.value, 'assets/hero.png');
  S.dialog = null;
});

test('a duplicate starts on a name nothing has, and switching where it goes starts the name again', async () => {
  const asked = game();
  S.files.push({ path: 'assets/hero-copy.png' });
  S.projects = [{ slug: 'kart', name: 'Kart', kind: 'game', can_edit: true }];
  S.dialog = { kind: 'duplicate-file', path: 'assets/hero.png' };
  const tree = dialogFor(S.dialog);
  const [where] = all(tree).filter((n) => n.tag === 'select');
  const box = inputs(tree).find((n) => n.attrs['aria-label'] === 'Name for the duplicate');
  const make = button(tree, 'Duplicate it');
  const label = () => textOf(all(tree).filter((n) => n.tag === 'label').find((n) => /^(Call it|Name it)/.test(textOf(n))));
  assert.equal(box.value, 'hero-copy-2', 'counted past the copy already there');
  assert.deepEqual(fixed(tree), ['assets/', '.png']);
  assert.equal(label(), 'Call it');
  assert.equal(make.disabled, false);

  // Opened up, then sent somewhere else: the name is the file's own again,
  // in pieces — a second game has no hero.png to collide with.
  press(link(tree));
  assert.equal(box.value, 'assets/hero-copy-2.png');
  assert.equal(label(), 'Name it (use / for folders)');
  where.value = 'game';
  where.handlers.get('change')();
  assert.equal(box.value, 'hero');
  assert.deepEqual(fixed(tree), ['assets/', '.png']);
  assert.equal(textOf(link(tree)), 'Change the folder or the ending too');
  assert.equal(make.disabled, false, 'the same name is fine in another game');

  // Back here, its own name is not a duplicate's.
  where.value = 'here';
  where.handlers.get('change')();
  assert.equal(box.value, 'hero-copy-2');
  type(box, 'hero');
  assert.equal(make.disabled, true);
  type(box, 'hero-two');
  await press(make);
  assert.deepEqual(asked[0], {
    method: 'POST', url: '/api/projects/tank/files/duplicate', body: { from: 'assets/hero.png', to: 'assets/hero-two.png' },
  });
});

test('an upload names every file the same way, and one link opens them all', async () => {
  const asked = game();
  const file = (name, type) => ({ name, type, size: 2048 });
  S.dialog = {
    kind: 'upload',
    items: [
      { file: file('My Hero!.PNG', 'image/png'), folder: 'assets' },
      { file: file('boom.wav', 'audio/wav'), folder: 'assets/sounds' },
    ],
  };
  const tree = dialogFor(S.dialog);
  const [one, two] = inputs(tree);
  assert.deepEqual([one.value, two.value], ['my-hero', 'boom'], 'each file’s own name, tidied');
  assert.deepEqual(fixed(tree), ['assets/', '.png', 'assets/sounds/', '.wav']);
  assert.equal(textOf(link(tree)), 'Change the folder or the ending too');

  // Two files wanting one name: the second is not sent, and says why.
  type(two, 'boom');
  press(link(tree));
  assert.deepEqual([one.value, two.value], ['assets/my-hero.png', 'assets/sounds/boom.wav']);
  assert.deepEqual(fixed(tree), ['', '', '', '']);
  assert.equal(textOf(link(tree)), 'Just the names');
  type(two, 'assets/my-hero.png');
  assert.match(textOf(withClass(tree, 'plan-row')[1]), /another one of these wants the same name/);

  type(two, 'music/boom.wav');
  press(link(tree));
  assert.deepEqual([one.value, two.value], ['my-hero', 'boom']);
  assert.deepEqual(fixed(tree), ['assets/', '.png', 'music/', '.wav']);

  await press(button(tree, 'Add it'));
  assert.deepEqual(asked.filter((a) => a.method === 'PUT').map((a) => a.url), [
    '/api/projects/tank/files/assets/my-hero.png', '/api/projects/tank/files/music/boom.wav',
  ]);
  S.dialog = null;
});
