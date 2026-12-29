// Play and preview links have to name the games listener, which shares a
// machine with the studio and differs only by port (spec.md §7). Deriving that
// from the request means the hostname is configured nowhere: whatever name the
// studio was reached by, the games origin is reached by too, so `localhost`, a
// LAN address, and `chunk.local` all work with nothing exported at startup.
//
// ⚠️ `Host` is client-controlled. Only the hostname is taken from it — the
// scheme and the port are ours — and a value that is not a plausible hostname
// is refused rather than interpolated into a URL the studio hands the browser.

const HOSTNAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;
const IPV6 = /^\[[0-9a-f:.]+\]$/i;

// `Host` is `name`, `name:port`, or a bracketed IPv6 literal whose own colons
// are the reason the port can't simply be split off at the first one.
export function hostnameFrom(host) {
  if (typeof host !== 'string' || host === '') return null;
  const cut = host.startsWith('[') ? host.indexOf(']') + 1 : host.indexOf(':');
  const name = cut > 0 ? host.slice(0, cut) : host;
  if (name.startsWith('[')) return IPV6.test(name) ? name : null;
  // A fully-qualified `Host` may carry a trailing dot. Same host either way.
  const bare = name.endsWith('.') ? name.slice(0, -1) : name;
  return HOSTNAME.test(bare) ? bare : null;
}

// null when the request carries no usable hostname, which leaves the caller to
// report "no games origin" rather than build a URL around a guess. Always
// `http`: this process only ever serves plaintext, so TLS can only arrive via
// a proxy — and that deployment sets `GAMES_URL` explicitly anyway.
export function gamesUrlFrom(req, gamesPort) {
  const name = hostnameFrom(req.headers?.host);
  return name === null ? null : `http://${name}:${gamesPort}`;
}

// ⚠️ The gate against a forged write (spec.md §7), asked once, before any
// route. A game's page is the same *site* as the studio — another port, or a
// sibling hostname — so a write from it carries the studio's cookie whatever
// SameSite says, and that page is code a language model wrote. A body has to
// declare JSON (body.js), which costs a preflight the studio never grants;
// a route that reads no body had nothing, and there were eleven: archive, a
// gallery's new link, a signup approved, a plan built.
//
// Two rules, the strict one wherever it can be asked.
//
// **Strict** (since 2026-12-29): a write has to come from the studio's own
// origin, on the browser's word — `Sec-Fetch-Site`, which every current
// browser sends (Safari from 16.4), no page's script can set or take off,
// and a proxy passes on like any other header. `same-origin` is the studio's
// own page; `none` is a person, not a page. `same-site` is a game, or any
// other program on the operator's domain, and `cross-site` is everybody
// else. ⚠️ This is why it is not "an Origin that equals our Host": the
// studio does not know its own address, and behind a proxy that rewrites
// `Host` that rule would refuse every write there is, sign-in included.
//
// **Narrow**, for a browser that says nothing of the kind — an iPad that
// stopped at Safari 15: a write that says it comes from the games origin is
// refused, and so is one that says `null`, which is what a no-cors POST from
// a page sent with `Referrer-Policy: no-referrer` says, and the games origin
// sends that. What that leaves, on such a browser alone, is a third origin
// of the same site — the operator's own other programs.
//
// A request with neither header is a script or a test, not a browser.
export function forgedWrite(req, gamesUrl) {
  if (req.method === 'GET' || req.method === 'HEAD') return false;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined) return site !== 'same-origin' && site !== 'none';
  const { origin } = req.headers;
  if (origin === undefined) return false;
  if (origin === 'null') return true;
  try {
    return new URL(origin).host === new URL(gamesUrl).host;
  } catch {
    return false;
  }
}
