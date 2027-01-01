// Making elements: h() for HTML, and the icon buttons drawn from SVG paths.
// Split out because everything that renders needs these, and nothing in here
// needs the rest of the studio.

/* DOM ---------------------------------------------------------------------- */

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false || kid === '') continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/* The inspector ------------------------------------------------------------ */

// The selected thing's fields, opened in place under the row or the cards it
// belongs to (spec.md §6, inspector.css): what kind of thing it is over its
// name, then a labelled row a field. Every editor's selected thing is one; a
// head of its own — a ✕ beside the name — builds the box itself.
export const inspector = (kind, name, ...kids) => h('div', { class: 'inspector' },
  h('div', { class: 'inspector-head' },
    h('span', { class: 'section-label', text: kind }),
    h('div', { class: 'iname', text: name })),
  ...kids);

export const fieldRow = (label, ...kids) => h('div', { class: 'ifield' },
  h('span', { class: 'ilabel', text: label }), ...kids);

/* Icons -------------------------------------------------------------------- */

// h() makes HTML elements, and an <svg> built with createElement is inert —
// SVG needs its own namespace. Small enough to keep separate rather than
// teaching h() about namespaces: the icons and the pixel editor's grid are
// the only two users.
export const SVG_NS = 'http://www.w3.org/2000/svg';

