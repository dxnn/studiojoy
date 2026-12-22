// A WebSocket, by hand (RFC 6455). The studio has no runtime dependency, and
// what the rooms need of one is small: text both ways, a ping, a close that
// says why. No extensions, no subprotocols, nothing binary.
//
// ⚠️ Checked against the RFC's own worked examples (test/ws.test.js) and
// Node's own client, the way push.js is checked against its RFCs.

import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
// The biggest message taken. A move is a few dozen bytes.
export const MAX_MESSAGE_BYTES = 16 * 1024;
// A reader this far behind is not reading: it is dropped, not waited for.
const MAX_WAITING_BYTES = 1024 * 1024;
// The most pieces one message comes in. A browser sends a small one whole.
const MAX_PIECES = 32;
// How long a socket that has been said goodbye to is waited on.
const LINGER_MS = 2000;
// The most pings answered in a second. ⚠️ A page cannot send one — only a
// browser's own plumbing can, and rarely — so a stream of them is something
// else talking, and every answer is a write no room's limit counts.
const PINGS_A_SECOND = 5;

const TEXT = 1;
const BINARY = 2;
const CLOSE = 8;
const PING = 9;
const PONG = 10;

export const acceptKey = (key) => crypto.createHash('sha1').update(key + GUID).digest('base64');

// One whole frame out. A server's frames are never masked.
export function frame(opcode, payload = Buffer.alloc(0)) {
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) head = Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]);
  else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, payload]);
}

// A message as the frame every reader of it is sent: built once for a room.
export const textFrame = (text) => frame(TEXT, Buffer.from(text, 'utf8'));

// The last thing said on a socket, and then it is gone. ⚠️ Not `end` alone:
// the listener's sockets stay half open, so a peer that never hangs up its
// own end would hold one for good.
function last(socket, bytes) {
  socket.end(bytes);
  setTimeout(() => socket.destroy(), LINGER_MS).unref();
}

// An upgrade that is not going to happen, said in HTTP while it still can be.
// ⚠️ Node hands an upgrade's socket over with nobody listening for its
// errors, and an error nobody hears takes the studio down: a peer that
// resets while it is being refused would.
export function refuse(socket, status, text) {
  socket.on('error', () => {});
  last(socket, `HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

// Take the upgrade. Returns the open socket — `send`, `ping`, `close`, and
// `onmessage`, `onpong`, `onclose` for whoever holds it to set — or null when
// the request was not one, which has been refused already.
export function accept(req, socket, head, { maxBytes = MAX_MESSAGE_BYTES } = {}) {
  // ⚠️ Heard from here on, whatever happens next (see `refuse`).
  socket.on('error', () => {});
  const key = req.headers['sec-websocket-key'];
  if (req.method !== 'GET' || !/^websocket$/i.test(req.headers.upgrade ?? '')
    || !key || req.headers['sec-websocket-version'] !== '13') {
    refuse(socket, 400, 'Bad Request');
    return null;
  }
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(0);

  const ws = {
    open: true, onmessage: null, onpong: null, onclose: null,
  };
  // Whatever came in behind the request is the first of it, read once
  // whoever called has had the chance to listen.
  let waiting = head?.length ? head : Buffer.alloc(0);
  // A message that arrives in pieces, until its last.
  let parts = [];
  let partsBytes = 0;
  let pings = 0;
  let pingSecond = 0;

  function over(code) {
    if (!ws.open) return;
    ws.open = false;
    socket.destroy();
    ws.onclose?.(code);
  }

  // Say goodbye and go. The code is the reason: 1000 and up are the RFC's,
  // 4000 and up the rooms' own (server/rooms.js).
  ws.close = (code = 1000, reason = '') => {
    if (!ws.open) return;
    const body = Buffer.alloc(2 + Buffer.byteLength(reason));
    body.writeUInt16BE(code);
    body.write(reason, 2);
    last(socket, frame(CLOSE, body));
    ws.open = false;
    ws.onclose?.(code);
  };

  // ⚠️ Everything written goes through here — a pong too, or a peer that
  // pings and never reads fills this process's memory with its answers.
  function write(bytes) {
    if (!ws.open) return false;
    if (socket.writableLength > MAX_WAITING_BYTES) {
      over(1008);
      return false;
    }
    socket.write(bytes);
    return true;
  }

  // Text, or a frame already built by textFrame.
  ws.send = (message) => write(typeof message === 'string' ? textFrame(message) : message);
  ws.ping = () => { write(frame(PING)); };

  function read() {
    for (;;) {
      if (waiting.length < 2) return;
      const [b0, b1] = waiting;
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      // ⚠️ A browser masks every frame; one that is not masked is something
      // else talking, and reserved bits mean an extension nobody agreed to.
      if ((b0 & 0x70) !== 0 || (b1 & 0x80) === 0) return ws.close(1002);
      let length = b1 & 0x7f;
      let at = 2;
      if (length === 126) {
        if (waiting.length < 4) return;
        length = waiting.readUInt16BE(2);
        at = 4;
      } else if (length === 127) {
        if (waiting.length < 10) return;
        const big = waiting.readBigUInt64BE(2);
        if (big > BigInt(maxBytes)) return ws.close(1009);
        length = Number(big);
        at = 10;
      }
      if (length > maxBytes) return ws.close(1009);
      if (waiting.length < at + 4 + length) return;
      const mask = waiting.subarray(at, at + 4);
      const payload = Buffer.from(waiting.subarray(at + 4, at + 4 + length));
      for (let i = 0; i < length; i += 1) payload[i] ^= mask[i & 3];
      waiting = waiting.subarray(at + 4 + length);

      if (opcode >= CLOSE) {
        if (!fin || length > 125) return ws.close(1002);
        if (opcode === CLOSE) return ws.close(length >= 2 ? payload.readUInt16BE(0) : 1000);
        if (opcode === PING) {
          const second = Math.floor(Date.now() / 1000);
          if (second !== pingSecond) {
            pingSecond = second;
            pings = 0;
          }
          pings += 1;
          if (pings > PINGS_A_SECOND) return ws.close(1008);
          if (!write(frame(PONG, payload))) return undefined;
        } else if (opcode === PONG) ws.onpong?.();
        else return ws.close(1002);
        continue;
      }
      if (opcode === BINARY) return ws.close(1003);
      // A first piece is text; every later one is a continuation, and only then.
      if (opcode > BINARY || (opcode === TEXT) === (parts.length > 0)) return ws.close(1002);
      parts.push(payload);
      partsBytes += length;
      if (partsBytes > maxBytes || parts.length > MAX_PIECES) return ws.close(1009);
      if (!fin) continue;
      const text = Buffer.concat(parts).toString('utf8');
      parts = [];
      partsBytes = 0;
      ws.onmessage?.(text);
      if (!ws.open) return;
    }
  }

  socket.on('data', (chunk) => {
    if (!ws.open) return;
    waiting = waiting.length ? Buffer.concat([waiting, chunk]) : chunk;
    read();
  });
  socket.on('close', () => over(1006));
  socket.on('error', () => over(1006));
  if (waiting.length) process.nextTick(() => { if (ws.open) read(); });
  return ws;
}
