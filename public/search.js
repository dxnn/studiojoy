// The search (spec/ §6): one box over everything, opened from the bar over
// any page or with ⌘K. It finds what you want to *do* — "draw", "too hard",
// "make it jump higher" — as well as things by name: every hit is an action,
// said in a kid's words, with where in the studio it is, and pressed it goes
// there. What it cannot find it offers to the Builder, who can change nearly
// anything.
//
// The matching is small and its own: a word of yours against the words of a
// title (most), the other things people call it (`also`) and the rest, by
// its start or by how alike the two are — so a typo still lands — and an
// action must answer at least half of what was typed.

import { h, icon, tile } from './dom.js';
import {
  S, render, say, openMode, openProject, hasTree, frozen, SEARCH_BOX, prefs,
} from './main.js';
import { gameChoices } from './chat.js';
import { modesFor, editorsFor } from './game-types.js';
import { openChat, askBuilder } from './chats.js';
import { openWardrobe } from './wardrobe.js';
import { openPerson } from './person.js';
import { openDecorations } from './decorations.js';
import { openPlace, signOut, GAME_GROUPS } from './places.js';
import { toggleNotify, notifyState } from './notify.js';
import { createSound } from './sound-editor.js';
import { pickToUpload } from './upload.js';
import {
  addMultiplayer, hasMultiplayer, copyLink, addLevels,
} from './overview.js';

/* Matching ------------------------------------------------------------------ */

// Words that say nothing about what is wanted.
const SMALL = new Set(('a an the to i my me we it is of in on for and do can how want please where what '
  + 'with get some this that be so up make add thing something just really go put cant game').split(' '));
const words = (s) => s.toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const pairs = (w) => Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2));

// How alike two words are, by the pairs of letters they share: 1 is the same.
function alike(a, b) {
  const x = pairs(a);
  const left = pairs(b);
  const total = x.length + left.length;
  let same = 0;
  for (const p of x) {
    const at = left.indexOf(p);
    if (at >= 0) { same += 1; left.splice(at, 1); }
  }
  return total ? (2 * same) / total : 0;
}

// The best a typed word does against a list: the word itself, its start, or
// — past three letters — near enough.
function best(t, list) {
  let top = 0;
  for (const w of list) {
    let s = 0;
    if (w === t) s = 1;
    else if (t.length > 1 && w.startsWith(t)) s = 0.85;
    else if (t.length > 3) { const d = alike(t, w); if (d >= 0.44) s = d * 0.85; }
    if (s > top) top = s;
  }
  return top;
}

// The pills' names from before the tabs (2026-09-04 to 2026-12-28): somebody
// who learnt them still finds the page.
const WAS = {
  see: 'Pictures', hear: 'Sounds', touch: 'Controls', recall: 'Versions', speak: 'Builder', play: 'Test',
};

const indexed = (a) => ({
  ...a,
  heads: words(a.title).filter((w) => !SMALL.has(w)),
  alsos: words(a.also ?? ''),
  rest: words(`${a.what} ${a.where ?? ''} ${a.sec}`).filter((w) => !SMALL.has(w)),
  phrases: `${a.title}, ${a.also ?? ''}`.toLowerCase(),
});

// The actions that answer what was typed, the best first. Exported for
// test/search.test.js.
export function find(asked, actions) {
  let ts = words(asked);
  const big = ts.filter((t) => !SMALL.has(t));
  if (big.length) ts = big;
  if (!ts.length) return [];
  const scored = actions.map(indexed).map((a, i) => {
    let score = 0;
    let hit = 0;
    for (const t of ts) {
      const s = Math.max(best(t, a.heads) * 10, best(t, a.alsos) * 8, best(t, a.rest) * 4);
      if (s > 0) hit += 1;
      score += s;
    }
    if (ts.length > 1 && a.phrases.includes(ts.join(' '))) score += 6;
    if (ts.length === 1 && WAS[ts[0]] && [a.where, a.title].includes(WAS[ts[0]])) score += 9;
    return { a, i, score: score * (hit / ts.length), hit };
  }).filter((r) => r.score > 2 && r.hit * 2 >= ts.length)
    .sort((x, y) => y.score - x.score || x.i - y.i);
  return scored.filter((r) => r.score > scored[0].score * 0.65).map((r) => actions[r.i]);
}

/* What can be done ---------------------------------------------------------- */

const open = (kind, extra = {}) => { S.dialog = { kind, ...extra }; render(); };
// A page, and then something on it: one step, so one Back undoes it.
const then = (mode, after) => async () => { await openMode(mode); after?.(); };

