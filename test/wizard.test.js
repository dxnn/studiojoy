// The Wizard (public/wizard.js, spec/ §6): the arc of a game as a page that
// walks somebody through it. What it says is the step's; what it asks the
// builder for is *sent*, to the builder's room, which it never opens; a
// question of its own takes the person's words onto the end of the ask; and
// one button earns the step. The step is `stepAt` (arc.js): the stamps held,
// moved past any the tree says is done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, hasClass, textOf, press, conventionBreaks, goldIn,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
const sent = [];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  sent.push([init.method ?? 'GET', String(url), init.body ? JSON.parse(init.body) : null]);
  if (/\/messages$/.test(String(url))) return json({ id: 90, chat_id: 3, body: JSON.parse(init.body).body }, 201);
  // A room opened from the page's own link: the room, as the studio sends it.
  if (/\?chat=3$/.test(String(url))) {
    return json({
      chat: { id: 3, name: 'Building', builder: true, bots: true }, chats: [], messages: [], agents: [],
    });
  }
  return json({});
};

const { S, renderModeBody } = await import('../public/main.js');
const { renderWizard, wizardCount } = await import('../public/wizard.js');
const { arcFor, stepAt } = await import('../public/arc.js');
const { wizardSees } = await import('../public/stream.js');

const BUILDING = {
  id: 3, name: 'Building', builder: true, bots: true, mentions: 0, unread: false, recent: [],
};
const HUMANS = {
  id: 1, name: 'Humans only', builder: false, bots: false, mentions: 0, unread: false, recent: [],
};

function game(extra = {}, files = []) {
  sent.length = 0;
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  S.people = [];
  S.project = {
    slug: 'tank', name: 'Tank', kind: 'game', type: null, can_edit: true, archived: false, agents: [],
    mine: true, originator: true, published: false, open_edit: true, stage: 0, plan: null,
    authors: [], play_url: 'http://games.test/tank/', messages: [], ...extra,
  };
  S.projects = [];
  S.slug = 'tank';
  S.mode = 'wizard';
  S.room = false;
  S.chats = [HUMANS, { ...BUILDING }];
  S.chat = HUMANS;
  S.files = files.map((path) => ({ path }));
  S.worn = new Map();
  S.dialog = null;
  S.menu = null;
  S.open = null;
  return renderWizard();
}

const buttons = (tree) => all(tree).filter((n) => n.tag === 'button');
const button = (tree, text) => buttons(tree).find((n) => textOf(n) === text);
const says = (tree) => textOf(withClass(tree, 'wizard-says')[0]);
const posts = () => sent.filter(([method, url]) => method === 'POST' && /\/messages$/.test(url));

test('the page is the mode’s, and says the step in the Wizard’s own words', () => {
  const arc = arcFor(null);
  const tree = game();
  assert.ok(hasClass(renderModeBody(), 'wizard'), 'what the centre draws under ?mode=wizard');
  assert.equal(tree.attrs['data-scroll'], 'wizard', 'a scroller with a name');
  assert.equal(withClass(tree, 'wizard-figure').length, 1, 'the Wizard themself');
  assert.equal(textOf(withClass(tree, 'wizard-step')[0]), `Step 1: ${arc[0].name}`);
  // ⚠️ The first step is one question, so it is up from the start: what the
  // Wizard asks, never the prompt the builder is sent.
  assert.equal(says(tree), 'Hey, tell me a little about the game you want to make.');
  assert.doesNotMatch(textOf(tree), /Write SPEC\.md from this one sentence/);
  assert.equal(withClass(tree, 'segments')[0].children.length, arc.length, 'a segment a step');
  assert.deepEqual(goldIn(tree), [], 'a stamp is not a number');
  assert.deepEqual(conventionBreaks(tree), []);
});

