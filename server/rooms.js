// Rooms: where the players of a multiplayer game meet (spec/ §7,
// public/studio-lib/multiplayer). A WebSocket each, on the games origin, and
// the room is here, in this process's memory: who is in it, what each of them
// last said about themselves, and the state they all share — so somebody who
// joins late is handed the game as it stands, and it outlives whoever started
// it. Nothing is a row: a move commits nothing, like a run (spec/ §12), and a
// restart ends every room.
//
// ⚠️ No game code runs here. The studio keeps the state and the order things
// happened in; the rules stay in the page, which an LLM wrote.
//
// ⚠️ Three doors, each load-bearing:
// - **Signed in, or holding the room's own link.** `send` is words between
//   players, so a room is accounts an admin let in — and, since 2026-12-31, a
//   **guest**: somebody with no account who was handed the room's **invite**,
//   a key made with the room and told only to an account in it or in the
//   studio. Never a stranger: nobody finds one, and it ends with the room.
//   ⚠️ What a guest is not: they never make a room, are never told the
//   invite, reach no row anywhere, and are put out of a room nobody from
//   the studio has had a seat in for a minute. ⚠️ They do talk (the
//   operator's choice, 2026-12-31: a guest is somebody invited) — so where
//   voice is on, a guest and whoever they talk with learn each other's
//   addresses, as two accounts do.
// - **The page's own origin.** The player cookie rides the upgrade, and a
//   WebSocket is not held to the same-origin rule, so any site could open one
//   as whoever is signed in. `Origin` has to be this listener.
// - **A game that holds the library.** `studio/` is never a helper's to write
//   and an extra is a person's to add, so a game has rooms only once a person
//   said it is one to play together.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { accept, refuse, textFrame } from './ws.js';
import { parseCookies } from './auth.js';
import { PLAYER_COOKIE, playerForToken } from './players.js';
import { checkSlug } from './files/paths.js';
import { hasTree } from './routes/helpers.js';
import { avatarOf, gearLevels, playedTogether } from './gear.js';
import { MAX_ALIAS_CHARS } from './alias.js';
import { forbiddenCharKind } from './util/text.js';

export const MAX_PLAYERS = 16;
// What a room shares, and what one player says about themselves, as JSON.
export const MAX_STATE_BYTES = 64 * 1024;
export const MAX_OWN_BYTES = 4 * 1024;
export const MAX_ROOMS_A_GAME = 32;
// Everybody in every room: a small server's worth.
export const MAX_SOCKETS = 400;
// The library sends a player's own state and the room's twenty times a
// second each and holds its sends to twenty more: sixty, and this is room
// for that and a burst on top. ⚠️ Past it a message is dropped, and a dropped
// one may be state — so the library's own numbers have to stay under these.
const BURST = 120;
const A_SECOND = 80;
// ⚠️ And bytes, not only messages: every one is passed on to every other
// seat, and a reader a megabyte behind is dropped (server/ws.js) — so by
// count alone, one seat sending the biggest message it may, as fast as it
// may, got everybody else in its room dropped. A game's own traffic is a few
// KB a second; the burst is a whole room's state set at once, twice over.
const BYTES_BURST = 2 * MAX_STATE_BYTES;
const BYTES_A_SECOND = 32 * 1024;
const EVENT_CHARS = 40;
const PING_MS = 25 * 1000;
// A room everybody has left is kept this long, for whoever's wifi blinked.
const EMPTY_MS = 60 * 1000;
const MINUTE_MS = 60 * 1000;
// Somebody who has done nothing this long is away. A host away two minutes
// keeps the place only until anybody else in the room asks for it; a seat
// away ten is let go — which is what ends a room a tab was left open in, and
// its link with it.
export const HOST_AWAY_MS = 2 * MINUTE_MS;
export const AWAY_MS = 10 * MINUTE_MS;

