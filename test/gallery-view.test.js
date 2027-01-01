// A gallery's things, opened (public/gallery.js): a card opens its thing as
// big as the pane allows, with its name and all of what it says under it —
// as words for somebody who may only look, and for somebody who may change
// it, straight into changing it: fields, and a picture in the photo editor.
// Escape or ✕ goes back to the cards, where what it says is cut to two lines.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, withClass, press, textOf } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
// The photo editor waits for its picture to decode; this one always does.
globalThis.Image = class { decode() { return Promise.resolve(); } };

const { S, lookStyle } = await import('../public/main.js');
const { renderGalleryMode, wearLook } = await import('../public/gallery.js');

const thing = (id, caption = '', kind = 'image') => ({
  id, kind, name: `Thing ${id}`, caption, size: 10, by: 'Dann', src: `/x/${id}`,
  shown: { hash: `h${id}`, mime: kind === 'image' ? 'image/png' : 'audio/mpeg', size: 10 }, original: null,
  reactions: [],
});

function inGallery({ mine }) {
  Object.assign(S, {
    slug: 'pics', mode: 'gallery', galleryOpen: null, galleryDesign: false,
    photo: null, dialog: null, menu: null, reactionPicker: null, banner: null,
    me: { id: 1, display_name: 'Dann' },
    project: {
      kind: 'gallery', archived: false, mine, can_edit: mine, open_edit: false, agents: [], messages: [],
      gallery: {
        blurb: '', look: {}, hero_item: null, share_token: null,
        items: [thing(1, 'A long day at the beach, with the red flag up.'), thing(2, '', 'audio'), thing(3)],
      },
    },
  });
}

test('somebody who may only look opens a card to its name and all of its words', () => {
  inGallery({ mine: false });
  const cards = withClass(renderGalleryMode(), 'gallery-card');
  assert.equal(withClass(cards[0], 'ccap')[0].textContent, 'A long day at the beach, with the red flag up.');
  press(cards[0]);
  assert.equal(S.galleryOpen, 1);
  assert.equal(S.photo, null, 'no editor for a reader');
  const open = renderGalleryMode();
  assert.equal(withClass(open, 'gallery-title')[0].textContent, 'Thing 1');
  assert.match(textOf(open), /red flag up/);
  assert.equal(withClass(open, 'prev').length, 0, 'no ‹ and › any more');
});

test('an editor opens a picture straight into changing it, and ✕ goes back', async () => {
  inGallery({ mine: true });
  await press(withClass(renderGalleryMode(), 'gallery-card')[0]);
  assert.equal(S.galleryOpen, 1);
  assert.equal(S.photo?.item.id, 1, 'the photo editor is open on it');
  S.photo = null; // the stand-in has no canvas to draw it on
  const open = renderGalleryMode();
  assert.equal(withClass(open, 'gallery-fields')[0].children[0].tag, 'input', 'its name is a field');
  const close = withClass(open, 'icon').find((b) => b.textContent === '✕');
  press(close);
  assert.equal(S.galleryOpen, null);
});

test('an editor opens a song to its fields and no photo editor', async () => {
  inGallery({ mine: true });
  await press(withClass(renderGalleryMode(), 'gallery-card')[1]);
  assert.equal(S.galleryOpen, 2);
  assert.equal(S.photo, null);
});

