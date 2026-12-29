// Telling somebody something happened while they were not looking
// (ideas/notifications.md, rung 1). The studio's tab is open behind something
// else, or its installed PWA is in the background; a message lands in a room
// nobody here is reading; the operating system shows a notification, and
// pressing it comes back to that conversation.
//
// It fires from exactly where the unread mark is set (`applyMessage` in
// stream.js): somebody other than you spoke, and you are not in that chat.
// That decision is already made in one place and it is already right, so this
// borrows it rather than writing a second one that could disagree — narrowed
// by one rule the mark does not have (`tellsMe`): a helper's message is told
// only to the person it answers, and a person's to everybody (2026-11-21).
//
// The app being closed altogether is rung 2 and wants a server: web push,
// VAPID and a subscription table. Nothing here is in its way.

import { S, prefs, openProject, openMode, render, say, send } from './main.js';
import { openChat } from './chats.js';
import { openPlace } from './places.js';

// A notification is one line, not a message. Long enough to know whether to
// go and look, short enough that the OS does not cut it somewhere unflattering.
const PREVIEW = 120;

// Whether the browser can do this at all. Checked rather than assumed: the
// studio runs in whatever a family has, and Notification is missing from more
// of them than one would think — an iOS PWA that has not been installed to
// the home screen included.
export const notifySupported = () => typeof Notification !== 'undefined';

// An iPhone or iPad in a Safari tab: Notification only exists for the studio
// opened from the Home Screen. `navigator.standalone` is Apple's own flag,
// false in exactly that tab and undefined in every other browser.
const needsHomeScreen = () => !notifySupported() && globalThis.navigator?.standalone === false;

// 'unsupported' | 'install' | 'blocked' | 'on' | 'mentions' | 'off'.
// `blocked` is the browser's answer and outranks the stored preference: a yes
// here under a denied permission is a switch that does nothing. `mentions` is
// the bell on for your name alone: a message that mentions you, and nothing
// else anybody says.
export function notifyState() {
  if (needsHomeScreen()) return 'install';
  if (!notifySupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  const want = prefs.get('notify', 'off');
  return want === 'on' || want === 'mentions' ? want : 'off';
}

// The press. ⚠️ It must be called from a real click: `requestPermission`
// is only allowed to ask from a gesture, and asked from anywhere else it
// resolves 'denied' without a prompt — which spends the one chance the
// browser gives, permanently.
export async function toggleNotify() {
  const state = notifyState();
  // The same reason as blocked: the press has a real answer to give.
  if (state === 'install') {
    say('To be told when somebody says something, add the studio to your Home Screen '
      + '(Share, then Add to Home Screen) and open it from there.', true);
    return;
  }
  if (state === 'blocked') {
    // The one place the studio explains a control instead of hiding it: this
    // has a real answer, and somebody pressing a bell twice with nothing
    // happening deserves to hear it.
    say('This browser is blocking the studio from telling you things. '
      + 'Turn notifications back on for this site in its settings.', true);
    return;
  }
  // Three presses round: everything, your name alone, off.
  if (state === 'on') {
    prefs.set('notify', 'mentions');
    render();
    // Said the way the first press says it: on a touchscreen nothing else
    // tells what the bell has just become.
    await show('The studio will tell you', {
      body: 'Only when somebody calls you by name.',
      tag: 'notify-test',
    });
    await subscribePush('mentions');
    return;
  }
  if (state === 'mentions') {
    prefs.set('notify', 'off');
    render();
    // Off is quieter, not silent: the announcements still reach a browser
    // that has allowed it (spec.md §6), so the subscription is kept and
    // marked rather than dropped.
    await subscribePush('off');
    return;
  }
  if (Notification.permission !== 'granted') {
    let asked = 'denied';
    try { asked = await Notification.requestPermission(); } catch { asked = 'denied'; }
    if (asked !== 'granted') { render(); return; }
  }
  prefs.set('notify', 'on');
  render();
  // So the first press shows what it bought rather than nothing at all.
  await show('The studio will tell you', {
    body: 'When somebody says something while you are away.',
    tag: 'notify-test',
  });
  await subscribePush();
}

/* Web push: the same switch, reaching a studio that is closed --------------- */

// Both halves are quiet about failing. Push not being set up on the server is
// a 404 and means "rung 1 only"; anything else leaves somebody with exactly
// what they had a moment ago, which is a browser that tells them things while
// its tab is alive. Neither is worth a banner about a thing they did not ask
// for by name (ideas/notifications.md). `bell` is what the bell says — 'on',
// 'mentions' or 'off' — and the server keeps the browser either way: off for
// the announcements alone, mentions for those and your name.
async function subscribePush(bell = 'on') {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const key = await send('/api/push/key');
    if (!key.ok) return;
    const { public_key: publicKey } = await key.json();
    const reg = await navigator.serviceWorker.ready;
    const subscription = await reg.pushManager.subscribe({
      // ⚠️ Required, and it is a promise as much as a flag: every push must
      // produce a notification. The worker keeps it — the one exemption it
      // takes is a window that is on screen, which has already been told.
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
    await send('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...subscription.toJSON(), announcements_only: bell === 'off', mentions_only: bell === 'mentions',
      }),
    });
  } catch { /* rung 1 still works, which is what the switch promised */ }
}

