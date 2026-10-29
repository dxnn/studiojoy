// Somebody's page (public/person.js) and your own, the wardrobe: a crew row
// opens the one or the other, and the page says what the crew dialog never
// did — their words, joy and chips, their published games as links out to
// the games site, and the gear they made and bought.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, all, withClass, textOf } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S } = await import('../public/main.js');
const { renderPerson } = await import('../public/person.js');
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
});
