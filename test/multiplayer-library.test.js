// The multiplayer library (public/studio-lib/multiplayer, spec/ §4) run as a
// page would run it, against a room that is a script: what it sends, what it
// does with what comes back, and in what order — the half of playing together
// that two browsers on one laptop, a millisecond apart, cannot show going wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const LIBRARY = fs.readFileSync(new URL('../public/studio-lib/multiplayer/multiplayer.js', import.meta.url), 'utf8');
// Out of the page's own realm, where a list is not this file's kind of list.
const plain = (v) => JSON.parse(JSON.stringify(v));
const settle = async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => { setImmediate(resolve); }); };

// A page with the library on it: every socket it opens, every timer it sets,
// everything it warns about, and a clock that moves when told to.
// `studio`: a studio is behind the page — one puts where the save is kept
// into every page it serves, which is how the library tells.
// `session`: Safari's one audio session a page, as the sound library leaves
// it — and, as WebKit does, no microphone under a kind that only plays.
// `store`: what this tab keeps between loads (sessionStorage), as an object
// two pages can share; left out, a browser that keeps nothing.
function page({
  pathname = '/tag/', search = '', studio = false, session = null, store = null,
} = {}) {
  const sockets = [];
  const intervals = [];
  const timeouts = [];
  const warned = [];
  const made = [];
  const peers = [];
  let clock = 1000;
  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      this.heres = 0;
      sockets.push(this);
    }

    // "Still here" is counted, and kept out of the way of everything else.
    send(text) {
      const m = JSON.parse(text);
      if (m.t === 'here') this.heres += 1;
      else this.sent.push(m);
    }

    // The room's side of it.
    open() { this.readyState = 1; this.onopen?.(); }

    say(message) { this.onmessage({ data: JSON.stringify(message) }); }

    drop() { this.readyState = 3; this.onclose(); }
  }
  class FakePeer {
    constructor(config) {
      this.config = config;
      this.did = [];
      this.connectionState = 'new';
      peers.push(this);
    }

    addTrack() { this.did.push('track'); }

    async createOffer() { return { type: 'offer', sdp: 'o' }; }

    async createAnswer() { return { type: 'answer', sdp: 'a' }; }

    async setLocalDescription(d) { this.localDescription = d; this.did.push(`local ${d.type}`); }

    async setRemoteDescription(d) { this.did.push(`remote ${d.type}`); }

    async addIceCandidate() { this.did.push('ice'); }

    close() { this.did.push('closed'); }
  }
  // A canvas that takes every stroke and keeps none.
  const strokes = new Proxy({}, { get: () => () => {}, set: () => true });
  const node = (tag) => {
    const classes = new Set();
    const el = {
      tag,
      style: {},
      children: [],
      setAttribute() {},
      appendChild(c) { el.children.push(c); },
      replaceChildren(...kids) { el.children = kids; },
      remove() { el.gone = true; },
      getContext: () => strokes,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    };
    made.push(el);
    return el;
  };
  const body = node('body');
  const tracks = [];
  const listeners = [];
  const pads = [];
  const ctx = vm.createContext({
    console: { warn: (text) => warned.push(text) },
    addEventListener: (name, fn) => { listeners.push({ name, fn }); },
    location: {
      pathname, search, protocol: 'http:', host: 'games.test', origin: 'http://games.test', href: `http://games.test${pathname}${search}`,
    },
    performance: { now: () => clock },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
    URLSearchParams,
    encodeURIComponent,
    ...(store ? {
      sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    } : {}),
    WebSocket: FakeSocket,
    RTCPeerConnection: FakePeer,
    document: {
      createElement: node, body, title: 'Tag', getElementById: (id) => (studio && id === 'studio-saves' ? {} : null),
    },
    navigator: {
      ...(session ? { audioSession: session } : {}),
      getGamepads: () => pads,
      mediaDevices: {
        async getUserMedia() {
          if (session && !['auto', 'play-and-record'].includes(session.type)) {
            throw new Error('AudioSession category is not compatible with audio capture.');
          }
          const track = { stopped: false, stop() { track.stopped = true; } };
          tracks.push(track);
          return { getTracks: () => [track] };
        },
      },
    },
  });
  vm.runInContext(`${LIBRARY}\nthis.Multiplayer = Multiplayer;`, ctx);
  return {
    M: ctx.Multiplayer,
    sockets,
    warned,
    made,
    body,
    peers,
    tracks,
    timeouts,
    // The library's own heartbeat: what has changed goes out.
    flush: () => intervals.find((i) => i.ms === 50).fn(),
    pass: (ms) => { clock += ms; },
    // The player does something: a key by default. And the gamepads plugged
    // in, with the look the library takes at them now and then.
    input: (name = 'keydown') => { for (const l of listeners) if (l.name === name) l.fn({}); },
    pads,
    lookAtPads: () => intervals.find((i) => i.ms === 2000).fn(),
    // The newest socket's messages since the last look.
    sent() { return sockets.at(-1).sent.splice(0); },
  };
}

const welcome = (over = {}) => ({
  t: 'welcome', you: 2, room: 'open-1', born: 'a-1', max: 4, host: 1, state: {}, voice: null,
  players: [{ id: 1, name: 'Ace', state: {} }, { id: 2, name: 'Bo', state: {} }],
  ...over,
});

// In a room, as player 2 of two.
function joined(options, over, on) {
  const p = page(on);
  p.M.join(options ?? { max: 4 });
  p.sockets[0].open();
  p.sockets[0].say(welcome(over));
  return p;
}

