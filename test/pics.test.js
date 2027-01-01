// Pics, over the DOM stand-in: the studio's own conventions on a second
// surface (spec.md §17), and the two things that changed about the pane —
// a picture opens on one click, and the studio's dressing is offered to a
// game wearing none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, pressable, hasClass, conventionBreaks, goldIn, press, textOf,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// An open ··· is placed a frame later (main.js, placeMenu).
globalThis.requestAnimationFrame = () => 0;

// ⚠️ A picture card fetches its own thumbnail — the one render in the studio
// that reaches the network on purpose. Answered with a 404 rather than left
// to reject: a rejection lands after the test as a dropped connection and a
// render nobody asked for.
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  return {
    ok: false, status: 404, headers: new Headers(), blob: async () => new Blob(), text: async () => '',
  };
};

const { S } = await import('../public/main.js');
const { renderPicsMode, renderHearMode } = await import('../public/pics-hear.js');
const { renderOpenFile, fileMore } = await import('../public/files-tab.js');
const { dialogFor } = await import('../public/dialogs.js');
const { renderPlayerControls } = await import('../public/preview-player.js');
const { SLOTS, DRESSING } = await import('../public/dressing.js');
const HERO_IMAGE = 'hero.png';

const picture = (path, size = 900) => ({
  path, mime: 'image/png', size, text: false,
});

// A game open on Pics with these files in it, and nothing open.
function pics(files, { canEdit = true } = {}) {
  S.project = {
    slug: 'tank', kind: 'game', can_edit: canEdit, archived: false, type: null, agents: [],
    // What the studio's list says it wears: its reserved images, as files.
    dressing: Object.fromEntries(SLOTS.map((slot) => [slot, files.some((f) => f.path === `${slot}.png`)])),
  };
  S.projects = [S.project];
  S.slug = 'tank';
  S.mode = 'pics';
  S.files = files;
  S.open = null;
  S.pick = null;
  S.story = null;
  return renderPicsMode();
}

const labels = (tree) => withClass(tree, 'section-label').map((n) => n.textContent);
const texts = (tree) => all(tree).map((n) => n.textContent).filter(Boolean);

test('what lights up is what can be clicked', () => {
  const tree = pics([picture('assets/images/tree.png'), picture('hero.png')]);
  const cards = withClass(tree, 'card');
  assert.ok(cards.length > 0, 'there are cards');
  for (const card of cards) assert.ok(pressable(card), 'a card that lights up is pressable');
});

test('a picture opens on one click, with nothing selected on the way', async () => {
  const tree = pics([picture('assets/images/tree.png')]);
  // The game's own picture, under the dressing it does not wear yet.
  const card = withClass(tree, 'card').find((c) => textOf(c).startsWith('tree'));
  asked.length = 0;
  // The card guards against a click that landed on its ···, so the event has
  // to answer closest().
  await card.handlers.get('click')({ target: { closest: () => null } });
  assert.equal(S.pick, null, 'nothing is selected into the rail on the way');
  assert.ok(
    asked.some((url) => url.includes('tree.png')),
    'the file itself is asked for — one click, not two',
  );
});

// The three are on the page itself, at its head (Dann, 2027-01-01): a button
// at the far end of the label led to a dialog of them until then.
const dashed = (tree) => withClass(tree, 'card').filter((c) => hasClass(c, 'dashed'));

test('studio dressing heads the page, a dashed card for each picture the game does not wear yet', () => {
  let tree = pics([picture('assets/sprites/ship.png')]);
  assert.equal(labels(tree)[0], 'Studio dressing', 'first, over the game’s own pictures');
  assert.deepEqual(dashed(tree).map((c) => textOf(withClass(c, 'cname')[0])), ['chat', 'hero', 'icon']);
  assert.deepEqual(dashed(tree).map((c) => textOf(withClass(c, 'csub')[0])), SLOTS.map((slot) => DRESSING[slot].what));
  assert.equal(all(tree).some((n) => /dressing$/.test(n.textContent) && n.tag === 'button'), false, 'no button to a dialog of them');
  // Pressed, it asks how: drawn, uploaded or grabbed.
  const hero = dashed(tree).find((c) => textOf(c).startsWith('hero'));
  assert.ok(pressable(hero));
  assert.match(hero.attrs.title, /^Over the conversation\n/);
  press(hero);
  assert.deepEqual(S.dialog, { kind: 'dressing', slot: 'hero' });
  S.dialog = null;

  // ⚠️ Once it is worn the card that set it up is gone: the picture is a card
  // like any other, opened to be drawn on.
  tree = pics([picture('assets/sprites/ship.png'), picture('hero.png')]);
  assert.deepEqual(dashed(tree).map((c) => textOf(withClass(c, 'cname')[0])), ['chat', 'icon']);
  const cards = withClass(tree, 'card').map((c) => textOf(withClass(c, 'cname')[0]));
  assert.deepEqual(cards.slice(0, 3), ['hero', 'chat', 'icon'], 'what is worn, then what is not');
  tree = pics(SLOTS.map((slot) => picture(`${slot}.png`)));
  assert.equal(dashed(tree).length, 0);

  // The two the games page shows a game in wear the studio's dot while a
  // game you started lacks them, and the third never does.
  pics([]);
  S.project.originator = true;
  tree = renderPicsMode();
  assert.deepEqual(dashed(tree).map((c) => withClass(c, 'quest-dot').length), [0, 1, 1]);
});