export const LIBRARY_FILE = 'studio/multiplayer.js';
const ROOM_NAME = /^[a-z0-9][a-z0-9-]{0,23}$/;
const OLD_PLAYTIME = /^play-\d+$/;

// A guest is their name and one colour, the figure nobody dressed: as many
// colours as make a full room's guests mostly unalike.
export const GUEST_COLOURS = [
  '#f2a65a', '#6fcf97', '#56ccf2', '#bb6bd9', '#f2c94c', '#eb8fb0', '#7fd1c1', '#a3b1ff',
];
// Everybody who has ever come into one room as a guest, kept so a blink
// brings each back as who they were: four rooms' worth, then no more.
const GUESTS_A_ROOM = 4 * MAX_PLAYERS;

// Why a socket was closed, for the library to read: none of these is tried
// again without the player doing something. `guest` is an open door — the
// link is good, and a name is all that is wanted; `ended` is a link to a room
// that is no longer there; `away` is a seat let go for doing nothing, and
// theirs again for the asking.
export const WHY = {
  'sign-in': 4401, guest: 4403, ended: 4404, away: 4408, full: 4409, elsewhere: 4410, busy: 4429,
};

const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Named keys merged in, null taking one away, against a cap on the whole.
// Returns false, having changed nothing, when it would not fit.
function patch(held, change, cap) {
  let bytes = held.bytes;
  const sizes = new Map();
  for (const [key, value] of Object.entries(change)) {
    // ⚠️ `__proto__` set on a plain object is not a key: it is what the
    // object is, and would be counted here and never sent on.
    if (key.length > EVENT_CHARS || key === '__proto__') return false;
    const size = value === null ? 0 : key.length + JSON.stringify(value).length;
    bytes += size - (held.sizes.get(key) ?? 0);
    sizes.set(key, size);
  }
  if (bytes > cap) return false;
  for (const [key, size] of sizes) {
    if (size === 0) {
      delete held.data[key];
      held.sizes.delete(key);
    } else {
      held.data[key] = change[key];
      held.sizes.set(key, size);
    }
  }
  held.bytes = bytes;
  return true;
}
const holding = () => ({ data: {}, sizes: new Map(), bytes: 0 });

// The ICE servers voice uses, or null: no voice in this studio. On unless
// the operator says `off`, and with no server named until they name one —
// so, left alone, two players find each other on one network only and
// nobody outside the studio is told a thing. ⚠️ It is the operator's switch
// and not a game's because talking is browser to browser: two players'
// addresses are shown to each other, and to whatever servers are named here.
export function voiceConfig(env = process.env) {
  const said = (env.VOICE_ICE_SERVERS ?? '').trim();
  if (!said) return [];
  if (said.toLowerCase() === 'off') return null;
  try {
    const servers = JSON.parse(said);
    if (Array.isArray(servers)) return servers;
  } catch { /* below */ }
  // Something was meant and it is not clear what: off is the one reading
  // that tells nobody anything they were not meant to be told.
  console.error('VOICE_ICE_SERVERS is neither "off" nor a JSON list — voice is off');
  return null;
}