test('joining asks for the game\'s room, and state goes out a heartbeat at a time, only what changed', () => {
  const p = page({ search: '?room=saturday' });
  assert.equal(p.M.status, 'idle');
  p.M.join({ max: 4 });
  assert.equal(p.sockets[0].url, 'ws://games.test/_rooms/tag?max=4&room=saturday');
  assert.equal(p.M.status, 'joining');
  assert.equal(p.M.me, null);
  p.sockets[0].open();
  p.sockets[0].say(welcome({ room: 'saturday', state: { round: 3 } }));
  assert.equal(p.M.status, 'in');
  assert.deepEqual(plain(p.M.players.map((x) => [x.id, x.name, x.me, x.host])), [[1, 'Ace', false, true], [2, 'Bo', true, false]]);
  assert.equal(p.M.host, false);
  assert.equal(p.M.state.round, 3);
  assert.equal(p.M.invite(), 'http://games.test/tag/?room=saturday');

  p.M.update({ x: 1 });
  p.M.update({ x: 2, y: 3 });
  assert.deepEqual(p.sent(), [], 'nothing until the heartbeat');
  p.flush();
  assert.deepEqual(p.sent(), [{ t: 'me', s: { x: 2, y: 3 } }]);
  p.M.update({ x: 2, y: 3 });
  p.flush();
  assert.deepEqual(p.sent(), [], 'the same again is not news');
  assert.equal(p.M.me.state.y, 3);

  // Somebody else moves: where they were glides to where they are.
  p.sockets[0].say({ t: 'me', id: 1, s: { x: 0 } });
  p.pass(50);
  p.sockets[0].say({ t: 'me', id: 1, s: { x: 100 } });
  p.pass(25);
  const ace = p.M.players[0];
  assert.equal(ace.state.x, 100);
  assert.ok(ace.smooth.x > 0 && ace.smooth.x < 100, `${ace.smooth.x} is on its way`);
  p.pass(500);
  assert.equal(ace.smooth.x, 100);
});

test('⚠️ my own set coming back late does not wind a newer one back', () => {
  const p = joined();
  const heard = [];
  p.M.on('state', (changed, by) => heard.push([plain(changed), by?.id]));

  // Three presses on a slow room: each is sent before the first comes back.
  p.M.set({ n: 1 });
  p.flush();
  p.M.set({ n: 2 });
  p.flush();
  p.M.set({ n: 3 });
  assert.deepEqual(p.sent(), [{ t: 'set', s: { n: 1 } }, { t: 'set', s: { n: 2 } }]);
  p.sockets[0].say({ t: 'set', s: { n: 1 }, by: 2 });
  assert.equal(p.M.state.n, 3, 'the first one back is old news');
  p.flush();
  p.sockets[0].say({ t: 'set', s: { n: 2 }, by: 2 });
  assert.equal(p.M.state.n, 3);
  p.sockets[0].say({ t: 'set', s: { n: 3 }, by: 2 });
  assert.equal(p.M.state.n, 3);
  assert.deepEqual(heard, [[{ n: 1 }, 2], [{ n: 2 }, 2], [{ n: 3 }, 2]], 'told as it was set, and not again');

  // Somebody else's is taken as it comes; and if theirs landed between two
  // of mine, the room's order still wins in the end.
  p.sockets[0].say({ t: 'set', s: { n: 9 }, by: 1 });
  assert.equal(p.M.state.n, 9);
  assert.deepEqual(heard.at(-1), [{ n: 9 }, 1]);
  p.M.set({ n: 10 });
  p.flush();
  p.sockets[0].say({ t: 'set', s: { n: 4 }, by: 1 });
  p.sockets[0].say({ t: 'set', s: { n: 10 }, by: 2 });
  assert.equal(p.M.state.n, 10, 'mine came after theirs, by the room\'s count');

  // null takes a key away, here and there.
  p.M.set({ n: null });
  assert.equal('n' in p.M.state, false);
  p.flush();
  assert.deepEqual(p.sent().at(-1), { t: 'set', s: { n: null } });

  // Refused: nothing is coming back for it, and the next echo counts again.
  p.M.set({ big: 1 });
  p.flush();
  p.sockets[0].say({ t: 'oops', why: 'a room\'s state is at most 64 KB' });
  assert.match(p.warned.at(-1), /64 KB/);
  p.sockets[0].say({ t: 'set', s: { big: 2 }, by: 2 });
  assert.equal(p.M.state.big, 2);
});

test('⚠️ a blink comes back to the same room, and what was set meanwhile is still said', () => {
  const p = joined();
  p.M.update({ x: 5 });
  p.flush();
  p.sent();
  p.sockets[0].drop();
  assert.equal(p.M.status, 'joining');
  // Set while out: kept, not said to nobody.
  p.M.set({ coins: 5 });
  p.flush();
  assert.equal(p.M.state.coins, 5);
  assert.equal(p.timeouts.length, 1, 'looked for again');
  p.timeouts[0].fn();
  // ⚠️ By name: asked for none, a full room would have put me in the next.
  assert.equal(p.sockets[1].url, 'ws://games.test/_rooms/tag?max=4&room=open-1');
  p.sockets[1].open();
  p.flush();
  assert.deepEqual(p.sent(), [], 'not before the room says I am in');
  p.sockets[1].say(welcome({ state: { coins: 1, round: 2 } }));
  assert.deepEqual(p.sent(), [{ t: 'me', s: { x: 5 } }], 'what I am, said again whole');
  assert.deepEqual(plain(p.M.state), { coins: 5, round: 2 });
  p.flush();
  assert.deepEqual(p.sent(), [{ t: 'set', s: { coins: 5 } }]);

  // Told why, it is not looked for again.
  p.sockets[1].say({ t: 'no', why: 'elsewhere' });
  p.sockets[1].drop();
  assert.equal(p.M.status, 'elsewhere');
  assert.equal(p.timeouts.length, 1);
});

