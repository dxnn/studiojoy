// Dressing (spec/ §6, server/dressing.js): the pictures a project wears in
// the studio — a game, a chat or a gallery alike. One list of what there is
// to wear (SLOTS, and what each is in words), one place the pictures are
// held (S.worn), one way to ask for them, to put one on and to take one off.
//
// ⚠️ Everything that draws a project's hero, icon or wallpaper asks `worn`
// here, and nothing else names the three: a slot added to SLOTS and DRESSING
// — and to the server's list — is worn by every kind of project, on every
// surface that asks, and offered by the one dialog (dialogs.js).
//
// Where the bytes are kept is the server's business, with one exception this
// file owns: a game's are files at the root of its tree (GLOSSARY: *reserved
// image*) — versioned, forked and served by the games origin — so putting
// one on a game is saving that file, through the door every file goes
// through; a chat's or a gallery's goes to the studio as a picture.

import {
  S, send, render,
} from './main.js';
import { writeFiles } from './upload.js';

// `chat` tiles behind the conversation, `hero` backs the bar over it and the
// project's card, `icon` sits beside its name in a list.
export const SLOTS = ['chat', 'hero', 'icon'];

// The reserved image a slot is in a game's tree, and the slot a path at the
// root of one is. Root, not assets/: a sprite that happens to be called
// icon.png must not become the studio's dressing.
export const fileOf = (slot) => `${slot}.png`;
export const slotOf = (path) => SLOTS.find((slot) => fileOf(slot) === path) ?? null;
export const RESERVED_IMAGES = SLOTS.map(fileOf);

// What each is, in the studio's own words, and the blank one it makes when
// somebody asks to draw one. These words are the only explanation the three
// ever get — the card under Pictures wears `what`, and the dialog that
// offers them asks with `name` — so they live here, beside the names
// themselves, and say "it" because what wears them may be any project.
//
// `draw` is the blank canvas: a tile that repeats, a wide banner, a small
// square. `fit` is the most a picture from the device is scaled down to,
// which is generous — the studio would rather keep the picture than the
// bytes.
export const DRESSING = {
  chat: {
    name: 'Behind the conversation',
    what: 'behind the conversation',
    hint: 'It tiles, so it repeats across the whole pane — something small and quiet works best.',
    draw: [64, 64],
    fit: [512, 512],
  },
  hero: {
    name: 'Over the conversation',
    what: 'behind its name, and on its card',
    hint: 'It backs the bar over the conversation, and its card. Wide suits it.',
    draw: [320, 120],
    fit: [1280, 480],
  },
  icon: {
    name: 'Beside its name',
    what: 'beside its name in a list',
    hint: 'The little picture beside its name, so it is only ever seen small.',
    draw: [32, 32],
    fit: [256, 256],
  },
};

const address = (slug, slot) => `/api/projects/${slug}/dressing/${slot}`;
const rowOf = (slug) => S.projects.find((p) => p.slug === slug);

// The picture a project wears in a slot, as something a `src` or a `url()`
// takes, or null. Held as object URLs rather than pointing at the route: the
// route sends no-store, and a background rebuilt by every render would be
// fetched again on every keystroke.
export const worn = (slug, slot) => S.worn.get(slug)?.[slot] ?? null;

// Whether a project wears one, by what the studio's list says of it — which
// is kept current by every change this file hears of.
export const wears = (p, slot) => Boolean(rowOf(p?.slug)?.dressing?.[slot] ?? p?.dressing?.[slot]);

// Revoked on replace, so a session does not hold every picture it ever saw.
function hold(slug, slot, url) {
  const has = S.worn.get(slug) ?? {};
  if (has[slot]) URL.revokeObjectURL(has[slot]);
  if (url) has[slot] = url;
  else delete has[slot];
  if (Object.keys(has).length) S.worn.set(slug, has);
  else S.worn.delete(slug);
}

// Where a slot would be seen: an icon and a hero on a card or a row, for a
// project nobody has opened — though not the hero of one put away, whose
// card is behind a button, and a hero is the bigger file — and the picture
// behind a conversation only in it.
const seen = (p, slot) => slot === 'icon' || p.slug === S.slug || (slot === 'hero' && !p.archived);

// Asks in flight, so the same picture is never asked for twice at once: the
// list is read again while forty heroes are still on their way.
const asking = new Map();

// One slot of one project, fetched: the fetch is the check, so a 404 is a
// picture taken off, and the list's flag follows what came back.
export function refreshDressing(slug, slot) {
  const key = `${slug}/${slot}`;
  const going = (async () => {
    const res = await send(address(slug, slot));
    const url = res.ok ? URL.createObjectURL(await res.blob()) : null;
    // A newer ask for the same picture is the one that counts.
    if (asking.get(key) !== going) {
      if (url) URL.revokeObjectURL(url);
      return;
    }
    asking.delete(key);
    // Not reached is not gone: what is held stays.
    if (res.status === 0) return;
    hold(slug, slot, url);
    const row = rowOf(slug);
    if (row) row.dressing = { ...row.dressing, [slot]: Boolean(url) };
    render();
  })();
  asking.set(key, going);
  return going;
}

// Fetch what the list says is worn and would be seen, and let go of what is
// not, never asking again for one already held or on its way. After the
// list is read, and whenever the project on screen changes.
export function syncDressing() {
  for (const p of S.projects) {
    for (const slot of SLOTS) {
      const held = Boolean(worn(p.slug, slot));
      if (p.dressing?.[slot] && seen(p, slot)) {
        if (!held && !asking.has(`${p.slug}/${slot}`)) refreshDressing(p.slug, slot);
      } else if (held) hold(p.slug, slot, null);
    }
  }
}

// Taken off, and known to be: let go of it, with nothing to ask — a request
// for a picture that has just gone is a 404 in somebody's console.
function drop(slug, slot) {
  asking.delete(`${slug}/${slot}`);
  hold(slug, slot, null);
  const row = rowOf(slug);
  if (row) row.dressing = { ...row.dressing, [slot]: false };
}

// Something a project wears changed — a file of a game's tree, or a chat's
// or a gallery's picture: asked for again where it would be seen. `now` is
// whether it is worn, where that was said; a file of a game's tree changing
// says only that it changed, so there the fetch finds out.
export function dressingChanged(slug, slot, now) {
  const row = rowOf(slug);
  if (!row) return;
  if (now === false) drop(slug, slot);
  else if (seen(row, slot)) refreshDressing(slug, slot);
  else hold(slug, slot, null);
}

const refusal = async (res, fallback) => {
  if (res.status === 0) return 'Check your network connection or try again soon.';
  try {
    return (await res.json())?.error ?? fallback;
  } catch {
    return fallback;
  }
};

// Put a picture on the project that is open: a PNG's bytes. Returns what
// went wrong, in words, or null.
export async function wear(p, slot, body) {
  if (p.kind === 'game') return (await writeFiles([{ path: fileOf(slot), body }])).failure ?? null;
  const res = await send(address(p.slug, slot), {
    method: 'PUT', headers: { 'content-type': 'image/png' }, body,
  });
  if (!res.ok) return refusal(res, 'Could not save that picture.');
  await refreshDressing(p.slug, slot);
  return null;
}

// Take one off a chat or a gallery. A game's is a file, and is deleted as
// one, under Pictures.
export async function takeOff(p, slot) {
  const res = await send(address(p.slug, slot), { method: 'DELETE' });
  if (!res.ok) return refusal(res, 'Could not take that off.');
  drop(p.slug, slot);
  render();
  return null;
}
