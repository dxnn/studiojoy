// An avatar, drawn (ideas/dreams.md §6): hair behind a head over a body over
// legs, each a piece of gear's picture or, where nothing is worn, the bare
// shape — hair has none (public/gear-shapes.js). The whole figure in the
// wardrobe and on a person; the head alone, with its hair, where there is
// only room for a face — a chat message, a row of the crew, your own name.

import { h } from './dom.js';
import {
  SLOTS, FIGURE, FIGURE_STYLE, hasShape, placeStyle, shapeSvg,
} from './gear-shapes.js';

const BARE = '#5b5486';
const bare = new Map();
export const bareOf = (slot) => {
  if (!bare.has(slot)) bare.set(slot, shapeSvg(slot, BARE));
  return bare.get(slot);
};

// A piece's picture at a version, which never changes — or, with none, the
// newest, which the browser asks for again every time.
export const gearSrc = (id, version = null) => `/api/gear/${id}/picture${version ? `?v=${version}` : ''}`;

// One slot, in its place in the box: the piece worn, on whatever it is drawn
// over — its gaps are gaps (decided 2026-10-05) — or the bare shape, where
// nothing is. The version is the one its wearer sees.
const part = (avatar, slot, box) => (avatar?.[slot] || hasShape(slot)
  ? h('img', {
    class: slot,
    src: avatar?.[slot] ? gearSrc(avatar[slot], avatar.versions?.[slot]) : bareOf(slot),
    style: placeStyle(slot, box),
    alt: '',
  })
  : null);

export const avatarFigure = (avatar, { size = 'big' } = {}) => h('div', { class: `avatar-figure ${size}`, style: FIGURE_STYLE },
  ...SLOTS.map((slot) => part(avatar, slot)));

// The square at the top of the figure: the head, and its hair around it.
const TOP = { width: FIGURE.width, height: FIGURE.width };
export const avatarHead = (avatar) => h('span', { class: 'avatar-head' },
  part(avatar, 'hair', TOP), part(avatar, 'head', TOP));

// Somebody in the studio's avatar, by account: yours from S.me, everybody
// else's from the crew list.
export const avatarOf = (S, userId) => (userId === S.me?.id
  ? S.me.avatar
  : S.people.find((p) => p.id === userId)?.avatar) ?? null;
