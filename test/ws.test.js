// The WebSocket the rooms speak (server/ws.js), against RFC 6455's own
// worked examples — the handshake of §1.3 and the frames of §5.7 — since no
// library stands behind it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  accept, acceptKey, frame, refuse, textFrame, MAX_MESSAGE_BYTES,
} from '../server/ws.js';

// What accept() needs of a socket, with everything written kept.
function fakeSocket() {
  const socket = new EventEmitter();
  Object.assign(socket, {
    written: [],
    ended: false,
    destroyed: false,
    writableLength: 0,
    write(bytes) { socket.written.push(Buffer.from(bytes)); },
    end(bytes) { if (bytes) socket.write(bytes); socket.ended = true; },
    destroy() { socket.destroyed = true; },
    setNoDelay() {},
    setTimeout() {},
  });
  return socket;
}

const request = (headers = {}) => ({
  method: 'GET',
  headers: {
    upgrade: 'websocket', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13', ...headers,
  },
});

// A frame as a browser sends one: masked.
function masked(opcode, payload, { fin = true, mask = [0x37, 0xfa, 0x21, 0x3d] } = {}) {
  const body = Buffer.from(payload);
  const head = body.length < 126
    ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | body.length])
    : Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | 126, body.length >> 8, body.length & 255]);
  const out = Buffer.from(body);
  for (let i = 0; i < out.length; i += 1) out[i] ^= mask[i & 3];
  return Buffer.concat([head, Buffer.from(mask), out]);
}

function open(headers) {
  const socket = fakeSocket();
  const ws = accept(request(headers), socket, Buffer.alloc(0));
  const heard = [];
  const closed = [];
  if (ws) {
    ws.onmessage = (text) => heard.push(text);
    ws.onclose = (code) => closed.push(code);
  }
  socket.written.length = 0;
  return {
    socket, ws, heard, closed,
  };
}

test('the handshake is the RFC\'s own', () => {
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  const socket = fakeSocket();
  assert.ok(accept(request(), socket, Buffer.alloc(0)));
  const said = socket.written[0].toString();
  assert.match(said, /^HTTP\/1\.1 101 Switching Protocols\r\n/);
  assert.match(said, /\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=\r\n\r\n$/);

  for (const bad of [{ upgrade: 'h2c' }, { 'sec-websocket-version': '8' }, { 'sec-websocket-key': undefined }]) {
    const other = fakeSocket();
    assert.equal(accept(request(bad), other, Buffer.alloc(0)), null);
    assert.match(other.written[0].toString(), /^HTTP\/1\.1 400 /);
    assert.ok(other.ended);
  }
});

test('a frame out is the RFC\'s bytes, at each of the three lengths', () => {
  assert.deepEqual([...textFrame('Hello')], [0x81, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f]);
  const medium = frame(1, Buffer.alloc(256));
  assert.deepEqual([...medium.subarray(0, 4)], [0x81, 0x7e, 0x01, 0x00]);
  const big = frame(1, Buffer.alloc(65536));
  assert.deepEqual([...big.subarray(0, 10)], [0x81, 0x7f, 0, 0, 0, 0, 0, 1, 0, 0]);
  assert.equal(big.length, 65546);
});

test('a masked message in is its text, whole or in pieces, however the bytes arrive', () => {
  const { socket, heard } = open();
  // §5.7: a single-frame masked text message.
  socket.emit('data', Buffer.from([0x81, 0x85, 0x37, 0xfa, 0x21, 0x3d, 0x7f, 0x9f, 0x4d, 0x51, 0x58]));
  assert.deepEqual(heard, ['Hello']);
  // The same message as two fragments.
  socket.emit('data', masked(1, 'Hel', { fin: false }));
  assert.equal(heard.length, 1, 'not until its last piece');
  socket.emit('data', masked(0, 'lo'));
  assert.deepEqual(heard, ['Hello', 'Hello']);
  // Two messages in one read, and one message a byte at a time.
  socket.emit('data', Buffer.concat([masked(1, 'a'), masked(1, 'b')]));
  for (const byte of masked(1, 'héllo wörld')) socket.emit('data', Buffer.from([byte]));
  assert.deepEqual(heard.slice(2), ['a', 'b', 'héllo wörld']);
  // The medium length.
  const long = 'x'.repeat(300);
  socket.emit('data', masked(1, long));
  assert.equal(heard.at(-1), long);
});

test('what came in behind the request is read once somebody is listening', async () => {
  const socket = fakeSocket();
  const ws = accept(request(), socket, masked(1, 'early'));
  const heard = [];
  ws.onmessage = (text) => heard.push(text);
  await new Promise((resolve) => { process.nextTick(resolve); });
  assert.deepEqual(heard, ['early']);
});

test('a ping is answered with its own bytes, and a pong is heard', () => {
  const { socket, ws } = open();
  socket.emit('data', masked(9, 'Hello'));
  assert.deepEqual([...socket.written[0]], [0x8a, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f], '§5.7\'s pong');
  let ponged = 0;
  ws.onpong = () => { ponged += 1; };
  ws.ping();
  assert.deepEqual([...socket.written[1]], [0x89, 0x00]);
  socket.emit('data', masked(10, ''));
  assert.equal(ponged, 1);
});