// Two keys, compared without saying by the clock how much of one was right.
function sameKey(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function createRooms({
  db, gamesDir, gamesUrl = null, trustProxy = false, voice = null, now = () => Date.now(),
  // Told when who is in which room has changed — somebody came or went — so
  // the studio can say who is playing now (server/index.js).
  onChange = null,
}) {
  const root = path.resolve(gamesDir);
  // `<project id>/<room>` → { key, game, name, max, seats, host, away, state,
  // emptySince, born, invite, guests, unwatched }
  const rooms = new Map();
  let sockets = 0;
  // When this process began keeping rooms, and how many it has made: together
  // a room's `born`, which no other room of any process shares.
  const started = Date.now();
  let made = 0;
  // Guests are numbered down from −1: never an account's id, which counts up
  // from 1, nor the 0 a room of one is (the library's preview).
  let guests = 0;
  const stillIn = db.prepare('SELECT 1 FROM users WHERE id = ? AND deleted = 0');
  const aliasTaken = db.prepare('SELECT 1 FROM users WHERE alias = ? COLLATE NOCASE AND deleted = 0');

  // ⚠️ From a socket's close as often as from the door: nothing thrown by
  // whoever is listening gets out of here.
  function changed() {
    try {
      onChange?.();
    } catch (err) {
      console.error(`telling who is playing: ${err.message}`);
    }
  }

  // ⚠️ The second door. Behind a proxy the name the browser used is the
  // forwarded one, and a studio told its games address is held to that too.
  function ownOrigin(req) {
    let host;
    try { host = new URL(req.headers.origin).host; } catch { return false; }
    const ours = [req.headers.host];
    if (trustProxy) ours.push(String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim());
    if (gamesUrl) ours.push(new URL(gamesUrl).host);
    return ours.includes(host);
  }

  function gameFor(raw) {
    const slug = checkSlug(raw);
    if (!slug.ok) return null;
    const game = db.prepare('SELECT id, slug, kind FROM projects WHERE slug = ?').get(slug.slug);
    if (!game || !hasTree(game)) return null;
    return fs.existsSync(path.join(root, game.slug, LIBRARY_FILE)) ? game : null;
  }

  // The room asked for by name, or the first open one with a seat free —
  // made when there is none. Null when it is full, or the game has enough.
  function roomFor(game, name, max) {
    const mine = [...rooms.values()].filter((r) => r.game === game.id);
    let room = name
      ? rooms.get(`${game.id}/${name}`)
      : mine.find((r) => r.name.startsWith('open-') && r.seats.size < r.max);
    if (room) return room.seats.size < room.max ? room : null;
    // At the cap, a room nobody is in makes way: it was only being kept for
    // whoever might come back.
    if (mine.length >= MAX_ROOMS_A_GAME) {
      const empty = mine.find((r) => r.seats.size === 0);
      if (!empty) return null;
      rooms.delete(empty.key);
    }
    let n = 1;
    while (!name && rooms.has(`${game.id}/open-${n}`)) n += 1;
    room = {
      key: `${game.id}/${name ?? `open-${n}`}`,
      game: game.id,
      name: name ?? `open-${n}`,
      max,
      seats: new Map(),
      // Whose the room is — the first in, until they leave or the place is
      // taken from them — and whether everybody was last told they are away.
      host: null,
      away: false,
      state: holding(),
      emptySince: null,
      // ⚠️ Which making of this room it is. A name comes back — after a
      // restart, or once a room nobody was in is forgotten — as a new room
      // with nothing in it, and whoever finds their way back by the name has
      // to be told it is not the one they left (the library's "ready").
      born: `${started}-${made += 1}`,
      // ⚠️ The key in this room's link, which is what lets a guest in: made
      // with the room, gone with it, and never one anybody could guess.
      invite: crypto.randomBytes(16).toString('base64url'),
      // Ticket → { id, name, colour, ticket }: every guest this room has had.
      guests: new Map(),
      // Since when nobody from the studio has had a seat here; null while
      // somebody has. A room is only ever made for an account.
      unwatched: null,
    };
    rooms.set(room.key, room);
    return room;
  }

  // A guest by the name they typed, or null for one that cannot be a name:
  // an alias's rules, since it is said wherever an alias is. ⚠️ Never a name
  // somebody already goes by — in the room, or as an account's alias — so
  // nobody comes in as somebody else: that one has a number after it.
  function newGuest(room, typed) {
    const name = String(typed ?? '').trim().replace(/\s+/g, ' ');
    if (!name || name.length > MAX_ALIAS_CHARS || forbiddenCharKind(name)) return null;
    const here = new Set([...room.seats.values(), ...room.guests.values()].map((s) => s.name.toLowerCase()));
    let called = name;
    for (let n = 2; here.has(called.toLowerCase()) || aliasTaken.get(called); n += 1) called = `${name} ${n}`;
    guests += 1;
    const guest = {
      id: -guests,
      name: called,
      colour: GUEST_COLOURS[(guests - 1) % GUEST_COLOURS.length],
      // What brings this guest back as themselves after a blink: theirs alone.
      ticket: crypto.randomBytes(16).toString('base64url'),
    };
    room.guests.set(guest.ticket, guest);
    return guest;
  }

  const watched = (room) => [...room.seats.values()].some((s) => !s.guest);
  const awayFor = (seat) => now() - seat.last;
  const hostAway = (room) => {
    const host = room.seats.get(room.host);
    return Boolean(host) && awayFor(host) >= HOST_AWAY_MS;
  };
  const told = (seat) => ({
    id: seat.id,
    name: seat.name,
    avatar: seat.avatar,
    level: seat.level,
    state: seat.own.data,
    ...(seat.guest ? { guest: true } : {}),
  });
  function tell(room, message, except = null) {
    const bytes = textFrame(JSON.stringify(message));
    for (const seat of room.seats.values()) if (seat !== except) seat.ws.send(bytes);
  }

  // Whose the room is and whether they are away, to everybody. ⚠️ Said as a
  // leave of nobody: that is where every version of the library reads the
  // host from, so one from before hosts changed hands still knows whose the
  // room is — and does not go on running its clock beside the new host's.
  function sayHost(room) {
    room.away = hostAway(room);
    tell(room, { t: 'leave', id: null, host: room.host, away: room.away });
  }

  // A seat did something: it is not away, and if it is the host's, everybody
  // who was told it was is told it is back.
  function did(room, seat) {
    seat.last = now();
    if (room.away && seat.id === room.host) sayHost(room);
  }

  function leave(room, seat) {
    if (room.seats.get(seat.id) !== seat) return;
    room.seats.delete(seat.id);
    // The host's place passes to whoever has been here longest — of those
    // not away themselves, while anybody is not.
    if (room.host === seat.id) {
      const left = [...room.seats.values()];
      room.host = (left.find((s) => awayFor(s) < HOST_AWAY_MS) ?? left[0])?.id ?? null;
    }
    room.away = hostAway(room);
    if (room.seats.size === 0) room.emptySince = now();
    else tell(room, { t: 'leave', id: seat.id, host: room.host, away: room.away });
    if (room.unwatched === null && !watched(room)) room.unwatched = now();
    changed();
  }

  function heard(room, seat, text) {
    // A second's worth comes back every second, up to the burst.
    const at = now();
    // Never less than none: a clock put back would otherwise take away.
    const seconds = Math.max(0, at - seat.at) / 1000;
    seat.tokens = Math.min(BURST, seat.tokens + seconds * A_SECOND);
    seat.bytes = Math.min(BYTES_BURST, seat.bytes + seconds * BYTES_A_SECOND);
    seat.at = at;
    const oops = (why) => seat.ws.send(JSON.stringify({ t: 'oops', why }));
    // As it came over the wire: a word in Japanese is three times its letters.
    const bytes = Buffer.byteLength(text);
    if (seat.tokens < 1 || seat.bytes < bytes) {
      // Said, but once a second at most, not once a message: the library is
      // waiting to hear its own `set` back, and has to know it will not.
      // ⚠️ The library holds itself under both limits (its own budget is
      // smaller), so this is only ever said to something else.
      if (at - seat.toldAt >= 1000) {
        seat.toldAt = at;
        oops('too much at once — some of it was dropped');
      }
      return;
    }
    seat.tokens -= 1;
    seat.bytes -= bytes;
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!plain(m)) return;
    // ⚠️ What counts as doing something. A library that says so (`here`,
    // from version 5: a key, a press, a pointer moved) is taken at its word
    // and nothing else of its counts — a game's own messages go on by
    // themselves, the host's most of all, whose page runs the clock. One
    // that never says so is an older library, and whatever it sends has to
    // count, or its player would be let go in the middle of a game. Saying
    // so falsely keeps a seat its own place and gets it nothing more.
    if (m.t === 'here') {
      seat.tells = true;
      did(room, seat);
      return;
    }
    if (!seat.tells) did(room, seat);
    seat.active = true;
    if (m.t === 'host') {
      // The host's place, for the asking, once whoever has it is away — a
      // guest's to ask for as anybody's: one left alone is the host already.
      if (seat.id === room.host || !hostAway(room)) return;
      room.host = seat.id;
      seat.last = at;
      sayHost(room);
    } else if (m.t === 'me' && plain(m.s)) {
      if (!patch(seat.own, m.s, MAX_OWN_BYTES)) {
        return oops('a player\'s own state is at most 4 KB, each name in it at most 40 letters');
      }
      tell(room, { t: 'me', id: seat.id, s: m.s }, seat);
    } else if (m.t === 'set' && plain(m.s)) {
      if (!patch(room.state, m.s, MAX_STATE_BYTES)) {
        return oops('a room\'s state is at most 64 KB, each name in it at most 40 letters');
      }
      // ⚠️ Back to whoever sent it too: the order here is the order, so two
      // players setting one key at once end up agreeing which was last.
      tell(room, { t: 'set', s: m.s, by: seat.id });
    } else if (m.t === 'say' && typeof m.e === 'string' && m.e.length <= EVENT_CHARS) {
      const message = { t: 'say', e: m.e, d: m.d ?? null, from: seat.id };
      if (m.to === undefined || m.to === null) tell(room, message, seat);
      else room.seats.get(m.to)?.ws.send(JSON.stringify(message));
    }
  }

  // The games listener's `upgrade`: /_rooms/<slug>?room=<name>&max=<seats>,
  // and for a guest &invite=<the room's key>&guest=<a name>, or &ticket=<theirs>
  // to come back.
  // ⚠️ Nothing thrown in here may get out: this is an event handler, and an
  // error nobody catches in one takes the whole studio down with it.
  function upgrade(req, socket, head) {
    try {
      comeIn(req, socket, head);
    } catch (err) {
      console.error(`a room's door: ${err.message}`);
      socket.destroy();
    }
  }

  function comeIn(req, socket, head) {
    const url = new URL(req.url, 'http://games');
    const [, slug] = /^\/_rooms\/([^/]+)$/.exec(url.pathname) ?? [];
    const game = slug ? gameFor(slug) : null;
    if (!game) return refuse(socket, 404, 'Not Found');
    if (!ownOrigin(req)) return refuse(socket, 403, 'Forbidden');
    // ⚠️ A playtime had a room of its own, `play-<id>`, until 2027-01-01: a
    // link to one, still in somebody's notifications, leads to the game's
    // room like any other way in, and never makes a room beside it.
    const said = url.searchParams.get('room');
    const name = said !== null && OLD_PLAYTIME.test(said) ? null : said;
    if (name !== null && !ROOM_NAME.test(name)) return refuse(socket, 400, 'Bad Request');
    const ws = accept(req, socket, head);
    if (!ws) return undefined;
    // From here a refusal is a message and a close: a page cannot read why
    // an upgrade failed, and it has something to tell its player.
    const no = (why) => {
      ws.send(JSON.stringify({ t: 'no', why }));
      ws.close(WHY[why]);
    };

    // ⚠️ The first door: an account, or a guest — nobody signed in, who names
    // a room that is there and holds its key. Anything less is told what it
    // would be told were there no such thing as a guest, or that the link has
    // ended; a good link with no name on it yet is told a name is wanted.
    const player = playerForToken(db, parseCookies(req.headers.cookie)[PLAYER_COOKIE]);
    const asked = name === null ? null : rooms.get(`${game.id}/${name}`);
    let guest = null;
    if (!player) {
      const key = url.searchParams.get('invite');
      if (!key) return no('sign-in');
      if (!asked || !sameKey(asked.invite, key)) return no('ended');
      // Nobody from the studio here for a minute: over, though the room is
      // kept a little longer for whoever of them comes back.
      if (asked.unwatched !== null && now() - asked.unwatched >= EMPTY_MS) return no('ended');
      guest = asked.guests.get(url.searchParams.get('ticket') ?? '') ?? null;
      if (!guest && asked.guests.size >= GUESTS_A_ROOM) return no('full');
      guest ??= newGuest(asked, url.searchParams.get('guest'));
      if (!guest) return no('guest');
    }
    const id = player ? player.id : guest.id;
    if (sockets >= MAX_SOCKETS) return no('busy');
    const seats = Number(url.searchParams.get('max'));
    const max = Number.isInteger(seats) && seats >= 1 && seats <= MAX_PLAYERS ? seats : MAX_PLAYERS;
    // One seat an account in a game: a second tab takes it over — before the
    // room is asked for, so a full one still has its own player's seat free,
    // and whoever comes back after a blink finds theirs. ⚠️ A game and not a
    // room, or one account could sit alone in every room a game may have.
    // A full room is said first: nobody loses the seat they have for one
    // they were never going to get. A guest's seat is in the one room they
    // were let into.
    if (asked && asked.seats.size >= asked.max && !asked.seats.has(id)) return no('full');
    for (const other of guest ? [asked] : rooms.values()) {
      const twin = other.game === game.id ? other.seats.get(id) : null;
      if (!twin) continue;
      leave(other, twin);
      twin.ws.send(JSON.stringify({ t: 'no', why: 'elsewhere' }));
      twin.ws.close(WHY.elsewhere);
    }
    // ⚠️ A guest comes into the room that is there, and never makes one.
    const room = guest ? asked : roomFor(game, name, max);
    if (!room) return no('busy');

    const levels = guest ? {} : gearLevels(db, id);
    const seat = {
      id,
      name: guest ? guest.name : player.alias,
      guest: Boolean(guest),
      // A guest wears nothing: the bare figure, in their one colour.
      avatar: guest
        ? { head: null, body: null, legs: null, hair: null, versions: {}, levels, colour: guest.colour }
        : { ...avatarOf(db, id), levels },
      level: Object.values(levels).reduce((n, l) => n + l, 0),
      own: holding(),
      ws,
      tokens: BURST,
      bytes: BYTES_BURST,
      toldAt: -Infinity,
      at: now(),
      ponged: true,
      active: false,
      // When they last did something — coming in is something — and whether
      // their library says when they do (`heard`).
      last: now(),
      tells: false,
    };
    sockets += 1;
    room.seats.set(seat.id, seat);
    if (!room.seats.has(room.host)) room.host = seat.id;
    room.emptySince = null;
    if (!seat.guest) room.unwatched = null;
    // ⚠️ The same care as the door: a message that breaks something ends its
    // own socket and nothing else.
    ws.onmessage = (text) => {
      try {
        heard(room, seat, text);
      } catch (err) {
        console.error(`a room's message: ${err.message}`);
        ws.close(1011);
      }
    };
    ws.onpong = () => { seat.ponged = true; };
    ws.onclose = () => {
      sockets -= 1;
      leave(room, seat);
    };
    ws.send(JSON.stringify({
      t: 'welcome',
      you: seat.id,
      room: room.name,
      born: room.born,
      max: room.max,
      host: room.host,
      away: room.away,
      players: [...room.seats.values()].map(told),
      state: room.state.data,
      voice,
      // ⚠️ The room's key to an account, who may hand it on; to a guest only
      // their own ticket (the first door, above).
      ...(seat.guest ? { ticket: guest.ticket } : { invite: room.invite }),
    }));
    tell(room, { t: 'join', p: told(seat) }, seat);
    changed();
    return undefined;
  }

  // Whoever has stopped answering goes; a room left empty long enough goes;
  // and once a minute, the gear worn by everybody who played with somebody
  // gets its minute (server/gear.js).
  let lastMinute = now();
  function tick() {
    const minute = now() - lastMinute >= MINUTE_MS;
    // A minute on from the last, not from now: the ticks are 25 s apart, and
    // counted from now a minute would be 75. Never more than one behind, so a
    // laptop that slept does not wake up owing an hour of them.
    if (minute) lastMinute = Math.max(lastMinute + MINUTE_MS, now() - MINUTE_MS);
    // ⚠️ A minute an account, not a minute a seat: somebody in three games at
    // once has played one minute, and a game's own code can open a seat in
    // any other game its player could.
    const played = new Set();
    for (const room of rooms.values()) {
      for (const seat of [...room.seats.values()]) {
        if (!seat.ponged) {
          seat.ws.close(1001);
          continue;
        }
        seat.ponged = false;
        seat.ws.ping();
      }
      if (minute) {
        // Somebody taken out of the studio (`npm run deluser`, another
        // process) is out of the room within the minute.
        for (const seat of [...room.seats.values()]) {
          if (!seat.guest && !stillIn.get(seat.id)) seat.ws.close(WHY['sign-in']);
        }
        // A guest counts as somebody played with, and has no gear to level.
        const playing = [...room.seats.values()].filter((s) => s.active);
        if (room.seats.size > 1) for (const seat of playing) if (!seat.guest) played.add(seat.id);
        for (const seat of playing) seat.active = false;
      }
      // Away ten minutes: the seat is let go and told why, and is theirs
      // again for the asking. Then whether the host is away, when that is
      // not what everybody was last told.
      for (const seat of [...room.seats.values()]) {
        if (awayFor(seat) < AWAY_MS) continue;
        seat.ws.send(JSON.stringify({ t: 'no', why: 'away' }));
        seat.ws.close(WHY.away);
      }
      if (room.seats.size > 0 && hostAway(room) !== room.away) sayHost(room);
      // ⚠️ Guests are in a room with somebody from the studio, give or take
      // the minute a blink is allowed: left to themselves longer, the link
      // has ended for them as it would have had they come then.
      if (room.unwatched !== null && now() - room.unwatched >= EMPTY_MS) {
        for (const seat of [...room.seats.values()]) {
          seat.ws.send(JSON.stringify({ t: 'no', why: 'ended' }));
          seat.ws.close(WHY.ended);
        }
      }
      if (room.seats.size === 0 && now() - room.emptySince >= EMPTY_MS) rooms.delete(room.key);
    }
    for (const id of played) playedTogether(db, id);
  }
  // ⚠️ A timer is an event handler too: nothing thrown in a tick gets out.
  const timer = setInterval(() => {
    try {
      tick();
    } catch (err) {
      console.error(`the rooms' tick: ${err.message}`);
    }
  }, PING_MS);
  timer.unref();

  return {
    upgrade,
    tick,
    // How many are playing each game now, for whoever lists them.
    playing(gameId) {
      let n = 0;
      for (const room of rooms.values()) if (room.game === gameId) n += room.seats.size;
      return n;
    },
    // Every room somebody is in, and who, host first — a seat's name is its
    // alias, or what a guest typed — for the catalog's *Playing now* list and
    // the studio's, and whether the player asking has a seat in it. ⚠️
    // `invite` is the room's key: the studio's alone to pass on (GET
    // /api/playing), and the catalog's list leaves it out.
    list(me) {
      return [...rooms.values()].filter((r) => r.seats.size > 0).map((r) => ({
        game: r.game,
        room: r.name,
        players: [...r.seats.values()].sort((a, b) => (b.id === r.host) - (a.id === r.host)).map((s) => s.name),
        max: r.max,
        mine: r.seats.has(me),
        invite: r.invite,
      }));
    },
    close() {
      clearInterval(timer);
      for (const room of rooms.values()) for (const seat of [...room.seats.values()]) seat.ws.close(1001);
      rooms.clear();
    },
  };
}
