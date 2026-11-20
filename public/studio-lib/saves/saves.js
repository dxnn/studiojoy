// A game's save: what it keeps between plays — progress, unlocks, settings —
// as one thing. A player signed in on the games site has theirs kept by the
// studio, on every device they play on; anybody else has it in this browser.
// Every game has its own, and the studio's preview another, so trying a game
// never touches a player's save.
//
//   const save = Saves.load() || { level: 1, coins: 0 };  // what was kept, or null
//   save.coins += 5;
//   Saves.store(save);     // keep it — call it whenever it changes
//   Saves.clear();         // forget it: a "Delete save" button
//   Saves.old("my-save");  // the text this browser kept under that name before
//                          // games had saves of their own, or null — read it
//                          // once, to bring an old save over, then store it
//
// Plain data only, as State takes — numbers, words, true and false, and lists
// and groups of those — under 256 KB. ⚠️ Never localStorage: every game on
// the games site shares one, so two games keeping the same name wipe each
// other's. A game that still calls localStorage is handed its own, inside
// its save.

const Saves = (function () {
  "use strict";

  const MAX = 256 * 1024;
  // The browser's own storage, held before the game's own replaces it below.
  let real = null;
  try { real = window.localStorage; } catch (err) { real = null; }

  // Where this save is kept, as the games site says when it serves the page:
  // a player's, sent to `url`; or this browser's, under `key`. A page opened
  // some other way — straight off a file server — keeps it in this browser,
  // under its own address.
  const told = (function () {
    const el = document.getElementById("studio-saves");
    try { if (el) return JSON.parse(el.textContent); } catch (err) { /* below */ }
    return { mode: "local", key: "saves:" + location.pathname };
  })();
  const player = told.mode === "player";

  const warned = new Set();
  function warnOnce(key, message) {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn("Saves: " + message);
  }

  function read(key) {
    try {
      const text = real && key ? real.getItem(key) : null;
      return text ? JSON.parse(text) : null;
    } catch (err) { return null; }
  }
  function write(key, text) {
    try {
      if (text === null) real.removeItem(key);
      else real.setItem(key, text);
    } catch (err) { warnOnce("full", "this browser would not keep the save (" + err.message + ")"); }
  }

  let data = player ? (told.save ?? null) : read(told.key);
  let unsent = false;
  let timer = null;
  // Signed in with nothing kept yet, in a browser that kept this game's save
  // for whoever played here signed out: that one is brought along.
  if (player && data === null && read(told.key) !== null) {
    data = read(told.key);
    unsent = true;
  }

  // A player's save goes to the studio a moment after it last changed, and
  // at once when the page is put away. A refusal that waiting cannot mend —
  // too big, signed out — is said once and not tried again.
  function send() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!unsent) return;
    unsent = false;
    const body = JSON.stringify({ save: data });
    fetch(told.url, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body,
      credentials: "same-origin",
      keepalive: body.length < 60000,
    }).then((res) => {
      if (res.ok) return;
      if (res.status === 429 || res.status >= 500) later(5000);
      else warnOnce("refused", "the studio would not keep the save (" + res.status + ")");
    }, () => later(5000));
  }
  function later(ms) {
    unsent = true;
    if (!timer) timer = setTimeout(send, ms);
  }
  if (player) {
    if (unsent) later(1000);
    addEventListener("pagehide", send);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") send();
    });
  }

  function keep(text) {
    data = text === null ? null : JSON.parse(text);
    if (player) later(1000);
    else write(told.key, text);
  }

  function store(value) {
    let text;
    try { text = JSON.stringify(value === undefined ? null : value); } catch (err) {
      warnOnce("plain", "could not be kept — keep it to numbers, words, true and false, "
        + "and lists and groups of those (" + err.message + ")");
      return false;
    }
    if (text.length > MAX) {
      warnOnce("big", "could not be kept — it is " + Math.round(text.length / 1024) + " KB, and a save is at most 256");
      return false;
    }
    keep(text === "null" ? null : text);
    return true;
  }

  const load = () => (data === null ? null : JSON.parse(JSON.stringify(data)));
  const clear = () => keep(null);
  function old(name) {
    try { return real ? real.getItem(String(name)) : null; } catch (err) { return null; }
  }

  // ⚠️ localStorage, for a game written before Saves: this game's own,
  // inside its save, a name to each piece of text. A name never kept here is
  // looked for once in what this browser kept before — which is how a game
  // from then keeps its progress — and a name removed here stays removed.
  const items = () => (data && typeof data === "object" && !Array.isArray(data) ? data : {});
  const names = () => Object.keys(items()).filter((k) => items()[k] !== null);
  const change = (name, value) => store(Object.assign({}, items(), { [String(name)]: value }));
  const storage = {
    getItem(name) {
      const it = items();
      const k = String(name);
      if (Object.prototype.hasOwnProperty.call(it, k)) return it[k] === null ? null : String(it[k]);
      const was = old(k);
      if (was !== null) change(k, was);
      return was;
    },
    setItem(name, value) { change(name, String(value)); },
    removeItem(name) { change(name, null); },
    clear() {
      const gone = {};
      for (const k of Object.keys(items())) gone[k] = null;
      store(gone);
    },
    key(i) { return names()[i] ?? null; },
    get length() { return names().length; },
  };
  const own = new Proxy(storage, {
    get(t, k) { return typeof k === "symbol" || k in t ? Reflect.get(t, k) : t.getItem(k) ?? undefined; },
    set(t, k, v) { if (typeof k !== "symbol" && !(k in t)) t.setItem(k, v); return true; },
    deleteProperty(t, k) { t.removeItem(k); return true; },
    has(t, k) { return k in t || t.getItem(k) !== null; },
  });
  try {
    Object.defineProperty(window, "localStorage", { configurable: true, get: () => own });
  } catch (err) { /* the browser's own stays */ }

  return { load, store, clear, old };
})();
