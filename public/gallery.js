// A gallery's own mode (ideas/galleries.md, spec/ §6): everything in it as
// cards, one opening in place to be looked at, named and captioned, and how
// the gallery looks — its words and its four colours — over them. A gallery
// has no tree: its things are rows over the media store, read with the
// project (`S.project.gallery`) and read again whenever anybody changes one.

import { h } from './dom.js';
import {
  S, render, api, send, say, frozen, more, sizeText, problem,
} from './main.js';
import { LOOK_ROLES } from './drawing.js';
import { startPhoto, stopPhoto, renderPhoto } from './photo-editor.js';

// Mirrors CAPS in server/media.js, so a movie too big is refused before it
// has been sent rather than after.
const MB = 1024 * 1024;
const CAPS = { image: 10 * MB, audio: 30 * MB, video: 200 * MB };
const WORD = { image: 'a picture', audio: 'a song or a sound', video: 'a movie' };
// What the colour boxes start on for a colour the gallery has not picked:
// near enough the studio's own (base.css), which are oklch and a colour box
// only takes #rrggbb.
const STUDIO_LOOK = {
  primary: '#f4606f', accent: '#ef8ad0', highlight: '#e6cf5a', deep: '#191033',
};
const LOOK_NAMES = {
  primary: 'Main colour', accent: 'Second colour', highlight: 'Bright colour', deep: 'Background',
};

// The four colour boxes and the way back to the studio's, saved through
// `save(look)` as each is left — a gallery's, and a person's page
// (wardrobe.js) the same way.
export function lookFields(look, save) {
  const colour = (role) => {
    const box = h('input', {
      type: 'color', 'aria-label': LOOK_NAMES[role],
      onchange: (e) => save({ ...look, [role]: e.currentTarget.value }),
    });
    box.value = look[role] ?? STUDIO_LOOK[role];
    return h('label', { class: 'gallery-colour' }, box, h('span', { text: LOOK_NAMES[role] }));
  };
  return [
    h('div', { class: 'row wrap' }, LOOK_ROLES.map(colour)),
    Object.keys(look).length ? h('button', {
      class: 'quiet tiny', text: 'Use the studio’s colours', onclick: () => save({}),
    }) : null,
  ];
}

const items = () => S.project?.gallery?.items ?? [];

// Read again after any change, by anybody (the stream's `gallery.changed`).
// The whole project answers, but only the gallery and its colours move: the
// thread and its chat are where they were.
export async function reloadGallery() {
  const slug = S.slug;
  const res = await api('GET', `/api/projects/${slug}${S.chat ? `?chat=${S.chat.id}` : ''}`);
  if (!res.ok || S.slug !== slug || !res.body.gallery) return;
  S.project.gallery = res.body.gallery;
  wearLook();
  if (S.galleryOpen && !items().some((i) => i.id === S.galleryOpen)) S.galleryOpen = null;
  // Somebody took out the picture being edited.
  if (S.photo && !items().some((i) => i.id === S.photo.item.id)) stopPhoto();
  render();
}

// The gallery's four colours are what the studio wears while it is open, as
// a game's config/look.js are (main.js reads S.look).
export function wearLook() {
  S.look = { ...(S.project?.gallery?.look ?? {}) };
}

async function change(path, method, body) {
  const res = await api(method, `/api/projects/${S.slug}/${path}`, body);
  if (!res.ok) say(problem(res, 'Could not change that.'), true);
  else await reloadGallery();
  return res.ok;
}

const changeGallery = (body) => change('gallery', 'PATCH', body);

