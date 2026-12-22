// Playing together over the network: up to 16 players in a room the studio
// keeps. Everybody in one is signed in on the games site — nobody plays with
// a stranger.
//
//   Multiplayer.join({ max: 4 });      // once, at boot. max: seats in a room, 16 at most.
//                                      // voice: true adds a 🎤 where the studio has voice
//                                      // on: whoever presses it talks; p.talking says who
//   Multiplayer.lobby({ min: 2, onStart: start, onEnd: stop });
//                                      // the waiting screen: who is here, a link to invite
//                                      // with, Start for the host. Everybody's onStart runs
//                                      // when it is pressed — and at once for whoever joins
//                                      // a game already going
//   Multiplayer.set({ playing: false });  // the round is over: the lobby comes back
//
//   Multiplayer.players                // everybody here, you included, in the order they
//                                      // came: { id, name, me, host, level, state, smooth }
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
//                                      // leave. What only one should do — spawn things, run
//                                      // the clock — goes in if (Multiplayer.host)
//
//   Multiplayer.send("boom", { x, y });  // something that just happened, to everybody else
//   Multiplayer.send("gift", data, p.id);  // …or to one player
//   Multiplayer.on("boom", (data, from) => {});  // hear it; from is the player who sent it
//   Multiplayer.off("boom", fn);       // stop hearing it
//   Multiplayer.on("ready", () => {}); // you are in: players and state are filled. Said
//                                      // once. A set before this is not sent
//   Multiplayer.on("join", (p) => {}); // also "leave" (p), "host" (p), "state" (changed, by)
//                                      // and "refused" (why)
//
//   Multiplayer.drawAvatar(ctx, p, x, y, 64);  // a player's avatar on a canvas, 64 tall,
//                                      // standing on x, y
//   Multiplayer.avatar(p, 64)          // the same as a node, for a game that is a page
//   Multiplayer.invite()               // the link that brings somebody to this room
//   Multiplayer.status                 // "joining", "in", "alone" — or why not: "sign-in",
//                                      // "full", "busy", "elsewhere"
//
// Plain data only — numbers, words, true and false, lists and groups of
// those: a player's own under 4 KB, the room's under 64 KB, one send under
// 16 KB. ⚠️ State is for what is true now (where I am, the score); send is
// for what just happened (a shot, a hit), 20 a second at most — somebody who
// joins late gets the state and never the sends. A key that starts with _ is
// the library's own.
// p.level is how much that player has played together in the gear they wear.
// In the studio's preview you are alone, in a room of one that works the
// same: open the game in its own tab, signed in, to play with somebody.