// Everything about the open game, in the design's own words: icon, the tab
// it is in, the page there, what it is called, one line about it, and the
// other things people call it. An action somebody may not take is left out,
// as it is everywhere else.
function gameActions(p) {
  const has = (id) => modesFor(p).some((m) => m.id === id);
  const can = !frozen();
  const choice = (kind) => gameChoices(p).find((c) => c.kind === kind);
  const room = (builder) => S.chats.find((c) => Boolean(c.builder) === builder);
  const act = (icon_, sec, where, title, what, also, go, when = true) => (when && go
    ? {
      icon: icon_, sec, where, title, what, also, go,
    } : null);
  const edit = (id, glyph, where, title, what, also, after, when = can) => act(
    glyph, 'edit', where, title, what, also, has(id) ? then(id, after) : null, when,
  );
  const level = modesFor(p).find((m) => m.id === 'level');
  const others = modesFor(p).filter((m) => m.tab === 'edit' && m.render && m.id !== 'level');
  return [
    level && edit('level', 'level', 'Level', 'Paint a level', 'Change the ground, walls and everything on them',
      'map maze world room stage board floor block blocks tile grid arena land terrain obstacle place design build platform', null, true),
    level && edit('level', 'level', 'Level', 'Add a level', 'Another one for players to get through',
      'new level, more levels, next level, extra, another stage, longer game, bonus round'),
    level && edit('level', 'level', 'Level', 'Make a new kind of square', 'Lava, ice, spikes: you say what it is',
      'tile block lava ice spikes water trap poison danger bouncy material brick'),
    // A game with no editor of its own can be given the level editor: here
    // and nowhere on a page (overview.js, addLevels).
    act('level', 'edit', '', 'Add levels', 'Squares to paint: the builder is asked to use them',
      'level levels map maze grid squares tiles stage board arena rooms platform editor paint',
      addLevels, can && p.type !== 'design' && editorsFor(p.type).length === 0),
    ...others.map((m) => edit(m.id, m.icon, m.label, m.label, m.what, 'story scene question track world edit', null, true)),
    edit('pics', 'edit', 'Pictures', 'Draw a picture', 'A blank page for a character, a thing or a place',
      'drawing paint painting art sketch pixel doodle sprite character guy girl boy person player monster enemy baddie bad guy boss animal skin costume image colouring crayon see',
      () => open('draw-new', { size: 64, name: 'sprite' })),
    edit('pics', 'share', 'Pictures', 'Upload a picture', 'Use a photo or drawing from this device',
      'photo camera roll import add image png jpg file my own scan paper drawing selfie load see',
      () => pickToUpload('image/*')),
    edit('pics', 'search', 'Pictures', 'Find a ready-made picture', 'Characters, places and things the studio already has',
      'clip art library shelf sticker stickers animals dinosaur tree car food emoji free background scenery character monster image',
      () => open('pick-picture', { art: null })),
    edit('pics', 'pictures', 'Pictures', 'Change a picture', 'Fix it, crop it, or make it bigger or smaller',
      'edit image modify crop resize bigger smaller shrink size recolour erase rub out fix drawing', null, true),
    edit('pics', 'pictures', 'Pictures', 'Add a hero', 'The wide picture across the top of the game',
      'banner cover header poster front title picture dressing dress wide top'),
    edit('pics', 'pictures', 'Pictures', 'Add an icon', 'The little picture beside the game’s name',
      'logo badge thumbnail app small picture dressing dress symbol'),
    edit('pics', 'pictures', 'Pictures', 'Add a chat picture', 'A pattern behind the messages',
      'wallpaper background pattern dressing dress chat behind'),
    edit('hear', 'sounds', 'Sounds', 'Make a sound', 'Slide the sliders until it goes boing',
      'noise beep boom zap sfx effect laser jump explosion pop bang boing blip audio hear loud', () => createSound()),
    edit('hear', 'share', 'Sounds', 'Upload a sound', 'Use one from this device',
      'import record recording voice mp3 wav audio noise my own hear music song tune soundtrack',
      () => open('add-file', { only: 'sound' })),
    edit('controls', 'pad', 'Controls', 'Change the buttons', 'Which key or button does what',
      'key keys keyboard arrows wasd space bar jump shoot controller gamepad joystick remap press move steer touch', null, true),
    edit('controls', 'pad', 'Controls', 'Change the touch controls', 'A stick, buttons or just tapping, for phones',
      'phone tablet ipad thumb finger swipe tap joystick screen mobile hold left right hand', null, true),
    edit('achievements', 'cup', 'Achievements', 'Add an achievement', 'Something to earn, and what it takes',
      'trophy trophies medal badge award prize reward challenge goal win unlock secret earn collect', null, true),
    edit('achievements', 'cup', 'Achievements', 'Put joy on an achievement', 'Spend your chips, and whoever earns it gets joy',
      'chips money bounty gift pay gold silver bronze trophy prize points give', null, Boolean(p.published)),
    edit('code', 'files', 'Files', 'Look at the code', 'Every file the game is made of',
      'script javascript js program programming coding hack source html css text file folder computer words colours', null, true),
    edit('code', 'files', 'Files', 'Add a file', 'Make one, or bring one in',
      'new upload import document 3d model glb', () => open('add-file')),

    act('robot', 'chat', 'Builder', 'Ask the Builder', 'Say what you want and it gets built',
      'help ai bot helper fix broken bug make build add change stuck how idea speak crash wrong error not working glitch problem',
      room(true) && (() => openChat(room(true).id)), can),
    act('people', 'chat', 'Humans', 'Talk to people', 'Just the humans, no helpers',
      'message friend friends text write say talk chat dm family mum dad brother sister speak reply',
      room(false) && (() => openChat(room(false).id))),

    ...(has('play') ? [
      act('play', 'test', '', 'Play the game', 'See if it works', 'test try start run go preview playing check', then('play')),
      act('step', 'test', '', 'Slow it down or speed it up', 'From a quarter speed to sixteen times',
        'speed slow motion slowmo fast faster slower turbo time quick pause stop freeze frame', then('play')),
      act('robot', 'test', '', 'Let the robot play', 'It plays for you, over and over',
        'bot auto autopilot computer watch demo itself automatic ai', then('play')),
      act('pin', 'test', '', 'Pin this moment', 'So you can come back to it',
        'save checkpoint bookmark remember savepoint snapshot keep here rewind again retry', then('play')),
      act('camera', 'test', '', 'Take a picture of the game', 'To use as its hero or its icon',
        'screenshot photo snap capture camera hero icon image', then('play'), can),
      act('tweaks', 'test', '', 'Try the tweaks', 'Jump higher, run faster: change a number and feel it',
        'numbers settings options gravity higher faster slower harder easier difficulty hard easy slider lives cheat adjust config too hard too easy jump big small',
        then('play', () => { S.tweaksShut = false; prefs.set('tweaks-panel', 'open'); render(); })),
      act('open', 'test', '', 'Open it in its own tab', 'The whole window, as players see it',
        'full screen fullscreen window big bigger browser maximise', () => { window.open(p.play_url, '_blank', 'noopener'); }),
    ] : []),

    act('share', 'overview', '', 'Copy the link', 'Send it to somebody so they can play',
      'share send friend url invite give post website address email', () => copyLink(p), Boolean(p.play_url) && p.type !== 'design'),
    act('globe', 'overview', '', p.published ? 'Take it off the front page' : 'Publish the game',
      p.published ? 'Only the studio can find it again' : 'Put it on the front page for everybody',
      'publish unpublish release public finish finished done launch show online everyone world out live hide private secret remove',
      choice('publish')?.onPick),
    act('cup', 'overview', 'Scores', 'See the scores', 'Who is winning, and who has played',
      'scoreboard high score highscore leaderboard best winner winning points record top players rank clear reset wipe',
      has('scores') && then('scores')),
    act('playtime', 'overview', 'Playtimes', 'Set a playtime', 'Pick a time to play together; everybody is told',
      'when time schedule party together meet calendar date day clock plan remind reminder saturday',
      () => open('playtime'), hasMultiplayer() && !p.archived),
    act('people', 'overview', '', 'Add multiplayer', 'Lots of players at once, on their own screens',
      'online friends together two player 2 player coop co-op versus vs network team voice multi',
      addMultiplayer, can && has('play') && !hasMultiplayer()),
    act('versions', 'edit', 'Versions', 'Go back to an old version', 'Every change is kept, so nothing is lost',
      'undo history restore before broke revert oops mistake lost recover yesterday old time machine recall backup again ruined',
      then('versions')),
    act('people', 'overview', 'Editors', 'Let somebody help make it', 'Choose who can change the game',
      'editor author share editing permission lock unlock open invite team friend collaborate allow add person together',
      choice('authors')?.onPick),
    act('wand', 'overview', 'Wizard', 'See what to do next', 'The next thing that would make it better',
      'steps step progress stamp ideas idea stuck bored finish goal todo to do better help wizard guide next',
      then('wizard')),
    act('edit', 'overview', '', 'Rename the game', 'Call it something else', 'name title call change name new name',
      choice('rename')?.onPick),
    act('fork', 'overview', '', 'Make a copy of the game', 'Change the copy, and the first stays as it was',
      'fork remix duplicate clone copy mod version of my own', choice('fork')?.onPick),
    act('archive', 'overview', '', 'Put the game away', 'Out of sight, and you can bring it back',
      'archive delete bin trash remove hide throw away get rid destroy erase', choice('archive')?.onPick),
  ].filter(Boolean);
}

