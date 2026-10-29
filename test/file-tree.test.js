// The file list under Files (public/files-tab.js): folders first, then files,
// each alphabetical, at every depth; every folder shut until opened; a file
// opened from elsewhere opens the folders on its way. And a file belongs to
// its mode — Touch's config/controls.js used to sit open in the list after
// going from Touch to Files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, withClass } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();

const { S, openMode } = await import('../public/main.js');
const { renderFilesTab, openDirs, revealPath } = await import('../public/files-tab.js');

const file = (path) => ({ path, size: 10, text: true });

function inGame(extra = {}) {
  Object.assign(S, {
    slug: `g${Math.random()}`, project: { kind: 'game', type: null, agents: [], messages: [] },
    mode: 'code', open: null, draw: null, sound: null, dialog: null, pinned: new Set(),
    files: ['zoo.js', 'index.html', 'js/b.js', 'js/a.js', 'js/lib/x.js', 'assets/sprites/cat.png', 'Readme.md']
      .map(file),
    ...extra,
  });
}

const names = () => withClass(renderFilesTab(), 'fname').map((n) => n.textContent);

test('folders first, then files, each alphabetical, and every folder shut', () => {
  inGame();
  assert.deepEqual(names(), ['▸ assets/', '▸ js/', 'index.html', 'Readme.md', 'zoo.js']);
});

test('an open folder shows its folders, then its files, a step in', () => {
  inGame();
  openDirs().add('js');
  assert.deepEqual(names(), ['▸ assets/', '▾ js/', '▸ lib/', 'a.js', 'b.js', 'index.html', 'Readme.md', 'zoo.js']);
  const tree = renderFilesTab();
  const lib = withClass(tree, 'dir').find((n) => n.children.some((c) => c.textContent === '▸ lib/'));
  assert.equal(lib.attrs.style, '--depth:1');
});

test('a file opened from elsewhere opens every folder on its way', () => {
  inGame();
  revealPath('assets/sprites/cat.png');
  assert.ok(names().includes('cat.png'));
  assert.ok(openDirs().has('assets') && openDirs().has('assets/sprites'));
});

test('going from Touch to Files closes the controls file', async () => {
  inGame({ mode: 'controls', open: { path: 'config/controls.js', dirty: false } });
  await openMode('code');
  assert.equal(S.mode, 'code');
  assert.equal(S.open, null);
});