// Every open with the switch on subscribes again, so the press is not the
// only time the studio asks. A subscription is the browser's to lose — WebKit
// revokes one, a push service drops one, a studio gets its keys after the
// press — and the bell reads permission and preference, not the
// subscription, so it would go on saying 🔔 over nothing. Subscribing to what
// is already there hands back the same endpoint, and the server takes it as
// an update. A bell that is off renews too, for the announcements alone,
// wherever the browser has said yes — which reaches everybody who ever
// pressed the bell, including whoever turned it off before off meant this.
export function renewPush() {
  const state = notifyState();
  if (state === 'on' || state === 'mentions') return subscribePush(state);
  if (state === 'off' && allowed()) return subscribePush('off');
  return Promise.resolve();
}

// The browser has said yes, whatever the bell says.
const allowed = () => notifySupported() && Notification.permission === 'granted';

// A bell that is off, in a browser that will still carry the announcements.
export const quietBell = () => notifyState() === 'off' && allowed();

// The server's key travels as base64url and `pushManager.subscribe` wants the
// bytes. ⚠️ `atob` is base64 proper, so the two URL-safe characters have to
// be put back first and the padding restored, or a key *containing* a `-` or
// a `_` decodes to rubbish and one that is merely unpadded throws — a bug
// that would depend on which pair a studio happened to generate. Exported for
// test/notifications.test.js, which is the only place it can be caught here.
export function keyBytes(base64url) {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/')
    .padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// A message landed somewhere you are not reading. Everything it needs is on
// the event already (§9), so nothing here asks the studio anything.
export function notifyMessage(data) {
  const project = S.projects.find((p) => p.slug === data.project_slug);
  const state = notifyState();
  // On mentions, only a message that names you — the ids a person's message
  // carries (§9), so never a helper's answer, which names nobody.
  const wanted = state === 'on' || (state === 'mentions' && data.mentions?.includes(S.me?.id));
  // An announcement is told whatever the bell says, where the browser allows.
  if (!wanted && !(project?.announce && allowed())) return;
  // Only while nobody is looking. The *marks* on the game, the chat and its
  // pill are what the studio says while you are here; a notification over the
  // top of them is saying it twice, and louder.
  if (!document.hidden) return;
  // A helper's name is the client's to look up; a person's arrives with the
  // message, because the studio has no user list of its own (§6).
  const who = data.user_name
    ?? S.agents.find((a) => a.id === data.agent_id)?.name
    ?? 'Somebody';
  const said = (data.body ?? '').trim().replace(/\s+/g, ' ');
  show(project?.name ?? 'The studio', {
    body: `${who}: ${said.length > PREVIEW ? `${said.slice(0, PREVIEW - 1)}…` : said}`,
    // One notification per conversation: a helper that says four things in a
    // row is one line that keeps changing, not four lines. `renotify` is what
    // keeps it audible while it is being replaced.
    tag: `${data.project_slug}:${data.chat_id ?? ''}`,
    data: { slug: data.project_slug, chat: data.chat_id ?? null },
  });
}

// A playtime is near (server/playtimes.js). Said whether or not the studio
// is on screen — it is a time, not a mark, and nothing in the page says it —
// and a press lands on that game's Overview, where the way in is. The same
// tag as the push for it, so nobody is told twice.
export function notifyPlaytime(data) {
  if (notifyState() !== 'on') return;
  show(data.title, {
    body: data.body,
    tag: `${data.project_slug}:`,
    data: { slug: data.project_slug, chat: null, mode: 'overview' },
  });
}

// Somebody asked to join, said to an admin (server/notify.js). Like a
// message, only while nobody is looking: with the studio on screen the dot on
// the Crew is what says it. ⚠️ On mentions as well as on everything — it is
// said to the admins and nobody else — and a press lands on the Crew, where
// the row that opens the list is. The same tag as the push for it.
export function notifyWaiting(said) {
  const state = notifyState();
  if (state !== 'on' && state !== 'mentions') return;
  if (!document.hidden) return;
  show(said.title, { body: said.body, tag: said.tag, data: { place: said.place } });
}

// ⚠️ Through the service worker's registration where there is one: the plain
// `new Notification` constructor never fires on an installed iOS PWA, and
// throws outright on Android Chrome. The constructor is the fallback for a
// browser with no worker registered, which is the studio over plain http in
// development.
//
// ⚠️ The icon is the studio's, never the open game's: this is the studio
// talking, the same reason the sidebar stays cyan whatever game is open.
async function show(title, options) {
  const opts = { icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', renotify: true, ...options };
  try {
    const reg = navigator.serviceWorker?.controller
      ? await navigator.serviceWorker.ready
      : null;
    if (reg) { await reg.showNotification(title, opts); return; }
    const shown = new Notification(title, opts);
    shown.addEventListener('click', () => {
      window.focus();
      shown.close();
      goTo(opts.data);
    });
  } catch { /* a browser that will not show one is not an error to report */ }
}

// Pressed. From the worker it arrives as a message (the worker has already
// focused this tab); from the constructor above it is the click itself.
//
// ⚠️ The promise goes all the way up, the way every other opening does: a
// render that lands after the navigation writes the wrong address (§17).
function goTo(target) {
  // A place rather than a project: the Crew, for somebody waiting to join.
  if (target?.place) return openPlace(target.place);
  if (!target?.slug) return Promise.resolve();
  if (target.slug !== S.slug) {
    return openProject(target.slug, { view: { chat: target.chat ?? undefined, mode: target.mode ?? undefined } });
  }
  if (target.mode) return openMode(target.mode);
  return target.chat ? openChat(target.chat) : Promise.resolve();
}

// The worker's half of the press, installed once by start().
export function listenForNotifications() {
  navigator.serviceWorker?.addEventListener?.('message', (event) => {
    if (event.data?.type === 'notification') goTo(event.data);
  });
}