// A movie's card (Dann, 2027-01-01): some were a hole, the see-through
// checker where a phone drew nothing of a movie nobody had played. Its
// poster where the studio made one, the movie from a moment in where it did
// not, and either way the play mark, which is what says it is a movie.
test('a movie’s card is its poster under a play mark, and never the see-through checker', () => {
  inGallery({ mine: false });
  const movie = (id, poster) => ({
    ...thing(id, '', 'video'), shown: { hash: `h${id}`, mime: 'video/mp4', size: 10 }, poster,
  });
  S.project.gallery.items = [movie(1, { hash: 'p1', src: '/x/p1' }), movie(2, null), thing(3)];
  const pics = withClass(renderGalleryMode(), 'gallery-card').map((c) => withClass(c, 'cpic')[0]);
  assert.deepEqual(pics.map((p) => p.className), ['cpic movie', 'cpic movie', 'cpic']);
  assert.deepEqual(pics.map((p) => p.children.map((k) => k.tag)), [['img', 'span'], ['video', 'span'], ['img']]);
  assert.equal(pics[0].children[0].attrs.src, '/x/p1');
  // ⚠️ From a moment in: what makes Safari draw a frame of it.
  assert.equal(pics[1].children[0].attrs.src, '/x/2#t=0.1');
  assert.ok(pics.slice(0, 2).every((p) => p.children[1].className === 'gallery-play' && p.children[1].attrs['aria-hidden']));

  // Opened, the movie itself with its controls, its poster over it until it plays.
  press(withClass(renderGalleryMode(), 'gallery-card')[0]);
  const big = withClass(renderGalleryMode(), 'gallery-big')[0].children[0];
  assert.deepEqual([big.tag, big.attrs.src, big.attrs.poster, big.attrs.controls], ['video', '/x/1', '/x/p1', '']);
  S.galleryOpen = 2;
  assert.equal(withClass(renderGalleryMode(), 'gallery-big')[0].children[0].attrs.poster, undefined);
  S.galleryOpen = null;
});

/* Reactions: a message's chips and its + (chat.js), on a thing ------------- */

const JSON_TYPE = { 'content-type': 'application/json' };
// An open palette is placed beside its + on the next frame, which Node has none of.
globalThis.requestAnimationFrame = () => {};
const settled = () => new Promise((done) => { setImmediate(done); });
const chips = (tree) => withClass(tree, 'reaction').filter((b) => !b.className.includes('add'));
const plus = (tree) => withClass(tree, 'reaction').find((b) => b.className.includes('add'));

// ⚠️ Somebody who may not change the gallery: a reaction is talk about a
// thing, not a change to it, so nothing about it asks who may edit.
test('a reaction goes on a thing from its card, by somebody who may only look', async (t) => {
  inGallery({ mine: false });
  S.project.gallery.items[0].reactions = [{ emoji: '👍', users: [{ id: 2, name: 'Robin' }] }];
  const asked = [];
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url, opts = {}) => {
    asked.push({ url: String(url), method: opts.method, body: opts.body });
    return new Response('{"action":"add"}', { headers: JSON_TYPE });
  };

  const card = () => withClass(renderGalleryMode(), 'gallery-card')[0];
  const [theirs] = chips(card());
  assert.equal(textOf(theirs), '👍 1');
  assert.equal(theirs.attrs.title, 'Robin', 'who, on the chip');
  assert.ok(!theirs.className.includes('mine'));

  // Joining a chip: yours at once, and asked of the thing's own toggle.
  press(theirs);
  assert.equal(S.galleryOpen, null, 'a chip is not the card');
  assert.match(chips(card())[0].className, /mine/);
  assert.equal(textOf(chips(card())[0]), '👍 2');
  await settled();
  assert.deepEqual(asked, [{
    url: '/api/projects/pics/items/1/reactions/toggle', method: 'POST', body: '{"emoji":"👍"}',
  }]);

  // + opens the palette on this thing alone, and a pick from it closes it.
  assert.equal(withClass(card(), 'reaction-palette').length, 0);
  press(plus(card()));
  assert.equal(S.reactionPicker, 'item:1');
  const cards = withClass(renderGalleryMode(), 'gallery-card');
  assert.equal(withClass(cards[0], 'reaction-palette').length, 1);
  assert.equal(withClass(cards[2], 'reaction-palette').length, 0);
  press(withClass(cards[0], 'reaction-palette')[0].children.find((b) => b.textContent === '🎉'));
  assert.equal(S.reactionPicker, null);
  await settled();
  assert.equal(asked[1].body, '{"emoji":"🎉"}');
  assert.deepEqual(S.project.gallery.items[0].reactions.map((r) => r.emoji), ['👍', '🎉']);

  // The same row under the thing once it is open.
  S.galleryOpen = 1;
  assert.deepEqual(chips(withClass(renderGalleryMode(), 'gallery-reactions')[0]).map(textOf), ['👍 2', '🎉 1']);
  S.galleryOpen = null;
});

