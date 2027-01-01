import { escapeHtml } from './util/html.js';
import {
  SLOTS, FIGURE_STYLE, hasShape, placeStyle, shapeSvg,
} from '../public/gear-shapes.js';
import { pageLook } from '../public/look.js';

// The games origin's two studio-authored pages: the catalog at `/` — the
// front door, and the one page there that is the studio's own rather than a
// game's — and a game's players page at `/:slug/_players`, everybody's scores
// and trophies for one game. Server-rendered whole — the list, the signed-in
// name, everything — because this origin serves no other studio asset and one
// self-contained page is the entire deployment.
//
// They wear the studio's look on purpose: the wordmark, the dark ground, the
// halftone and the hairline are lifted from public/css/ so the front
// door and the studio read as one place. Cyan is the studio's voice, crimson
// is JOY, and gold appears on scores — the board's, your own best — and on
// nothing else: a count of trophies is a number, not a score.
//
// Names and slugs are typed by people and these pages are served to the
// public: everything interpolated below goes through escapeHtml, and the
// client script writes only textContent.

// The dress both pages share — the palette, the ground, the hairline, the
// wordmark and the buttons. Each page adds its own rules after it.
const DRESS = `
  /* The studio's own dark, always: same ground, same halftone, same hairline
     as public/css/base.css and shell.css, so the front door matches the
     house. */
  :root {
    --bg: #15112b;
    --panel: #1a1436;
    --panel-3: #0d0a1c;
    --border: #2f2757;
    --text: #f2effe;
    --muted: #9a8fd0;
    --cyan: oklch(0.82 0.13 195);
    --cyan-hi: oklch(0.88 0.12 195);
    --ink: #0e1424;
    --red: oklch(0.76 0.19 22);
    --gold: oklch(0.85 0.15 95);
    --danger: oklch(0.72 0.19 20);
  }
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100dvh;
    font: 16px/1.5 'Space Grotesk', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    color: var(--text);
    background-color: var(--bg);
    background-image:
      radial-gradient(oklch(0.75 0.15 350 / 0.22) 1px, transparent 1px),
      radial-gradient(oklch(0.82 0.13 195 / 0.18) 1px, transparent 1px),
      linear-gradient(165deg, oklch(0.5 0.14 195 / 0.16), transparent 55%, oklch(0.5 0.16 340 / 0.18));
    background-size: 10px 10px, 10px 10px, 100% 100%;
    background-position: 0 0, 5px 5px, 0 0;
    background-attachment: fixed;
    display: flex;
    justify-content: center;
    padding: 0 20px 64px;
    -webkit-font-smoothing: antialiased;
  }
  .hairline {
    position: fixed; top: 0; left: 0; right: 0; height: 2px; z-index: 10;
    background: linear-gradient(90deg,
      oklch(0.82 0.13 195), oklch(0.75 0.15 350), oklch(0.68 0.2 20), oklch(0.85 0.15 95));
  }
  main { width: 100%; max-width: 760px; }
  header {
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    padding: 30px 0 0;
  }
  header .space { flex: 1; }
  .me { color: var(--cyan-hi); font-weight: 600; }

  /* UNBRIDLED / JOY, exactly as the studio draws it: two words and the
     little controller lying between them at the slash angle — three empty
     spans, every measurement in em (see public/css/shell.css). */
  .brand {
    margin: 0;
    display: inline-flex; align-items: center; gap: 4px;
    font-weight: 700; font-size: min(34px, 7.6vw); line-height: 1;
    letter-spacing: -0.03em; color: var(--cyan-hi); white-space: nowrap;
  }
  .brand .b2 { color: var(--red); }
  a.home { text-decoration: none; }
  .mark {
    width: 1.34em; height: 0.84em; flex-shrink: 0; margin: 0 0.03em;
    border-radius: 0.29em;
    background: linear-gradient(160deg, #9a93ab, #6c6683);
    border: 1px solid #b4adc4;
    box-shadow: 0 2px 7px rgba(0, 0, 0, 0.4);
    transform: rotate(-60deg);
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 0.11em;
  }
  .mark .dpad { position: relative; width: 0.43em; height: 0.43em; flex-shrink: 0; }
  .mark .dpad::before, .mark .dpad::after {
    content: ''; position: absolute; border-radius: 0.04em;
    background: oklch(0.82 0.13 195);
  }
  .mark .dpad::before { top: 0.148em; left: 0; width: 0.43em; height: 0.135em; }
  .mark .dpad::after { top: 0; left: 0.148em; width: 0.135em; height: 0.43em; }
  .mark .abxy {
    width: 0.375em; height: 0.375em; flex-shrink: 0;
    background-image:
      radial-gradient(circle at 22% 22%, oklch(0.85 0.15 95) 0.082em, transparent 0.086em),
      radial-gradient(circle at 78% 22%, oklch(0.72 0.19 22) 0.082em, transparent 0.086em),
      radial-gradient(circle at 22% 78%, oklch(0.78 0.15 350) 0.082em, transparent 0.086em),
      radial-gradient(circle at 78% 78%, oklch(0.72 0.16 265) 0.082em, transparent 0.086em);
  }

  button {
    background: transparent; color: var(--cyan);
    border: 1px solid color-mix(in oklab, var(--cyan) 55%, transparent);
    border-radius: 9px; padding: 6px 14px; cursor: pointer;
    font: inherit; font-weight: 600;
  }
  button:hover { background: var(--cyan); color: var(--ink); border-color: var(--cyan); }
  button.quiet { color: var(--muted); border-color: var(--border); }
  button.quiet:hover { background: transparent; color: var(--cyan); border-color: var(--cyan); }
  .note { margin: 26px 0 0; color: var(--muted); font-size: 14px; }
  .empty { color: var(--muted); margin: 26px 0 0; }
`;