// Drawn in outline from currentColor, so a tool that is on inherits the filled
// button's ink without a second copy of the icon.
const ICONS = {
  pencil: ['M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z'],
  eraser: ['M9 20H6l-3-3 10-10 6 6-7 7z', 'M4 21h16', 'M8 10l6 6'],
  bucket: ['M6 13l7-7 6.5 6.5-7 7L6 13z', 'M13 6 9.5 2.5', 'M19.5 15.5c1.2 1.7 1.2 3.5 0 3.5s-1.2-1.8 0-3.5z'],
  // A round bulb, because the first draft was a tapered diagonal body and read
  // as a second pencil sitting next to the pencil.
  dropper: ['M3 21l1-3.6 7.8-7.8 2.6 2.6L6.6 20 3 21z', 'M12.8 9.6l2.6 2.6', 'M14.5 6.5a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0'],
  // The three shapes, drawn as themselves: there is nothing to be clever
  // about, and a kid reading the row wants to see the thing they will get.
  line: ['M4 20L20 4'],
  rect: ['M4 6h16v12H4z'],
  ellipse: ['M12 5a8 7 0 1 0 0 14a8 7 0 1 0 0-14'],
  undo: ['M2 5v6h6', 'M4.6 15.5a9 9 0 1 0 1.9-9.2L2 11'],
  redo: ['M22 5v6h-6', 'M19.4 15.5a9 9 0 1 1-1.9-9.2L22 11'],
  // A bin with its lid, beside the word Delete rather than instead of it.
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M6 6l1 14h10l1-14', 'M10 10v6', 'M14 10v6'],

  // The shell's own (shell.css): the four places, the four tabs, and what
  // each card and control is about. A part is a path's `d`, or a tag and its
  // attributes where a path will not do — `fill: 1` is filled with the ink.
  plus: ['M12 5v14M5 12h14'],
  pad: [
    'M7 7.5h10a5 5 0 0 1 4.9 5.9l-.5 2.8a2.3 2.3 0 0 1-4 1.1L15.5 15h-7l-1.9 2.300a2.3 2.3 0 0 1-4-1.100l-.5-2.800A5 5 0 0 1 7 7.500z',
    'M8 9.800v3M6.500 11.300h3', ['circle', { cx: 16, cy: 11.3, r: 0.9, fill: 1 }],
  ],
  chat: ['M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z'],
  pictures: [
    ['rect', { x: 3, y: 4.5, width: 18, height: 15, rx: 2 }],
    ['circle', { cx: 8.5, cy: 9.5, r: 1.6 }], 'm4 17 5-4.500 3.500 3 3.500-4 5 5',
  ],
  people: [
    ['circle', { cx: 9, cy: 8, r: 3.3 }],
    'M3 19.500c0-3.300 2.500-5.500 6-5.500s6 2.200 6 5.500M15.500 5a3.200 3.200 0 0 1 0 6M17.500 14.300c2.200.7 3.500 2.600 3.500 5.200',
  ],
  tree: ['M12 3 7 9.500h2.500L5.500 15H9l-3 4h12l-3-4h3.500l-4-5.500H17z', 'M12 19v2.500'],
  bell: ['M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15z', 'M10 21h4'],
  'bell-off': ['M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15z', 'M10 21h4', 'M4 4l16 16'],
  search: [['circle', { cx: 10.5, cy: 10.5, r: 6.5 }], 'm15.500 15.500 5 5'],
  map: ['M9 4 3 6.500v13L9 17l6 3 6-2.500v-13L15 7z', 'M9 4v13M15 7v13'],
  edit: ['M4 20l1-4.500L16 4.500a1.800 1.800 0 0 1 2.600 0l.9.9a1.800 1.800 0 0 1 0 2.600L8.500 19z'],
  play: [['path', { d: 'M7 4.500v15l12-7.500z', fill: 1 }]],
  link: ['M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1'],
  globe: [
    ['circle', { cx: 12, cy: 12, r: 8.5 }],
    'M3.500 12h17M12 3.500c2.500 2.500 3.600 5.300 3.600 8.500S14.500 18 12 20.500C9.500 18 8.400 15.200 8.400 12S9.500 6 12 3.500z',
  ],
  steps: ['M3.500 19.500h4.300v-4.300h4.300v-4.300h4.300V6.500h4.100'],
  // The Wizard's: a wand, and the sparks off its tip.
  wand: ['M4.500 19.500 14 10', 'M17 3.500v5M14.500 6h5', 'M8 4.500v2.500M6.800 5.800h2.400M19.500 13v2.500M18.300 14.200h2.400'],
  words: ['M5 6.500h14M12 6.500V19M9 19h6'],
  check: ['m5 12.500 4.500 4.500L19 7.500'],
  cup: ['M8 4h8v5a4 4 0 0 1-8 0zM8 5.500H4.500V7A3 3 0 0 0 8 10M16 5.500h3.500V7a3 3 0 0 1-3.500 3M12 13v4M8.500 20h7l-1-3h-5z'],
  versions: ['M3.500 4.500v4.700h4.700', 'M4 9.200A8.500 8.500 0 1 1 3.500 12', 'M12 7.500V12l3.200 2'],
  playtime: [
    ['rect', { x: 3.5, y: 5, width: 17, height: 15, rx: 2 }], 'M3.500 10h17M8 3v4M16 3v4',
    ['path', { d: 'm10.500 12.800 4 2.200-4 2.200z', fill: 1 }],
  ],
  files: ['M3 18V6a1.500 1.500 0 0 1 1.500-1.500h4.300L11 7h8.500A1.500 1.500 0 0 1 21 8.500V18a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18z'],
  level: [
    ['rect', { x: 3.5, y: 3.5, width: 17, height: 17, rx: 2 }],
    'M9.200 3.500v17M14.800 3.500v17M3.500 9.200h17M3.500 14.800h17',
    ['path', { d: 'M9.200 9.200h5.600v5.600H9.200z', fill: 1 }],
  ],
  sounds: ['M9 18V6l10-2v12', ['circle', { cx: 6.5, cy: 18, r: 2.5 }], ['circle', { cx: 16.5, cy: 16, r: 2.5 }]],
  fork: [
    ['circle', { cx: 6.5, cy: 5, r: 2 }], ['circle', { cx: 17.5, cy: 5, r: 2 }], ['circle', { cx: 12, cy: 19, r: 2 }],
    'M6.500 7v2a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3V7M12 12v5',
  ],
  archive: [
    ['rect', { x: 3, y: 4.5, width: 18, height: 4.5, rx: 1 }],
    'M5 9v9a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 18V9M10 13h4',
  ],
  robot: [
    ['rect', { x: 4, y: 8, width: 16, height: 11, rx: 2.5 }], 'M12 8V4.500M2 12.500v3M22 12.500v3',
    ['circle', { cx: 12, cy: 3.8, r: 1 }], 'M9 12.500v2M15 12.500v2',
  ],
  up: ['M12 19V5M6 11l6-6 6 6'],
  chevron: ['M15 5l-7 7 7 7'],
  share: ['M12 15V3.500M7.500 7.500 12 3.500l4.500 4', 'M5 12v7a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19v-7'],
  pause: [['path', { d: 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z', fill: 1, stroke: 'none' }]],
  step: [['path', { d: 'M5 4.500l10 7.500-10 7.500zM17 4.500h3v15h-3z', fill: 1, stroke: 'none' }]],
  pin: ['M9 3.500h6M10 3.500v6l-3.500 4.500h11L14 9.500v-6M12 14v7'],
  return: ['M8 5 3.500 9.500 8 14', 'M4 9.500h10a5.500 5.500 0 0 1 0 11h-3'],
  camera: [
    'M4.500 7.500H8l1.500-2.500h5L16 7.500h3.500A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18V9a1.500 1.500 0 0 1 1.500-1.500z',
    ['circle', { cx: 12, cy: 13.2, r: 3.6 }],
  ],
  tweaks: ['M4 7h9M17 7h3M4 17h3M11 17h9', ['circle', { cx: 15, cy: 7, r: 2 }], ['circle', { cx: 9, cy: 17, r: 2 }]],
  open: ['M14 4h6v6M20 4l-9 9', 'M18 14v4.500a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 4 18.500v-11A1.500 1.500 0 0 1 5.500 6H10'],
  shape: [
    ['rect', { x: 2.5, y: 5, width: 13, height: 10, rx: 1.5 }], 'M7 19h4',
    ['rect', { x: 17, y: 9, width: 5, height: 10, rx: 1 }],
  ],
  reset: ['M4 4.500v5h5', 'M4.500 9.500A8.200 8.200 0 1 1 4 13.500'],
  close: ['M6 6l12 12M18 6 6 18'],
  menu: ['M4 6.500h16M4 12h16M4 17.500h16'],
};

export function icon(name, size = 17) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  // The words are on the button's title and aria-label; the picture is
  // decoration on top of them.
  svg.setAttribute('aria-hidden', 'true');
  for (const part of ICONS[name] ?? []) {
    const [tag, attrs] = typeof part === 'string' ? ['path', { d: part }] : part;
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, key === 'fill' && value === 1 ? 'currentColor' : value);
    }
    svg.append(node);
  }
  return svg;
}

// An icon on its tile: the square a place, a tab or a card wears (shell.css).
// `tint` is whose it is — a tab's own colour, by its id.
export const tile = (name, { tint = null, size = 22 } = {}) => h('span', {
  class: `tile${tint ? ` tint-${tint}` : ''}`,
}, icon(name, size));

// An icon button always carries the words too: a picture nobody recognises is
// only a button you have to press to find out about.
export const iconButton = ({ name, label, hint, on = false, disabled = false, onclick }) => h('button', {
  class: `quiet icon-btn${on ? ' on' : ''}`,
  title: hint ? `${label} — ${hint}` : label,
  'aria-label': label,
  'aria-pressed': on ? 'true' : null,
  disabled,
  onclick,
}, icon(name));
