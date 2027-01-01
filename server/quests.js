// Quests: things worth doing in the studio, and what doing them gives
// (ideas/quests.md, spec/ §3; Dann, 2026-12-28).
//
// A quest is a ladder — dress 1 game, then 5, then 10, then 20 — and the step
// somebody is on is the next number they have not reached. Many are open at
// once: they are less a path than a list of the right things to do, most of
// them about the games a person started, a few about helping with somebody
// else's. Each step done pays **chips** into the stash, once, and
// **experience**, which nothing spends: a person's **rank** is where their
// experience has got to.
//
// ⚠️ A quest is proved by what the studio already holds — a row, a file in a
// game's tree — counted here when asked, never by a press that says "done".
// The one thing written for a quest's sake is a `doings` row, for a tool
// whose use leaves nothing else behind (a tweak saved under Play): once a
// person a game, on the client's word, as a score is on the browser's.
// Accountable rather than prevented, like every other row with a name on it.
//
// ⚠️ Settled when asked for (`questsFor`), like the week's chips: nothing
// watches for a quest being done, so nothing can miss one. The first time
// anybody asks, everything they had already done is paid at once.

import path from 'node:path';
import { tx } from './db.js';
import { isDressed, wears } from './dressing.js';
import { readFileAt } from './files/tree.js';
import { parseConfigFile } from '../public/config-file.js';
import {
  payQuest, chipsOn, stashOf, trophyOf,
} from './joy.js';

// What the steps of a ladder pay, the first to the fourth — unless the quest
// says its own (`chips`, `experience`): a trophy costs fifty chips to make, so
// making one pays like the hard thing it is (Dann, 2027-01-01).
export const QUEST_CHIPS = [2, 5, 10, 20];
export const QUEST_EXPERIENCE = [10, 25, 50, 100];
const pays = (q, i) => ({
  chips: q.chips?.[i] ?? QUEST_CHIPS[i], experience: q.experience?.[i] ?? QUEST_EXPERIENCE[i],
});

// Rank n starts at 25·n·(n−1) experience: 0, 50, 150, 300, 500… each rank a
// little further than the last.
export const rankStarts = (rank) => 25 * rank * (rank - 1);
export const rankOf = (experience) => Math.floor((1 + Math.sqrt(1 + (4 * Math.max(0, experience)) / 25)) / 2);

// A tool's use a quest counts, and the only words `noteDoing` takes.
export const DOINGS = ['tweak'];

const games = (n) => (n === 1 ? 'a game' : `${n} games`);