// What is the studio's rather than a game's, and everything by its name.
function studioActions() {
  const groupOf = (p) => (p.archived ? 'Archived' : GAME_GROUPS.find((g) => !g.archived && g.of(p))?.label(`${p.kind}s`));
  const KIND = { game: ['pad', 'Games'], chat: ['chat', 'Chats'], gallery: ['pictures', 'Galleries'] };
  const act = (icon_, where, title, what, also, go, when = true) => (when ? {
    icon: icon_, sec: 'studio', where, title, what, also, go,
  } : null);
  return [
    act('play', '', 'Start a new game', 'From nothing, or from a ready-made one',
      'new make create begin another game quiz story racing maze template project', () => open('new-project', { what: 'game' })),
    act('people', 'Crew', 'Open your wardrobe', 'Dress your avatar, and pick your alias',
      'avatar clothes hair outfit dress up me profile my page alias nickname username character hat gear shop buy joy skin',
      () => openWardrobe()),
    act('steps', 'Crew', 'See your quests', 'Things to do that pay chips',
      'task tasks mission missions rank experience xp level up chips earn reward daily trophy trophies',
      () => openWardrobe({ quests: true })),
    act('pictures', '', 'Look at the galleries', 'Pictures, movies and music from everybody',
      'photo photos movie movies video videos album film watch images', () => openPlace('galleries')),
    act('people', '', 'See the crew', 'Everybody here, and all the helpers',
      'people friends family users who person members helpers', () => openPlace('crew')),
    act('tree', '', 'Decorate the tree', 'Draw a bauble, a star or a bell',
      'christmas holiday bauble ornament decoration xmas winter tree star', () => openDecorations(), Boolean(S.me.decorating)),
    act('bell', '', 'Change what you are told about', 'Everything, only your name, or nothing',
      'notifications notification bell mute quiet alerts alert ring turn off ping sound annoying',
      toggleNotify, notifyState() !== 'unsupported'),
    act('open', '', 'Sign out', 'So somebody else can sign in',
      'log out logout logoff leave exit switch user account quit bye', signOut),
    ...S.projects.filter((p) => p.slug !== S.slug).map((p) => act(
      KIND[p.kind][0], KIND[p.kind][1], p.name, p.announce ? 'What the studio says to everybody' : groupOf(p) ?? '',
      `${p.kind} open`, () => { S.narrowPane = 'chat'; return openProject(p.slug); },
    )),
    ...S.people.map((person) => {
      const you = person.id === S.me.id;
      return act('people', 'Crew', person.display_name, you ? 'You' : 'Their page',
        `${(you ? S.me.alias : person.alias) ?? ''} person`, () => (you ? openWardrobe() : openPerson(person.id)));
    }),
  ].filter(Boolean);
}

