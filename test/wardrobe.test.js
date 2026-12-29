// Sending a piece of gear from the wardrobe (public/wardrobe.js, makeIt).
// A person makes five a week, so one sent twice is one lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.requestAnimationFrame = () => 0;
// Enough of a canvas for a picture to become a PNG's bytes.
globalThis.ImageData = class {};
const make = document.createElement;
document.createElement = (tag) => Object.assign(make(tag), tag === 'canvas' ? {
  getContext: () => ({ putImageData() {} }),
  toBlob: (done) => done(new Blob(['png'])),
} : {});

const { S } = await import('../public/main.js');
const { makeIt } = await import('../public/wardrobe.js');

test('a piece pressed twice while it is on its way is made once', async () => {
  const asked = [];
  globalThis.fetch = async (url, opts = {}) => {
    asked.push(`${opts.method ?? 'GET'} ${String(url).split('?')[0]}`);
    // Long enough for the second press to land while the first is out.
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    return new Response(JSON.stringify({ id: 7, name: 'Top hat', gear: [] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  S.me = { id: 1, display_name: 'Dann', avatar: {}, look: {} };
  S.projects = [];
  S.people = [];
  S.agents = [];
  S.project = null;
  S.wardrobe = { drawing: { slot: 'head', name: 'Top hat', changing: null }, data: null };
  S.draw = { picture: { width: 1, height: 1, data: new Uint8ClampedArray(4) } };

  await Promise.all([makeIt(), makeIt()]);
  assert.deepEqual(asked.filter((a) => a.startsWith('POST')), ['POST /api/gear']);
  assert.equal(S.wardrobe.drawing, null, 'and the drawing is put away once it landed');
  S.wardrobe = null;
});