// One file after another, each its own request: a movie is up to 200 MB and
// a phone's connection is what it is, so each says where it has got to.
async function upload(files) {
  const kindOf = (f) => f.type.split('/')[0];
  let added = 0;
  for (const [n, file] of files.entries()) {
    const cap = CAPS[kindOf(file)];
    if (cap && file.size > cap) {
      say(`${file.name} is too big — ${WORD[kindOf(file)]} can be up to ${cap / MB} MB.`, true);
      continue;
    }
    say(files.length > 1 ? `Adding ${n + 1} of ${files.length}: ${file.name}…` : `Adding ${file.name}…`);
    const res = await send(`/api/projects/${S.slug}/items?name=${encodeURIComponent(file.name)}`, {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      say(`${file.name}: ${problem(res, body?.error ?? 'could not add it.')}`, true);
      continue;
    }
    added += 1;
  }
  if (added === files.length) say(null);
  await reloadGallery();
}

let picker = null;
// Straight to the device's own picker, as Pics's Upload is: a dialog here
// would only ever be this button one click further away.
function pickFiles() {
  if (!picker) {
    picker = h('input', {
      type: 'file', multiple: true, hidden: true, accept: 'image/*,audio/*,video/*',
      onchange: (e) => {
        const files = [...e.currentTarget.files];
        e.currentTarget.value = '';
        if (files.length) upload(files);
      },
    });
    document.body.append(picker);
  }
  picker.click();
}

// What a thing is, shown at the size it is wanted at. A picture is drawn
// smooth here — these are photos and drawings, not pixel art.
function media(item, { big = false } = {}) {
  if (item.kind === 'image') return h('img', { src: item.src, alt: item.caption || item.name });
  if (item.kind === 'video') {
    return h('video', {
      src: item.src, preload: 'metadata', playsinline: true, controls: big, muted: !big,
    });
  }
  return big
    ? h('audio', { src: item.src, preload: 'metadata', controls: true })
    : h('span', { class: 'gallery-note', text: '♪', 'aria-hidden': 'true' });
}

// Everything done to one thing, in one order, absent when it may not be
// pressed. Moving is a step at a time: there are no drags here, so a phone
// does it the same way a laptop does.
function itemMore(item) {
  if (frozen()) return null;
  const list = items();
  const at = list.findIndex((i) => i.id === item.id);
  const move = (by) => () => {
    const order = list.map((i) => i.id);
    [order[at], order[at + by]] = [order[at + by], order[at]];
    return changeGallery({ order });
  };
  const hero = S.project.gallery.hero_item === item.id;
  return more(`item-${item.id}`, [
    item.kind === 'image' && !hero && {
      text: 'Put it at the top', title: 'The big picture over the whole gallery',
      onPick: () => changeGallery({ hero_item: item.id }),
    },
    hero && { text: 'Take it off the top', onPick: () => changeGallery({ hero_item: null }) },
    !(S.galleryOpen === item.id && S.galleryWords) && {
      text: 'Change its name and words', title: 'What it is called, and what it says under it',
      onPick: () => { S.galleryOpen = item.id; S.galleryWords = true; render(); },
    },
    item.kind === 'image' && S.photo?.item.id !== item.id && {
      text: 'Edit the picture', title: 'Turn it, flip it, crop it, make it lighter',
      onPick: () => { S.galleryOpen = item.id; return startPhoto(item); },
    },
    item.edited && {
      text: 'Put the original back', title: 'Every edit undone: the picture as it was added',
      onPick: () => change(`items/${item.id}/original`, 'POST'),
    },
    at > 0 && { text: 'Move earlier', onPick: move(-1) },
    at < list.length - 1 && { text: 'Move later', onPick: move(1) },
    {
      text: 'Take it out…', danger: true,
      onPick: () => { S.dialog = { kind: 'remove-item', item }; render(); },
    },
  ], { label: `More about ${item.name}` });
}

// Opened, one thing at a time; a thing's words are open for changing only
// when somebody asked for that, from its ···.
function openThing(id) {
  stopPhoto();
  S.galleryWords = false;
  S.galleryOpen = id;
  render();
}

function closeThing() {
  stopPhoto();
  S.galleryWords = false;
  S.galleryOpen = null;
  render();
}

// The one before or after the open one, round from the last to the first.
function stepThing(by) {
  const list = items();
  const at = list.findIndex((i) => i.id === S.galleryOpen);
  if (at < 0 || list.length < 2) return;
  openThing(list[(at + by + list.length) % list.length].id);
}

// Escape back to the cards, and the arrows through them, while one is open —
// not while a dialog, a menu or the photo editor has the keys, and not while
// somebody is typing.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (S.mode !== 'gallery' || !S.galleryOpen || S.dialog || S.menu || S.photo) return;
    if (e.target?.closest?.('input, textarea, select')) return;
    if (e.key === 'Escape') closeThing();
    else if (e.key === 'ArrowLeft') stepThing(-1);
    else if (e.key === 'ArrowRight') stepThing(1);
  });
}