const BRAND = '<h1 class="brand">UNBRIDLED<span class="mark"><span class="dpad"></span><span class="abxy"></span></span><span class="b2">JOY</span></h1>';

const HEAD = (title) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#15112b">
<title>${title}</title>
<link rel="manifest" href="/_manifest.json">
<link rel="icon" href="/_icons/icon-192.png">
<link rel="apple-touch-icon" href="/_icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Unbridled Joy">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">`;

const num = (n) => n.toLocaleString('en-US');
const has = (n) => n !== null && n !== undefined;

// A card: the game's name with its icon.png before it when it has one, its
// hero.png behind when it has that (the `hero` class and `--hero` variable
// are load-bearing — tests assert them), and its numbers stacked at the right: the board's best score in gold when the game
// keeps one, and — signed in — your own best and your trophies against what
// the game defines (ideas/front-page-players.md, rung 1) — and, in gold too,
// the joy still there to earn in it (server/joy.js). Under the card, the link
// to everybody's: its own control, because the whole card opens the game.
// Whoever made a game, as their avatar (server/gear.js): hair, a head, a body
// and legs, each a piece of gear's picture in its place, or the bare shape
// where nothing is worn — nothing, for hair — with their alias on hover: the
// games origin says no name.
const BARE = '#5b5486';
const part = (m, slot) => {
  const src = m[slot]
    ? `/_gear/${Number(m[slot])}?v=${Number(m.versions?.[slot] ?? 1)}`
    : hasShape(slot) && shapeSvg(slot, BARE);
  return src ? `<img class="${slot}" src="${src}" style="${placeStyle(slot)}" alt="">` : '';
};
const figure = (m) => (m
  ? `<span class="maker" title="made by ${escapeHtml(m.alias ?? '')}" style="${FIGURE_STYLE}">${SLOTS.map((slot) => part(m, slot)).join('')}</span>`
  : '');

const card = (g) => {
  const slug = escapeHtml(g.slug);
  const hero = g.hero ? ` class="hero" style="--hero:url('/${slug}/hero.png')"` : '';
  const icon = g.icon ? `<img class="badge" src="/${slug}/icon.png" alt="">` : '';
  const nums = [
    has(g.top) ? `<span class="top"><small>top score</small> ${num(g.top)}</span>` : '',
    has(g.best) ? `<span class="best"><small>your best</small> ${num(g.best)}</span>` : '',
    g.achievements ? `<span class="got"><small>★</small> ${g.achievements.got} of ${g.achievements.of}</span>` : '',
    has(g.joy) ? `<span class="joy"><small>joy to earn</small> ${num(g.joy)}</span>` : '',
    g.playing ? `<span class="now"><small>playing now</small> ${num(g.playing)}</span>` : '',
  ].join('');
  // Its next playtime (server/playtimes.js): the way into the game, which is
  // where it is played, its time put into the reader's own by the page's
  // script.
  const playtime = g.playtime
    ? `<a class="players" href="/${slug}/">Playtime `
      + `<time datetime="${escapeHtml(g.playtime.at)}">${escapeHtml(g.playtime.at.slice(0, 16).replace('T', ' '))} UTC</time></a>`
    : '';
  return `<li><a href="/${slug}/"${hero}>${figure(g.maker)}<span class="name">${icon}${escapeHtml(g.name)}</span>`
    + `${nums ? `<span class="nums">${nums}</span>` : ''}</a>`
    + `<a class="players" href="/${slug}/_players">Scores &amp; trophies</a>${playtime}</li>`;
};

// The catalog's *Playing now* list (server/games.js): a row a room somebody is
// in — the game, who is in it by alias, and Join, the way into that very room.
// The room you are in says so instead, and a room with no seat free says Full:
// a control that should not be pressed is left out. Signed in only, and not
// on the page while nobody is playing; the page's script keeps it current,
// building the same rows from text.
const roomRow = (r) => {
  const slug = escapeHtml(r.slug);
  const icon = r.icon ? `<img class="badge" src="/${slug}/icon.png" alt="">` : '';
  const go = r.mine ? '<span class="mine">You’re in</span>'
    : r.full ? '<span class="full">Full</span>'
      : `<a class="join" href="/${slug}/?room=${escapeHtml(encodeURIComponent(r.room))}">Join</a>`;
  return `<li><span class="what"><span class="game">${icon}${escapeHtml(r.name)}</span>`
    + `<span class="who">${r.players.map(escapeHtml).join(', ')}</span></span>${go}</li>`;
};