test('a picture the game wears is replaced from its ···, by the ways it was made', () => {
  pics([picture('hero.png'), picture('assets/sprites/ship.png')]);
  const item = (path, text) => {
    S.menu = `file:${path}`;
    return all(fileMore(path)).find((n) => hasClass(n, 'menu-item') && textOf(n) === text);
  };
  assert.equal(item('assets/sprites/ship.png', 'Replace…'), undefined, 'a sprite is not found by its name');
  press(item('hero.png', 'Replace…'));
  assert.deepEqual(S.dialog, { kind: 'dressing', slot: 'hero' });
  S.dialog = null;
  S.menu = null;
});

test('nothing is offered where it could not be taken up', () => {
  // An archived game, or somebody else's: an empty section here would be an
  // offer with nothing under it.
  const tree = pics([picture('assets/images/tree.png')], { canEdit: false });
  assert.equal(labels(tree).includes('Studio dressing'), false);
  const worn = pics([picture('hero.png')], { canEdit: false });
  assert.ok(labels(worn).includes('Studio dressing'), 'dressing already worn still shows');
  assert.equal(dashed(worn).length, 0);
});

test('the dressing a game already wears says what it dresses', () => {
  const tree = pics([picture(HERO_IMAGE)]);
  assert.ok(texts(tree).includes(DRESSING.hero.what));
});

test('the dressing dialog names all three and says what each is for', () => {
  pics([]);
  const dialog = dialogFor({ kind: 'add-dressing' });
  const choices = withClass(dialog, 'choice');
  assert.equal(choices.length, SLOTS.length);
  for (const choice of choices) assert.ok(pressable(choice));
  const names = withClass(dialog, 'cname').map((n) => n.textContent);
  const said = withClass(dialog, 'cwhat').map((n) => n.textContent);
  for (const slot of SLOTS) {
    assert.ok(names.includes(DRESSING[slot].name), `${slot} is named`);
    assert.ok(said.some((s) => s.includes(DRESSING[slot].hint)), `${slot} says what it is for`);
  }
});

test('a dialog’s box is a named scroller, so a background render does not send it to the top', () => {
  // main.js keeps the dialog node and re-appends it on every render, and
  // leaving the document is enough to lose where it was scrolled to — the
  // scroll snapshot puts back what has a name (spec.md §17).
  const dialog = dialogFor({ kind: 'add-dressing' });
  const box = withClass(dialog, 'dialog')[0];
  assert.ok(box, 'the box is there');
  assert.equal(box.attrs['data-scroll'], 'dialog');
});

test('a dressing already there says so before it is replaced', () => {
  pics([picture(HERO_IMAGE)]);
  const dialog = dialogFor({ kind: 'add-dressing' });
  const said = withClass(dialog, 'cwhat').map((n) => n.textContent);
  assert.equal(said.filter((s) => s.includes('replaces it')).length, 1);
});

test('a dressing is drawn here, brought from the device, or picked off the shelf', () => {
  pics([]);
  const dialog = dialogFor({ kind: 'dressing', slot: 'hero' });
  const choices = withClass(dialog, 'choice');
  assert.equal(choices.length, 3);
  for (const choice of choices) assert.ok(pressable(choice));
  // The name is the whole reason the dialog exists: nothing else in the studio
  // would ever tell you that a file called hero.png is the one that shows.
  assert.ok(texts(dialog).some((t) => t.includes(HERO_IMAGE)));
  // The shelf, by the words Pics' own button uses, and every kind on it: a
  // tile, a banner and a little square are three shelves to nobody. What sets
  // it apart is where a pick lands — under the reserved name, not its own.
  const shelf = choices.find((c) => withClass(c, 'cname')[0].textContent === '+ Grab a picture');
  assert.ok(shelf, 'the shelf is offered');
  shelf.click();
  assert.equal(S.dialog.kind, 'pick-picture');
  assert.equal(S.dialog.art, null, 'no kind named');
  assert.equal(typeof S.dialog.place, 'function', 'the dressing names where the pick lands');
  S.dialog = null;
});

// The third way to a dressing: the camera under Test (preview-player.js),
// which takes the frame on screen and asks only which of the three it is.
const camera = (canEdit) => {
  pics([], { canEdit });
  return renderPlayerControls().find((n) => n && textOf(n) === 'Picture');
};