test('a reaction the studio refuses is put back, and says so', async (t) => {
  inGallery({ mine: true });
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => new Response('{"error":"no such thing in this gallery"}', { status: 404, headers: JSON_TYPE });
  press(plus(withClass(renderGalleryMode(), 'gallery-card')[2]));
  press(withClass(renderGalleryMode(), 'reaction-palette')[0].children[0]);
  assert.equal(S.project.gallery.items[2].reactions.length, 1, 'yours at once');
  await settled();
  assert.deepEqual(S.project.gallery.items[2].reactions, []);
  assert.match(S.banner.message, /no such thing/);
  assert.equal(S.banner.bad, true);
});

// ⚠️ The stream delivers only what it has subscribed to (stream.js): a
// handler without its name in the list is dead code that looks alive, so
// this goes in through the list.
test('somebody else’s reaction lands on the open gallery’s thing, and on no other gallery’s', async () => {
  const { connectStream } = await import('../public/stream.js');
  const heard = new Map();
  globalThis.EventSource = class {
    addEventListener(name, fn) { heard.set(name, fn); }

    // A request that fails later in this file asks for the stream afresh.
    close() {}
  };
  connectStream();
  const say = (data) => heard.get('gallery.reaction')({ data: JSON.stringify(data) });
  const robin = { user_id: 2, user_name: 'Robin', emoji: '🔥', action: 'add' };

  inGallery({ mine: true });
  assert.ok(heard.has('gallery.reaction'), 'subscribed to');
  say({ project_slug: 'other', item_id: 3, ...robin });
  assert.deepEqual(S.project.gallery.items[2].reactions, []);
  say({ project_slug: 'pics', item_id: 3, ...robin });
  say({ project_slug: 'pics', item_id: 3, ...robin });
  assert.deepEqual(S.project.gallery.items[2].reactions, [{ emoji: '🔥', users: [{ id: 2, name: 'Robin' }] }], 'once, however often it is said');
  say({ project_slug: 'pics', item_id: 3, ...robin, action: 'remove' });
  assert.deepEqual(S.project.gallery.items[2].reactions, []);
  // A thing somebody took out a moment ago: nothing to put it on, no harm.
  say({ project_slug: 'pics', item_id: 99, ...robin });
});

// The studio wears a gallery's four colours while it is open, all four where
// they show (gallery.css): the two that words depend on are brought to where
// they can be read (look.js), and the boxes still show what was picked.
test('a gallery is worn with its Background dark and its Bright colour pale', () => {
  inGallery({ mine: true });
  S.project.gallery.look = { deep: '#ffffff', highlight: '#000000', primary: '#00ff88' };
  wearLook();
  assert.equal(lookStyle(), '--look-primary:#00ff88;--look-highlight:#aaaaaa;--look-deep:#303030');
  S.galleryDesign = true;
  const boxes = withClass(renderGalleryMode(), 'gallery-colour').map((label) => label.children[0]);
  assert.deepEqual(
    boxes.map((box) => [box.attrs['aria-label'], box.value]),
    [['Main colour', '#00ff88'], ['Second colour', '#ef8ad0'], ['Bright colour', '#000000'], ['Background', '#ffffff']],
  );
  S.project.gallery.look = {};
  wearLook();
  assert.equal(lookStyle(), '', 'nobody picked a colour: the studio\'s own, and no dress');
  S.galleryDesign = false;
});