export function catalogPage({ games, player = null, playing = [] }) {
  const joy = player && player.joy ? ` <span class="joy">${num(player.joy)} <small>joy</small></span>` : '';
  const who = player
    ? `<span class="me">${escapeHtml(player.alias)}</span>${joy}
      <button id="signout" class="quiet">Sign out</button>`
    : `<button id="signin-go">Sign in</button>
      <button id="join-go" class="quiet">Ask to join</button>`;

  const cards = games.map(card).join('\n      ');

  // Signed in, the two forms have no button to open them, so they are not on
  // the page at all — and the script's lookups are all optional for the same
  // reason.
  const dialogs = player ? '' : `<dialog id="signin">
    <form method="dialog">
      <h2>Sign in</h2>
      <label for="si-email">Email</label>
      <input id="si-email" type="email" autocomplete="email" required>
      <label for="si-pass">Password</label>
      <input id="si-pass" type="password" autocomplete="current-password" required>
      <p class="err" id="si-err"></p>
      <div class="row">
        <button type="button" class="quiet" data-close>Cancel</button>
        <button type="submit">Sign in</button>
      </div>
    </form>
  </dialog>

  <dialog id="signup">
    <form method="dialog">
      <h2>Ask to join</h2>
      <p class="hint">Only the studio sees your name. The scoreboards show an alias instead — ask whoever lets you in for the one you want.</p>
      <label for="su-name">Your name</label>
      <input id="su-name" maxlength="100" required>
      <label for="su-email">Email</label>
      <input id="su-email" type="email" autocomplete="email" required>
      <label for="su-pass">Pick a password</label>
      <input id="su-pass" type="password" autocomplete="new-password" minlength="6" required>
      <p class="err" id="su-err"></p>
      <div class="row">
        <button type="button" class="quiet" data-close>Cancel</button>
        <button type="submit">Ask to join</button>
      </div>
    </form>
  </dialog>

  <dialog id="waiting">
    <h2>You're on the list!</h2>
    <p class="hint">One of the studio's admins will let you in. Come back and sign in once they have.</p>
    <div class="row"><button data-close>OK</button></div>
  </dialog>`;

  return `${HEAD('Unbridled Joy')}
<style>${DRESS}
  .tag { margin: 6px 0 0; color: var(--muted); }

  /* Who is in a room right now, over everything: the studio's voice, so
     cyan, with a dot that breathes. An ol, not a ul — every ul here is the
     card grid. */
  .playing {
    margin: 22px 0 18px; overflow: hidden;
    background: var(--panel); border: 1px solid var(--cyan); border-radius: 12px;
    box-shadow: 0 0 20px color-mix(in oklab, var(--cyan) 28%, transparent);
  }
  .playing h2 {
    display: flex; align-items: center; gap: 8px; margin: 0; padding: 10px 14px 8px;
    font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--cyan-hi);
  }
  .playing .dot {
    width: 8px; height: 8px; border-radius: 50%; background: var(--cyan);
    animation: pulse 1.6s ease-out infinite;
  }
  @keyframes pulse {
    from { box-shadow: 0 0 0 0 color-mix(in oklab, var(--cyan) 70%, transparent); }
    to { box-shadow: 0 0 0 8px transparent; }
  }
  @media (prefers-reduced-motion: reduce) { .playing .dot { animation: none; } }
  .playing ol { list-style: none; margin: 0; padding: 0; }
  .playing li { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-top: 1px solid var(--border); }
  .playing .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .playing .game { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .playing .badge { width: 24px; height: 24px; vertical-align: -6px; margin-right: 8px; }
  .playing .who { color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
  a.join {
    flex: 0 0 auto; display: inline-flex; align-items: center;
    padding: 6px 18px; border-radius: 9px; background: var(--cyan); color: var(--ink);
    font-size: 16px; font-weight: 700; text-decoration: none;
  }
  a.join:hover { background: var(--cyan-hi); }
  @media (pointer: coarse) { a.join { min-height: 44px; } }
  .playing .full, .playing .mine { flex: 0 0 auto; color: var(--muted); font-size: 14px; }
  .playing .mine { color: var(--cyan-hi); font-weight: 600; }

  ul {
    list-style: none; padding: 0; margin: 26px 0 0;
    display: grid; gap: 12px;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  }
  ul a:not(.players) {
    display: flex; align-items: flex-end; justify-content: space-between; gap: 10px;
    min-height: 84px; padding: 14px 16px;
    border: 1px solid var(--border); border-radius: 12px;
    /* ⚠️ background-color, never the background shorthand: the shorthand
       resets background-image to none, and the hero rule below has to be
       able to set one. */
    background-color: var(--panel);
    text-decoration: none; color: var(--text); font-weight: 600; font-size: 18px;
  }
  ul a:not(.players):hover {
    border-color: var(--cyan);
    box-shadow: 0 0 20px color-mix(in oklab, var(--cyan) 28%, transparent);
  }
  /* A game's hero picture fills its card under a dark wash, so the name
     stays legible whatever the picture is.
     ⚠️ "ul a.hero", not "a.hero": the plain card above is "ul a:not(.players)"
     and :not() carries its argument's weight, so a bare "a.hero" loses to it
     on every property they share. That is how the hero pictures vanished the
     day the players link arrived — the class and the variable were right, and
     nothing painted. */
  ul a.hero {
    min-height: 136px;
    background-image:
      linear-gradient(rgba(10, 8, 18, 0.12), rgba(10, 8, 18, 0.66)),
      var(--hero);
    background-size: cover; background-position: center;
  }
  .name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* The game's icon before its name, the size the sidebar wears it plus a
     little, since a card is bigger than a row. */
  .badge { width: 28px; height: 28px; border-radius: 7px; vertical-align: -8px; margin-right: 10px; }
  /* Whoever made it, hair behind a head over a body over legs, each piece
     placed by its own style attribute (gear-shapes.js), pixels kept square. */
  .maker { flex: 0 0 auto; width: 30px; margin-right: 12px; }
  .maker img { display: block; image-rendering: pixelated; }
  /* The numbers, stacked at the card's foot: scores in gold, the trophy count
     in the page's own ink, because a count is a number but not a score. */
  .nums { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex-shrink: 0; }
  .top, .best, .joy { color: var(--gold); font-weight: 700; white-space: nowrap; font-size: 15px; }
  .got { color: var(--text); font-weight: 600; white-space: nowrap; font-size: 13px; }
  .nums small { color: var(--muted); font-weight: 500; font-size: 12px; margin-right: 4px; }
  /* Under the card, the way to everybody's numbers: a link, because it looks
     at something, and its own control, because the card is the game's. */
  a.players { display: inline-block; margin: 6px 0 0 4px; font-size: 13px; color: var(--muted); text-decoration: none; }
  a.players:hover { color: var(--cyan); }

  dialog {
    background: var(--panel); color: var(--text);
    border: 1px solid var(--border); border-radius: 14px;
    padding: 22px; width: min(92vw, 360px);
  }
  dialog::backdrop { background: rgba(8, 6, 16, 0.65); }
  dialog h2 { margin: 0; font-size: 20px; }
  dialog .hint { margin: 6px 0 0; color: var(--muted); font-size: 14px; }
  label { display: block; margin: 14px 0 4px; font-size: 13px; color: var(--muted); }
  input {
    width: 100%; background: var(--panel-3); color: var(--text);
    border: 1px solid var(--border); border-radius: 9px;
    padding: 8px 10px; font: inherit;
  }
  input:focus { outline: none; border-color: var(--cyan); }
  .err { color: var(--danger); font-size: 14px; min-height: 1.3em; margin: 12px 0 0; }
  .row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
</style>
</head>
<body>
  <div class="hairline"></div>
  <main>
    <header>
      ${BRAND}
      <span class="space"></span>
      ${who}
    </header>
    ${playing.length ? `<section class="playing" id="playing"><h2><span class="dot"></span>Playing now</h2>`
      + `<ol>${playing.map(roomRow).join('')}</ol></section>` : ''}
    <p class="tag">Games made by us. Click one and play it.</p>
    ${games.length ? `<ul>\n      ${cards}\n    </ul>` : '<p class="empty">No games yet.</p>'}
    ${player ? '' : '<p class="note">Sign in and every score you get goes on the board under your alias — and each game here says how you are doing.</p>'}
  </main>

  ${dialogs}

  <script>
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/_sw.js');
    // A play's time, as this reader's own clock says it.
    for (const t of document.querySelectorAll('time[datetime]')) {
      t.textContent = new Date(t.dateTime).toLocaleString(undefined, {
        weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
      });
    }
    const $ = (id) => document.getElementById(id);
    const post = async (path, body) => {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      let data = null;
      try { data = await res.json(); } catch {}
      return { ok: res.ok, error: data && data.error };
    };
    for (const b of document.querySelectorAll('[data-close]')) {
      b.addEventListener('click', () => b.closest('dialog').close());
    }
    const open = (id) => { const d = $(id); d.returnValue = ''; d.showModal(); };
    // Sent here from a game's waiting room to sign in (its lobby's Sign in,
    // ?next=): the form is up at once, and signing in goes back to that room.
    // ⚠️ Only ever to one game's own page on this site and its query — never
    // an address, which is what a link somebody else wrote would put here.
    const next = new URLSearchParams(location.search).get('next') || '';
    const back = /^\\/[a-z0-9][a-z0-9-]*\\/\\?[\\w=&%-]*$/.test(next) ? next : null;
    if (back && !$('signin')) location.replace(back);
    else if (back) open('signin');
    $('signin-go')?.addEventListener('click', () => open('signin'));
    $('join-go')?.addEventListener('click', () => open('signup'));
    $('signout')?.addEventListener('click', async () => {
      await post('/_logout', {});
      location.reload();
    });
    $('signin')?.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const { ok, error } = await post('/_login', {
        email: $('si-email').value, password: $('si-pass').value,
      });
      if (ok) return back ? location.replace(back) : location.reload();
      $('si-err').textContent = error || 'That did not work — try again.';
    });
    $('signup')?.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const { ok, error } = await post('/_signup', {
        name: $('su-name').value, email: $('su-email').value, password: $('su-pass').value,
      });
      if (!ok) { $('su-err').textContent = error || 'That did not work — try again.'; return; }
      $('signup').close();
      open('waiting');
    });${player ? `
    // Who is in a room now, asked again every 10 s while the page is looked
    // at and as soon as it is looked at again: the rows the server drew,
    // built from text alone.
    const el = (tag, props, ...kids) => {
      const e = Object.assign(document.createElement(tag), props);
      e.append(...kids);
      return e;
    };
    const row = (r) => el('li', {},
      el('span', { className: 'what' },
        el('span', { className: 'game' },
          ...(r.icon ? [el('img', { className: 'badge', src: '/' + r.slug + '/icon.png', alt: '' })] : []), r.name),
        el('span', { className: 'who' }, r.players.join(', '))),
      r.mine ? el('span', { className: 'mine' }, 'You’re in')
        : r.full ? el('span', { className: 'full' }, 'Full')
          : el('a', { className: 'join', href: '/' + r.slug + '/?room=' + encodeURIComponent(r.room) }, 'Join'));
    async function playing() {
      // An ask that fails leaves the rows as they were, until one answers.
      const rooms = await fetch('/_playing').then((res) => res.json()).then((d) => d.rooms, () => null);
      if (!Array.isArray(rooms)) return;
      let box = $('playing');
      if (!box && !rooms.length) return;
      if (!box) {
        box = el('section', { className: 'playing', id: 'playing' },
          el('h2', {}, el('span', { className: 'dot' }), 'Playing now'), el('ol'));
        document.querySelector('header').after(box);
      }
      box.hidden = !rooms.length;
      box.querySelector('ol').replaceChildren(...rooms.map(row));
    }
    setInterval(() => { if (!document.hidden) playing(); }, 10000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) playing(); });` : ''}
  </script>
</body>
</html>
`;
}