test('the camera under Test is for whoever may change the game, and nobody else is shown it', () => {
  assert.ok(pressable(camera(true)), 'an editor has it');
  assert.equal(camera(false), undefined, 'somebody looking has no button they cannot press');
});

test('a game with no picture to take says so, and asks nothing', async () => {
  // No frame at all here, which is what a game drawn on no canvas comes to:
  // nothing comes back.
  S.dialog = null;
  await camera(true).click();
  assert.equal(S.dialog, null, 'no question about a picture there is not');
  assert.match(S.banner?.message ?? '', /cannot take a picture/);
  assert.equal(S.banner.bad, true);
  S.banner = null;
});

test('a picture taken under Play asks which of the three it is, in the cards’ own words', () => {
  pics([picture(HERO_IMAGE)]);
  const data = 'data:image/png;base64,AAAA';
  const dialog = dialogFor({ kind: 'shot', data });
  assert.equal(all(dialog).find((n) => n.tag === 'img')?.attrs.src, data, 'the picture is shown first');
  const choices = withClass(dialog, 'choice');
  assert.equal(choices.length, SLOTS.length);
  for (const choice of choices) assert.ok(pressable(choice));
  const names = withClass(dialog, 'cname').map((n) => n.textContent.toLowerCase());
  for (const slot of SLOTS) assert.ok(names.includes(DRESSING[slot].what), `${slot} is said`);
  const said = withClass(dialog, 'cwhat').map((n) => n.textContent).filter(Boolean);
  assert.deepEqual(said, ['Replaces the one it has.'], 'only the one already worn says so');
  // The studio's own words on it: a question, three answers and a way out.
  const words = texts(withClass(dialog, 'dialog')[0]).join(' ').split(/\s+/).length;
  assert.ok(words <= 50, `${words} words`);
});

// The open picture's own bar says what it is and where; a picture the studio
// wears says, under it, what it dresses (spec/ §6: no rail).
test('an open dressing says what it dresses, under its bar', () => {
  pics([picture(HERO_IMAGE, 2048)]);
  S.open = { path: HERO_IMAGE, mime: 'image/png', content: null };
  S.draw = null;
  const said = texts(renderOpenFile()).join(' ');
  assert.ok(said.includes(HERO_IMAGE));
  assert.ok(said.includes(DRESSING.hero.what));
  S.open = null;
});

// In place: a character's fields under the cards, and the same card closes
// them again — one open at a time, nothing a pane away.
test('a character opens under the cards, and the same card closes them', () => {
  pics([]);
  S.project.type = 'visual-novel';
  S.story = { model: { cast: [{ key: 'ada', name: 'Ada', moods: ['happy'] }], scenes: [] } };
  const card = () => withClass(renderPicsMode(), 'face')[0];
  press(card());
  assert.deepEqual(S.pick, { kind: 'person', key: 'ada' });
  const open = withClass(renderPicsMode(), 'inspector');
  assert.equal(open.length, 1);
  assert.ok(texts(open[0]).includes('Character'));
  press(card());
  assert.equal(S.pick, null);
  assert.equal(withClass(renderPicsMode(), 'inspector').length, 0);
  S.story = null;
});

test('a sound opens under its own row', () => {
  pics([]);
  S.mode = 'hear';
  const sound = { path: 'assets/sounds/jump.wav', mime: 'audio/wav', size: 400 };
  S.files = [sound, { path: 'assets/sounds/coin.wav', mime: 'audio/wav', size: 300 }];
  S.open = { ...sound, content: null };
  S.sound = null;
  const kids = withClass(renderHearMode(), 'hear')[0].children.filter(Boolean);
  const at = kids.findIndex((n) => hasClass(n, 'hear-row') && hasClass(n, 'on'));
  assert.ok(at >= 0, 'the open row is lit');
  assert.ok(hasClass(kids[at + 1], 'inspector'), 'and what it opened is the next thing under it');
  S.open = null;
  S.mode = 'pics';
});

test('gold is a number and nothing else', () => {
  // Which rules wear gold is the stylesheet's say (dom-stand-in.js), and
  // nothing in Pics is a number.
  const tree = pics([picture('assets/images/tree.png'), picture(HERO_IMAGE)]);
  assert.deepEqual(goldIn(tree), []);
});

test('Pics keeps the conventions every surface keeps', () => {
  const files = [picture('assets/images/tree.png'), picture('assets/sprites/ship.png'), picture(HERO_IMAGE)];
  assert.deepEqual(conventionBreaks(pics(files)), []);
  assert.deepEqual(conventionBreaks(pics(files, { canEdit: false })), []);
});

test('a picture card opens by handing back its promise', async () => {
  const card = withClass(pics([picture('assets/images/tree.png')]), 'card').find((c) => textOf(c).startsWith('tree'));
  const out = press(card);
  assert.equal(typeof out?.then, 'function', 'returned, not fired');
  await out;
});