function card(item) {
  return h('div', {
    class: 'card gallery-card',
    title: `Open ${item.name}`,
    onclick: (e) => {
      if (e.target.closest('button')) return;
      openThing(item.id);
    },
  },
  h('div', { class: 'cpic' }, media(item)),
  h('div', { class: 'crow' }, h('div', { class: 'cname', text: item.name }), itemMore(item)),
  // What it says under it, cut to two lines; all of it once it is open.
  item.caption ? h('div', { class: 'csub ccap', text: item.caption }) : null,
  h('div', {
    class: 'csub',
    text: S.project.gallery.hero_item === item.id ? 'at the top' : sizeText(item.size),
  }));
}

// Its name and what it says under it, as words; or, once its ··· asked for
// it, as fields saved as they are left, with Done to put the words back.
function itemWords(item) {
  if (frozen() || !S.galleryWords) {
    return [
      h('h3', { class: 'gallery-title', text: item.name }),
      item.caption ? h('p', { class: 'gallery-blurb', text: item.caption }) : null,
    ];
  }
  const name = h('input', {
    'aria-label': 'Name', maxlength: 60,
    onchange: (e) => change(`items/${item.id}`, 'PATCH', { name: e.currentTarget.value }),
  });
  name.value = item.name;
  const caption = h('textarea', {
    'aria-label': 'What it says under it', rows: 3, maxlength: 500, placeholder: 'What it says under it',
    onchange: (e) => change(`items/${item.id}`, 'PATCH', { caption: e.currentTarget.value }),
  });
  caption.value = item.caption;
  return [name, caption, h('div', { class: 'row' }, h('button', {
    class: 'filled tiny', text: 'Done', onclick: () => { S.galleryWords = false; render(); },
  }))];
}

// One thing, as big as the pane allows: itself, ‹ and › in its margins to
// the one before and after (round from the end to the start), then its name
// and all of what it says. ✕ in the corner, or Escape, is the way back.
function openItem(item) {
  const many = items().length > 1;
  const stepButton = (by, text, label) => h('button', {
    class: `gallery-step ${by < 0 ? 'prev' : 'next'}`, text, title: label, 'aria-label': label,
    onclick: () => stepThing(by),
  });
  return h('div', { class: 'gallery-open scroll', 'data-scroll': 'gallery-open' },
    h('div', { class: 'pad row' },
      h('span', { class: 'whisper', text: `added by ${item.by} · ${sizeText(item.size)}${item.edited ? ' · edited' : ''}` }),
      h('div', { class: 'spacer' }),
      itemMore(item),
      h('button', {
        class: 'icon', text: '✕', title: 'Back to the gallery (Escape)', 'aria-label': 'Back to the gallery',
        onclick: closeThing,
      })),
    // Edited in place of where it is shown, one at a time.
    S.photo?.item.id === item.id
      ? renderPhoto()
      : h('div', { class: `gallery-view ${item.kind}` },
        many ? stepButton(-1, '‹', 'The one before') : null,
        h('div', { class: `gallery-big ${item.kind}` }, media(item, { big: true })),
        many ? stepButton(1, '›', 'The one after') : null),
    h('div', { class: 'pad gallery-fields' }, itemWords(item)));
}

// How the gallery looks: its words and its four colours, each saved as it is
// left. Opens under the row of buttons and closes from the same button.
function design(g) {
  const blurb = h('textarea', {
    'aria-label': 'What the gallery says at the top', rows: 3, maxlength: 2000,
    placeholder: 'What the gallery says at the top',
    onchange: (e) => changeGallery({ blurb: e.currentTarget.value }),
  });
  blurb.value = g.blurb;
  return h('div', { class: 'pad gallery-design' },
    blurb,
    ...lookFields(g.look, (look) => changeGallery({ look })));
}