// Exported for test/search.test.js.
export const searchActions = () => [...(hasTree() ? gameActions(S.project) : []), ...studioActions()];

// What an empty box offers: the things people do most, of those on offer.
const FIRST = [
  'Draw a picture', 'Ask the Builder', 'Paint a level', 'Try the tweaks', 'Copy the link', 'Go back to an old version',
  'Start a new game', 'Open your wardrobe', 'See your quests',
];
const SHOWN = 6;

// What the box is showing: the hits, the Builder last when something was
// typed and there is one to ask, and whether nothing answered.
function hits() {
  const actions = searchActions();
  const asked = S.find.text.trim();
  const found = asked ? find(asked, actions).slice(0, SHOWN - 1)
    : FIRST.map((t) => actions.find((a) => a.title === t)).filter(Boolean).slice(0, SHOWN);
  const builder = hasTree() && !frozen() ? S.chats.find((c) => c.builder) : null;
  const list = asked && builder ? [...found, {
    icon: 'chat', sec: 'chat', where: 'Builder', title: `Ask the Builder: “${asked}”`, what: 'It can change nearly anything',
    // Dropped into its box as the ask it is; nothing is sent for anybody.
    go: async () => { await openChat(builder.id); if (S.chat?.id === builder.id) askBuilder(asked); },
  }] : found;
  return { list, none: Boolean(asked) && found.length === 0, asked, at: Math.min(S.find.at, list.length - 1) };
}

