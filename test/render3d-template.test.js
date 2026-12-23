// The 3D library: the studio's façade over three.js. The drawing itself needs
// WebGL, which Node has not got, so what is held here is the shape the
// studio depends on — checked in a browser through the Playwright MCP tools
// when it was built (spec/ §4). The vendored pair is whole: the façade
// imports only three.module.js, which imports only three.core.js, both
// shipped. It sizes the drawing buffer and never the canvas's CSS, which is
// Screens.fit's. It keeps the picture after each frame, or look_at_game
// hands a helper a black square. And it is loaded as the module it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../public/studio-lib/render3d/${rel}`, import.meta.url), 'utf8');
const FACADE = read('render3d.js');
const INDEX = JSON.parse(fs.readFileSync(new URL('../public/studio-lib/index.json', import.meta.url), 'utf8'));
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const importsOf = (src) => [...src.matchAll(/^\s*import\b[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);

test('the vendored pair is whole: façade to module to core, and nothing else', () => {
  assert.deepEqual(importsOf(FACADE), ['./three.module.js']);
  assert.deepEqual([...new Set(importsOf(read('three.module.js')))], ['./three.core.js']);
  assert.deepEqual(importsOf(read('three.core.js')), []);
  const lib = INDEX.libraries.render3d;
  assert.equal(lib.core, false, 'an extra');
  assert.equal(lib.module, true);
  assert.deepEqual(lib.scripts, ['studio/render3d.js'], 'one tag: the engine comes by import');
  assert.match(read('three-license.txt'), /The MIT License/);
});

test('it sizes the buffer, never the canvas, and keeps each frame for the shot', () => {
  const body = code(FACADE);
  assert.match(body, /preserveDrawingBuffer: true/);
  assert.match(body, /setSize\(w, h, false\)/, 'false: the buffer only');
  assert.doesNotMatch(body, /\.style\./, 'no CSS of its own');
  assert.match(body, /Math\.min\(MAX_RATIO, window\.devicePixelRatio/);
  assert.match(body, /new ResizeObserver\(fitBuffer\)/);
});

test('the note says it is a module, and so is the code that uses it', () => {
  const note = FACADE.split('\n').filter((l) => l.startsWith('//')).join('\n');
  assert.match(note, /<script type="module" src="studio\/render3d\.js">/);
  assert.match(note, /Screens\.fit\(/, 'fit before start');
  // ⚠️ The buffer is the canvas's width and height, which fit reads: a second
  // fit after start would shrink the game to whatever the buffer was.
  assert.match(note, /call fit once, before\n\/\/ start, and never again/);
  for (const call of ['start', 'box', 'ball', 'boxes', 'picture', 'remove', 'clear', 'follow', 'look', 'draw']) {
    assert.match(note, new RegExp(`\\b${call}\\(`), `the note names ${call}`);
    assert.match(code(FACADE), new RegExp(`\\b${call}: `), `and the façade offers it`);
  }
  assert.match(code(FACADE), /window\.Render3D = Render3D;/);
});

// A picture is a flat one standing up and facing the camera (version 2): two
// games had each reached past the façade for a THREE.Sprite to show their
// players, and both had first put a name across the face it was meant to be
// over. ⚠️ Never `portrait`, its name for a day: that is the code's word for a
// visual novel's character picture.
test('a picture stands on its feet, is lifted in its own terms, and goes when the scene is cleared', () => {
  const body = code(FACADE);
  assert.equal(INDEX.libraries.render3d.version, 2);
  assert.match(INDEX.libraries.render3d.shape.join('\n'), /Render3D\.picture/, 'a game is expected to use it');
  assert.doesNotMatch(FACADE + JSON.stringify(INDEX.libraries.render3d), /portrait/);
  // ⚠️ Lifted by where the picture is pinned, never by a height in the world:
  // a sprite is full height on the screen and the world under it is not.
  assert.match(body, /thing\.center\.set\(0\.5, -lift \/ tall\)/);
  assert.doesNotMatch(body, /position\.y \+=|\.position\.setY/);
  // And the lift stays the game's to change: a sign that bobs.
  assert.match(body, /Object\.defineProperty\(thing, "over"/);
  const note = FACADE.split('\n').filter((l) => l.startsWith('//')).join('\n');
  assert.match(note, /`at` is its feet/);
  assert.match(note, /`over`, how far up the screen to lift it/);
  assert.match(note, /it\.over = /);
  assert.match(note, /needsUpdate = true/, 'how a canvas drawn on again is shown');
  // ⚠️ clear() took meshes only, and a picture is not one: a new level would
  // have kept every picture of the last.
  assert.match(body, /if \(child\.isMesh \|\| child\.isSprite\) drop\(child\)/);
  // A thing riding on another comes off it, and its pictures are given back.
  assert.match(body, /thing\.removeFromParent\(\)/);
  assert.match(body, /part\.material\.map\.dispose\(\)/);
  // ⚠️ The compatibility law: what version 1 offered, it still offers, and
  // remove still shrugs at what is not a thing.
  assert.match(body, /if \(!thing \|\| !thing\.isObject3D \|\| !scene\) return;/);
});

// The camera swing: follow eases where the camera is and looks straight at
// the thing, so every turn swings the whole view. Two games turned the easing
// off and did their own to be rid of it.
test('the camera swings unless a game says not to', () => {
  const body = code(FACADE);
  // ⚠️ The compatibility law: a game that says nothing keeps the swing it had.
  assert.match(body, /swing: !\(o && o\.swing === false\)/);
  assert.match(body, /let follow = \{ back: 6, up: 5, ease: 4, swing: true \}/);
  assert.match(body, /if \(follow\.swing\) camera\.lookAt\(p\.x, p\.y, p\.z\);/);
  // Without it the camera looks the one way, from wherever it has got to.
  assert.match(body, /else camera\.lookAt\(camera\.position\.x, camera\.position\.y - follow\.up, camera\.position\.z - follow\.back\);/);
  const note = FACADE.split('\n').filter((l) => l.startsWith('//')).join('\n');
  assert.match(note, /`swing: false`/);
});