// A link made, replaced (`on`) or stopped. The new one arrives with the
// gallery, read again as every change is.
export async function shareLink(on) {
  const res = await api(on ? 'POST' : 'DELETE', `/api/projects/${S.slug}/gallery/link`);
  if (!res.ok) { say(problem(res, on ? 'Could not make a link.' : 'Could not stop sharing.'), true); return; }
  await reloadGallery();
}

// Share (spec/ §7): the gallery's secret link on the games site, which
// anybody can open without signing in — the gallery's things, words and
// colours, and nobody's name, nor anything said in its room. One link at a
// time: a new one ends the old, and stopping ends it with nothing after.
export function renderGalleryShare() {
  const token = S.project.gallery.share_token;
  const url = token && S.me.games_url ? `${S.me.games_url}/_g/${token}` : null;
  const body = [];
  if (!token) {
    body.push(h('p', { text: 'Only people in the studio can see this gallery.' }));
    if (!frozen()) {
      body.push(h('p', { class: 'hint muted', text: 'Make a link to show it to somebody who is not — a grandparent, a friend. Anybody with the link can see what is in it, without signing in, and nothing else.' }));
      body.push(h('div', { class: 'row' }, h('button', { class: 'filled', text: 'Make a link', onclick: () => shareLink(true) })));
    }
  } else {
    body.push(h('p', { text: 'Anybody with this link can see the gallery, without signing in. They see what is in it, its words and its colours — not who made it, and nothing said here.' }));
    const field = h('input', {
      id: 'share-link', class: 'cfg-text share-url', readonly: true, 'aria-label': 'The link',
      onfocus: (e) => e.currentTarget.select(),
    });
    field.value = url ?? 'This studio has no games address set, so there is no link to give.';
    body.push(h('div', { class: 'row wrap' },
      field,
      url ? h('button', {
        text: 'Copy',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(url);
            say('Copied. Paste it wherever you want to send it.');
          } catch {
            say('Could not copy it — press and hold the link to copy it yourself.', true);
          }
        },
      }) : null,
      url ? h('a', { href: url, target: '_blank', rel: 'noreferrer' },
        h('button', { class: 'icon', text: 'Open', title: 'See it as they will' })) : null));
    if (!frozen()) {
      body.push(h('div', { class: 'row wrap' },
        h('button', {
          class: 'quiet tiny', text: 'Make a new link…', title: 'The link people have now stops working',
          onclick: () => { S.dialog = { kind: 'new-link' }; render(); },
        }),
        h('button', {
          class: 'quiet tiny danger', text: 'Stop sharing…',
          onclick: () => { S.dialog = { kind: 'stop-sharing' }; render(); },
        })));
    }
  }
  return h('div', { class: 'scroll pad gallery-share', 'data-scroll': 'gallery-share' }, ...body);
}

export function renderGalleryMode() {
  const g = S.project.gallery;
  const open = items().find((i) => i.id === S.galleryOpen);
  if (open) return openItem(open);
  const hero = g.items.find((i) => i.id === g.hero_item);
  return [
    frozen() ? null : h('div', { class: 'pad row wrap' },
      h('button', {
        class: 'quiet tiny', text: 'Add pictures, movies or music',
        title: 'From this device', onclick: pickFiles,
      }),
      h('button', {
        class: `quiet tiny${S.galleryDesign ? ' on' : ''}`,
        text: S.galleryDesign ? 'Done with how it looks' : 'How it looks',
        title: 'Its words and its colours',
        onclick: () => { S.galleryDesign = !S.galleryDesign; render(); },
      })),
    frozen() || !S.galleryDesign ? null : design(g),
    h('div', { class: 'pics scroll', 'data-scroll': 'gallery' },
      hero ? h('div', { class: 'gallery-hero' }, h('img', { src: hero.src, alt: '' })) : null,
      g.blurb ? h('p', { class: 'pad gallery-blurb', text: g.blurb }) : null,
      g.items.length
        ? h('div', { class: 'cards' }, g.items.map(card))
        : h('div', {
          class: 'pad muted',
          text: frozen() ? 'Nothing in it yet.' : 'Nothing in it yet. Add a picture, a movie or a song.',
        })),
  ];
}