// A game's players page: everybody's numbers for one game, the answer to
// "who else has played this?" (ideas/front-page-players.md, rung 2). Three
// lists — one personal best per person, the trophies with who holds each, and
// under those the board's top 100: the people first, because a hundred runs
// is a long way to scroll to find out how your friends are doing — and the
// viewer's own rows marked, which is the only thing the player cookie does
// here. `board` and `bests` arrive empty when
// the game's scoreboard is switched off, so the page says nothing about
// scores then; the trophies stay, because earned is forever. Static and
// scriptless: nothing on it changes without a reload.
export function playersPage({
  game, player = null, board = [], bests = [], achievements = [],
}) {
  const slug = escapeHtml(game.slug);
  const name = escapeHtml(game.name);
  const mine = (userId) => (player && userId === player.id ? ' class="me"' : '');
  const rows = (list) => list.map((r, i) => `<li${mine(r.user_id)}>`
    + `<span class="rank">${i + 1}</span><span class="who">${escapeHtml(r.name)}</span>`
    + `<span class="score">${num(r.score)}</span></li>`).join('\n      ');
  const trophies = achievements.map((a) => `<li${a.mine ? ' class="got"' : ''}>`
    + `<span class="icon">${a.icon ? escapeHtml(a.icon) : '★'}</span>`
    + `<span class="what"><span class="tname">${escapeHtml(a.name)}</span>`
    + `${a.how ? `<span class="how">${escapeHtml(a.how)}</span>` : ''}</span>`
    + `${a.joy ? `<span class="joy">${num(a.joy)} <small>joy</small></span>` : ''}`
    + `<span class="holders">${a.names.length ? a.names.map(escapeHtml).join(', ') : '<em>nobody yet</em>'}</span></li>`)
    .join('\n      ');

  const sections = [
    bests.length
      ? `<section><h3>Personal bests</h3><ol class="board">\n      ${rows(bests)}\n    </ol></section>`
      : '',
    achievements.length
      ? `<section><h3>Trophies</h3><ul class="trophies">\n      ${trophies}\n    </ul></section>`
      : '',
    board.length
      ? `<section><h3>Top 100</h3><ol class="board">\n      ${rows(board)}\n    </ol></section>`
      : '',
  ].filter(Boolean);

  return `${HEAD(`${name} — who's playing`)}
<style>${DRESS}
  h2.game { margin: 22px 0 0; font-size: 26px; line-height: 1.2; }
  h2.game a { color: var(--text); text-decoration: none; }
  h2.game a:hover { color: var(--cyan-hi); }
  .tag { margin: 4px 0 0; color: var(--muted); }
  section { margin-top: 28px; }
  h3 { margin: 0 0 8px; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  ol.board, ul.trophies { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: 12px; background: var(--panel); overflow: hidden; }
  ol.board li, ul.trophies li { display: flex; align-items: baseline; gap: 12px; padding: 9px 14px; border-top: 1px solid var(--border); }
  ol.board li:first-child, ul.trophies li:first-child { border-top: none; }
  /* Your own rows in the studio's voice: cyan is the studio talking to you. */
  li.me, li.got { background: color-mix(in oklab, var(--cyan) 12%, transparent); }
  li.me .who, li.got .tname { color: var(--cyan-hi); }
  .rank { flex: 0 0 2.2em; color: var(--muted); font-variant-numeric: tabular-nums; }
  .who { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  /* Gold is a number worth looking at — a score, and the joy a trophy gives
     — and nothing else on this page. */
  .score, .joy { color: var(--gold); font-weight: 700; font-variant-numeric: tabular-nums; }
  .joy { flex: 0 0 auto; white-space: nowrap; }
  .icon { flex: 0 0 1.6em; font-size: 18px; text-align: center; }
  .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .tname { font-weight: 600; }
  .how { color: var(--muted); font-size: 13px; }
  .holders { flex: 0 1 45%; text-align: right; font-size: 14px; color: var(--text); }
  .holders em { color: var(--muted); font-style: normal; }
</style>
</head>
<body>
  <div class="hairline"></div>
  <main>
    <header>
      <a class="home" href="/">${BRAND}</a>
      <span class="space"></span>
      ${player ? `<span class="me">${escapeHtml(player.alias)}</span>` : ''}
    </header>
    <h2 class="game"><a href="/${slug}/">${name}</a></h2>
    <p class="tag">Everyone who has played, and how they did.</p>
    ${sections.length ? sections.join('\n    ') : '<p class="empty">Nothing to show yet — nobody has played, or the game keeps no scores.</p>'}
    ${player ? '' : '<p class="note">Sign in on the front page and your own rows are marked here.</p>'}
  </main>
</body>
</html>
`;
}

// A gallery shared behind its link (spec/ §7, `/_g/<token>`): its name, its
// picture at the top, its words, and everything in it in its order — each
// with its name and what it says under it — in the gallery's own four
// colours. Nobody's name and nobody's alias: a link travels further than
// the people it was sent to. Every file is fetched through the same token,
// so a link replaced or stopped takes its files with it. A card opens its
// thing big, as the studio's does: ‹ and › round from end to start, Escape
// or ✕ back. The card's words are cut to two lines by CSS alone, so the
// viewer reads all of them back out of the card.
const COLOUR = /^#[0-9a-f]{6}$/i;
const LOOK_VARS = {
  primary: '--g-primary', accent: '--g-accent', highlight: '--g-highlight', deep: '--g-deep',
};

export function galleryPage({ token, name, blurb, look = {}, hero = null, items = [] }) {
  const src = (hash) => `/_g/${escapeHtml(token)}/${escapeHtml(hash)}`;
  // Worn as the studio wears them (public/look.js): ⚠️ the page's words are
  // light, so a Background picked white is a dark shade of itself here, and
  // the Bright colour, which the names are written in, a pale one. ⚠️ Checked
  // on the way in to that and again on the way out of it, though a colour is
  // checked when it is saved: it is the one value here that lands in a style
  // rather than in text, and what lands is now what look.js made of it.
  const colour = ([role, value]) => LOOK_VARS[role] && COLOUR.test(value);
  const colours = Object.entries(pageLook(Object.fromEntries(Object.entries(look).filter(colour))))
    .filter(colour)
    .map(([role, value]) => `${LOOK_VARS[role]}: ${value};`).join(' ');
  // What is shown is the compressed copy where there is one. An animated
  // GIF's is a movie that plays itself, round and round, silent: a `loop`.
  const shownKind = (i) => {
    const k = i.shown.mime.split('/')[0];
    if (i.kind === 'image' && k === 'video') return 'loop';
    return ['image', 'video'].includes(k) ? k : 'audio';
  };
  const loop = (hash) => `<video src="${src(hash)}" autoplay loop muted playsinline></video>`;
  // On a card, a still: no controls, since the whole card is the button. A
  // movie is its poster where ffmpeg made one (server/compress.js) — a phone
  // draws nothing of a movie nobody has played — and either way wears the
  // play mark, which is what says it is a movie and not a picture.
  const PLAY = '<span class="play" aria-hidden="true"></span>';
  const media = (i) => {
    const k = shownKind(i);
    if (k === 'image') return `<img src="${src(i.shown.hash)}" alt="" loading="lazy">`;
    if (k === 'loop') return loop(i.shown.hash);
    if (k === 'video' && i.poster) return `<img src="${src(i.poster)}" alt="" loading="lazy">${PLAY}`;
    if (k === 'video') return `<video src="${src(i.shown.hash)}#t=0.1" muted playsinline preload="metadata"></video>${PLAY}`;
    return '<span class="note">♪</span>';
  };
  const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);
  const original = (i) => (i.original
    ? ` data-original="${src(i.original.hash)}" data-original-size="${size(i.original.size)}"`
    : '');
  const poster = (i) => (shownKind(i) === 'video' && i.poster ? ` data-poster="${src(i.poster)}"` : '');
  const things = items.map((i) => `<button type="button" class="thing" data-kind="${shownKind(i)}" data-src="${src(i.shown.hash)}"${poster(i)}${original(i)}>`
    + `<span class="pic">${media(i)}</span>`
    + `<span class="tname">${escapeHtml(i.name)}</span>`
    + `${i.caption ? `<span class="caption">${escapeHtml(i.caption)}</span>` : ''}</button>`)
    .join('\n    ');
  const step = (dir, text, label) => `<button type="button" class="step ${dir}" aria-label="${label}" title="${label}">${text}</button>`;

  return `${HEAD(escapeHtml(name))}
<meta name="robots" content="noindex, nofollow">
<style>${DRESS}
  :root { --g-primary: var(--cyan-hi); --g-accent: var(--red); --g-highlight: var(--gold); --g-deep: var(--bg); ${colours} }
  body { background-color: var(--g-deep); }
  main { max-width: 960px; }
  .hero { margin: 26px 0 0; }
  .hero img { display: block; width: 100%; max-height: 420px; object-fit: cover; border-radius: 16px; }
  h2.gallery { margin: 22px 0 0; font-size: 30px; line-height: 1.15; color: var(--g-primary); }
  .blurb { margin: 8px 0 0; white-space: pre-wrap; }
  .things { margin-top: 26px; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 18px; }
  .thing {
    display: flex; flex-direction: column; gap: 2px; padding: 0 0 12px; text-align: left; font-weight: 400; color: var(--text);
    border: 1px solid color-mix(in oklab, var(--g-accent) 40%, var(--border)); border-radius: 14px; background: var(--panel); overflow: hidden;
  }
  .thing:hover { background: var(--panel); color: var(--text); border-color: var(--g-primary); }
  .pic { position: relative; display: grid; place-items: center; aspect-ratio: 4 / 3; min-height: 0; overflow: hidden; margin-bottom: 8px; background: var(--panel-3); }
  .pic img, .pic video { width: 100%; height: 100%; object-fit: cover; }
  /* A movie's mark: over its poster, or over the plain panel when the
     browser drew nothing of it. */
  .pic .play {
    position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; transform: translate(-50%, -50%);
    border-radius: 50%; background: oklch(0 0 0 / 0.55); box-shadow: 0 0 0 2px oklch(1 0 0 / 0.75); pointer-events: none;
  }
  .pic .play::after {
    content: ''; position: absolute; left: 20px; top: 15px;
    border-style: solid; border-width: 11px 0 11px 17px; border-color: transparent transparent transparent #fff;
  }
  .pic .note { margin: 0; font-size: 48px; color: var(--g-accent); }
  .tname { padding: 0 14px; font-weight: 600; color: var(--g-primary); }
  .caption {
    padding: 0 14px; font-size: 14px; white-space: pre-wrap;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }

  /* One thing, opened: as big as leaves its name and words on screen under
     it, ‹ and › over its edges so a phone loses no width to them. */
  dialog.view {
    width: 100%; max-width: none; height: 100%; max-height: none; margin: 0; padding: 56px 16px 24px;
    border: none; background: var(--g-deep); color: var(--text); overflow-y: auto;
  }
  dialog.view::backdrop { background: rgba(8, 6, 16, 0.65); }
  .view .stage { position: relative; display: flex; justify-content: center; max-width: 1100px; margin: 0 auto; }
  .view .stage img, .view .stage video { max-width: 100%; max-height: max(240px, calc(100dvh - 220px)); border-radius: 14px; }
  .view .stage audio { width: 100%; max-width: 520px; margin: 40px 60px; }
  .view .words { max-width: 760px; margin: 14px auto 0; }
  .view h3 { margin: 0; font-size: 22px; color: var(--g-primary); }
  .view .vcaption { margin: 6px 0 0; white-space: pre-wrap; }
  .view .original { display: inline-block; margin-top: 10px; font-size: 14px; color: var(--muted); }
  .view .original[hidden] { display: none; }
  .hero video { display: block; width: 100%; max-height: 420px; object-fit: cover; border-radius: 16px; }
  .view .close { position: fixed; top: 12px; right: 12px; }
  .view .step {
    position: absolute; top: 50%; transform: translateY(-50%); z-index: 1;
    width: 44px; height: 44px; padding: 0; border: none; border-radius: 50%;
    background: oklch(0 0 0 / 0.5); color: #fff; font-size: 28px; line-height: 1;
  }
  .view .step:hover { background: oklch(0 0 0 / 0.7); color: #fff; }
  .view .prev { left: 6px; }
  .view .next { right: 6px; }

  /* A gallery whose owner picked any colour wears all four where they show,
     as it does in the studio (public/css/gallery.css): the Background under
     everything, the Main and Second in the ground over it and all three of
     the others in the stripe along the top; its name and each thing's are
     written in the Bright colour, which rings the picture at the top; its
     words stand beside the Second; every card is edged in the Main. ⚠️ Only
     then: unpicked, the Bright colour is the studio's gold, and gold is a
     number and nothing else. */
  .own-look {
    background-image:
      radial-gradient(color-mix(in oklab, var(--g-primary) 22%, transparent) 1px, transparent 1px),
      radial-gradient(color-mix(in oklab, var(--g-accent) 18%, transparent) 1px, transparent 1px),
      linear-gradient(165deg, color-mix(in oklab, var(--g-primary) 16%, transparent), transparent 55%, color-mix(in oklab, var(--g-accent) 18%, transparent));
  }
  .own-look .hairline { height: 6px; background: linear-gradient(90deg, var(--g-primary), var(--g-accent), var(--g-highlight)); }
  .own-look h2.gallery, .own-look .tname, .own-look .view h3 { color: var(--g-highlight); }
  .own-look .hero img, .own-look .hero video {
    box-shadow: 0 0 0 3px var(--g-highlight), 0 10px 36px color-mix(in oklab, var(--g-primary) 50%, transparent);
  }
  .own-look .blurb { padding-left: 12px; border-left: 4px solid var(--g-accent); }
  .own-look .thing { border-color: color-mix(in oklab, var(--g-primary) 70%, transparent); background: oklch(0 0 0 / 0.28); }
  .own-look .thing:hover { background: oklch(0 0 0 / 0.28); border-color: var(--g-highlight); }
</style>
</head>
<body${colours ? ' class="own-look"' : ''}>
  <div class="hairline"></div>
  <main>
    ${hero ?`<div class="hero">${hero.mime.startsWith('video/') ? loop(hero.hash) : `<img src="${src(hero.hash)}" alt="">`}</div>` : ''}
    <h2 class="gallery">${escapeHtml(name)}</h2>
    ${blurb ? `<p class="blurb">${escapeHtml(blurb)}</p>` : ''}
    ${things ? `<div class="things">\n    ${things}\n    </div>` : '<p class="empty">Nothing in it yet.</p>'}
  </main>

  <dialog class="view" aria-label="One thing in the gallery">
    <button type="button" class="close quiet" aria-label="Back to the gallery" title="Back to the gallery (Escape)">✕</button>
    <div class="stage">
      ${items.length > 1 ? step('prev', '‹', 'The one before') : ''}
      <div class="big"></div>
      ${items.length > 1 ? step('next', '›', 'The one after') : ''}
    </div>
    <div class="words">
      <h3 class="vname"></h3><p class="vcaption"></p>
      <a class="original" target="_blank" rel="noopener" hidden></a>
    </div>
  </dialog>

  <script>
    const things = [...document.querySelectorAll('.thing')];
    const view = document.querySelector('dialog.view');
    const big = view.querySelector('.big');
    let at = 0;
    function show(i) {
      at = (i + things.length) % things.length;
      const card = things[at];
      const kind = card.dataset.kind;
      const el = document.createElement({ image: 'img', loop: 'video' }[kind] ?? kind);
      el.src = card.dataset.src;
      if (kind === 'image') el.alt = card.querySelector('.tname').textContent;
      else if (kind === 'loop') Object.assign(el, { autoplay: true, loop: true, muted: true });
      else el.controls = true;
      if (kind !== 'image') el.playsInline = true;
      if (card.dataset.poster) el.poster = card.dataset.poster;
      big.replaceChildren(el);
      view.querySelector('.vname').textContent = card.querySelector('.tname').textContent;
      view.querySelector('.vcaption').textContent = card.querySelector('.caption')?.textContent ?? '';
      // The file as it was added, when what is shown is its compressed copy.
      const original = view.querySelector('.original');
      original.hidden = !card.dataset.original;
      original.href = card.dataset.original ?? '';
      original.textContent = 'Original · ' + (card.dataset.originalSize ?? '');
      if (!view.open) view.showModal();
    }
    things.forEach((card, i) => card.addEventListener('click', () => show(i)));
    view.querySelector('.prev')?.addEventListener('click', () => show(at - 1));
    view.querySelector('.next')?.addEventListener('click', () => show(at + 1));
    view.querySelector('.close').addEventListener('click', () => view.close());
    // Escape is the dialog's own. Closing empties it, which stops a song.
    view.addEventListener('close', () => big.replaceChildren());
    view.addEventListener('keydown', (e) => {
      if (things.length < 2 || e.target.closest('video, audio')) return;
      if (e.key === 'ArrowLeft') show(at - 1);
      if (e.key === 'ArrowRight') show(at + 1);
    });
  </script>
</body>
</html>
`;
}