test('⚠️ an answer is sent to the builder’s room, on the end of the ask, and the room is never opened', async () => {
  const tree = game();
  const field = all(tree).find((n) => n.tag === 'input' && n.attrs.id === 'wizard-what:0');
  // Nothing typed: nothing sent.
  field.value = '   ';
  await press(withClass(tree, 'send')[0]);
  assert.equal(posts().length, 0);

  field.value = ' You are a tank, and you shoot rocks ';
  await press(withClass(tree, 'send')[0]);
  assert.equal(posts().length, 1);
  const [, url, body] = posts()[0];
  assert.equal(url, '/api/projects/tank/messages');
  assert.equal(body.chat_id, 3, 'the builder’s room, whichever is on screen');
  assert.equal(body.body, 'Write SPEC.md from this one sentence about the game: You are a tank, and you shoot rocks');
  assert.equal(S.mode, 'wizard', 'still here');
  assert.equal(S.chat.id, 1, 'and the room on screen is the one that was');

  // Enter sends too, and the box is empty afterwards.
  const again = all(renderWizard()).find((n) => n.tag === 'input' && n.attrs.id === 'wizard-what:0');
  assert.equal(again.value, '');
  again.value = 'a boat';
  await again.handlers.get('keydown')({ key: 'Enter', currentTarget: again });
  assert.equal(posts().length, 2);
});

test('a step that is plainly done is skipped: a game with a SPEC.md starts on the next', () => {
  const arc = arcFor(null);
  assert.equal(stepAt(arc, 0, { files: [], project: {} }), 0);
  assert.equal(stepAt(arc, 0, { files: [{ path: 'SPEC.md' }], project: {} }), 1);
  const tree = game({}, ['SPEC.md']);
  assert.equal(textOf(withClass(tree, 'wizard-step')[0]), `Step 2: ${arc[1].name}`);
  assert.equal(says(tree), arc[1].principle, 'a step with more than one ask says what it is for');
  assert.deepEqual(wizardCount(S.project), { held: 1, of: arc.length, next: arc[1].name });
  // ⚠️ Looking wrote nothing: the column is the person's presses.
  assert.equal(S.project.stage, 0);
  assert.equal(sent.length, 0);
});

test('an ask is told to the builder at a press; one with a question asks first, in the bubble', async () => {
  const arc = arcFor(null);
  const step = arc[1];
  let tree = game({ stage: 1 });
  const plain = step.asks.find((a) => !a.question);
  await press(button(tree, plain.label));
  assert.equal(posts().at(-1)[2].body, plain.text);
  assert.equal(S.mode, 'wizard');

  const asking = step.asks.find((a) => a.question);
  if (asking) {
    const opener = button(tree, asking.label);
    assert.equal(opener.attrs['aria-pressed'], 'false');
    press(opener);
    tree = renderWizard();
    assert.equal(says(tree), asking.question, 'the bubble asks it');
    assert.equal(button(tree, asking.label).attrs['aria-pressed'], 'true');
    // The same button puts the step's own words back.
    press(button(tree, asking.label));
    assert.equal(says(renderWizard()), step.principle);
  }

  // Anything else, in the person's own words, is still this page.
  const own = all(tree).find((n) => n.tag === 'input' && n.attrs.id === 'wizard-own');
  own.value = 'make the tank green';
  await own.handlers.get('keydown')({ key: 'Enter', currentTarget: own });
  assert.equal(posts().at(-1)[2].body, 'make the tank green');
});

test('This one’s done earns the step it is on, and the page moves to the next', async () => {
  const arc = arcFor(null);
  // With a SPEC.md and nothing earned: the step on screen is the second, so
  // the press writes past the one skipped.
  let tree = game({}, ['SPEC.md']);
  await press(button(tree, 'This one’s done ✓'));
  const [, url, body] = sent.find(([method, where]) => method === 'POST' && /\/stage$/.test(where));
  assert.equal(url, '/api/projects/tank/stage');
  assert.deepEqual(body, { stage: 2 });
  assert.equal(S.project.stage, 2);
  tree = renderWizard();
  assert.equal(textOf(withClass(tree, 'wizard-step')[0]), `Step 3: ${arc[2].name}`);

  // Every step, behind the one button that lists them: earned ticked, this
  // one lit, and the way back on the last one earned alone.
  const opener = button(tree, 'Every step');
  assert.equal(opener.attrs['aria-expanded'], 'false');
  press(opener);
  tree = renderWizard();
  assert.equal(button(tree, 'Hide the steps').attrs['aria-expanded'], 'true');
  const steps = withClass(tree, 'arc-step');
  assert.equal(steps.length, arc.length);
  assert.deepEqual(steps.map((s) => hasClass(s, 'earned')).slice(0, 3), [true, true, false]);
  assert.ok(hasClass(steps[2], 'next'));
  assert.deepEqual(steps.map((s) => withClass(s, 'more').length).slice(0, 3), [0, 1, 0]);
  press(button(tree, 'Hide the steps'));

  // The last step earned: nothing left to do but look.
  const done = game({ stage: arc.length });
  assert.equal(textOf(withClass(done, 'wizard-step')[0]), 'Every step done');
  assert.equal(button(done, 'This one’s done ✓'), undefined);
});

