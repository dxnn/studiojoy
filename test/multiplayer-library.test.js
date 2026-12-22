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
function page({ pathname = '/tag/', search = '' } = {}) {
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
      sockets.push(this);
    }

    send(text) { this.sent.push(JSON.parse(text)); }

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
  const node = (tag) => {
    const el = {
      tag, style: {}, children: [], setAttribute() {}, appendChild(c) { el.children.push(c); }, remove() { el.gone = true; },
    };
    made.push(el);
    return el;
  };
  const tracks = [];
  const ctx = vm.createContext({
    console: { warn: (text) => warned.push(text) },
    location: {
      pathname, search, protocol: 'http:', host: 'games.test', origin: 'http://games.test', href: `http://games.test${pathname}${search}`,
    },
    performance: { now: () => clock },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
    URLSearchParams,
    WebSocket: FakeSocket,
    RTCPeerConnection: FakePeer,
    document: { createElement: node, body: node('body'), title: 'Tag' },
    navigator: {
      mediaDevices: {
        async getUserMedia() {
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
    peers,
    tracks,
    timeouts,
    // The library's own heartbeat: what has changed goes out.
    flush: () => intervals.find((i) => i.ms === 50).fn(),
    pass: (ms) => { clock += ms; },
    // The newest socket's messages since the last look.
    sent() { return sockets.at(-1).sent.splice(0); },
  };
}

const welcome = (over = {}) => ({
  t: 'welcome', you: 2, room: 'open-1', max: 4, host: 1, state: {}, voice: null,
  players: [{ id: 1, name: 'Ace', state: {} }, { id: 2, name: 'Bo', state: {} }],
  ...over,
});

// In a room, as player 2 of two.
function joined(options, over) {
  const p = page();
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
  p.M.on('boom', (data, from) => got.push([plain(data), from.name]));
  p.sockets[0].say({ t: 'say', e: 'boom', d: { x: 1 }, from: 1 });
  assert.deepEqual(got, [[{ x: 1 }, 'Ace']]);
});

test('the studio\'s preview is a room of one, and so is a page with no studio behind it', () => {
  const preview = page({ pathname: '/tag/_studio.html' });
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

  const nowhere = page();
  nowhere.M.join();
  nowhere.sockets[0].drop();
  assert.equal(nowhere.M.status, 'alone');
  assert.equal(nowhere.timeouts.length, 0);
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

  button.onclick();
  await settle();
  assert.equal(p.tracks.length, 1);
  assert.deepEqual(p.sent(), [{ t: 'me', s: { _voice: true } }], 'said before anybody is rung');
  assert.equal(p.M.me.talking, true);

  // ⚠️ Somebody the room has not said is talking gets nothing of mine.
  p.sockets[0].say({ ...offer, from: 1 });
  await settle();
  assert.equal(p.peers.length, 0);

  // The lower id rings: Ace rings me, and I ring Cy.
  p.sockets[0].say({ t: 'me', id: 1, s: { _voice: true } });
  await settle();
  assert.equal(p.peers.length, 0, 'not mine to ring');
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

  // Ace stops talking, and is let go; I leave the room, and my microphone is off.
  p.sockets[0].say({ t: 'me', id: 1, s: { _voice: null } });
  assert.equal(p.peers[0].did.at(-1), 'closed');
  p.sockets[0].drop();
  await settle();
  assert.equal(p.tracks[0].stopped, true);
  assert.equal(p.M.me.talking, false);
});