const Multiplayer = (function () {
  "use strict";

  const SEND_MS = 50;
  const SENDS_A_SECOND = 20;
  let sendSecond = 0;
  let sends = 0;
  const MAX = 16;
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

  let status = "idle";
  let socket = null;
  let wanted = {};
  let tries = 0;
  let room = null;
  let seats = MAX;
  let myId = null;
  let hostId = null;
  let players = [];
  const state = {};
  const mine = {};
  // What has changed since the last time anything was sent.
  let ownChange = null;
  let sharedChange = null;
  // Key → how many of my own sets of it the room has not sent back yet.
  const owed = new Map();
  let early = false;
  // "ready" has been said. Once a page: a room found again says what changed.
  let ready = false;
  const handlers = new Map();

  const find = (id) => players.find((p) => p.id === id) || null;
  const me = () => find(myId);

  function emit(name, a, b) {
    for (const fn of [...(handlers.get(name) || [])]) fn(a, b);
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

  // Named keys merged in, null taking one away. Returns what really changed.
  function merge(into, change) {
    const seen = textsOf(into);
    let changed = null;
    for (const key of Object.keys(change || {})) {
      // As it will travel: what JSON cannot say (a function, NaN) is nothing.
      let text = JSON.stringify(change[key]);
      if (text === undefined || text === "null") text = null;
      if (text === null ? !(key in into) : seen.get(key) === text && key in into) continue;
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

  function raw(message) {
    if (socket && socket.readyState === 1) socket.send(JSON.stringify(message));
  }

  // ⚠️ Only into a room: what is set while the room is being found, or found
  // again, waits here for it, or it would be said to nobody and lost.
  function flush() {
    if (status === "alone") {
      ownChange = null;
      sharedChange = null;
    }
    if (status !== "in" || !socket || socket.readyState !== 1) return;
    if (ownChange) raw({ t: "me", s: ownChange });
    if (sharedChange) {
      for (const key of Object.keys(sharedChange)) owed.set(key, (owed.get(key) || 0) + 1);
      raw({ t: "set", s: sharedChange });
    }
    ownChange = null;
    sharedChange = null;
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
      tries = 0;
      status = "in";
      myId = m.you;
      hostId = m.host;
      room = m.room;
      seats = m.max;
      let changed = refill(state, m.state);
      // What I set while I was out is still to be said, and still true here.
      owed.clear();
      const still = sharedChange ? merge(state, sharedChange) : null;
      if (still) changed = Object.assign(changed || {}, still);
      players = m.players.map(player);
      me().state = mine;
      // Back after a blink: what I am is said again, whole.
      if (Object.keys(mine).length) raw({ t: "me", s: mine });
      ownChange = null;
      // Voice, where the studio has it and the game asked for it.
      ice = Array.isArray(m.voice) ? m.voice : null;
      if (wanted.voice && ice && !micButton) voiceButton();
      ring();
      paintMic();
      if (!ready) {
        ready = true;
        emit("ready");
        return;
      }
      // ⚠️ Found again after a blink: not "ready" a second time — a game
      // sets a room up on that — but what went by while I was out, said as
      // it would have been had I been here to hear it.
      for (const p of before) if (!find(p.id)) emit("leave", p);
      for (const p of players) if (!before.some((x) => x.id === p.id)) emit("join", p);
      if (changed) emit("state", changed, null);
      if (hostId !== wasHost) emit("host", find(hostId));
    } else if (m.t === "join") {
      players = players.filter((p) => p.id !== m.p.id);
      const p = player(m.p);
      players.push(p);
      paintMic();
      emit("join", p);
    } else if (m.t === "leave") {
      const p = find(m.id);
      const was = hostId;
      players = players.filter((x) => x !== p);
      hostId = m.host;
      ring();
      paintMic();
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
    const asked = room || wanted.room || new URLSearchParams(location.search).get("room");
    let opened = false;
    socket = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host
      + "/_rooms/" + slug + "?max=" + seats + (asked ? "&room=" + encodeURIComponent(asked) : ""));
    socket.onopen = () => { opened = true; };
    socket.onmessage = (e) => heard(JSON.parse(e.data));
    socket.onclose = () => {
      socket = null;
      // Out of the room is out of the talk: the microphone goes off with it.
      if (mic) talk(false);
      lost(opened);
      // And its button, which does nothing out here.
      paintMic();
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

  function join(options) {
    if (status !== "idle") return;
    wanted = options || {};
    seats = Math.max(1, Math.min(MAX, Math.floor(wanted.max) || MAX));
    if (preview || typeof WebSocket === "undefined") alone();
    else connect();
  }

  function update(change) {
    const changed = merge(mine, change);
    if (changed) ownChange = Object.assign(ownChange || {}, changed);
  }

  function set(change) {
    const changed = merge(state, change);
    if (!changed) return;
    // ⚠️ Before the room has been found there is nobody to tell, and what the
    // room holds wins: a game that sets its score to 0 as it loads would
    // otherwise wipe it for everybody each time somebody joined.
    if (myId === null) {
      if (!early && status === "joining") {
        early = true;
        console.warn("Multiplayer: set before you were in the room was not sent — "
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
    raw({ t: "say", e: String(name), d: data === undefined ? null : data, to: to === undefined ? null : to });
  }

  setInterval(flush, SEND_MS);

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
    for (const slot of Object.keys(PLACE)) {
      const at = PLACE[slot];
      const img = pictureOf(p && p.avatar, slot);
      if (img && img.complete && img.naturalWidth) {
        ctx.drawImage(img, left + at[0] * k, top + at[1] * k, at[2] * k, at[3] * k);
      } else if (slot !== "hair") {
        ctx.fillStyle = BARE;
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

  const invite = () => (room ? location.origin + location.pathname + "?room=" + room : location.href);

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
      if (e.candidate) raw({ t: "say", e: VOICE, d: { ice: e.candidate }, to: id });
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
    if (d.sdp && d.sdp.type === "offer" && from.id > myId) return;
    // An offer is a new call: one still held from a call that failed at the
    // other end would refuse it, having the old call's keys.
    if (d.sdp && d.sdp.type === "offer") hangUp(from.id);
    inTurn(from.id, async (pc) => {
      if (d.ice) return pc.addIceCandidate(d.ice);
      await pc.setRemoteDescription(d.sdp);
      if (d.sdp.type !== "offer") return undefined;
      await pc.setLocalDescription(await pc.createAnswer());
      return raw({ t: "say", e: VOICE, d: { sdp: pc.localDescription }, to: from.id });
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
        raw({ t: "say", e: VOICE, d: { sdp: pc.localDescription }, to: p.id });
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
      update({ _voice: null });
    } else if (ice && !mic && !asking && status === "in") {
      if (players.filter((p) => p.state._voice).length >= VOICE_MOST) {
        console.warn("Multiplayer: " + VOICE_MOST + " are talking already, which is as many as can");
        return;
      }
      asking = true;
      let got = null;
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
      if (!got) return;
      mic = got;
      // Said before anybody is rung, so nobody hangs up on a stranger.
      update({ _voice: true });
      flush();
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

  function lobby(options) {
    const o = options || {};
    const min = Math.max(1, o.min || 1);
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
      const now = Boolean(state.playing);
      if (now !== playing) {
        playing = now;
        if (now && o.onStart) o.onStart();
        if (!now && o.onEnd) o.onEnd();
      }
      const waiting = status !== "in" && status !== "alone";
      const up = !playing || waiting;
      veil.style.display = up ? "flex" : "none";
      // ⚠️ While it is up the body wears what a Screens screen wears, so the
      // drawn controls hide and let go, as under a title screen: they sit
      // over this otherwise, and a thumb on one plays the game behind it.
      // Only what this lobby put on is taken off again.
      if (up) document.body.classList.add("screens-open");
      else if (marked) document.body.classList.remove("screens-open");
      marked = up;
      const showing = JSON.stringify([status, playing, myId, hostId, players.map((p) => [p.id, p.name, p.talking])]);
      if (showing === shown) return;
      shown = showing;
      const card = el("div", "max-width:520px;width:100%;text-align:center;");
      card.appendChild(el("h1", "margin:0 0 .6em;font-size:1.6em;", document.title));
      if (waiting) {
        card.appendChild(el("p", "margin:0 0 1em;", WORDS[status] || WORDS.joining));
        if (status === "sign-in") {
          const link = el("a", BUTTON + "display:inline-block;background:#4be1ec;color:#0a0818;text-decoration:none;", "Sign in");
          link.href = "/";
          link.target = "_top";
          card.appendChild(link);
        }
      } else {
        const row = el("div", "display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin:0 0 1.2em;");
        for (const p of players) {
          const who = el("div", "width:72px;font-size:.8em;overflow-wrap:anywhere;");
          who.appendChild(avatar(p, 64));
          who.appendChild(el("div", p.me ? "font-weight:700;" : "", (p.host ? "★ " : "") + (p.talking ? "🎤 " : "") + p.name));
          row.appendChild(who);
        }
        card.appendChild(row);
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
        if (status === "in") {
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
    show();
  }

  return {
    join, lobby, update, set, send, on, off, drawAvatar, avatar, invite,
    state,
    get players() { return players; },
    get me() { return me(); },
    get host() { return myId !== null && hostId === myId; },
    get status() { return status; },
    get room() { return room; },
  };
})();