// Every quest: what it is about (`yours`: the games you started; `helping`;
// `you`), the numbers its steps ask for, which of the tally it counts, and
// its words for a step. ⚠️ An id is kept in the `quests` table for good: a
// quest may gain steps or be dropped from this list, never be renamed.
export const QUESTS = [
  { id: 'dressed', about: 'yours', steps: [1, 5, 10, 20], name: (n) => `Dress ${games(n)}: a hero and an icon` },
  { id: 'published', about: 'yours', steps: [1, 5, 10, 20], name: (n) => `Publish ${games(n)}` },
  { id: 'kinds', about: 'yours', steps: [2, 3, 5, 7], name: (n) => `Make ${n} kinds of game` },
  { id: 'rules', about: 'yours', steps: [1, 5, 10, 20], name: (n) => `Give ${games(n)} 3 achievements` },
  { id: 'questions', about: 'yours', steps: [10, 20, 40], name: (n) => `Make a quiz with ${n} questions` },
  { id: 'levels', about: 'yours', steps: [3, 6, 12], name: (n) => `Make a game with ${n} levels` },
  { id: 'scenes', about: 'yours', steps: [5, 10, 20], name: (n) => `Make a story with ${n} scenes` },
  { id: 'tweaked', about: 'yours', steps: [1, 5, 10, 20], name: (n) => `Tweak ${games(n)} in Test, and save` },
  { id: 'players', about: 'yours', steps: [1, 3, 5, 10], name: (n) => (n === 1 ? 'Somebody else plays your game' : `${n} other people play your games`) },
  { id: 'put', about: 'yours', steps: [10, 50, 100, 200], name: (n) => `Put ${n} chips on achievements` },
  {
    id: 'trophies', about: 'yours', steps: [1, 3, 5, 10], chips: [20, 20, 20, 20],
    name: (n) => (n === 1 ? 'Make a trophy' : `Make ${n} trophies`),
  },
  {
    id: 'silver', about: 'yours', steps: [1], chips: [35], experience: [50], name: () => 'Make a silver trophy',
  },
  {
    id: 'gold', about: 'yours', steps: [1], chips: [50], experience: [100], name: () => 'Make a gold trophy',
  },
  { id: 'helped', about: 'helping', steps: [1, 5, 10, 20], name: (n) => (n === 1 ? 'Help with somebody else’s game' : `Help with ${n} games`) },
  { id: 'leveled', about: 'helping', steps: [1, 3, 5, 10], name: (n) => (n === 1 ? 'Make a level in somebody else’s game' : `Make a level in ${n} other people’s games`) },
  { id: 'gallery', about: 'helping', steps: [1, 5, 10, 20], name: (n) => (n === 1 ? 'Put a thing in a gallery' : `Put ${n} things in galleries`) },
  { id: 'alias', about: 'you', steps: [1], name: () => 'Pick your alias' },
  { id: 'gear', about: 'you', steps: [1, 5, 10, 20], name: (n) => (n === 1 ? 'Draw a piece of gear' : `Draw ${n} pieces of gear`) },
  { id: 'figure', about: 'you', steps: [1], name: () => 'Wear a head, a body and legs' },
  { id: 'together', about: 'you', steps: [5, 30, 120, 300], name: (n) => `Play together for ${n} minutes, in gear` },
  { id: 'earned', about: 'you', steps: [5, 20, 50, 100], name: (n) => `Earn ${n} achievements in other people’s games` },
  { id: 'joy', about: 'you', steps: [50, 200, 500, 1000], name: (n) => `Earn ${n} joy` },
];

/* What a game's own files say ------------------------------------------------ */

// The lists a quest counts, by the file and the name each is declared under.
const LISTS = [
  ['rules', 'config/achievements.js', 'ACHIEVEMENTS'],
  ['questions', 'config/questions.js', 'QUESTIONS'],
  ['levels', 'config/level.js', 'LEVELS'],
  ['levels', 'config/bodies.js', 'LEVELS'],
  ['scenes', 'config/scenes.js', 'SCENES'],
  ['scenes', 'config/story.js', 'SCENES'],
];
const MAX_LIST_BYTES = 256 * 1024;
// How many achievements make a game one the `rules` quest counts.
const RULES_EACH = 3;

// How many entries a declared list or group has; 0 for a file that is not
// there, too big, or not read as config.
async function listed(dir, rel, name) {
  const buffer = await readFileAt(path.join(dir, rel));
  if (buffer === null || buffer.length > MAX_LIST_BYTES) return 0;
  const parsed = parseConfigFile(buffer.toString('utf8'));
  const node = parsed.ok ? parsed.decls.find((d) => d.name === name)?.node : null;
  return node?.kind === 'array' ? node.items.length : node?.kind === 'object' ? node.props.length : 0;
}

// `dressed` is whether a game wears the two pictures the catalog shows it
// in, asked of the one place that knows (server/dressing.js). ⚠️ Pictures,
// which no helper's write_file can make (server/agents/tools.js): a person
// drew, uploaded or took them.
async function gameFacts(dir) {
  const facts = {
    dressed: isDressed(wears(null, dir, { kind: 'game' })), rules: 0, questions: 0, levels: 0, scenes: 0,
  };
  for (const [key, rel, name] of LISTS) facts[key] = Math.max(facts[key], await listed(dir, rel, name));
  return facts;
}

/* The tally ------------------------------------------------------------------ */

const one = (db, sql, ...args) => Number(db.prepare(sql).get(...args)?.n ?? 0);