test('⚠️ a set before the room is found is not sent: what the room holds wins', () => {
  const p = page();
  p.M.join();
  // What a game does as it loads, in every browser that joins.
  p.M.set({ score: 0 });
  p.M.set({ round: 1 });
  assert.equal(p.warned.length, 1, 'said once');
  assert.match(p.warned[0], /before you were in the room/);
  p.sockets[0].open();
  p.sockets[0].say(welcome({ state: { score: 9 } }));
  p.flush();
  assert.deepEqual(plain(p.M.state), { score: 9 });
  assert.deepEqual(p.sent(), []);
});

test('send is for what happened: held to twenty a second, and never one of the library\'s own names', () => {
  const p = joined();
  for (let i = 0; i < 30; i += 1) p.M.send('boom', { i });
  const said = p.sent();
  assert.equal(said.length, 20);
  assert.deepEqual(said[0], { t: 'say', e: 'boom', d: { i: 0 }, to: null });
  assert.equal(p.warned.length, 1);
  assert.match(p.warned[0], /more than 20 sends/);
  p.pass(1000);
  p.M.send('gift', 1, 1);
  assert.deepEqual(p.sent(), [{ t: 'say', e: 'gift', d: 1, to: 1 }]);
  for (const own of ['ready', 'join', 'state', '~voice']) p.M.send(own);
  assert.deepEqual(p.sent(), []);

  const got = [];
  const boom = (data, from) => got.push([plain(data), from.name]);
  p.M.on('boom', boom);
  p.sockets[0].say({ t: 'say', e: 'boom', d: { x: 1 }, from: 1 });
  assert.deepEqual(got, [[{ x: 1 }, 'Ace']]);
  // A handler taken off hears no more: one put on each round would pile up.
  p.M.off('boom', boom);
  p.sockets[0].say({ t: 'say', e: 'boom', d: { x: 2 }, from: 1 });
  assert.equal(got.length, 1);

  // ⚠️ Nor is one of the library's own names taken from another player: a
  // hand-made "leave" would be believed by every game in the room.
  const faked = [];
  for (const own of ['leave', 'host', 'ready', '~other']) p.M.on(own, () => faked.push(own));
  for (const own of ['leave', 'host', 'ready', '~other']) p.sockets[0].say({ t: 'say', e: own, d: {}, from: 1 });
  assert.deepEqual(faked, []);
});

// Multiplayer.state and me.state are the objects a game holds, so a game
// changes them where they are and hands them back: told from the value, that
// was no change at all, and the other players never saw the move.
test('⚠️ a change made in place is still a change, and still sent', () => {
  const p = joined();
  p.M.set({ board: [0, 0, 0], round: 1 });
  p.M.update({ at: { x: 1 } });
  p.flush();
  p.sent();

  const { board } = p.M.state;
  board[1] = 'X';
  p.M.state.round += 1;
  p.M.set({ board, round: p.M.state.round });
  p.M.me.state.at.x = 2;
  p.M.update(p.M.me.state);
  p.flush();
  assert.deepEqual(p.sent(), [
    { t: 'me', s: { at: { x: 2 } } },
    { t: 'set', s: { board: [0, 'X', 0], round: 2 } },
  ]);
  p.M.set({ board: [0, 'X', 0], round: 2 });
  p.M.update({ at: { x: 2 } });
  p.flush();
  assert.deepEqual(p.sent(), [], 'the same again is still not news');

  // What cannot travel is nothing: it takes the key away rather than lying.
  p.M.set({ round: NaN });
  assert.equal('round' in p.M.state, false);
  p.flush();
  assert.deepEqual(p.sent(), [{ t: 'set', s: { round: null } }]);
});

test('the studio\'s preview is a room of one, and so is a page with no studio behind it', async () => {
  const preview = page({ pathname: '/tag/_studio.html', studio: true });
  let ready = 0;
  preview.M.on('ready', () => { ready += 1; });
  preview.M.join({ max: 4 });
  assert.equal(preview.sockets.length, 0);
  assert.equal(preview.M.status, 'alone');
  assert.equal(ready, 1);
  assert.equal(preview.M.host, true);
  assert.deepEqual(plain(preview.M.players.map((x) => [x.name, x.me, x.host])), [['You', true, true]]);
  preview.M.update({ x: 4 });
  preview.M.set({ playing: true });
  preview.flush();
  assert.equal(preview.M.me.state.x, 4);
  assert.equal(preview.M.state.playing, true);
  // ⚠️ Ready before join() returned: a handler put on after it — the order
  // the library's own note shows — is told all the same, once.
  let late = 0;
  preview.M.on('ready', () => { late += 1; });
  await settle();
  assert.deepEqual([ready, late], [1, 1]);

  const nowhere = page();
  nowhere.M.join();
  nowhere.sockets[0].drop();
  assert.equal(nowhere.M.status, 'alone');
  assert.equal(nowhere.timeouts.length, 0);
});

// A studio restarting, a phone that dropped its first try, a proxy that will
// not pass the upgrade: none of them is a game for one, and a lobby saying
// "You" and Start would be saying it is.
test('⚠️ behind a studio, a room that cannot be reached is looked for again, never played alone', () => {
  const p = page({ studio: true });
  p.M.join();
  p.sockets[0].drop();
  assert.equal(p.M.status, 'joining');
  assert.equal(p.M.me, null);
  assert.equal(p.timeouts.length, 1);
  p.timeouts[0].fn();
  p.sockets[1].drop();
  assert.equal(p.M.status, 'joining');
  assert.equal(p.timeouts.length, 2);
  assert.ok(p.timeouts[1].ms > p.timeouts[0].ms * 0.9, 'further apart each time');

  // Too many playing is the one refusal that waiting mends.
  p.timeouts[1].fn();
  p.sockets[2].open();
  p.sockets[2].say({ t: 'no', why: 'busy' });
  p.sockets[2].drop();
  assert.equal(p.M.status, 'busy');
  assert.equal(p.timeouts.length, 3);
});

