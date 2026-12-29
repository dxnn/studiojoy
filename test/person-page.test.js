// Somebody's page (public/person.js) and your own, the wardrobe: a crew row
// opens the one or the other, and the page says what the crew dialog never
// did — their words, joy and chips, their published games as links out to
// the games site, and the gear they made and bought.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, all, withClass, textOf } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S, lookStyle } = await import('../public/main.js');
const { renderPerson } = await import('../public/person.js');
const { pageLook } = await import('../public/look.js');
const { lookFields } = await import('../public/gallery.js');
const { renderWardrobe } = await import('../public/wardrobe.js');

const gear = (id, extra) => ({
  id, slot: 'head', name: `piece ${id}`, maker: 'Robin', mine: false, owned: false, ...extra,
});

function studio() {
  Object.assign(S, {
    me: {
      id: 1, display_name: 'Dann', alias: 'Otter', games_url: 'https://games.example', about: '', look: {},
    },
    people: [], icons: new Map(), sidebar: true, narrowPane: 'chat',
    projects: [
      { slug: 'frog', name: 'Frog', kind: 'game', published: true, archived: false, authors: [{ id: 2 }] },
      { slug: 'wip', name: 'Wip', kind: 'game', published: false, archived: false, authors: [{ id: 2 }] },
      { slug: 'mine', name: 'Mine', kind: 'game', published: true, archived: false, authors: [{ id: 1 }] },
    ],
  });
}

test('somebody\'s page: their words, joy, chips, published games and gear', () => {
  studio();
  S.person = {
    id: 2,
    data: {
      id: 2, display_name: 'Robin', about: 'I make frog games', look: {}, avatar: {},
      joy: 12, stash: 30, made: [gear(5)], owned: [gear(6, { maker: 'Sam' })],
    },
  };
  const tree = renderPerson();
  const text = textOf(tree);
  assert.match(text, /Robin’s page/);
  assert.match(text, /12 joy · 30 chips/);
  assert.match(text, /I make frog games/);
  const links = all(tree).filter((n) => n.tag === 'a');
  assert.deepEqual(links.map((a) => a.attrs.href), ['https://games.example/frog/'], 'published only, and only theirs');
  assert.equal(links[0].attrs.target, '_blank');
  assert.deepEqual(withClass(tree, 'gear-name').map((n) => n.textContent), ['piece 5', 'piece 6']);
});

// How bright a colour box's colour is: WCAG's relative luminance.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const brightness = (hex) => channels(hex)
  .map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

test('⚠️ a page wears its owner\'s colours where the words on it can still be read', () => {
  // Whatever is picked: the Background is under every word, and the studio's
  // words are light; the Bright colour is what the headings are written in.
  const picks = ['#ffffff', '#000000', '#ffff00', '#0000ff', '#ff0000', '#00ff88', '#808080', '#f2effe'];
  const text = brightness('#f2effe');
  const muted = brightness('#9a8fd0');
  for (const deep of picks) {
    for (const highlight of picks) {
      const worn = pageLook({ deep, highlight });
      const ground = brightness(worn.deep);
      assert.ok(contrast(text, ground) >= 7, `words on ${deep}`);
      assert.ok(contrast(muted, ground) >= 4.4, `muted words on ${deep}`);
      assert.ok(contrast(brightness(worn.highlight), ground) >= 4.5, `${highlight} headings on ${deep}`);
    }
  }

  // A darker shade of the same colour, not another colour: yellow is still
  // red and green alike and no blue.
  const [r, g, b] = channels(pageLook({ deep: '#ffff00' }).deep);
  assert.ok(r > 0 && r === g && b === 0);
  // A paler one of the same: blue is still mostly blue.
  const [pr, pg, pb] = channels(pageLook({ highlight: '#0000ff' }).highlight);
  assert.ok(pb === 255 && pr === pg && pr < pb);

  // One already there is left alone, and the other two always are: nothing
  // is written on or in them.
  const fine = {
    primary: '#ffff00', accent: '#000000', highlight: '#e6cf5a', deep: '#191033',
  };
  assert.deepEqual(pageLook(fine), fine);
  assert.deepEqual(pageLook({ primary: '#123456' }), { primary: '#123456' });
  assert.deepEqual(pageLook({}), {});
  assert.deepEqual(pageLook(undefined), {});
});

// wardrobe.css dresses a page up only under `.own-look`, and style.test.js
// holds it to that; this is the other half — when the shell wears it.
test('the shell says a look is worn only while there is one', () => {
  S.look = pageLook({});
  assert.equal(lookStyle(), '', 'nobody picked anything: the studio\'s own page');
  S.look = pageLook({ deep: '#ffffff', primary: '#00ff88' });
  assert.equal(lookStyle(), '--look-primary:#00ff88;--look-deep:#303030');
  S.look = {};
});

// ⚠️ A colour box holds every render while it has the focus (main.js), so
// the boxes are not drawn again between one colour and the next. Each used
// to save over the look they were drawn with, and the second took the first
// away.
test('⚠️ a second colour is saved over the look as it is, not as it was when the boxes were drawn', () => {
  let look = {};
  const saved = [];
  const [row] = lookFields(() => look, (next) => { saved.push(next); look = next; });
  const pick = (label, value) => all(row).find((n) => n.attrs['aria-label'] === label)
    .handlers.get('change')({ currentTarget: { value } });
  pick('Background', '#ff7a00');
  pick('Bright colour', '#00e5ff');
  pick('Background', '#102030');
  assert.deepEqual(saved, [
    { deep: '#ff7a00' },
    { deep: '#ff7a00', highlight: '#00e5ff' },
    { deep: '#102030', highlight: '#00e5ff' },
  ]);
});

test('your wardrobe is named for your alias and lists your gear made, bought, to buy', () => {
  studio();
  S.wardrobe = {
    drawing: null, alias: null, looks: false,
    data: {
      joy: 40, stash: 10, price: 20, makes_a_week: 3, made_this_week: 0,
      wearing: {},
      gear: [gear(7), gear(8, { owned: true }), gear(9, { owned: true, mine: true, maker: 'Dann' })],
    },
  };
  const tree = renderWardrobe();
  const text = textOf(tree);
  assert.match(text, /Otter’s wardrobe/);
  assert.match(text, /40 joy · 10 chips/);
  const heads = all(tree).filter((n) => n.tag === 'h3').map((n) => n.textContent);
  assert.deepEqual(heads, ['Games you have published', 'Gear you made', 'Gear you bought', 'Gear to buy']);
  // Leaving is about you, so it is here, last, and nowhere in the sidebar.
  const buttons = all(tree).filter((n) => n.tag === 'button');
  assert.equal(textOf(buttons.at(-1)), 'Sign out');
});