// Everything the quests count for one person, by quest id.
export async function tallyFor(db, gamesDir, userId) {
  const mine = db
    .prepare('SELECT id, slug, type, published FROM projects WHERE created_by = ? AND kind = \'game\'')
    .all(userId);
  const facts = [];
  for (const p of mine) facts.push(await gameFacts(path.join(path.resolve(gamesDir), p.slug)));
  const most = (key) => facts.reduce((n, f) => Math.max(n, f[key]), 0);
  // A game still in Game Design is not a kind of game yet.
  const kinds = new Set(mine.map((p) => p.type).filter((type) => type !== 'design' && type !== ''));
  const wear = db.prepare('SELECT wear_head, wear_body, wear_legs FROM users WHERE id = ?').get(userId);
  // What each achievement of theirs with chips on it has become, if anything.
  const ranks = mine.flatMap((p) => [...chipsOn(db, p.id).values()]).map(trophyOf);
  return {
    dressed: facts.filter((f) => f.dressed).length,
    published: mine.filter((p) => p.published === 1).length,
    kinds: kinds.size,
    rules: facts.filter((f) => f.rules >= RULES_EACH).length,
    questions: most('questions'),
    levels: most('levels'),
    scenes: most('scenes'),
    tweaked: one(db,
      `SELECT COUNT(*) AS n FROM doings d JOIN projects p ON p.id = d.project_id
        WHERE d.user_id = ? AND d.what = 'tweak' AND p.created_by = ?`, userId, userId),
    // Anybody else with a score or an achievement in a game you started.
    players: one(db,
      `SELECT COUNT(*) AS n FROM (
         SELECT a.user_id FROM achievements a JOIN projects p ON p.id = a.project_id
          WHERE p.created_by = ? AND a.user_id != ?
         UNION
         SELECT s.user_id FROM scores s JOIN projects p ON p.id = s.project_id
          WHERE p.created_by = ? AND s.user_id != ? AND s.user_id IS NOT NULL)`,
      userId, userId, userId, userId),
    put: one(db,
      'SELECT COALESCE(-SUM(delta), 0) AS n FROM ledger WHERE user_id = ? AND currency = \'chips\' AND why = \'put\'', userId),
    trophies: ranks.filter(Boolean).length,
    silver: ranks.filter((rank) => rank === 'silver' || rank === 'gold').length,
    gold: ranks.filter((rank) => rank === 'gold').length,
    // Somebody else's game you are an editor of, or have asked its builder
    // for something in (routes/projects.js, hasHelped).
    helped: one(db,
      `SELECT COUNT(*) AS n FROM projects p
        WHERE p.kind = 'game' AND p.created_by != ? AND (
          EXISTS (SELECT 1 FROM project_authors a WHERE a.project_id = p.id AND a.user_id = ?)
          OR EXISTS (SELECT 1 FROM messages m JOIN chats c ON c.id = m.chat_id
                      WHERE m.project_id = p.id AND m.user_id = ? AND c.bots = 1))`,
      userId, userId, userId),
    // Games somebody else started that you have made a level in, since the
    // studio began to note it (`noteLevel`, 2027-01-01): nothing from before.
    leveled: one(db,
      `SELECT COUNT(*) AS n FROM doings d JOIN projects p ON p.id = d.project_id
        WHERE d.user_id = ? AND d.what = 'level' AND p.created_by != ?`, userId, userId),
    // An alias of their own, in place of the `Alias <id>` every account
    // starts with (server/alias.js).
    alias: one(db,
      'SELECT COUNT(*) AS n FROM users WHERE id = ? AND lower(alias) != \'alias \' || id', userId),
    gallery: one(db, 'SELECT COUNT(*) AS n FROM gallery_items WHERE added_by = ?', userId),
    gear: one(db, 'SELECT COUNT(*) AS n FROM gear WHERE made_by = ?', userId),
    figure: wear?.wear_head && wear?.wear_body && wear?.wear_legs ? 1 : 0,
    // The minutes a piece's level counts (server/gear.js): the most any one
    // piece of theirs has been played together in.
    together: one(db, 'SELECT COALESCE(MAX(xp), 0) AS n FROM gear_owned WHERE user_id = ?', userId),
    earned: one(db,
      `SELECT COUNT(*) AS n FROM achievements a JOIN projects p ON p.id = a.project_id
        WHERE a.user_id = ? AND p.created_by != ?`, userId, userId),
    joy: one(db,
      'SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE user_id = ? AND currency = \'joy\' AND delta > 0', userId),
  };
}

