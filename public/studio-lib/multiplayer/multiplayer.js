// Playing together over the network: up to 16 players in a room the studio
// keeps. Each is signed in on the games site, or a guest by the room's link.
//
//   Multiplayer.join({ max: 4 });      // once, at boot. max: seats in a room.
//                                      // voice: true adds a 🎤 where the studio has voice
//                                      // on: whoever presses it talks; p.talking says who
//   Multiplayer.lobby({ min: 2, onStart: start, onEnd: stop });  // once too.
//                                      // The waiting screen: who is here, an invite link, Start for the host.
//                                      // Everybody's onStart runs when it is pressed, or on joining a game
//                                      // already going. extra: a node of the game's own, over Start: its choices
//   Multiplayer.set({ playing: false });  // the round is over: the lobby comes back
//
//   Multiplayer.players                // everybody here, you included, in the order they
//                                      // came: { id, name, me, host, guest, level, state, smooth }
//   Multiplayer.me                     // your own, or null until you are in
//   Multiplayer.update({ x, y, hp });  // your own state, for everybody. Every frame is
//                                      // fine: only what changed goes, 20 times a second
//   p.state.x                          // what a player last said about themselves
//   p.smooth.x                         // the same with every number gliding: where to
//                                      // draw a player. A frame, a facing: use p.state
//
//   Multiplayer.state                  // what the room shares. The studio keeps it, so
//                                      // it is there for whoever joins late
//   Multiplayer.set({ round: 2, coin3: null });  // change it: named keys are merged in,
//                                      // null takes one away. Two at once: the studio decides
//   Multiplayer.host                   // true for exactly one player, passed on when they
//                                      // leave or sit idle. What only one should do — spawn
//                                      // things, run the clock — goes in if (Multiplayer.host)
//
//   Multiplayer.send("boom", { x, y });  // something that just happened, to everybody else
//   Multiplayer.send("gift", data, p.id);  // …or to one player
//   Multiplayer.on("boom", (data, from) => {});  // hear it; from is the player who sent it
//   Multiplayer.off("boom", fn);       // stop hearing it
//   Multiplayer.on("ready", () => {}); // you are in a room new to you: players and state
//                                      // are filled. A set before this is not sent
//   Multiplayer.on("join", (p) => {}); // also "leave" (p), "host" (p), "refused" (why) and
//                                      // "state" (changed, by) — by is null from the room
//
//   Multiplayer.drawAvatar(ctx, p, x, y, 64);  // a player's avatar, 64 tall, standing on x, y
//   Multiplayer.avatar(p, 64)          // the same as a node, for a game that is a page
//   Multiplayer.invite()               // the link that brings somebody to this room
//   Multiplayer.status   // "joining", "in", "alone" — or why not: "sign-in", "guest", "ended", "away", "full", "busy", "elsewhere"
//
// Plain data only — numbers, words, true and false, lists and groups of
// those: a player's own under 4 KB, the room's under 64 KB, any one value or
// send under 15 KB. More is refused, in the console. Keep it small: a room
// takes 24 KB a second from a player, and state past that goes out late.
// ⚠️ State is for what is true now (where I am, the score); send is for what
// just happened (a shot, a hit), 20 a second at most — somebody who joins
// late gets the state and never the sends. A key starting with _ is the
// library's own.
// p.level: how much that player has played together in their gear.
// The studio's preview is a room of one: open the game in its own tab to
// play with somebody.