test('⚠️ ready is said once: a room found again says what changed while you were out', async () => {
  const p = joined();
  const heard = [];
  for (const name of ['ready', 'join', 'leave', 'host', 'state']) {
    p.M.on(name, (a) => heard.push([name, a?.name ?? plain(a ?? null)]));
  }
  await settle();
  assert.deepEqual(heard.splice(0), [['ready', null]], 'in already, so told at once');
  p.M.set({ mine: 1 });
  p.flush();
  heard.splice(0);

  p.sockets[0].drop();
  p.timeouts[0].fn();
  p.sockets[1].open();
  p.sockets[1].say(welcome({
    host: 2, state: { round: 2 }, players: [{ id: 2, name: 'Bo', state: {} }, { id: 3, name: 'Cy', state: {} }],
  }));
  assert.deepEqual(heard, [
    ['leave', 'Ace'], ['join', 'Cy'], ['state', { mine: null, round: 2 }], ['host', 'Bo'],
  ], 'and no second ready: a game sets a room up on that');
  assert.equal(p.M.host, true);
});

// The studio restarted, or everybody was gone for a minute: the name is the
// same and the room is not. It holds nothing, so whatever a game set up on
// "ready" has to be set up again — said once only, the host pressed Start on
// a state with nothing in it.
test('⚠️ a room made again under the old name is ready again, and starts from nothing', () => {
  const p = joined({ max: 4 }, { host: 2, state: { board: [1, 2] } });
  const heard = [];
  // ("ready" is asked for last, and after the others are in: whoever asks
  // once it has been said is told again at once, which is not this test.)
  for (const name of ['leave', 'state', 'host']) {
    p.M.on(name, (a) => heard.push([name, a?.name ?? plain(a ?? null)]));
  }
  p.sockets[0].drop();
  // Set while out, about a room that is gone by the time I am back.
  p.M.set({ board: [1, 2, 3] });
  heard.length = 0;
  let readied = 0;
  p.M.on('ready', () => { readied += 1; heard.push(['ready', null]); });
  p.timeouts[0].fn();
  p.sockets[1].open();
  p.sockets[1].say(welcome({ born: 'b-1', host: 2, players: [{ id: 2, name: 'Bo', state: {} }] }));
  assert.deepEqual(heard, [['leave', 'Ace'], ['state', { board: null }], ['ready', null]]);
  assert.equal(readied, 1);
  assert.deepEqual(plain(p.M.state), {});
  p.flush();
  assert.deepEqual(p.sent(), [], 'what was set of the old room is not said to the new one');
});

test('⚠️ whoever stays through a blink is the same player, and nobody is host while it lasts', () => {
  const p = joined({ max: 4 }, { host: 2 });
  const ace = p.M.players[0];
  ace.sprite = 'a thing a game keeps on a player';
  assert.equal(p.M.host, true);
  p.sockets[0].drop();
  assert.equal(p.M.host, false, 'what only the host does stops behind "Finding the others…"');
  p.timeouts[0].fn();
  p.sockets[1].open();
  p.sockets[1].say(welcome({ host: 1, players: [{ id: 1, name: 'Ace', state: { x: 9 } }, { id: 2, name: 'Bo', state: {} }] }));
  assert.equal(p.M.players[0], ace);
  assert.equal(ace.sprite, 'a thing a game keeps on a player');
  assert.equal(ace.state.x, 9);
  p.sockets[1].say({ t: 'me', id: 1, s: { x: 10 } });
  assert.equal(ace.state.x, 10, 'and it is still the one that is told things');
  assert.equal(p.M.host, false);
});

