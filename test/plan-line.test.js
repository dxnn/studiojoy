// A done piece's line on the plan card (public/chat.js, renderPiece; spec/
// §6, §8). It says the files the piece changed once, each a link to what
// changed; the start of its headline — a sentence, or as far as a dash, or
// fifteen words; and `more`, after that, only when there is more to read.
// Until 2026-12-29 the line had `Details` on every piece, whether or not
// anything was behind it, which opened the piece's whole row under a line
// that had already said its files and the start of its words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  install, all, withClass, textOf, pressable, press,
} from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.requestAnimationFrame = () => 0;

const { S } = await import('../public/main.js');
const { renderChat, previewOf } = await import('../public/chat.js');

const LONG = 'The tanks turn faster now and the shells bounce once off a wall. Try a lap and see if it feels right.';
const SHA = 'a'.repeat(40);

// A game open on its builder's room, with one finished plan in the thread.
function thread(pieces) {
  S.me = { id: 1, display_name: 'Dann', avatar: {} };
  S.project = {
    slug: 'tank', name: 'Tank', kind: 'game', type: null, can_edit: true, archived: false, open_edit: 0,
    published: false, mine: true, originator: true, agents: [{ id: 9, name: 'Builder' }], mentions: 0, unread: false,
    dressing: {}, plan: null, playtimes: [], authors: [],
    messages: [{
      id: 5, kind: 'plan', agent_id: 9, user_id: null, body: 'Done:', created_at: new Date().toISOString(),
      reactions: [], writes: [], context_paths: [],
      plan: { status: 'done', summary: '', assumptions: [], edited: false, pieces },
    }],
  };
  S.projects = [S.project];
  S.slug = 'tank';
  S.mode = 'chat';
  S.room = true;
  S.narrowPane = 'chat';
  S.chats = [{ id: 1, name: 'Building', bots: true, builder: true }];
  S.chat = S.chats[0];
  S.agents = [{ id: 9, name: 'Builder' }];
  S.files = [];
  S.history = [];
  S.worn = new Map();
  S.open = null;
  S.find = null;
  S.menu = null;
  S.dialog = null;
  S.pieceOpen = null;
  return () => withClass(renderChat(), 'piece');
}
const piece = (extra) => ({
  title: 'Faster tanks', files: ['config/play.js'], what: '', status: 'done', message_id: 7,
  note: 'Faster now.', writes: ['config/play.js', 'js/game.js'], version: SHA, more: false, ...extra,
});
const noteOf = (line) => withClass(line, 'piece-note')[0];
const opener = (line) => withClass(line, 'piece-open')[0];

test('the start of a headline is a sentence, or up to a dash, or fifteen words', () => {
  assert.deepEqual(previewOf('Faster now.'), { text: 'Faster now.', cut: false });
  assert.deepEqual(previewOf(LONG), {
    text: 'The tanks turn faster now and the shells bounce once off a wall…', cut: true,
  }, 'one sentence, its full stop given up for the ellipsis');
  assert.deepEqual(previewOf('Shells bounce now — off a wall, once, and then they stop.'), { text: 'Shells bounce now…', cut: true });
  assert.deepEqual(previewOf('Shells bounce now - once.'), { text: 'Shells bounce now…', cut: true });
  // A hyphen inside a word is not a dash, and a full stop inside a name ends nothing.
  assert.deepEqual(previewOf('Re-made config/play.js for two-player games.'), { text: 'Re-made config/play.js for two-player games.', cut: false });
  const many = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen';
  assert.deepEqual(previewOf(many), {
    text: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen…', cut: true,
  });
  assert.deepEqual(previewOf(''), { text: '', cut: false });
  assert.deepEqual(previewOf(null), { text: '', cut: false });
});

test('the files a piece changed are said once, each a link to what changed', () => {
  const [line] = thread([piece()])();
  const files = withClass(line, 'piece-files');
  assert.equal(files.length, 1, 'once, under the title');
  const links = all(files[0]).filter((n) => n.tag === 'button');
  assert.deepEqual(links.map(textOf), ['config/play.js', 'js/game.js']);
  for (const link of links) {
    assert.ok(pressable(link));
    assert.equal(link.className, 'link', 'a link looks at something');
    assert.equal(link.attrs.title, 'See what changed');
  }
  assert.equal(textOf(files[0]), 'config/play.js, js/game.js');
  assert.equal(withClass(line, 'chip').length, 0, 'and no second list of them');

  // A piece still to do has changed nothing: the files it is to touch, as words.
  const [todo] = thread([piece({ status: 'todo', message_id: null, note: null, writes: [], version: null })])();
  assert.equal(all(withClass(todo, 'piece-files')[0]).filter((n) => n.tag === 'button').length, 0);
  assert.equal(textOf(withClass(todo, 'piece-files')[0]), 'config/play.js');
});

test('more is there only when there is more, after the words it continues', () => {
  // Nothing behind it: the whole headline is on the line already.
  const [plain] = thread([piece()])();
  assert.equal(textOf(noteOf(plain)), 'Faster now.');
  assert.equal(opener(plain), undefined, 'nothing to open, so nothing to press');
  assert.equal(all(plain).some((n) => textOf(n) === 'Details'), false);

  // The headline was cut: the ellipsis, then more.
  const [cut] = thread([piece({ note: LONG })])();
  const kids = noteOf(cut).children.filter(Boolean);
  assert.match(textOf(kids[0]), /off a wall…$/);
  assert.equal(textOf(kids[1]), 'more');
  assert.equal(kids[1].className, 'link piece-open');
  assert.equal(kids[1].attrs['aria-expanded'], 'false');

  // Short, and its row says more than it does — earlier paragraphs, or what
  // earlier turns said: more, with no ellipsis to follow.
  const [behind] = thread([piece({ more: true })])();
  assert.equal(textOf(noteOf(behind).children.filter(Boolean)[0]), 'Faster now.');
  assert.equal(textOf(opener(behind)), 'more');
});

test('more opens the whole of what the piece said in place of the start, and is less', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return new Response(JSON.stringify({
      id: 7, kind: null, agent_id: 9, user_id: null, body: `Turned the speed up.\n\n${LONG}`,
      created_at: new Date().toISOString(), reactions: [], working: false,
      writes: [{ path: 'config/play.js', action: 'update', commit_sha: SHA }], context_paths: [],
    }), { headers: { 'content-type': 'application/json' } });
  };
  const lines = thread([piece({ note: LONG, more: true })]);
  await press(opener(lines()[0]));
  assert.deepEqual(asked, ['/api/messages/7']);

  const [line] = lines();
  const kids = noteOf(line).children.filter(Boolean);
  assert.equal(textOf(kids[0]), `Turned the speed up.\n\n${LONG}`, 'the whole of it, where its start was');
  assert.equal(textOf(kids[1]), 'less');
  assert.equal(kids[1].attrs['aria-expanded'], 'true');
  // Nothing the line already said is said again under it.
  assert.equal(withClass(line, 'piece-files').length, 1);
  assert.equal(withClass(line, 'chip').length, 0);
  assert.equal(withClass(line, 'msg').length, 0);

  await press(opener(line));
  assert.match(textOf(noteOf(lines()[0]).children.filter(Boolean)[0]), /off a wall…$/);
  S.project = null;
  S.pieceOpen = null;
});