const Multiplayer = (function () {
  "use strict";

  const SEND_MS = 50;
  const SENDS_A_SECOND = 20;
  let sendSecond = 0;
  let sends = 0;
  const MAX = 16;
  // What the room holds, counted as it counts (server/rooms.js): a change
  // that would pass one is refused here, whole and out loud, before the room
  // refuses it silently and the two no longer agree.
  const OWN_BYTES = 4 * 1024;
  const ROOM_BYTES = 64 * 1024;
  const KEY_CHARS = 40;
  // One message is at most 16 KB on the wire, so one value is under that —
  // a bigger one would close the socket — and a change goes out in as many
  // messages as it takes.
  const VALUE_BYTES = 15000;
  // ⚠️ And what the room takes a second from one player, in bytes, less a
  // margin: past it the room drops, and a dropped message might be state,
  // which is never said twice. So state waits here instead — the newest
  // value of each key is all that ever needs to go.
  const BYTES_A_SECOND = 24 * 1024;
  const BYTES_BURST = 96 * 1024;
  const ROOM_NAME = /^[a-z0-9][a-z0-9-]{0,23}$/;
  let budget = BYTES_BURST;
  let budgetAt = 0;
  const OWN = ["ready", "join", "leave", "host", "state", "refused"];
  const BARE = "#5b5486";
  // The figure: hair's box, and where each piece sits in it (the studio's
  // gear-shapes.js). A bare shape is drawn where nothing is worn.
  const FIGURE = { w: 48, h: 92 };
  const PLACE = {
    hair: [0, 0, 48, 92], head: [8, 8, 32, 32], body: [8, 40, 32, 28], legs: [8, 68, 32, 24],
  };
  const BARE_RECTS = {
    body: [[6, 0, 20, 28], [3, 0, 26, 4], [1, 2, 5, 22], [26, 2, 5, 22]],
    legs: [[7, 0, 18, 6], [7, 0, 8, 24], [17, 0, 8, 24], [5, 21, 10, 3], [17, 21, 10, 3]],
  };

  const slug = location.pathname.split("/")[1] || "";
  // ⚠️ The studio's preview owns the game's clock and has no player in it:
  // there, and on a page some other server is showing, the room is this page.
  const preview = /\/_studio\.html$/.test(location.pathname);

  // A room's link carries the room's key (`invite`): with it, somebody who is
  // not signed in is let in as a guest — a name and one colour. `linked` is
  // the key this page was opened with; `key` the one the room told an
  // account, to hand on; `guest` who this page is playing as, when a guest.
  const LINK_KEY = /^[\w-]{1,64}$/;
  const linked = (() => {
    const said = new URLSearchParams(location.search).get("invite") || "";
    return LINK_KEY.test(said) ? said : null;
  })();
  let key = null;
  // Kept for this tab, so a reload is the same guest and is not asked again.
  // ⚠️ The tab's own store and never the game's save, which is the player's.
  const KEPT = "studio-guest:" + slug;
  const guest = (() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEPT)) || {};
      // A ticket is for one room: under another link only the name is kept,
      // to be offered, and whether to play as a guest is asked again.
      const ticket = kept.key === linked ? String(kept.ticket || "") : "";
      return { name: String(kept.name || ""), ticket, playing: Boolean(ticket) };
    } catch (err) {
      return { name: "", ticket: "", playing: false };
    }
  })();
  function keepGuest() {
    try {
      sessionStorage.setItem(KEPT, JSON.stringify({ key: linked, name: guest.name, ticket: guest.ticket }));
    } catch (err) { /* a browser that keeps nothing asks for the name again */ }
  }

  let status = "idle";
  let socket = null;
  let wanted = {};
  let tries = 0;
  let room = null;
  let seats = MAX;
  let myId = null;
  let hostId = null;
  // The room says the host has done nothing for two minutes: anybody else
  // may take the place (the host's place, below).
  let hostAway = false;
  let players = [];
  const state = {};
  const mine = {};
  // What has changed since the last time anything was sent.
  let ownChange = null;
  let sharedChange = null;
  // Key → how many of my own sets of it the room has not sent back yet.
  const owed = new Map();
  // "ready" has been said, and of which making of the room (its `born`): a
  // room found again says what changed, and a new one under the old name —
  // the studio restarted, or everybody was gone a minute — is ready again.
  let ready = false;
  let born = null;
  const handlers = new Map();

  const find = (id) => players.find((p) => p.id === id) || null;
  const me = () => find(myId);

  // Said once, however often it is true: these are met every frame.
  const said = new Set();
  function warn(text) {
    if (said.has(text)) return;
    said.add(text);
    console.warn("Multiplayer: " + text);
  }

  // ⚠️ A game's handler that throws does not take the room down with it: the
  // rest of what just arrived still has to be heard. Thrown again on its
  // own, so it is still an error the page reports.
  function emit(name, a, b) {
    for (const fn of [...(handlers.get(name) || [])]) {
      try {
        fn(a, b);
      } catch (err) {
        setTimeout(() => { throw err; }, 0);
      }
    }
  }
  function on(name, fn) {
    if (!handlers.has(name)) handlers.set(name, []);
    handlers.get(name).push(fn);
    // ⚠️ Whoever asks after it was said is told at once: in the preview the
    // room is this page, and is ready before join() has even returned.
    if (name === "ready" && ready) Promise.resolve().then(fn);
  }
  function off(name, fn) {
    const list = handlers.get(name) || [];
    if (list.includes(fn)) list.splice(list.indexOf(fn), 1);
  }

  // What each key of a state was when it was last merged in, as text.
  // ⚠️ A change is told from this and never from the value itself:
  // Multiplayer.state and me.state are the very objects a game holds, so
  // `state.board[4] = "X"; set({ board: state.board })` arrives here with
  // the old value already changed — and has to be a change all the same.
  const texts = new WeakMap();
  const textsOf = (held) => texts.get(held) || texts.set(held, new Map()).get(held);
  // What a key weighs in a state, as the room weighs it.
  const weigh = (key, text) => key.length + text.length;
  // On the wire, at most: a letter that is not plain ASCII is up to three bytes.
  const wire = (text) => text.length + 2 * (text.match(/[^\x00-\x7f]/g) || []).length;

  // Named keys merged in, null taking one away. Returns what really changed.
  // With `cap`, the most the state may weigh: a change that would pass it —
  // or holds a name or a value the room would not take — is refused whole.
  function merge(into, change, cap) {
    const seen = textsOf(into);
    const next = new Map();
    for (const key of Object.keys(change || {})) {
      // As it will travel: what JSON cannot say (a function, NaN) is nothing.
      let text = JSON.stringify(change[key]);
      if (text === undefined || text === "null") text = null;
      if (text === null ? !(key in into) : seen.get(key) === text && key in into) continue;
      next.set(key, text);
    }
    if (cap) {
      let weight = 0;
      for (const [key, text] of seen) if (!next.has(key)) weight += weigh(key, text);
      for (const [key, text] of next) {
        if (text === null) continue;
        weight += weigh(key, text);
        if (key.length > KEY_CHARS || key === "__proto__") {
          warn("\"" + key.slice(0, 50) + "\" is not a name state can have (40 letters at most) — not kept");
          return null;
        }
        if (wire(text) + wire(key) > VALUE_BYTES) {
          warn("\"" + key + "\" is over 15 KB, more than one value can be — not kept. Split it over more names");
          return null;
        }
      }
      if (weight > cap) {
        warn("that is more than " + (cap === OWN_BYTES ? "a player's own state (4 KB)" : "a room's state (64 KB)")
          + " can hold — not kept");
        return null;
      }
    }
    let changed = null;
    for (const [key, text] of next) {
      if (text === null) {
        delete into[key];
        seen.delete(key);
      } else {
        into[key] = JSON.parse(text);
        seen.set(key, text);
      }
      (changed = changed || {})[key] = text === null ? null : JSON.parse(text);
    }
    return changed;
  }

  // Everything a state holds, replaced: what a room says it is, on arriving.
  // Returns what that changed, for whoever was already looking at it.
  function refill(into, from) {
    const seen = textsOf(into);
    let changed = null;
    for (const key of Object.keys(into)) {
      if (key in from) continue;
      delete into[key];
      seen.delete(key);
      (changed = changed || {})[key] = null;
    }
    for (const key of Object.keys(from)) {
      const text = JSON.stringify(from[key]);
      if (seen.get(key) !== text) (changed = changed || {})[key] = from[key];
      into[key] = JSON.parse(text);
      seen.set(key, text);
    }
    return changed;
  }

  // A player's numbers on their way from where they were to where they last
  // said they are, over about the time between two updates.
  function glide(p) {
    if (!p.was) return p.state;
    const k = (performance.now() - p.since) / p.span;
    if (k >= 1) return p.state;
    const out = {};
    for (const key of Object.keys(p.state)) {
      const to = p.state[key];
      const from = p.was[key];
      out[key] = typeof to === "number" && typeof from === "number" ? from + (to - from) * k : to;
    }
    return out;
  }

  function player(told) {
    const p = {
      id: told.id,
      name: told.name,
      // Somebody with no account, let in by the room's link.
      guest: Boolean(told.guest),
      avatar: told.avatar || {},
      level: told.level || 0,
      state: told.state || {},
      was: null,
      since: 0,
      span: SEND_MS,
    };
    Object.defineProperties(p, {
      me: { get: () => p.id === myId },
      host: { get: () => p.id === hostId },
      smooth: { get: () => glide(p) },
      talking: { get: () => Boolean(p.state._voice) },
    });
    return p;
  }

  // One message to the room, out of the second's budget. False when there
  // is not enough left of it — unless it `must` go, which is then owed.
  // Undefined with no room to say it to.
  function raw(message, must) {
    if (!socket || socket.readyState !== 1) return undefined;
    const text = JSON.stringify(message);
    const now = performance.now();
    budget = Math.min(BYTES_BURST, budget + Math.max(0, now - budgetAt) / 1000 * BYTES_A_SECOND);
    budgetAt = now;
    const bytes = wire(text);
    if (!must && budget < bytes) return false;
    budget -= bytes;
    socket.send(text);
    return true;
  }

  // A change as the messages it goes out in: each under what one may be.
  function parts(change) {
    const out = [];
    let part = null;
    let bytes = 0;
    for (const key of Object.keys(change)) {
      const size = wire(JSON.stringify(key)) + wire(JSON.stringify(change[key])) + 2;
      if (!part || bytes + size > VALUE_BYTES) {
        part = {};
        bytes = 0;
        out.push(part);
      }
      part[key] = change[key];
      bytes += size;
    }
    return out;
  }

  // ⚠️ Only into a room: what is set while the room is being found, or found
  // again, waits here for it, or it would be said to nobody and lost. And
  // only as fast as the room takes it: what does not fit this time waits
  // for the next, merged with whatever is set meanwhile.
  function flush() {
    if (status === "alone") {
      ownChange = null;
      sharedChange = null;
    }
    if (status !== "in" || !socket || socket.readyState !== 1) return;
    let held = false;
    if (ownChange) {
      if (raw({ t: "me", s: ownChange })) ownChange = null;
      else held = true;
    }
    for (const part of sharedChange ? parts(sharedChange) : []) {
      if (!raw({ t: "set", s: part })) {
        held = true;
        break;
      }
      for (const key of Object.keys(part)) {
        owed.set(key, (owed.get(key) || 0) + 1);
        delete sharedChange[key];
      }
    }
    if (sharedChange && !Object.keys(sharedChange).length) sharedChange = null;
    if (held) {
      warn("more state than a room takes in a second (24 KB) — it is going out as fast as it can. "
        + "Send less of it, or less often");
    }
  }

  // A room of one, which works the same: the preview, or no studio to ask.
  function alone() {
    status = "alone";
    myId = 0;
    hostId = 0;
    room = null;
    const p = player({ id: 0, name: "You" });
    p.state = mine;
    players = [p];
    ready = true;
    emit("ready");
  }

  function heard(m) {
    if (m.t === "welcome") {
      const before = players;
      const wasHost = hostId;
      const first = !ready;
      // The room under this name is not the one I left: made again since.
      const remade = !first && m.born !== born;
      born = m.born;
      tries = 0;
      status = "in";
      myId = m.you;
      hostId = m.host;
      hostAway = Boolean(m.away);
      room = m.room;
      seats = m.max;
      // Coming in is doing something, and says this page will say when its
      // player does: from here the room goes by that alone (still here, below).
      saidHere = performance.now();
      raw({ t: "here" }, true);
      // The room's key, for an account to hand on; a guest's own ticket,
      // which is who they are if the room has to be found again.
      key = typeof m.invite === "string" && LINK_KEY.test(m.invite) ? m.invite : null;
      if (m.ticket) {
        guest.ticket = String(m.ticket);
        keepGuest();
      }
      let changed = refill(state, m.state);
      owed.clear();
      // What I set while I was out is still to be said, and still true here
      // — but not of a room made again, which starts from nothing.
      if (remade) sharedChange = null;
      const still = sharedChange ? merge(state, sharedChange) : null;
      if (still) changed = Object.assign(changed || {}, still);
      // ⚠️ Whoever was here and still is stays the same object: a game keeps
      // things on a player, and holds on to one between frames.
      players = m.players.map((told) => {
        const p = before.find((x) => x.id === told.id);
        if (!p) return player(told);
        p.name = told.name;
        p.guest = Boolean(told.guest);
        p.avatar = told.avatar || {};
        p.level = told.level || 0;
        p.state = told.state || {};
        p.was = null;
        return p;
      });
      me().state = mine;
      // Back after a blink: what I am is said again, whole.
      if (Object.keys(mine).length) raw({ t: "me", s: mine }, true);
      ownChange = null;
      // Voice, where the studio has it and the game asked for it.
      ice = Array.isArray(m.voice) ? m.voice : null;
      if (wanted.voice && ice && !micButton) voiceButton();
      ring();
      paintMic();
      paintHost();
      if (!first) {
        // Found again after a blink: what went by while I was out, said as
        // it would have been had I been here to hear it.
        for (const p of before) if (!find(p.id)) emit("leave", p);
        for (const p of players) if (!before.includes(p)) emit("join", p);
        if (changed) emit("state", changed, null);
        if (hostId !== wasHost) emit("host", find(hostId));
      }
      // ⚠️ "ready" is for a room new to this page: the first, and one made
      // again under the old name, which holds nothing and has to be set up
      // again. Never for the same room found again — a game sets a room up
      // on "ready", and that would wipe a round every time a phone blinked.
      if (first || remade) {
        ready = true;
        emit("ready");
      }
    } else if (m.t === "join") {
      players = players.filter((p) => p.id !== m.p.id);
      const p = player(m.p);
      players.push(p);
      paintMic();
      emit("join", p);
    } else if (m.t === "leave") {
      // ⚠️ Of nobody (`id: null`) when it is only the host that changed, or
      // whether they are away: every version of this library reads the host
      // from here, so one from before hosts changed hands still hears it.
      const p = find(m.id);
      const was = hostId;
      players = players.filter((x) => x !== p);
      hostId = m.host;
      hostAway = Boolean(m.away);
      ring();
      paintMic();
      paintHost();
      if (p) emit("leave", p);
      if (hostId !== was) emit("host", find(hostId));
    } else if (m.t === "me") {
      const p = find(m.id);
      if (!p) return;
      const now = performance.now();
      p.was = glide(p);
      p.span = Math.max(SEND_MS, Math.min(250, now - p.since));
      p.since = now;
      const next = Object.assign({}, p.state);
      merge(next, m.s);
      p.state = next;
      if ("_voice" in m.s) {
        ring();
        paintMic();
      }
    } else if (m.t === "set") {
      let s = m.s;
      if (m.by === myId) {
        // ⚠️ My own, back in its place in the order — and old news by now if
        // I have set that key again since: taken as it is, a slow room would
        // wind a counter back with every echo. A key is taken from the last
        // of my sets of it to come back, and from none while one is unsent.
        s = {};
        for (const key of Object.keys(m.s)) {
          const left = (owed.get(key) || 1) - 1;
          if (left) owed.set(key, left);
          else owed.delete(key);
          if (!left && !(sharedChange && key in sharedChange)) s[key] = m.s[key];
        }
      }
      const changed = merge(state, s);
      if (changed) emit("state", changed, find(m.by));
    } else if (m.t === "say") {
      if (m.e === VOICE) signalled(m.d, find(m.from));
      // ⚠️ The library's own names are never taken from another player: a
      // hand-made "leave" or "host" would be believed by every game.
      else if (!OWN.includes(m.e) && String(m.e)[0] !== "~") emit(m.e, m.d, find(m.from));
    } else if (m.t === "no") {
      status = m.why;
      // A link that has ended took its guests with it: whoever comes by the
      // next one is asked again.
      if (m.why === "ended") {
        guest.ticket = "";
        guest.playing = false;
        keepGuest();
      }
      paintHost();
      emit("refused", m.why);
    } else if (m.t === "oops") {
      // Something of mine was not taken, so nothing is coming back for it.
      owed.clear();
      console.warn("Multiplayer: " + m.why);
    }
  }

  function connect() {
    status = "joining";
    // ⚠️ Back to the room I was in, by name: asked for none again, a blink
    // would land me in the next open one, alone, while my seat here waits.
    let asked = String(room || wanted.room || new URLSearchParams(location.search).get("room") || "").toLowerCase();
    // A name the studio would refuse — a link something mangled on its way —
    // is asked for never: refused before a word is said, it would be looked
    // for again for ever. An open room is better than no room.
    if (asked && !ROOM_NAME.test(asked)) {
      warn("\"" + asked.slice(0, 40) + "\" is not a room's name — joining an open room");
      asked = "";
    }
    let opened = false;
    // The link's key goes with every ask: it is nothing to an account, and
    // the whole way in for a guest — with a name, or the ticket a guest was
    // given, once somebody has said they are playing as one.
    const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host
      + "/_rooms/" + slug + "?max=" + seats + (asked ? "&room=" + encodeURIComponent(asked) : "")
      + (linked ? "&invite=" + linked : "")
      + (linked && guest.playing ? "&guest=" + encodeURIComponent(guest.name)
        + (guest.ticket ? "&ticket=" + encodeURIComponent(guest.ticket) : "") : ""));
    socket = ws;
    socket.onopen = () => { opened = true; };
    socket.onmessage = (e) => heard(JSON.parse(e.data));
    socket.onclose = () => {
      // One that was refused and asked again since: the new one is the room's.
      if (socket !== ws) return;
      socket = null;
      // Out of the room is out of the talk: the microphone goes off with it.
      if (mic) talk(false);
      lost(opened);
      // And its button, which does nothing out here.
      paintMic();
      paintHost();
    };
  }

  // The socket is gone: look again, or not, by what was last said.
  function lost(opened) {
    // Too many playing is the one refusal that waiting mends.
    if (status === "busy") {
      setTimeout(connect, soon(10000));
      return;
    }
    // Told why, and it is not something waiting mends.
    if (status !== "joining" && status !== "in") return;
    // ⚠️ Alone only where no studio is behind the page at all — one puts
    // where the save is kept into every page it serves. Behind one, a room
    // that could not be reached is looked for again: a studio restarting,
    // or a phone that dropped the first try, is not a game for one, and
    // a lobby that said "You" and Start would be saying it is.
    if (!opened && myId === null && !document.getElementById("studio-saves")) {
      console.warn("Multiplayer: no studio behind this page — playing alone");
      alone();
      return;
    }
    status = "joining";
    tries += 1;
    setTimeout(connect, soon(Math.min(10000, 500 * 2 ** tries)));
  }

  // About that long: not everybody a restart dropped comes back at once.
  const soon = (ms) => ms * (0.75 + Math.random() / 2);

  // Somebody said to let them in as a guest, and by what name: asked of the
  // room that said a name was all it wanted.
  function asGuest(name) {
    const said = String(name || "").trim().slice(0, 24);
    if (!said || status !== "guest") return;
    guest.name = said;
    guest.playing = true;
    keepGuest();
    connect();
    // The press is answered at once: the lobby says it is looking.
    if (repaint) repaint();
  }

  // Let go for doing nothing, and back: the seat is asked for again, in the
  // room it was in while that is still there.
  function comeBack() {
    if (status !== "away") return;
    connect();
    if (repaint) repaint();
  }

  function join(options) {
    if (status !== "idle") return;
    wanted = options || {};
    seats = Math.max(1, Math.min(MAX, Math.floor(wanted.max) || MAX));
    if (preview || typeof WebSocket === "undefined") alone();
    else connect();
  }

  function update(change) {
    const changed = merge(mine, change, OWN_BYTES);
    if (changed) ownChange = Object.assign(ownChange || {}, changed);
  }

  function set(change) {
    const changed = merge(state, change, ROOM_BYTES);
    if (!changed) return;
    // ⚠️ Before the room has been found there is nobody to tell, and what the
    // room holds wins: a game that sets its score to 0 as it loads would
    // otherwise wipe it for everybody each time somebody joined.
    if (myId === null) {
      if (status === "joining") {
        warn("set before you were in the room was not sent — "
          + "set what a room starts with on \"ready\", if (Multiplayer.host)");
      }
    } else if (status !== "alone") {
      sharedChange = Object.assign(sharedChange || {}, changed);
    }
    emit("state", changed, me());
  }

  function send(name, data, to) {
    if (OWN.includes(name) || String(name)[0] === "~") {
      console.warn("Multiplayer: \"" + name + "\" is one of the library's own — send it under another name");
      return;
    }
    // ⚠️ The studio takes so many messages a second from a player and drops
    // the rest — and a dropped one might be state, which is never said twice.
    // So the sends are held under what leaves room for it.
    const second = Math.floor(performance.now() / 1000);
    if (second !== sendSecond) {
      sendSecond = second;
      sends = 0;
    }
    sends += 1;
    if (sends > SENDS_A_SECOND) {
      if (sends === SENDS_A_SECOND + 1) {
        console.warn("Multiplayer: more than " + SENDS_A_SECOND + " sends in a second — the rest are dropped. "
          + "What is true every frame belongs in update or set");
      }
      return;
    }
    const message = { t: "say", e: String(name), d: data === undefined ? null : data, to: to === undefined ? null : to };
    if (wire(JSON.stringify(message)) > VALUE_BYTES) {
      warn("a send is 15 KB at most — \"" + name + "\" was not sent");
    } else if (raw(message) === false) {
      warn("more than a room takes in a second (24 KB) — some sends were dropped");
    }
  }

  setInterval(flush, SEND_MS);

  // ---- still here ----

  // The room lets go of a seat whose player has done nothing for ten
  // minutes, and lets anybody take the place of a host who has done nothing
  // for two (server/rooms.js). So what this player does — a key, a press,
  // the pointer moved, a gamepad — is said to it, three times a minute at
  // most. ⚠️ Never what the game does: its messages go on with nobody at the
  // screen, the host's most of all, whose page runs the clock.
  const HERE_MS = 20000;
  const PADS_MS = 2000;
  let saidHere = -Infinity;
  let hereOwed = null;
  function here() {
    const now = performance.now();
    if (status !== "in") return;
    // Inside the twenty seconds it is said when they are up, once: the room
    // never takes a player to have stopped sooner than they did.
    if (now - saidHere < HERE_MS) {
      hereOwed = hereOwed || setTimeout(() => {
        hereOwed = null;
        here();
      }, HERE_MS - (now - saidHere));
    } else if (raw({ t: "here" }, true)) {
      saidHere = now;
    }
  }
  for (const name of ["keydown", "pointerdown", "pointermove", "touchstart", "wheel"]) {
    addEventListener(name, here, { capture: true, passive: true });
  }
  // A gamepad says nothing of its own: looked at now and then.
  setInterval(() => {
    for (const pad of navigator.getGamepads ? navigator.getGamepads() : []) {
      if (pad && (pad.buttons.some((b) => b.pressed) || pad.axes.some((a) => Math.abs(a) > 0.5))) here();
    }
  }, PADS_MS);

  // ---- the host's place ----

  // A host who is away keeps the place only until somebody asks for it —
  // from this button, which is there whatever the game is showing: a round
  // whose host has gone is one nobody else can end.
  let hostButton = null;
  function paintHost() {
    const on = status === "in" && hostAway && hostId !== myId;
    if (on && !hostButton) {
      hostButton = el("button", "position:fixed;top:8px;left:8px;z-index:60;min-height:44px;padding:.5em .9em;"
        + "border-radius:.6em;border:1px solid #4be1ec;background:rgba(10,8,24,.85);color:#4be1ec;"
        + "font:700 14px/1.4 system-ui,sans-serif;cursor:pointer;", "★ Be the host");
      hostButton.title = "Be the host\nstays here\n★ has done nothing for two minutes";
      hostButton.setAttribute("aria-label", "Be the host");
      hostButton.onclick = () => raw({ t: "host" }, true);
      document.body.appendChild(hostButton);
    }
    if (hostButton) hostButton.style.display = on ? "block" : "none";
  }

  // ---- avatars ----

  const pictures = new Map();
  function pictureOf(avatar, slot) {
    const id = avatar && avatar[slot];
    if (!id) return null;
    const v = avatar.versions && avatar.versions[slot];
    const src = "/_gear/" + id + (v ? "?v=" + v : "");
    if (!pictures.has(src)) {
      const img = new Image();
      img.src = src;
      pictures.set(src, img);
    }
    return pictures.get(src);
  }

  function drawAvatar(ctx, p, x, y, height) {
    const tall = height || FIGURE.h;
    const k = tall / FIGURE.h;
    const left = x - FIGURE.w * k / 2;
    const top = y - tall;
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    // A guest wears nothing, and is the bare figure in their own colour.
    const colour = p && p.avatar && p.avatar.colour;
    for (const slot of Object.keys(PLACE)) {
      const at = PLACE[slot];
      const img = pictureOf(p && p.avatar, slot);
      if (img && img.complete && img.naturalWidth) {
        ctx.drawImage(img, left + at[0] * k, top + at[1] * k, at[2] * k, at[3] * k);
      } else if (slot !== "hair") {
        ctx.fillStyle = typeof colour === "string" ? colour : BARE;
        if (slot === "head") {
          ctx.beginPath();
          ctx.arc(left + (at[0] + 16) * k, top + (at[1] + 16) * k, 16 * k, 0, Math.PI * 2);
          ctx.fill();
        } else {
          for (const r of BARE_RECTS[slot]) {
            ctx.fillRect(left + (at[0] + r[0]) * k, top + (at[1] + r[1]) * k, r[2] * k, r[3] * k);
          }
        }
      }
    }
    ctx.imageSmoothingEnabled = smooth;
  }

  function avatar(p, height) {
    const canvas = document.createElement("canvas");
    canvas.width = FIGURE.w * 2;
    canvas.height = FIGURE.h * 2;
    // Its own look, whatever the game's stylesheet says of a canvas.
    canvas.style.cssText = "display:inline-block;margin:0;background:none;image-rendering:pixelated;"
      + "width:auto;height:" + (height || FIGURE.h) + "px;";
    const paint = () => {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawAvatar(ctx, p, FIGURE.w, canvas.height, canvas.height);
    };
    for (const slot of Object.keys(PLACE)) {
      const img = pictureOf(p && p.avatar, slot);
      if (img && !img.complete) img.addEventListener("load", paint);
    }
    paint();
    return canvas;
  }

  // The room's link: its name and — told to an account — its key, which is
  // what lets in somebody who has no account, as a guest.
  const invite = () => (room
    ? location.origin + location.pathname + "?room=" + room + (key ? "&invite=" + key : "")
    : location.href);

  // ---- voice ----

  // Talking to each other (WebRTC). The room only introduces two players;
  // what they say goes straight from one browser to the other, so it is
  // there only where the studio's operator switched it on — the welcome
  // then carries the servers that help two browsers find each other.
  // ⚠️ Nothing is asked of a microphone until its player presses the button.
  const VOICE = "~voice";
  const VOICE_MOST = 8;
  const RING_AGAIN_MS = 5000;
  let ice = null;
  let mic = null;
  let micButton = null;
  // Player id → { pc, audio, busy }: one connection to each other talker.
  const peers = new Map();

  // ⚠️ Safari keeps one audio session a page, and the sound library asks it
  // for "playback" so a game still sounds with an iPhone switched to silent —
  // under which WebKit refuses every microphone ("AudioSession category is
  // not compatible with audio capture"). So talking asks for the one kind
  // that plays and records, and stopping hands back what was there before.
  let sessionWas = null;
  function session(talking) {
    const s = navigator.audioSession;
    if (!s) return;
    try {
      if (talking) {
        if (sessionWas === null) sessionWas = s.type;
        s.type = "play-and-record";
      } else if (sessionWas !== null) {
        s.type = sessionWas;
        sessionWas = null;
      }
    } catch (err) { /* a browser that will not be told keeps what it had */ }
  }

  function hangUp(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peer.pc.close();
    peer.audio.remove();
    peers.delete(id);
  }

  function peerFor(id) {
    if (peers.has(id)) return peers.get(id);
    const pc = new RTCPeerConnection({ iceServers: ice });
    const audio = document.createElement("audio");
    audio.autoplay = true;
    audio.style.display = "none";
    document.body.appendChild(audio);
    for (const track of mic.getTracks()) pc.addTrack(track, mic);
    pc.ontrack = (e) => { audio.srcObject = e.streams[0]; };
    pc.onicecandidate = (e) => {
      if (e.candidate) raw({ t: "say", e: VOICE, d: { ice: e.candidate }, to: id }, true);
    };
    // One that did not connect is let go, and rung again in a while — or it
    // would sit here, the reason nobody rings that player again.
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== "failed" || peers.get(id) !== peer) return;
      hangUp(id);
      setTimeout(ring, RING_AGAIN_MS);
    };
    const peer = { pc, audio, busy: Promise.resolve() };
    peers.set(id, peer);
    return peer;
  }

  // One thing at a time for each connection: an answer's candidates arrive
  // on its heels, and are no use until the answer itself has been taken in.
  function inTurn(id, step) {
    const peer = peerFor(id);
    peer.busy = peer.busy.then(() => step(peer.pc)).catch((err) => {
      console.warn("Multiplayer: voice with a player did not connect (" + err.message + ")");
    });
  }

  // ⚠️ My microphone goes only to somebody the room says is talking: that is
  // a thing the studio relays and every lobby can show, so nobody listens
  // without being seen to. And an offer comes only from the side that rings.
  function signalled(d, from) {
    if (!mic || !from || !d || !from.state._voice) return;
    const offer = Boolean(d.sdp && d.sdp.type === "offer");
    if (offer && from.id > myId) return;
    // An offer is a new call: one still held from a call that failed at the
    // other end would refuse it, having the old call's keys. Anything else
    // is about a call there already is — a candidate still on its way from
    // one that was hung up would otherwise make a call nobody rang, which
    // then never fails and is the reason that player is never rung again.
    if (offer) hangUp(from.id);
    else if (!peers.has(from.id)) return;
    inTurn(from.id, async (pc) => {
      if (d.ice) return pc.addIceCandidate(d.ice);
      await pc.setRemoteDescription(d.sdp);
      if (!offer) return undefined;
      await pc.setLocalDescription(await pc.createAnswer());
      return raw({ t: "say", e: VOICE, d: { sdp: pc.localDescription }, to: from.id }, true);
    });
  }

  // Everybody else who is talking, connected to; anybody who stopped, let go.
  // Of any two, the one who came with the lower id rings the other.
  function ring() {
    for (const id of [...peers.keys()]) {
      const p = find(id);
      if (!mic || !p || !p.state._voice) hangUp(id);
    }
    if (!mic) return;
    for (const p of players) {
      if (p.me || !p.state._voice || peers.has(p.id) || myId > p.id) continue;
      inTurn(p.id, async (pc) => {
        await pc.setLocalDescription(await pc.createOffer());
        raw({ t: "say", e: VOICE, d: { sdp: pc.localDescription }, to: p.id }, true);
      });
    }
  }

  // ⚠️ Who is talking is on the screen whatever the game draws: a microphone
  // goes to whoever the room says is talking, so everybody that is true of
  // is named here, under the button — nobody listens without being seen to.
  function paintMic() {
    if (!micButton) return;
    const on = ice && status === "in";
    micButton.style.display = on ? "block" : "none";
    micButton.style.background = mic ? "#4be1ec" : "rgba(10,8,24,.7)";
    micButton.title = mic ? "Stop talking\nstays here\nyour microphone is switched off"
      : "Talk to the others\nstays here\nasks for your microphone";
    micButton.setAttribute("aria-label", mic ? "Stop talking" : "Talk to the others");
    const talking = on ? players.filter((p) => p.state._voice).map((p) => (p.me ? "You" : p.name)) : [];
    talkers.textContent = talking.join(", ");
    talkers.style.display = talking.length ? "block" : "none";
  }

  // One ask of the microphone at a time: a second press while the first is
  // being answered would take a second one, and nothing would ever stop it.
  let asking = false;
  async function talk(on) {
    if (!on) {
      if (mic) for (const track of mic.getTracks()) track.stop();
      mic = null;
      session(false);
      update({ _voice: null });
    } else if (ice && !mic && !asking && status === "in") {
      if (players.filter((p) => p.state._voice).length >= VOICE_MOST) {
        console.warn("Multiplayer: " + VOICE_MOST + " are talking already, which is as many as can");
        return;
      }
      asking = true;
      let got = null;
      session(true);
      try {
        got = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        console.warn("Multiplayer: no microphone (" + err.message + ")");
      }
      asking = false;
      // Out of the room by the time it was answered: nobody to talk to, and
      // no button on screen to switch it off with.
      if (got && status !== "in") {
        for (const track of got.getTracks()) track.stop();
        got = null;
      }
      if (!got) {
        session(false);
        return;
      }
      mic = got;
      // Said before anybody is rung, so nobody hangs up on a stranger — and
      // now, whatever is left of the second's budget.
      update({ _voice: true });
      if (ownChange && raw({ t: "me", s: ownChange }, true)) ownChange = null;
    }
    ring();
    paintMic();
  }

  let talkers = null;
  function voiceButton() {
    micButton = el("button", "position:fixed;top:8px;right:8px;z-index:60;width:44px;height:44px;"
      + "border-radius:50%;border:1px solid #4be1ec;font-size:20px;line-height:1;cursor:pointer;padding:0;", "🎤");
    micButton.onclick = () => talk(!mic);
    talkers = el("div", "position:fixed;top:56px;right:8px;z-index:60;max-width:40vw;padding:2px 8px;"
      + "border-radius:8px;background:rgba(10,8,24,.7);color:#fff;font:12px/1.4 system-ui,sans-serif;"
      + "text-align:right;pointer-events:none;");
    document.body.appendChild(micButton);
    document.body.appendChild(talkers);
    paintMic();
  }

  // ---- the lobby ----

  const WORDS = {
    joining: "Finding the others…",
    "sign-in": "Sign in on the games page to play together.",
    guest: "Play as a guest, or sign in.",
    ended: "That game is over. Ask for a new link.",
    away: "You were away a while.",
    full: "This room is full.",
    busy: "Too many are playing just now — try again in a bit.",
    elsewhere: "You are playing this in another tab.",
  };

  function el(tag, css, text) {
    const node = document.createElement(tag);
    node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const BUTTON = "font:inherit;font-weight:700;padding:.7em 1.4em;border-radius:.6em;border:0;cursor:pointer;";

  // The one lobby, what it was last told, and how to have it drawn again.
  let lobbyOf = null;
  let repaint = null;
  function lobby(options) {
    // ⚠️ Called again — each round, an easy thing to write — it is the same
    // lobby with new answers, never a second screen over the first.
    const again = lobbyOf !== null;
    lobbyOf = options || {};
    if (again) return;
    const call = (name) => {
      if (!lobbyOf[name]) return;
      try {
        lobbyOf[name]();
      } catch (err) {
        setTimeout(() => { throw err; }, 0);
      }
    };
    let playing = false;
    // What the screen last showed: drawn again only when that changes, or a
    // press that straddles a redraw lands on a button that has gone.
    let shown = null;
    let marked = false;
    const veil = el("div", "position:fixed;inset:0;z-index:50;display:flex;align-items:center;"
      + "justify-content:center;background:rgba(10,8,24,.92);color:#fff;"
      + "font:16px/1.4 system-ui,sans-serif;padding:16px;overflow:auto;");
    document.body.appendChild(veil);

    function show() {
      const min = Math.max(1, lobbyOf.min || 1);
      const now = Boolean(state.playing);
      const turned = now !== playing;
      playing = now;
      const waiting = status !== "in" && status !== "alone";
      const up = !playing || waiting;
      veil.style.display = up ? "flex" : "none";
      // ⚠️ While it is up the body wears what a Screens screen wears, so the
      // drawn controls hide and let go, as under a title screen: they sit
      // over this otherwise, and a thumb on one plays the game behind it.
      // Only what this lobby put on is taken off again — and before the
      // game is told, so a screen its onStart opens keeps the mark it makes.
      if (up) document.body.classList.add("screens-open");
      else if (marked) document.body.classList.remove("screens-open");
      marked = up;
      if (turned) call(now ? "onStart" : "onEnd");
      const showing = JSON.stringify([status, playing, myId, hostId, players.map((p) => [p.id, p.name, p.talking])]);
      if (showing === shown) return;
      shown = showing;
      const card = el("div", "max-width:520px;width:100%;text-align:center;");
      card.appendChild(el("h1", "margin:0 0 .6em;font-size:1.6em;", document.title));
      if (waiting) {
        card.appendChild(el("p", "margin:0 0 1em;", WORDS[status] || WORDS.joining));
        // The room's link is good and a name is all it wants: typed, or Enter.
        if (status === "guest") {
          const name = el("input", "font:inherit;font-size:16px;padding:.6em .8em;border-radius:.6em;border:1px solid #4be1ec;"
            + "background:#0a0818;color:#fff;width:12em;max-width:100%;margin:0 .5em .8em 0;");
          name.maxLength = 24;
          name.placeholder = "Your name";
          name.setAttribute("aria-label", "Your name");
          name.value = guest.name;
          const go = el("button", BUTTON + "background:#4be1ec;color:#0a0818;margin:0 0 .8em;", "Play");
          go.onclick = () => asGuest(name.value);
          name.onkeydown = (e) => { if (e.key === "Enter") asGuest(name.value); };
          card.appendChild(name);
          card.appendChild(go);
          card.appendChild(el("div", ""));
        }
        // Let go for doing nothing: the seat is theirs again for a press.
        if (status === "away") {
          const back = el("button", BUTTON + "background:#4be1ec;color:#0a0818;", "Play");
          back.onclick = comeBack;
          card.appendChild(back);
        }
        if (status === "sign-in" || status === "guest" || status === "ended") {
          // Signing in comes back here: the games page is told where from.
          const link = el("a", BUTTON + "display:inline-block;text-decoration:none;" + (status === "guest"
            ? "background:none;color:#4be1ec;font-weight:400;text-decoration:underline;padding:.3em;"
            : "background:#4be1ec;color:#0a0818;"), "Sign in");
          link.href = "/?next=" + encodeURIComponent(location.pathname + location.search);
          link.target = "_top";
          card.appendChild(link);
        }
      } else {
        const row = el("div", "display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin:0 0 1.2em;");
        for (const p of players) {
          const who = el("div", "width:72px;font-size:.8em;overflow-wrap:anywhere;");
          who.appendChild(avatar(p, 64));
          who.appendChild(el("div", p.me ? "font-weight:700;" : "", (p.host ? "★ " : "") + (p.talking ? "🎤 " : "") + p.name));
          // Said of a guest, whose name is whatever they typed.
          if (p.guest) who.appendChild(el("div", "opacity:.6;", "guest"));
          row.appendChild(who);
        }
        card.appendChild(row);
        // The game's own choices — which map, which rules — over Start. The
        // node is the game's: the same one goes into every card drawn, so
        // what it holds is kept, and what it shows whom is the game's to say.
        if (lobbyOf.extra && lobbyOf.extra.nodeType === 1) card.appendChild(lobbyOf.extra);
        const short = status === "in" ? min - players.length : 0;
        if (short > 0) {
          card.appendChild(el("p", "margin:0 0 1em;opacity:.8;", "Waiting for " + short + " more…"));
        } else if (hostId === myId) {
          const start = el("button", BUTTON + "background:#4be1ec;color:#0a0818;", "Start");
          start.onclick = () => set({ playing: true });
          card.appendChild(start);
        } else {
          card.appendChild(el("p", "margin:0 0 1em;opacity:.8;", "Waiting for ★ to start…"));
        }
        // An account's to hand on: a guest was not told the room's key, and
        // a link without it brings nobody they could send it to.
        if (status === "in" && !(me() && me().guest)) {
          const link = el("button", BUTTON + "display:block;margin:1em auto 0;background:none;color:#4be1ec;"
            + "font-weight:400;text-decoration:underline;", "Copy the link to this room");
          link.onclick = () => {
            if (navigator.clipboard) navigator.clipboard.writeText(invite()).then(() => { link.textContent = "Copied"; });
          };
          card.appendChild(link);
        }
      }
      veil.replaceChildren(card);
    }

    for (const name of OWN) on(name, show);
    // A room that is lost, and looked for again, says nothing of its own.
    setInterval(show, 1000);
    repaint = show;
    show();
  }

  return {
    join, lobby, update, set, send, on, off, drawAvatar, avatar, invite,
    state,
    get players() { return players; },
    get me() { return me(); },
    // ⚠️ Nobody's while the room is being looked for: what only the host does
    // must not run on behind "Finding the others…", to be said over whatever
    // the player who took over has decided since.
    get host() { return (status === "in" || status === "alone") && hostId === myId; },
    get status() { return status; },
    get room() { return room; },
  };
})();