// A room counts what it holds and refuses what would pass a limit — silently,
// to a page that has already changed its own copy. So the page counts first,
// the same way, and refuses out loud.
test('⚠️ what a room would refuse is refused here first, whole and out loud', () => {
  const p = joined();
  p.M.update({ x: 1, trail: 'x'.repeat(5000) });
  assert.equal(p.M.me.state.x, undefined, 'refused whole, as the room refuses');
  assert.match(p.warned.at(-1), /player's own state \(4 KB\)/);
  p.M.set({ level: 'x'.repeat(16000) });
  assert.match(p.warned.at(-1), /over 15 KB/);
  p.M.set({ ['k'.repeat(41)]: 1 });
  assert.match(p.warned.at(-1), /not a name state can have/);
  for (let i = 0; i < 4; i += 1) p.M.set({ [`map${i}`]: 'x'.repeat(14000) });
  p.M.set({ map4: 'x'.repeat(14000) });
  assert.match(p.warned.at(-1), /a room's state \(64 KB\)/);
  assert.deepEqual(Object.keys(plain(p.M.state)), ['map0', 'map1', 'map2', 'map3']);
  p.M.send('big', 'x'.repeat(16000));
  assert.match(p.warned.at(-1), /a send is 15 KB at most/);
  const before = p.warned.length;
  p.M.update({ trail: 'x'.repeat(5000) });
  assert.equal(p.warned.length, before, 'said once, however many frames it is true');

  // ⚠️ One message is 16 KB at most, or the studio closes the socket: a
  // change bigger than that goes out as several.
  p.flush();
  const sent = p.sent();
  assert.deepEqual(sent.map((m) => [m.t, Object.keys(m.s)]), [['set', ['map0']], ['set', ['map1']], ['set', ['map2']], ['set', ['map3']]]);
});

// The room drops what is over its limit, and a dropped message might be
// state, which is never said twice. So the page keeps under it: state that
// does not fit this beat waits for the next, the newest value of each key.
test('⚠️ state past what a room takes in a second waits, and nothing of it is lost', () => {
  const p = joined();
  const big = (letter) => letter.repeat(14000);
  p.M.set({ a: big('a'), b: big('b'), c: big('c'), d: big('d') });
  p.flush();
  assert.equal(p.sent().length, 4, 'a room\'s whole state at once is within the burst');
  // 96 KB at once, of which that was 56: three more of these fit, not four.
  p.M.set({ a: big('e'), b: big('f'), c: big('g'), d: big('h') });
  p.flush();
  assert.deepEqual(p.sent().map((m) => Object.keys(m.s)), [['a'], ['b'], ['c']], 'as much as there is room for');
  assert.match(p.warned.at(-1), /more state than a room takes in a second/);
  p.flush();
  assert.deepEqual(p.sent(), [], 'and the last waits, rather than being dropped by the room');
  // A second on, there is room again — and it is the newest that goes.
  p.M.set({ d: big('i') });
  p.pass(1000);
  p.flush();
  assert.deepEqual(p.sent(), [{ t: 'set', s: { d: big('i') } }]);
  // Set small while another waits: what fits goes, in its turn.
  p.M.set({ a: big('j') });
  p.M.update({ x: 1 });
  p.flush();
  assert.deepEqual(p.sent(), [{ t: 'me', s: { x: 1 } }]);
  p.M.set({ a: 'small now' });
  p.flush();
  assert.deepEqual(p.sent(), [{ t: 'set', s: { a: 'small now' } }]);
  p.flush();
  assert.deepEqual(p.sent(), []);
});

test('a link that was mangled on its way is not looked for for ever', () => {
  const p = page({ search: '?room=Saturday%20Night!', studio: true });
  p.M.join();
  assert.equal(p.sockets[0].url, 'ws://games.test/_rooms/tag?max=16', 'an open room is better than no room');
  assert.match(p.warned[0], /not a room's name/);
  const shouted = page({ search: '?room=Open-1' });
  shouted.M.join();
  assert.equal(shouted.sockets[0].url, 'ws://games.test/_rooms/tag?max=16&room=open-1');
});

test('⚠️ a handler that throws does not stop the rest being heard', () => {
  const p = joined();
  const heard = [];
  p.M.on('state', (changed, by) => heard.push(by.name));
  p.M.on('host', (h) => heard.push(`host ${h.name}`));
  p.sockets[0].drop();
  const before = p.timeouts.length;
  p.timeouts[0].fn();
  p.sockets[1].open();
  // From the room itself, so `by` is null — and a handler reading by.name throws.
  p.sockets[1].say(welcome({ host: 2, state: { round: 2 } }));
  assert.deepEqual(heard, ['host Bo']);
  assert.equal(p.M.status, 'in');
  // Thrown again on its own, so the page still reports it.
  assert.throws(() => p.timeouts.at(-1).fn(), TypeError);
  assert.equal(p.timeouts.length, before + 1);
});

// A tree's nodes, the lobby's included.
const within = (el) => [el, ...el.children.flatMap(within)];

test('the lobby: who is here, Start for the host, and the drawn controls hidden under it', () => {
  const p = joined({ max: 4 }, { host: 2 });
  let started = 0;
  let ended = 0;
  p.M.lobby({ min: 2, onStart: () => { started += 1; }, onEnd: () => { ended += 1; } });
  const veil = p.body.children.at(-1);
  const words = () => within(veil).map((el) => el.textContent).filter(Boolean);
  assert.deepEqual(words(), ['Tag', 'Ace', '★ Bo', 'Start', 'Copy the link to this room']);
  assert.ok(p.body.classList.contains('screens-open'), 'as under a Screens title: the touch controls let go');

  within(veil).find((el) => el.textContent === 'Start').onclick();
  assert.equal(p.M.state.playing, true);
  assert.equal(started, 1);
  assert.equal(veil.style.display, 'none');
  assert.equal(p.body.classList.contains('screens-open'), false);

  // The round is over, by anybody's say: the lobby is back.
  p.sockets[0].say({ t: 'set', s: { playing: false }, by: 1 });
  assert.equal(ended, 1);
  assert.equal(veil.style.display, 'flex');
  assert.ok(p.body.classList.contains('screens-open'));

  // Not the host, and one short: each says what it is waiting for.
  const guest = joined({ max: 4 });
  guest.M.lobby({ min: 3 });
  assert.ok(within(guest.body.children.at(-1)).some((el) => el.textContent === 'Waiting for 1 more…'));
  // Somebody who joins a game already going is put straight into it.
  const late = joined({ max: 4 }, { state: { playing: true } });
  let going = 0;
  late.M.lobby({ onStart: () => { going += 1; } });
  assert.equal(going, 1);
  assert.equal(late.body.children.at(-1).style.display, 'none');

  // ⚠️ Called again each round — an easy thing to write — it is the same
  // lobby with the new answers: one screen, and one onStart a Start.
  const twice = joined({ max: 4 }, { host: 2 });
  const ran = [];
  twice.M.lobby({ onStart: () => ran.push('first') });
  const screens = twice.body.children.length;
  twice.M.lobby({
    // A screen of the game's own, opened as the round starts: its mark stays.
    onStart: () => { ran.push('second'); twice.body.classList.add('screens-open'); },
  });
  assert.equal(twice.body.children.length, screens);
  within(twice.body.children.at(-1)).find((el) => el.textContent === 'Start').onclick();
  assert.deepEqual(ran, ['second']);
  assert.ok(twice.body.classList.contains('screens-open'), 'taken off before the game is told, not after');
});

// A guest (server/rooms.js, the first door): somebody with no account, let
// into a room by its link. The library's half is asking for the name once,
// and coming back as the same guest.
test('⚠️ a guest: the room\'s link, a name asked for once, and a ticket that brings them back', () => {
  const store = {};
  const search = '?room=open-1&invite=KEYkey_12-3';
  const door = 'ws://games.test/_rooms/tag?max=4&room=open-1&invite=KEYkey_12-3';
  const p = page({ search, studio: true, store });
  p.M.join({ max: 4 });
  assert.equal(p.sockets[0].url, door, 'the key goes with every ask, and no name until one is given');
  p.M.lobby();
  const refused = [];
  p.M.on('refused', (why) => refused.push(why));
  p.sockets[0].open();
  p.sockets[0].say({ t: 'no', why: 'guest' });
  const veil = p.body.children.at(-1);
  const words = () => within(veil).map((el) => el.textContent).filter(Boolean);
  assert.deepEqual(words(), ['Tag', 'Play as a guest, or sign in.', 'Play', 'Sign in']);
  assert.deepEqual([p.M.status, refused], ['guest', ['guest']]);
  // Signing in comes back to this room.
  assert.equal(within(veil).find((el) => el.textContent === 'Sign in').href, `/?next=${encodeURIComponent(`/tag/${search}`)}`);

  // Nothing typed is nothing asked, and a door that said no is not knocked on again.
  const field = within(veil).find((el) => el.tag === 'input');
  within(veil).find((el) => el.textContent === 'Play').onclick();
  p.sockets[0].drop();
  assert.equal(p.sockets.length, 1);
  field.value = '  Sam  ';
  field.onkeydown({ key: 'Enter' });
  assert.equal(p.sockets[1].url, `${door}&guest=Sam`);
  assert.equal(words()[1], 'Finding the others…');
  p.sockets[1].open();
  p.sockets[1].say(welcome({
    you: -1,
    ticket: 'TICKET',
    players: [{ id: 1, name: 'Ace', state: {} }, {
      id: -1, name: 'Sam', guest: true, avatar: { colour: '#f2a65a' }, state: {},
    }],
  }));
  assert.equal(p.M.status, 'in');
  assert.deepEqual(plain(p.M.players.map((x) => [x.id, x.guest, x.me])), [[1, false, false], [-1, true, true]]);
  // ⚠️ Said of a guest, whose name is whatever they typed — and no link to
  // copy: a guest was not told the room's key.
  assert.deepEqual(words(), ['Tag', '★ Ace', 'Sam', 'guest', 'Waiting for ★ to start…']);
  assert.equal(p.M.invite(), 'http://games.test/tag/?room=open-1');

  // A blink, and a reload in the same tab: the same guest, not asked again.
  p.sockets[1].drop();
  p.timeouts.at(-1).fn();
  assert.equal(p.sockets[2].url, `${door}&guest=Sam&ticket=TICKET`);
  const again = page({ search, studio: true, store });
  again.M.join({ max: 4 });
  assert.equal(again.sockets[0].url, `${door}&guest=Sam&ticket=TICKET`);

  // Another room's link: the name is offered, and the choice is asked again.
  const next = page({ search: '?room=open-2&invite=OTHER', studio: true, store });
  next.M.join({ max: 4 });
  next.M.lobby();
  assert.equal(next.sockets[0].url, 'ws://games.test/_rooms/tag?max=4&room=open-2&invite=OTHER');
  next.sockets[0].open();
  next.sockets[0].say({ t: 'no', why: 'guest' });
  assert.equal(within(next.body.children.at(-1)).find((el) => el.tag === 'input').value, 'Sam');

  // The link has ended: said, with the way to sign in, and never asked again
  // as the guest it had.
  const over = page({ search, studio: true, store });
  over.M.join({ max: 4 });
  over.M.lobby();
  over.sockets[0].open();
  over.sockets[0].say({ t: 'no', why: 'ended' });
  over.sockets[0].drop();
  assert.deepEqual(within(over.body.children.at(-1)).map((el) => el.textContent).filter(Boolean),
    ['Tag', 'That game is over. Ask for a new link.', 'Sign in']);
  assert.equal(over.sockets.length, 1);
  const after = page({ search, studio: true, store });
  after.M.join({ max: 4 });
  assert.equal(after.sockets[0].url, door);

  // A key something mangled is no key, and a browser that keeps nothing asks.
  const bare = page({ search: '?room=open-1&invite=a%20b' });
  bare.M.join({ max: 4 });
  assert.equal(bare.sockets[0].url, 'ws://games.test/_rooms/tag?max=4&room=open-1');
});

// Still here, and the host's place (server/rooms.js): the room goes by what a
// player does, and the library is what says so.
test('⚠️ still here: what the player does is said to the room, a few times a minute, and never what the game does', () => {
  const p = joined();
  assert.equal(p.sockets[0].heres, 1, 'coming in is doing something, and says this page will say when its player does');
  // The game goes on by itself: none of that is the player.
  p.M.update({ x: 1 });
  p.M.set({ clock: 9 });
  p.flush();
  p.pass(60000);
  p.flush();
  assert.equal(p.sockets[0].heres, 1);
  // A key, a press, the pointer: said at once, and not again for twenty seconds…
  p.input('keydown');
  p.input('pointermove');
  p.input('touchstart');
  p.pass(19000);
  p.input('pointerdown');
  p.input('wheel');
  assert.equal(p.sockets[0].heres, 2);
  // …then said when they are up, once: the room never takes a player to
  // have stopped sooner than they did.
  assert.deepEqual(p.timeouts.map((x) => x.ms), [20000]);
  p.pass(1000);
  p.timeouts[0].fn();
  assert.equal(p.sockets[0].heres, 3);
  // A gamepad says nothing of its own: it is looked at.
  p.pass(20000);
  p.pads.push(null, { buttons: [{ pressed: false }], axes: [0.1, 0] });
  p.lookAtPads();
  assert.equal(p.sockets[0].heres, 3, 'a stick at rest is nobody');
  p.pads.push({ buttons: [{ pressed: false }], axes: [0, -0.9] });
  p.lookAtPads();
  assert.equal(p.sockets[0].heres, 4);
  // Out of the room there is nobody to say it to.
  p.pass(20000);
  p.sockets[0].drop();
  p.input();
  assert.equal(p.sockets[0].heres, 4);
});

test('⚠️ a host who is away: anybody else may take the place, from a button there whatever the game shows', () => {
  const p = joined({ max: 4 });
  const heard = [];
  p.M.on('host', (h) => heard.push(h.id));
  p.M.on('leave', (x) => heard.push(`left ${x.id}`));
  const buttons = (on = p) => on.made.filter((el) => el.tag === 'button' && el.textContent === '★ Be the host');
  assert.equal(buttons().length, 0, 'no button while the host is here');

  // The room says the host is away — as a leave of nobody, which is where
  // every version of the library reads the host from.
  p.sockets[0].say({ t: 'leave', id: null, host: 1, away: true });
  assert.deepEqual(heard, [], 'nobody left, and the host is who it was');
  assert.equal(p.M.players.length, 2);
  const [button] = buttons();
  assert.equal(button.style.display, 'block');
  assert.equal(button.title.split('\n').length, 3, 'what it does, where it takes you, what it costs');

  // Back before anybody asked: the button goes.
  p.sockets[0].say({ t: 'leave', id: null, host: 1, away: false });
  assert.equal(button.style.display, 'none');

  // Away again, and pressed: asked of the room, which is what decides.
  p.sockets[0].say({ t: 'leave', id: null, host: 1, away: true });
  p.sent();
  button.onclick();
  assert.deepEqual(p.sent(), [{ t: 'host' }]);
  assert.equal(p.M.host, false, 'not until the room says so');
  p.sockets[0].say({ t: 'leave', id: null, host: 2, away: false });
  assert.equal(p.M.host, true);
  assert.deepEqual(heard, [2]);
  assert.equal(button.style.display, 'none');
  assert.equal(buttons().length, 1, 'one button, however often it is wanted');

  // A welcome says it too, to whoever comes into a room whose host has gone
  // — and the host themselves are offered nothing.
  const late = joined({ max: 4 }, { away: true });
  assert.equal(buttons(late)[0].style.display, 'block');
  assert.equal(buttons(joined({ max: 4 }, { away: true, host: 2 })).length, 0);
  // It goes with the room: out of one there is no place to take.
  late.sockets[0].drop();
  assert.equal(buttons(late)[0].style.display, 'none');
});

test('let go for doing nothing: said, and a press asks for the seat again', () => {
  const p = joined({ max: 4 });
  p.M.lobby();
  const veil = p.body.children.at(-1);
  const words = () => within(veil).map((el) => el.textContent).filter(Boolean);
  const refused = [];
  p.M.on('refused', (why) => refused.push(why));
  p.sockets[0].say({ t: 'no', why: 'away' });
  p.sockets[0].drop();
  assert.deepEqual([p.M.status, refused], ['away', ['away']]);
  assert.deepEqual(words(), ['Tag', 'You were away a while.', 'Play']);
  assert.equal(p.sockets.length, 1, 'not looked for again until asked');

  within(veil).find((el) => el.textContent === 'Play').onclick();
  assert.equal(p.sockets[1].url, 'ws://games.test/_rooms/tag?max=4&room=open-1', 'the room they were in');
  assert.equal(words()[1], 'Finding the others…');
  p.sockets[1].open();
  p.sockets[1].say(welcome());
  assert.equal(p.M.status, 'in');
});

test('an account hands on the room\'s key, and a guest is drawn in their one colour', () => {
  const p = joined({ max: 4 }, { invite: 'KEYkey_12-3' });
  assert.equal(p.M.invite(), 'http://games.test/tag/?room=open-1&invite=KEYkey_12-3');
  // A room from before keys, or a key that is not one: the link it always was.
  assert.equal(joined({ max: 4 }).M.invite(), 'http://games.test/tag/?room=open-1');
  assert.equal(joined({ max: 4 }, { invite: 'a b&c' }).M.invite(), 'http://games.test/tag/?room=open-1');

  const fills = [];
  const ctx = {
    imageSmoothingEnabled: true, beginPath() {}, arc() {}, fill() {}, fillRect() {}, drawImage() {},
    set fillStyle(v) { fills.push(v); },
  };
  p.M.drawAvatar(ctx, { avatar: { colour: '#f2a65a' } }, 0, 0, 92);
  p.M.drawAvatar(ctx, { avatar: {} }, 0, 0, 92);
  p.M.drawAvatar(ctx, { avatar: { colour: 7 } }, 0, 0, 92);
  assert.deepEqual(fills, [...Array(3).fill('#f2a65a'), ...Array(6).fill('#5b5486')]);
});

// Which map, which rules: a game's own choices belong beside Start, and the
// lobby had nowhere for them (Tag's arena and power-ups, 2026-12-28).
test('the lobby takes a node of the game\'s own, over Start, and the same one every time it is drawn', () => {
  const p = joined({ max: 4 }, { host: 2 });
  const extra = { nodeType: 1, textContent: 'Arena 2', children: [] };
  p.M.lobby({ extra });
  const veil = p.body.children.at(-1);
  const words = () => within(veil).map((el) => el.textContent).filter(Boolean);
  assert.deepEqual(words(), ['Tag', 'Ace', '★ Bo', 'Arena 2', 'Start', 'Copy the link to this room']);
  // Somebody comes in: the card is drawn again, around the very same node.
  p.sockets[0].say({ t: 'join', p: { id: 3, name: 'Cy', state: {} } });
  assert.ok(words().includes('Cy'));
  assert.ok(within(veil).includes(extra));
  // Somebody who is not the host is shown it too: what they see is the game's to say.
  const guest = joined({ max: 4 });
  guest.M.lobby({ extra });
  assert.ok(within(guest.body.children.at(-1)).includes(extra));
  // Not while the room is still being found, and anything but a node is passed by.
  const waiting = page();
  waiting.M.join({ max: 4 });
  waiting.M.lobby({ extra });
  assert.equal(within(waiting.body.children.at(-1)).includes(extra), false);
  const odd = joined({ max: 4 }, { host: 2 });
  odd.M.lobby({ extra: 'words' });
  assert.deepEqual(within(odd.body.children.at(-1)).map((el) => el.textContent).filter(Boolean),
    ['Tag', 'Ace', '★ Bo', 'Start', 'Copy the link to this room']);
});

test('⚠️ voice: only where the studio has it, only on a press, and only to somebody the room says is talking', async () => {
  // A game may ask; whether there is a button is the studio's.
  const without = joined({ max: 4, voice: true });
  assert.equal(without.made.filter((el) => el.tag === 'button').length, 0);

  const three = [{ id: 1, name: 'Ace', state: {} }, { id: 2, name: 'Bo', state: {} }, { id: 3, name: 'Cy', state: {} }];
  const p = joined({ max: 4, voice: true }, { voice: [{ urls: 'stun:stun.example:3478' }], players: three });
  const [button] = p.made.filter((el) => el.tag === 'button');
  assert.ok(button);
  assert.equal(p.tracks.length, 0, 'no microphone is asked for until it is pressed');
  const offer = { t: 'say', e: '~voice', d: { sdp: { type: 'offer', sdp: 'o' } } };

  // Pressed twice before the browser has answered: one microphone, not two
  // with nothing left to stop the first.
  button.onclick();
  button.onclick();
  await settle();
  assert.equal(p.tracks.length, 1);
  assert.deepEqual(p.sent(), [{ t: 'me', s: { _voice: true } }], 'said before anybody is rung');
  assert.equal(p.M.me.talking, true);
  // ⚠️ Whoever the room says is talking is named on the screen by the
  // library itself, whatever the game draws.
  const talkers = p.made.find((el) => el.tag === 'div' && /top:56px/.test(el.style.cssText));
  assert.equal(talkers.textContent, 'You');

  // ⚠️ Somebody the room has not said is talking gets nothing of mine.
  p.sockets[0].say({ ...offer, from: 1 });
  await settle();
  assert.equal(p.peers.length, 0);

  // The lower id rings: Ace rings me, and I ring Cy.
  p.sockets[0].say({ t: 'me', id: 1, s: { _voice: true } });
  await settle();
  assert.equal(p.peers.length, 0, 'not mine to ring');
  assert.equal(talkers.textContent, 'Ace, You');
  p.sockets[0].say({ ...offer, from: 1 });
  await settle();
  assert.deepEqual(p.peers[0].did, ['track', 'remote offer', 'local answer']);
  assert.deepEqual(plain(p.peers[0].config), { iceServers: [{ urls: 'stun:stun.example:3478' }] });
  assert.deepEqual(p.sent(), [{ t: 'say', e: '~voice', d: { sdp: { type: 'answer', sdp: 'a' } }, to: 1 }]);
  p.sockets[0].say({ t: 'me', id: 3, s: { _voice: true } });
  await settle();
  assert.deepEqual(p.peers[1].did, ['track', 'local offer']);
  assert.deepEqual(p.sent(), [{ t: 'say', e: '~voice', d: { sdp: { type: 'offer', sdp: 'o' } }, to: 3 }]);
  // An offer from the side that does not ring is not answered.
  p.sockets[0].say({ ...offer, from: 3 });
  await settle();
  assert.deepEqual(p.peers[1].did, ['track', 'local offer']);

  // One that did not connect is let go, to be rung again.
  p.peers[1].connectionState = 'failed';
  p.peers[1].onconnectionstatechange();
  assert.equal(p.peers[1].did.at(-1), 'closed');
  assert.equal(p.timeouts.length, 1);
  // ⚠️ A candidate of that call, still on its way: it makes no call of its
  // own — one nobody rang never fails, and is why nobody rings again.
  p.sockets[0].say({ t: 'say', e: '~voice', d: { ice: { candidate: 'late' } }, from: 3 });
  await settle();
  assert.equal(p.peers.length, 2);

  // Ace stops talking, and is let go; I leave the room, and my microphone is off.
  p.sockets[0].say({ t: 'me', id: 1, s: { _voice: null } });
  assert.equal(p.peers[0].did.at(-1), 'closed');
  assert.equal(button.style.display, 'block');
  p.sockets[0].drop();
  await settle();
  assert.equal(p.tracks[0].stopped, true);
  assert.equal(p.M.me.talking, false);
  assert.equal(button.style.display, 'none', 'no button out of the room: it would do nothing');
});

// Safari on a desk, 2026-12-27: the button pressed eight times, "no microphone
// (AudioSession category is not compatible with audio capture.)" eight times.
// The sound library had asked for a session that only plays.
test('⚠️ voice in Safari: talking takes a session that records, and stopping hands the old one back', async () => {
  const session = { type: 'playback' };
  const voice = [{ urls: 'stun:stun.example:3478' }];
  const p = joined({ max: 4, voice: true }, { voice }, { session });
  const [button] = p.made.filter((el) => el.tag === 'button');

  button.onclick();
  await settle();
  assert.deepEqual(p.warned, [], 'the microphone was not refused');
  assert.equal(p.tracks.length, 1);
  assert.equal(p.M.me.talking, true);
  assert.equal(session.type, 'play-and-record');

  // Stopped: a game sounds through a silenced iPhone again.
  button.onclick();
  await settle();
  assert.equal(p.tracks[0].stopped, true);
  assert.equal(session.type, 'playback');

  // A session that will not be told: refused as before, said once, not talking.
  const refusing = {};
  Object.defineProperty(refusing, 'type', { get: () => 'ambient', set() {} });
  const q = joined({ max: 4, voice: true }, { voice }, { session: refusing });
  q.made.filter((el) => el.tag === 'button')[0].onclick();
  await settle();
  assert.equal(q.warned.length, 1);
  assert.equal(q.M.me.talking, false);
});