/* Settling and reading -------------------------------------------------------- */

// Every step the tally has reached and nobody has been paid for, paid — its
// row, its chips — in one transaction; what was paid, for the studio to say.
// ⚠️ A step done when it paid less is topped up to what it pays now, as joy
// is (server/joy.js): paid up to what it gives, never twice. `raised` marks
// one, which is chips for something done a while ago and no new experience.
export function settleQuests(db, userId, tally, now = new Date()) {
  return tx(db, () => {
    const paid = new Map(db.prepare('SELECT quest, step, chips FROM quests WHERE user_id = ?').all(userId)
      .map((r) => [`${r.quest}:${r.step}`, r.chips]));
    const fresh = [];
    for (const q of QUESTS) {
      q.steps.forEach((step, i) => {
        const { chips, experience } = pays(q, i);
        const had = paid.get(`${q.id}:${step}`);
        if (had !== undefined) {
          if (chips <= had) return;
          db.prepare('UPDATE quests SET chips = ? WHERE user_id = ? AND quest = ? AND step = ?')
            .run(chips, userId, q.id, step);
          payQuest(db, userId, chips - had, now);
          fresh.push({
            id: q.id, step, name: q.name(step), chips: chips - had, experience: 0, raised: true,
          });
          return;
        }
        if ((tally[q.id] ?? 0) < step) return;
        db.prepare(
          'INSERT INTO quests (user_id, quest, step, chips, experience, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(userId, q.id, step, chips, experience, now.toISOString());
        payQuest(db, userId, chips, now);
        fresh.push({
          id: q.id, step, name: q.name(step), chips, experience,
        });
      });
    }
    return fresh;
  });
}

export const experienceOf = (db, userId) => one(db, 'SELECT COALESCE(SUM(experience), 0) AS n FROM quests WHERE user_id = ?', userId);

// A person's rank and how far through it they are, for anybody's page.
export function rankFor(db, userId) {
  const experience = experienceOf(db, userId);
  const rank = rankOf(experience);
  return {
    rank, experience, from: rankStarts(rank), next: rankStarts(rank + 1),
  };
}

// A person's quests, settled first: each ladder as the step they are on —
// what it asks, how far they have got, what it pays — or as done; `fresh` is
// what this very read paid.
export async function questsFor(db, gamesDir, userId, now = new Date()) {
  const tally = await tallyFor(db, gamesDir, userId);
  const fresh = settleQuests(db, userId, tally, now);
  const done = new Set(db.prepare('SELECT quest, step FROM quests WHERE user_id = ?').all(userId)
    .map((r) => `${r.quest}:${r.step}`));
  const quests = QUESTS.map((q) => {
    const at = q.steps.findIndex((step) => !done.has(`${q.id}:${step}`));
    const i = at < 0 ? q.steps.length - 1 : at;
    return {
      id: q.id,
      about: q.about,
      name: q.name(q.steps[i]),
      have: tally[q.id] ?? 0,
      need: q.steps[i],
      ...pays(q, i),
      // How many of its steps are behind them, and whether that is all.
      steps: at < 0 ? q.steps.length : at,
      of: q.steps.length,
      done: at < 0,
    };
  });
  return {
    ...rankFor(db, userId), quests, fresh, stash: stashOf(db, userId, now),
  };
}

const note = (db, userId, what, projectId, now) => db
  .prepare('INSERT OR IGNORE INTO doings (user_id, what, project_id, created_at) VALUES (?, ?, ?, ?)')
  .run(userId, what, projectId, now.toISOString());

// A tool was used, for the quests that count it: once a person a game.
export function noteDoing(db, userId, what, projectId, now = new Date()) {
  if (DOINGS.includes(what)) note(db, userId, what, projectId, now);
}

// Somebody made a level in a game — the studio's own word, from a save that
// left the file with more levels than it had (routes/files.js), and never a
// client's: `level` is not among DOINGS.
export const noteLevel = (db, userId, projectId, now = new Date()) => note(db, userId, 'level', projectId, now);
