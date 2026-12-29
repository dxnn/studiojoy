// The decoration challenge's page (public/decorations.js): the tree as rows,
// a button a shape while there are more to make, the dialog a decoration
// opens — an admin's award in it, never for their own — and the sidebar's row
// while the tree is up. The rules behind it are test/decorations.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, withClass, textOf, press, conventionBreaks,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
const { S } = await import('../public/main.js');
const { renderDecorations, decorationDialog } = await import('../public/decorations.js');
const { renderSidebar } = await import('../public/sidebar.js');

const hung = (id, extra) => ({
  id, shape: 'star', name: `star ${id}`, made_by: 2, maker: 'Robin', mine: false, joy: 10, ...extra,
});

function page(data, me = {}) {
  Object.assign(S, {
    me: {
      id: 1, display_name: 'Dann', admin: false, decorating: true, ...me,
    },
    people: [], agents: [], projects: [], icons: new Map(), sidebar: true, narrowPane: 'chat',
    sideTab: 'games', sideFind: '', slug: null, project: null, dialog: null,
    decorations: {
      drawing: null,
      data: {
        season: 2026, open: true, made: 0, most: 5, joy_each: 10, joy: 0, decorations: [], ...data,
      },
    },
  });
}

test('the tree: a row for every row of it, and a button a shape while there are more to make', () => {
  page({ made: 2, decorations: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((id) => hung(id)) });
  const tree = renderDecorations();
  const rows = withClass(tree, 'tree-row');
  assert.deepEqual(rows.map((r) => r.children.length), [1, 2, 3, 4, 1], 'a fifth row once four are full');
  assert.match(textOf(tree), /3 more to make — each one is 10 joy/);
  const buttons = withClass(tree, 'row')[0].children.filter((n) => n.tag === 'button').map((n) => n.textContent);
  assert.deepEqual(buttons, ['Draw a bauble', 'Draw a star', 'Draw a bell']);
  assert.deepEqual(conventionBreaks(tree), [], 'what lights up opens, and gold is a number');

  page({ made: 5 });
  assert.match(textOf(renderDecorations()), /You have made all 5/);
  assert.equal(withClass(renderDecorations(), 'tree-row').length, 4, 'four rows at least');
  page({ open: false });
  assert.match(textOf(renderDecorations()), /put away until December/);
  S.decorations = null;
});

test('a decoration\'s dialog gives an admin the award — never for their own', async () => {
  const wrap = (title, ...body) => ({
    tag: 'div', className: '', textContent: title, children: body.flat(Infinity),
  });
  const dialog = (me, d) => {
    page({ decorations: [d] }, me);
    return decorationDialog({ kind: 'decoration', id: d.id }, wrap, () => {});
  };
  const awards = (tree) => withClass(tree, 'row').flatMap((r) => r.children)
    .filter((n) => n.tag === 'button').map((n) => n.textContent);

  assert.deepEqual(awards(dialog({ admin: false }, hung(1))), [], 'not an admin, so no buttons at all');
  assert.deepEqual(awards(dialog({ admin: true }, hung(1, { mine: true, made_by: 1 }))), [], 'not their own');
  const tree = dialog({ admin: true }, hung(1, { joy: 30 }));
  assert.deepEqual(awards(tree), ['+5', '+10', '+20']);
  assert.match(textOf(tree), /a star by Robin/);
  assert.equal(withClass(tree, 'wardrobe-joy')[0].textContent, '30 joy');

  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    asked.push([init?.method ?? 'GET', url, init?.body ?? null]);
    return new Response('{"decorations":[]}', { headers: { 'content-type': 'application/json' } });
  };
  try {
    await press(withClass(tree, 'row')[0].children.find((n) => n.textContent === '+10'));
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(asked[0], ['POST', '/api/decorations/1/award', '{"joy":10}']);
  S.decorations = null;
});

test('the sidebar offers the tree while it is up, and while it is open', () => {
  page({});
  S.decorations = null;
  const row = () => withClass(renderSidebar(), 'tree-row').find((n) => /The tree/.test(textOf(n)));
  assert.ok(row(), 'December');
  S.me.decorating = false;
  assert.equal(row(), undefined, 'the rest of the year');
  S.decorations = { data: null, drawing: null };
  assert.ok(row(), 'still there while it is the page open');
  S.decorations = null;
});