test('somebody who may not change the game reads the step, and has nothing to press but the way on', () => {
  const tree = game({
    can_edit: false, mine: false, originator: false, open_edit: false, stage: 1,
  });
  assert.equal(all(tree).filter((n) => n.tag === 'input').length, 0);
  // Looking is anybody's: the game beside the step, and the list of steps.
  assert.deepEqual(buttons(tree).map(textOf), ['Open Test', 'Every step']);
  for (const node of all(tree)) assert.equal(node.disabled, undefined, 'left out, never greyed');
  // An archived game, the same.
  assert.deepEqual(buttons(game({ archived: true, stage: 1 })).map(textOf), ['Open Test', 'Every step']);
});

test('a game still in Game Design is sent to its cards first', async () => {
  const tree = game({ type: 'design' });
  assert.match(says(tree), /^First, the design/);
  const going = press(button(tree, 'Go to the design'));
  assert.equal(typeof going?.then, 'function', '⚠️ it opens a place');
  await going;
  assert.equal(S.mode, 'design');
});

test('what the builder is doing is on the page: its plan with Build it, or the last thing it said', async () => {
  // The last thing said there, when it was the builder's.
  let tree = game({ stage: 1 });
  assert.equal(withClass(tree, 'wizard-builder').length, 0, 'nothing said yet, nothing shown');
  S.chats[1].recent = [{ agent_id: 9, agent_name: 'Builder', body: 'Done — the tank turns now.' }];
  tree = renderWizard();
  assert.equal(textOf(withClass(tree, 'wizard-said')[0]), 'BuilderDone — the tank turns now.');
  // A person's line is not the builder's answer.
  S.chats[1].recent = [{ agent_id: null, user_id: 1, body: 'make it green' }];
  assert.equal(withClass(renderWizard(), 'wizard-said').length, 0);

  // A plan waiting to be built: what it will do, and the button that starts
  // it — without going to the room.
  S.project.plan = {
    chat_id: 3, message_id: 44, status: 'draft', summary: 'A tank that turns', pieces: [{ title: 'The tank' }, { title: 'The turn' }],
  };
  tree = renderWizard();
  assert.deepEqual(all(withClass(tree, 'wizard-plan')[0]).filter((n) => n.tag === 'li').map(textOf), ['The tank', 'The turn']);
  await press(button(tree, 'Build it'));
  assert.deepEqual(sent.at(-1).slice(0, 2), ['POST', '/api/plans/44/build']);
  assert.equal(S.mode, 'wizard');

  // Running: how far along it is.
  S.project.plan = {
    chat_id: 3, message_id: 44, status: 'running', pieces: [{ title: 'a', status: 'done' }, { title: 'b', status: 'running' }],
  };
  tree = renderWizard();
  assert.equal(textOf(withClass(tree, 'plan-box-line')[0]), 'Building1 of 2');
  assert.equal(button(tree, 'Build it'), undefined);

  // The way to the whole conversation is a link, and opens a place.
  const going = press(button(tree, 'See the whole chat'));
  assert.equal(typeof going?.then, 'function');
  await going;
});

// A message landing in the builder's room is drawn on this page too: the
// stream asks whether the Wizard is what is on screen (stream.js).
test('the stream redraws the Wizard for the builder’s room, and for no other', () => {
  game({ stage: 1 });
  const from = (project_slug, chat_id) => wizardSees({ project_slug, chat_id });
  assert.equal(from('tank', 3), true);
  assert.equal(from('tank', 1), false, 'the humans’ room is not on this page');
  assert.equal(from('other', 3), false);
  S.mode = 'overview';
  assert.equal(from('tank', 3), false);
});