// Which tab the lit hit is in, for the row of tabs to ring (chat.js).
export const litTab = () => {
  if (!S.find) return null;
  const { list, at } = hits();
  return list[at] ? tintOf(list[at].sec) : null;
};

/* The box ------------------------------------------------------------------- */

const focusBox = () => document.getElementById(SEARCH_BOX)?.focus();

export function openSearch() {
  S.find = { text: '', at: 0 };
  S.menu = null;
  render();
  focusBox();
}

export function closeSearch() {
  if (!S.find) return;
  S.find = null;
  render();
}

// ⚠️ Returned: a hit opens a place. The box closes first, so the page it
// goes to is drawn without it.
function pick(action) {
  S.find = null;
  render();
  return action.go();
}

const NAMES = {
  overview: 'Overview', chat: 'Chat', edit: 'Edit', test: 'Test', studio: 'Studio',
};
// A hit wears its tab's colour; the studio's own wear none.
const tintOf = (sec) => (sec === 'studio' ? null : sec === 'test' ? 'play' : sec);

// The way in, in the bar over every page: a box to look at on a wide screen,
// its icon alone on a phone (shell.css).
export const searchButton = () => h('button', {
  class: 'search-button', title: 'Find anything, or anything to do', 'aria-label': 'Search',
  'aria-keyshortcuts': 'Meta+K Control+K',
  onclick: (e) => { e.stopPropagation(); openSearch(); },
}, icon('search', 20), h('span', { class: 'search-word', text: 'Search' }), h('kbd', { text: '⌘K' }));

export function renderSearch() {
  const { list, none, asked, at } = hits();
  const box = h('input', {
    id: SEARCH_BOX,
    type: 'search',
    placeholder: 'What do you want to do?',
    'aria-label': 'What do you want to do?',
    autocomplete: 'off',
    oninput: (e) => { S.find = { text: e.currentTarget.value, at: 0 }; render(); },
    onkeydown: (e) => {
      const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (move) {
        e.preventDefault();
        S.find.at = Math.max(0, Math.min(at + move, list.length - 1));
        render();
      }
      if (e.key === 'Enter' && list[at]) { e.preventDefault(); return pick(list[at]); }
      return undefined;
    },
  });
  box.value = S.find.text;
  return h('div', { class: 'search-veil', onclick: closeSearch },
    h('div', {
      class: 'search', role: 'dialog', 'aria-label': 'What do you want to do?',
      onclick: (e) => e.stopPropagation(),
    },
    h('div', { class: 'search-row' }, icon('search', 24), box,
      h('button', { class: 'icon', title: 'Close', 'aria-label': 'Close', onclick: closeSearch }, icon('close', 22))),
    h('div', { class: 'search-hits scroll', 'data-scroll': 'search' },
      asked ? null : h('div', { class: 'section-label', text: 'Things people do' }),
      none ? h('p', { class: 'muted pad', text: 'Nothing goes by that name. The Builder might know.' }) : null,
      list.map((a, i) => h('button', {
        class: `search-hit${i === at ? ' on' : ''}${tintOf(a.sec) ? ` tint-${tintOf(a.sec)}` : ''}`,
        'aria-current': i === at ? 'true' : null,
        onclick: () => pick(a),
      }, tile(a.icon, { tint: tintOf(a.sec) }),
      h('span', { class: 'lately-words' },
        h('span', { class: 'lately-name', text: a.title }),
        h('span', { class: 'lately-sub', text: a.what })),
      h('span', { class: 'search-path', text: `${NAMES[a.sec]}${a.where ? ` › ${a.where}` : ''}` }))))));
}

// ⌘K or Ctrl+K from anywhere opens it, and again closes it; Escape closes it.
// Not while a dialog is up: that is a question being answered.
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key?.toLowerCase() === 'k' && S.me && !S.dialog) {
    e.preventDefault();
    if (S.find) closeSearch(); else openSearch();
  } else if (e.key === 'Escape' && S.find) closeSearch();
});
