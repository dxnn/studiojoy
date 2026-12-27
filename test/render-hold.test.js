// A render that sets off the next one (public/main.js, spec/ §17). The
// adventure's stage rendered whenever its picture loaded, and every render
// built the picture again: 1,100 renders a second, and no press in the studio
// landed. Two things hold that now — the stage renders only for a size that is
// news, and render() holds whatever runs away regardless of who asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, fire, all, hasClass } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
const root = install();

// The stage fetches its picture; a 404 rather than a rejection nobody catches.
globalThis.fetch = async () => ({
  ok: false, status: 404, headers: new Headers(), blob: async () => new Blob(), text: async () => '',
});

const { S, render } = await import('../public/main.js');
const { renderAdventureEditor } = await import('../public/adventure-form.js');

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Every render empties the root first, so that is where they are counted —
// and where a loop is made: `then` runs after each one that really happened.
let renders = 0;
let then = null;
const empty = root.replaceChildren;
root.replaceChildren = (...kids) => {
  renders += 1;
  then?.();
  return empty(...kids);
};
// The cheapest page there is: the loop is render()'s to stop, whatever it draws.
S.loading = true;

// Each test starts from a release, which is where the count starts, and ends
// with its loop off and its hold over — or a failed one never lets go of the
// process.
function fresh(t) {
  t.mock.method(console, 'warn', () => {});
  t.after(() => {
    then = null;
    fire('pointerup');
  });
  fire('pointerup');
}

test('the stage renders for a picture whose size is news, and not again', () => {
  S.slug = 'bird';
  S.project = {
    slug: 'bird', can_edit: true, archived: false, type: 'adventure', agents: [],
  };
  S.files = [{ path: 'assets/images/garden.svg', mime: 'image/svg+xml', size: 5654 }];
  S.open = null;
  S.adventure = {
    text: '', etag: 'e', dirty: false, words: null, scene: 'garden', spot: 'scene', item: null, title: false,
    model: { scenes: [{ key: 'garden', about: '', picture: 'assets/images/garden.svg', spots: [] }] },
  };
  // The status line is what says the editor is on screen.
  const find = document.getElementById;
  document.getElementById = (id) => (id === 'adventure-status' ? {} : find(id));

  // The picture loads, as it does once for every stage a render builds.
  const loaded = () => {
    const picture = all(renderAdventureEditor()).find((n) => n.tag === 'img' && hasClass(n, 'picture'));
    Object.assign(picture, { naturalWidth: 480, naturalHeight: 270 });
    picture.handlers.get('load')();
  };
  const before = renders;
  loaded();
  assert.equal(renders, before + 1, 'a size just learned is drawn');
  loaded();
  loaded();
  assert.equal(renders, before + 1, 'and the same size again is not: that was the loop');
  document.getElementById = find;
});

test('a render that asks for the next one is held, and a release pays what is owed', async (t) => {
  fresh(t);
  // Whatever a render builds asks for another a moment later, as a picture
  // does when it has loaded.
  then = () => setImmediate(render);
  const before = renders;
  render();
  await wait(200);
  assert.equal(renders, before + 30, 'thirty in a second, and the rest are owed');
  assert.equal(console.warn.mock.callCount(), 1, 'said once, with who asked');

  // Paid one at a time, the first after a second.
  await wait(1000);
  assert.equal(renders, before + 31);

  // A press let go ends the hold: what somebody does is not made to wait. The
  // loop is still going, so it is held again thirty later.
  fire('pointerup');
  await wait(200);
  assert.equal(renders, before + 61);

  // And with the loop gone a key ends it for good.
  then = null;
  fire('keydown');
  await wait(50);
  assert.equal(renders, before + 62, 'the owed one');
  render();
  assert.equal(renders, before + 63, 'and a render is a render again');
});

test('a held render is never paid under a press', async (t) => {
  fresh(t);
  then = () => setImmediate(render);
  const before = renders;
  render();
  await wait(100);
  assert.equal(renders, before + 30);

  // Pressed just before the first one is due, and held past it.
  await wait(700);
  fire('pointerdown');
  await wait(600);
  assert.equal(renders, before + 30, 'the node under the press is still the one it began on');

  then = null;
  fire('pointerup');
  await wait(50);
  assert.equal(renders, before + 31, 'paid at the release');
});