// A page cannot ping: a flood of them is not a browser, and each answer is a
// write on the one loop the whole studio shares, counted by nothing else.
test('⚠️ a stream of pings is not answered for ever: past a few a second the socket is closed', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5000 });
  const { socket, ws } = open();
  let closed = null;
  ws.onclose = (code) => { closed = code; };
  for (let i = 0; i < 5; i += 1) socket.emit('data', masked(9, ''));
  assert.equal(socket.written.length, 5);
  assert.equal(closed, null);
  // The next second is a new count: a browser's own keep-alive is never near it.
  t.mock.timers.setTime(6000);
  for (let i = 0; i < 5; i += 1) socket.emit('data', masked(9, ''));
  assert.equal(closed, null);
  socket.emit('data', Buffer.concat([masked(9, ''), masked(9, ''), masked(9, '')]));
  assert.equal(closed, 1008);
  assert.equal(socket.written.length, 11, 'ten pongs and a goodbye, and the rest unread');
});

test('⚠️ what is not a browser\'s frame ends it, each with the RFC\'s code', () => {
  const codeOf = (socket) => socket.written.at(-1).readUInt16BE(2);
  const cases = [
    ['not masked', Buffer.from([0x81, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f]), 1002],
    ['a reserved bit', Buffer.concat([Buffer.from([0xc1]), masked(1, 'x').subarray(1)]), 1002],
    ['binary', masked(2, 'x'), 1003],
    ['a continuation of nothing', masked(0, 'x'), 1002],
    ['too big', masked(1, 'x'.repeat(MAX_MESSAGE_BYTES + 1)), 1009],
    ['a control frame in pieces', masked(9, 'x', { fin: false }), 1002],
  ];
  for (const [what, bytes, code] of cases) {
    const {
      socket, ws, heard, closed,
    } = open();
    socket.emit('data', bytes);
    assert.equal(ws.open, false, what);
    assert.equal(codeOf(socket), code, what);
    assert.deepEqual(closed, [code], what);
    assert.deepEqual(heard, [], what);
    assert.equal(ws.send('after'), false, `${what}: nothing is sent to a closed one`);
  }
  // Pieces that add up to too much are too much.
  const { socket, closed } = open();
  socket.emit('data', masked(1, 'x'.repeat(MAX_MESSAGE_BYTES - 10), { fin: false }));
  socket.emit('data', masked(0, 'x'.repeat(100)));
  assert.deepEqual(closed, [1009]);
  // And so is a message in more pieces than any browser sends, empty or not.
  const many = open();
  many.socket.emit('data', masked(1, '', { fin: false }));
  for (let i = 0; i < 32; i += 1) many.socket.emit('data', masked(0, '', { fin: false }));
  assert.deepEqual(many.closed, [1009]);
});

test('⚠️ a socket refused or said goodbye to is listened to, and then let go', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Node hands an upgrade's socket over with nobody listening for its errors:
  // a peer that resets while it is refused must not be an error nobody heard.
  const refused = fakeSocket();
  refuse(refused, 404, 'Not Found');
  assert.match(refused.written[0].toString(), /^HTTP\/1\.1 404 /);
  assert.doesNotThrow(() => refused.emit('error', new Error('ECONNRESET')));
  // ⚠️ The listener's sockets are half open: ended is not gone.
  assert.equal(refused.destroyed, false);
  t.mock.timers.tick(2000);
  assert.ok(refused.destroyed, 'a peer that never hangs up does not hold it');

  const bad = fakeSocket();
  accept(request({ upgrade: 'h2c' }), bad, Buffer.alloc(0));
  assert.doesNotThrow(() => bad.emit('error', new Error('EPIPE')));

  const { socket, ws } = open();
  ws.close(1000);
  assert.ok(socket.ended);
  assert.equal(socket.destroyed, false);
  t.mock.timers.tick(2000);
  assert.ok(socket.destroyed);
});

test('a close is answered and told once, whoever starts it', () => {
  const theirs = open();
  theirs.socket.emit('data', masked(8, Buffer.from([0x03, 0xe9])));
  assert.deepEqual([...theirs.socket.written[0]], [0x88, 0x02, 0x03, 0xe9], 'their code back');
  assert.ok(theirs.socket.ended);
  theirs.socket.emit('close');
  assert.deepEqual(theirs.closed, [1001], 'once');

  const ours = open();
  ours.ws.close(4401, 'sign-in');
  assert.deepEqual([...ours.socket.written[0].subarray(0, 4)], [0x88, 0x09, 0x11, 0x31]);
  assert.equal(ours.socket.written[0].subarray(4).toString(), 'sign-in');
  assert.deepEqual(ours.closed, [4401]);

  const dropped = open();
  dropped.socket.emit('close');
  assert.deepEqual(dropped.closed, [1006], 'gone without a word');
  assert.ok(dropped.socket.destroyed);
});

test('a reader a megabyte behind is dropped, not waited for', () => {
  const { socket, ws, closed } = open();
  assert.equal(ws.send('fine'), true);
  socket.writableLength = 2 * 1024 * 1024;
  assert.equal(ws.send('too much'), false);
  assert.deepEqual(closed, [1008]);
  // ⚠️ A pong is something written too: pinging and never reading is the
  // same reader.
  const pinger = open();
  pinger.socket.writableLength = 2 * 1024 * 1024;
  pinger.socket.emit('data', masked(9, 'x'));
  assert.deepEqual(pinger.closed, [1008]);
  assert.deepEqual(pinger.socket.written, []);
});
