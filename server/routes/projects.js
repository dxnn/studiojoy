import fs from 'node:fs';
import path from 'node:path';
import { json, noContent, HttpError } from '../http/respond.js';
import { readJson } from '../http/body.js';
import { requireAuth } from '../auth.js';
import { checkSlug, slugify, requireSlug } from '../files/paths.js';
import {
  initRepo, isRepo, forkRepo, currentSha, commitPaths,
} from '../files/git.js';
import { scaffoldLibraries, listExtras } from '../files/library.js';
import {
  listTemplates, scaffoldTemplate, scaffoldStart, typeFromTree,
} from '../files/templates.js';
import { versionNew } from '../files/pending.js';
import { DESIGN_TYPE, makeTree } from '../design.js';
import { makeBuilderRoom } from '../builder.js';
import { listSchemes, defaultScheme, schemeSeed } from '../files/schemes.js';
import { listTree } from '../files/tree.js';
import { listErrors, errorPublic } from '../runtime.js';
import {
  requireProject, projectDirFor, authorFor, requireString, optionalBool,
  messagePublic, isArchived, hasTree,
} from './helpers.js';
import { startGallery, galleryPublic } from '../galleries.js';
import { PROJECT_KINDS, tx } from '../db.js';
import {
  startChats, startDesign, startRoom, listChats, requireChat, chatPublic,
} from '../chats.js';
import {
  addAuthor, removeAuthor, listAuthors, canEdit, isAuthor, requireAuthor,
} from '../authors.js';
import { unseenInProject, unseenInChat } from '../mentions.js';
import { projectHasUnread, chatHasUnread } from '../reads.js';
import { arcFor } from '../../public/arc.js';
import { settleJoy } from '../joy.js';
import { planGlance } from '../plans.js';
import { upcomingPlaytimes } from '../playtimes.js';
import { chosenTweaks } from './tweaks.js';

const MAX_PROJECT_NAME = 200;
const RECENT_MESSAGES = 100;

// The game's type — a template's key — deciding which editors the centre pane
// offers (spec.md §3). Null is a free-form game. '' is a game from before the
// column: asked once, answered from its own tree, and the answer kept — null
// included, so a helper writing config/story.js into a free-form game
// afterwards changes nothing.
function typeOf(ctx, row) {
  if (row.kind !== 'game') return null;
  if (row.type === '') {
    row.type = typeFromTree(projectDirFor(ctx, row), ctx.publicDir);
    ctx.db.prepare('UPDATE projects SET type = ? WHERE id = ?').run(row.type, row.id);
  }
  return row.type ?? null;
}

// The last thing said in a project, or — `chat_id` — in one of its chats, as
// the sidebar's row and the Overview's say it: the first 80 characters, and
// who they are from, as a message says it. The person's name without minding
// `deleted`, as messagePublic does: what somebody said is still theirs after
// they have left.
// The last few things said in a chat, oldest first, for its card under Chat
// (public/chat.js, roomCard): who, and the first 160 characters. Never a
// piece's row — those are behind their plan card in the thread as well.
const RECENT = 3;
function recentSaid(db, chatId) {
  return db
    .prepare(
      `SELECT m.id, m.body, m.kind, m.user_id, m.agent_id,
              u.display_name AS user_name, a.name AS agent_name
         FROM messages m
         LEFT JOIN users u ON u.id = m.user_id
         LEFT JOIN agents a ON a.id = m.agent_id
        WHERE m.chat_id = ? AND m.plan_message_id IS NULL AND m.body <> ''
        ORDER BY m.id DESC LIMIT ?`,
    )
    .all(chatId, RECENT)
    .reverse()
    .map((m) => ({ ...m, body: m.body.slice(0, 160) }));
}

// What a game says it is, from its own SPEC.md: the first paragraph of plain
// words under its heading, cut at two sentences. ⚠️ Nothing is made up: no
// file, or a file that opens on a list, is no sentence at all.
const ABOUT_CHARS = 240;
export function aboutFrom(text) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const prose = blocks.find((b) => !/^(#|[-*+] |\d+\. |\||```|>)/.test(b) && !b.endsWith(':'));
  if (!prose) return null;
  const plain = prose.replace(/\s+/g, ' ').replace(/\*\*|__|`/g, '');
  const two = plain.match(/^(?:.*?[.!?](?=\s|$)){1,2}/)?.[0] ?? plain;
  return two.length > ABOUT_CHARS ? `${two.slice(0, ABOUT_CHARS - 1).trimEnd()}…` : two;
}

function aboutGame(dir) {
  try {
    return aboutFrom(fs.readFileSync(path.join(dir, 'SPEC.md'), 'utf8').slice(0, 4096));
  } catch {
    return null;
  }
}

function lastSaid(db, column, id) {
  const last = db
    .prepare(
      `SELECT m.body, m.created_at, m.kind, m.user_id, m.agent_id, u.display_name AS user_name
         FROM messages m LEFT JOIN users u ON u.id = m.user_id
        WHERE m.${column} = ? ORDER BY m.id DESC LIMIT 1`,
    )
    .get(id);
  return {
    at: last?.created_at ?? null,
    preview: last ? last.body.slice(0, 80) : '',
    preview_from: last
      ? {
        kind: last.kind ?? null, user_id: last.user_id ?? null,
        user_name: last.user_name ?? null, agent_id: last.agent_id ?? null,
      }
      : null,
  };
}

// Whether somebody has had a hand in a project (Dann, 2026-12-28): asked a
// game's builder for something — said anything in a chat of it that takes
// helpers, since talking in Humans only is not changing a game — or put a
// thing in a gallery. ⚠️ What the studio has a row for, and no more: a file
// saved by hand in an open game, with nothing said, leaves only a commit,
// and no list reads every game's history.
function hasHelped(db, row, userId) {
  if (row.kind === 'gallery') {
    return Boolean(db.prepare('SELECT 1 FROM gallery_items WHERE project_id = ? AND added_by = ? LIMIT 1')
      .get(row.id, userId));
  }
  return Boolean(db
    .prepare(
      `SELECT 1 FROM messages m JOIN chats c ON c.id = m.chat_id
        WHERE m.user_id = ? AND m.project_id = ? AND c.bots = 1 LIMIT 1`,
    )
    .get(userId, row.id));
}

function projectPublic(ctx, row, user = null) {
  const db = ctx.db;
  const { at, ...last } = lastSaid(db, 'project_id', row.id);
  return {
    slug: row.slug,
    name: row.name,
    kind: row.kind,
    type: typeOf(ctx, row),
    archived: isArchived(row),
    published: row.published === 1,
    scores_on: row.scores_on === 1,
    // Whether icon.png is at the root of the game's tree — a reserved image,
    // the one of the three the client needs for games it has not opened: the
    // sidebar wears every game's icon. The other two are the open game's and
    // come out of its own file list.
    has_icon: row.kind === 'game'
      && fs.existsSync(path.join(projectDirFor(ctx, row), 'icon.png')),
    // …and whether it wears its hero as well, so the sidebar can mark a game
    // you started that is not dressed yet (server/quests.js, `isDressed`).
    has_hero: row.kind === 'game'
      && fs.existsSync(path.join(projectDirFor(ctx, row), 'hero.png')),
    // Who may change it, and whether you are one of them. `authors` is on
    // every project in the list, not only the open one: the sidebar sorts
    // games into yours, open and everyone else's, and needs to know which is
    // which before you have opened any of them.
    open_edit: row.open_edit === 1,
    authors: listAuthors(db, row.id),
    mine: user ? isAuthor(db, row.id, user.id) : false,
    // Whether you made it. The one thing that is the originator's alone is
    // archiving (§11), and the ··· needs to know before offering it.
    originator: user ? row.created_by === user.id : false,
    // …and who did, for the Overview's list of editors, which says so.
    started_by: row.created_by,
    // Whether you have had a hand in it without being one of its editors
    // (`hasHelped`, below): the sidebar's *you helped* group.
    helped: user ? hasHelped(db, row, user.id) : false,
    can_edit: user ? canEdit(db, row, user) : false,
    // The studio's announcements: pinned over the sidebar, written by an
    // admin, heard by everybody (server/announcements.js).
    announce: row.announce === 1,
    created_by: row.created_by,
    created_at: row.created_at,
    // When the game last changed — its tree or its row, never its chat — and
    // what the sidebar sorts each group on (§3, §6).
    updated_at: row.updated_at,
    // How many stamps it holds on its arc (§6, public/arc.js).
    stage: row.stage ?? 0,
    last_message_at: at ?? row.created_at,
    // What was said last and who said it: the sidebar names them before the
    // words, and the stream keeps this current (public/stream.js).
    ...last,
    // How many messages in this project have called *you* by name and not
    // been read. Yours alone — every list in the sidebar is drawn for one
    // person, so this is never somebody else's mark.
    mentions: user ? unseenInProject(db, user.id, row.id) : 0,
    // Whether anything at all is unread here, named or not — the plain flag
    // under the @n badge above.
    unread: user ? projectHasUnread(db, user.id, row.id) : false,
  };
}

export function projectRoutes(r) {
  r.get('/api/projects', (ctx) => {
    const user = requireAuth(ctx);
    const rows = ctx.db.prepare('SELECT * FROM projects ORDER BY id DESC').all();
    json(ctx.res, 200, rows.map((row) => projectPublic(ctx, row, user)));
  });

  r.post('/api/projects', async (ctx) => {
    const user = requireAuth(ctx);
    const body = await readJson(ctx.req);
    const name = requireString(body.name, 'name', { max: MAX_PROJECT_NAME });
    const kind = body.kind === undefined ? 'game' : body.kind;
    if (!PROJECT_KINDS.includes(kind)) {
      throw new HttpError(400, `kind must be one of ${PROJECT_KINDS.join(', ')}`);
    }

    // An explicit slug wins; otherwise derive one. Deriving can fail — a name
    // of only punctuation has no slug — so ask rather than invent.
    const requested = body.slug === undefined ? slugify(name) : body.slug;
    const checked = checkSlug(requested);
    if (!checked.ok) {
      throw new HttpError(400, `${checked.reason} (pass an explicit slug)`);
    }
    const slug = checked.slug;

    if (ctx.db.prepare('SELECT 1 FROM projects WHERE slug = ?').get(slug)) {
      throw new HttpError(409, `the slug '${slug}' is taken`);
    }

    // A starter tree rather than a blank page (spec.md §4). Checked before
    // anything touches the disk, so a typo creates nothing.
    const template = body.template === undefined || body.template === ''
      ? null
      : String(body.template);
    if (template !== null) {
      if (kind !== 'game') throw new HttpError(400, 'a chat cannot start from a template');
      if (!listTemplates(ctx.publicDir)[template]) {
        throw new HttpError(400, `no such template: ${template}`);
      }
    }
    // Born in Game Design instead (server/design.js): the blank page and the
    // human-only room, its template, scheme and Building left to Make it. What
    // New game asks for; a template or a scheme alongside it is a decision
    // the design is there to make.
    const design = optionalBool(body.design, 'design') ?? false;
    if (design && (kind !== 'game' || template !== null || body.scheme)) {
      throw new HttpError(400, 'a game in Game Design has no template or scheme yet');
    }

    // The control scheme — the shape of the game on a screen — chosen here
    // the way the type is (spec.md §4). Unlike the type it lands in a file
    // rather than a column, because input.js reads it inside the running
    // game; which is also why it is the one of the two that stays changeable.
    // Named by key: the seed path is the studio's own.
    const scheme = body.scheme === undefined || body.scheme === ''
      ? null
      : String(body.scheme);
    if (scheme !== null) {
      if (kind !== 'game') throw new HttpError(400, 'a chat has no controls');
      if (!listSchemes(ctx.publicDir)[scheme]) {
        throw new HttpError(400, `no such control scheme: ${scheme}`);
      }
    }
    // A template may fix its own — the quiz and the story are pressed, not
    // steered — and then New game does not ask. An explicit one still wins,
    // because "a quiz you steer" is a stranger game rather than a mistake.
    const fromTemplate = template === null
      ? null
      : listTemplates(ctx.publicDir)[template].scheme;
    const chosen = scheme ?? fromTemplate ?? defaultScheme(ctx.publicDir);

    // A chat never touches the disk: no directory, no repo, nothing to serve
    // on the games origin. Everything else about it is a project.
    if (kind === 'game') {
      const dir = projectDirFor(ctx, { slug });
      // The working tree and its repo are created before the row exists, so a
      // project is never visible without a repository behind it (spec.md §12).
      // A directory left by an earlier failed attempt is reused if it is
      // already a repo, initialised otherwise.
      await ctx.mutex.run(slug, async () => {
        if (!(await isRepo(dir))) {
          await initRepo(dir, { author: authorFor(user), slug });
          // Born holding the studio library's core set and whatever extras
          // its template names (spec.md §4); npm run sweep keeps them current
          // from then on. The chosen control scheme is which
          // config/controls.js the input library seeds.
          await scaffoldLibraries(dir, ctx.publicDir, authorFor(user), {
            seedFrom: schemeSeed(ctx.publicDir, chosen),
            want: template ? listTemplates(ctx.publicDir)[template].libraries ?? [] : [],
          });
          // A starter tree, or failing that a page. Either way the game has an
          // index.html from its first minute: a working tree without one is
          // nothing the games origin can serve, and the preview and the play
          // link both answered "not found" until a helper wrote one.
          if (template) {
            await scaffoldTemplate(dir, ctx.publicDir, template, authorFor(user));
          } else {
            await scaffoldStart(dir, ctx.publicDir, name, authorFor(user));
          }
        }
      });
    }

    const now = new Date().toISOString();
    // A new game is open: this is a studio of people who trust each other, and
    // a game nobody else may touch should be a decision somebody made rather
    // than what happens to everything by default. A chat project is everyone's
    // by rule (authors.js), so nothing reads this of one and it keeps the
    // column's default. Set here rather than as the column's default: an
    // existing database already has the column, and SQLite cannot change a
    // default after the fact. A gallery starts as its maker's — somebody's
    // pictures are theirs until they say otherwise — and invites people in
    // the way a game does.
    const openEdit = kind === 'game' ? 1 : 0;
    // The template's key is the game's type from here on: what decides the
    // editors the centre offers and how helpers are briefed. Null for a game
    // started from a blank page (spec.md §3).
    const info = ctx.db
      .prepare(
        `INSERT INTO projects (slug, name, kind, type, created_by, created_at, open_edit, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(slug, name, kind, design ? DESIGN_TYPE : template, user.id, now, openEdit, now);
    const row = ctx.db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid);
    // A game gets two conversations from the start: the human-only one, and
    // Building with the builder already in it — a game with nowhere to ask for
    // anything would need a second click before it could be used at all. A
    // chat project gets the one room it is, a gallery one for its people, and
    // a game in Game Design the human-only one until Make it.
    const work = kind === 'chat' ? startRoom(ctx.db, row.id, name, now)
      : kind === 'gallery' ? startGallery(ctx.db, row.id, now)
        : design ? startDesign(ctx.db, row.id, now)
          : startChats(ctx.db, row.id, user.id, now);
    // The person who made it is its first author: everything else about
    // authorship starts from somebody being able to say who else is in.
    addAuthor(ctx.db, row.id, user.id, user.id, now);
    // `chats` and `chat` mean here what they mean on the GET: every
    // conversation, and the one to open — Building, where the builder is
    // waiting, and a chat project's one room.
    const chats = listChats(ctx.db, row.id);
    const payload = {
      ...projectPublic(ctx, row, user),
      chats: chats.map(chatPublic),
      chat: chatPublic(work),
    };
    ctx.broker.broadcast('project.new', { slug: row.slug, name: row.name, kind: row.kind });
    json(ctx.res, 201, payload);
  });

  r.get('/api/projects/:slug', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx);
    // Which conversation this request is about. The messages and the helpers
    // both belong to it, not to the project: everything below the title bar
    // changes when you switch chats, and the files do not.
    const chat = requireChat(ctx.db, project, ctx.query.get('chat'));
    // A piece's row is behind its card, not in the thread (spec.md §8).
    const messages = ctx.db
      .prepare(
        `SELECT * FROM (
           SELECT * FROM messages WHERE chat_id = ? AND plan_message_id IS NULL
           ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`,
      )
      .all(chat.id, RECENT_MESSAGES);
    const agents = ctx.db
      .prepare(
        `SELECT ca.agent_id, ca.chatty, ca.cooldown_until, ca.response_pending,
                a.name, a.thinking, a.builtin
           FROM chat_agents ca
           JOIN agents a ON a.id = ca.agent_id
          WHERE ca.chat_id = ? AND a.deleted = 0
          ORDER BY a.name`,
      )
      .all(chat.id);
    // A chat or a gallery has no working tree to list and nothing to play.
    const treeless = !hasTree(project);
    const dir = treeless ? null : projectDirFor(ctx, project);
    const files = treeless ? [] : (await listTree(dir)).files;
    // Problems the game reported on the version that is on disk now. Older
    // ones are about code that no longer exists, so they are not sent.
    const errors = treeless
      ? []
      // The version the preview is running, saves waiting for their commit
      // included (files/pending.js), or a reload mid-edit would show no problems.
      : listErrors(
        ctx.db, project.id, ctx.pending.stampOf(project.slug, await currentSha(dir)),
      ).map(errorPublic);

    json(ctx.res, 200, {
      ...projectPublic(ctx, project, user),
      // Per chat as well as per project: the mark on the game says somebody
      // called you, and the mark on the pill says where.
      // And what was said last in each, for the Overview's row of it.
      chats: listChats(ctx.db, project.id).map((c) => {
        const { at, ...last } = lastSaid(ctx.db, 'chat_id', c.id);
        return {
          ...chatPublic(c),
          mentions: unseenInChat(ctx.db, user.id, c.id),
          unread: chatHasUnread(ctx.db, user.id, c.id),
          ...last,
          // …and the last few, for its card under Chat.
          recent: recentSaid(ctx.db, c.id),
        };
      }),
      // What the game says it is, for the top of its Overview.
      about: treeless ? null : aboutGame(dir),
      // Which tweaks this person chose to see beside it, or null for never.
      tweaks_chosen: treeless ? null : chosenTweaks(ctx.db, user.id, project.id),
      chat: chatPublic(chat),
      // The plan the game is in the middle of, whichever chat it is in, or
      // null (the Overview's Building; a `plan.update` keeps it current).
      plan: planGlance(ctx.db, project.id),
      // When it is next being played together (server/playtimes.js), which
      // `playtimes.changed` keeps current.
      playtimes: upcomingPlaytimes(ctx.db, project.id),
      // No games origin means the request carried no usable hostname to build
      // one from, which is a null play url rather than a URL around a guess.
      play_url: treeless || !ctx.gamesUrl ? null : `${ctx.gamesUrl}/${project.slug}/`,
      // What a gallery has instead of files (server/galleries.js).
      ...(project.kind === 'gallery' ? { gallery: galleryPublic(ctx.db, project) } : {}),
      agents: agents.map((a) => ({
        agent_id: a.agent_id,
        name: a.name,
        thinking: a.thinking,
        chatty: a.chatty === 1,
        responding: a.response_pending === 1,
        // The builder: its chip has no ··· — nothing about it is anybody's to
        // change, so nothing is offered.
        builtin: a.builtin === 1,
      })),
      files,
      errors,
      messages: messages.map((m) => messagePublic(ctx.db, m, project.slug)),
    });
  });

  r.patch('/api/projects/:slug', async (ctx) => {
    requireAuth(ctx);
    const project = requireProject(ctx, { write: true });
    const body = await readJson(ctx.req);
    const name = body.name === undefined
      ? undefined
      : requireString(body.name, 'name', { max: MAX_PROJECT_NAME });
    const scoresOn = optionalBool(body.scores_on, 'scores_on');
    if (name === undefined && scoresOn === undefined) {
      throw new HttpError(400, 'nothing to change');
    }
    // Renaming is an edit and archived stops edits; the scoreboard switch is
    // moderation, and an archived game is still publicly playable and still
    // taking scores, so that one has to work regardless.
    if (name !== undefined && project.archived) {
      throw new HttpError(409, 'project is archived');
    }
    if (name !== undefined) {
      ctx.db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, project.id);
      // A chat project's one room is the project: nobody named it separately,
      // and nothing shows the two names apart, so leaving the old one behind
      // in the database would only ever be a lie to read later.
      if (project.kind === 'chat') {
        ctx.db.prepare('UPDATE chats SET name = ? WHERE project_id = ?').run(name, project.id);
      }
    }
    if (scoresOn !== undefined) {
      ctx.db.prepare('UPDATE projects SET scores_on = ? WHERE id = ?')
        .run(scoresOn ? 1 : 0, project.id);
    }
    const updated = {
      slug: project.slug,
      name: name ?? project.name,
      scores_on: scoresOn ?? project.scores_on === 1,
    };
    ctx.broker.broadcast('project.updated', {
      ...updated, archived: project.archived === 1,
    });
    json(ctx.res, 200, updated);
  });

  // Game Design's Make it (server/design.js, spec/ §6): a game born in Game
  // Design made into one, once — a template over its blank page or none, the
  // control scheme's seed, the extras, the two specs merged, all as one
  // version; then the type set and Building opened with the builder in it.
  // Skip is the same press, sooner. A template decides its own scheme and
  // extras, the way it does at creation; without one they are the body's.
  r.post('/api/projects/:slug/design', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { write: true, files: true });
    const body = await readJson(ctx.req);
    const template = body.template ? String(body.template) : null;
    const chosen = template ? listTemplates(ctx.publicDir)[template] : null;
    if (template && !chosen) throw new HttpError(400, `no such template: ${template}`);
    const asked = body.scheme ? String(body.scheme) : null;
    if (asked && !listSchemes(ctx.publicDir)[asked]) {
      throw new HttpError(400, `no such control scheme: ${asked}`);
    }
    const extras = Array.isArray(body.libraries) ? body.libraries.map(String) : [];
    for (const name of extras) {
      if (!Object.hasOwn(listExtras(ctx.publicDir), name)) {
        throw new HttpError(400, `no such library to add: ${name}`);
      }
    }
    const scheme = chosen?.scheme ?? asked ?? defaultScheme(ctx.publicDir);
    const libraries = chosen ? chosen.libraries ?? [] : extras;
    const dir = projectDirFor(ctx, project);

    // The type is read again inside the mutex: two presses at once make one game.
    const building = await ctx.mutex.run(project.slug, async () => {
      const current = ctx.db.prepare('SELECT type FROM projects WHERE id = ?').get(project.id);
      if (current.type !== DESIGN_TYPE) throw new HttpError(409, 'this game has already been made');
      await ctx.pending.settleLocked(project.slug);
      const written = await makeTree(dir, ctx.publicDir, { template, scheme, libraries });
      const sha = written.length
        ? await commitPaths(dir, written, `make it${chosen ? `: ${chosen.title}` : ''}`, authorFor(user))
        : null;
      const room = tx(ctx.db, () => {
        ctx.db.prepare('UPDATE projects SET type = ?, updated_at = ? WHERE id = ?')
          .run(template, new Date().toISOString(), project.id);
        return makeBuilderRoom(ctx.db, project.id, user.id);
      });
      if (sha) {
        ctx.broker.broadcast('files.changed', { project_slug: project.slug, paths: written });
        versionNew(ctx.broker, project.slug, sha, written);
      }
      return room;
    });

    const row = ctx.db.prepare('SELECT * FROM projects WHERE id = ?').get(project.id);
    ctx.broker.broadcast('chats.changed', { project_slug: project.slug });
    ctx.broker.broadcast('project.updated', {
      slug: row.slug, name: row.name, type: row.type, archived: false,
    });
    json(ctx.res, 200, {
      ...projectPublic(ctx, row, user),
      chats: listChats(ctx.db, row.id).map(chatPublic),
      chat: chatPublic(building),
    });
  });

  // The scoreboard's admin side, on this origin because moderation needs a
  // person: the games listener never reads a cookie, so nothing over there
  // can be allowed to delete. All of it works on an archived game — still
  // publicly playable, so still in need of moderating.
  r.get('/api/projects/:slug/scores', (ctx) => {
    requireAuth(ctx);
    const project = requireProject(ctx);
    // `name` is the alias the board shows; `real` is the account's name, for
    // the studio's own toggle — this origin, and never the other (alias.js).
    const scores = ctx.db
      .prepare(
        `SELECT s.id, s.name, u.display_name AS real, s.score, s.created_at
           FROM scores s LEFT JOIN users u ON u.id = s.user_id
          WHERE s.project_id = ? ORDER BY s.score DESC, s.id`,
      )
      .all(project.id);
    json(ctx.res, 200, { scores, scores_on: project.scores_on === 1 });
  });

  // Moderating a game's board is changing that game. The board is moderated
  // whole or not at all: there is no deleting one row, because picking a name
  // off somebody's board is not a thing this studio does.
  r.delete('/api/projects/:slug/scores', (ctx) => {
    requireAuth(ctx);
    const project = requireProject(ctx, { write: true });
    ctx.db.prepare('DELETE FROM scores WHERE project_id = ?').run(project.id);
    noContent(ctx.res);
  });

  // A fork copies the files and their history, not the conversation: the new
  // game starts with a clean thread and the same helpers already in it, which
  // is what "make me one like that" means in practice.
  r.post('/api/projects/:slug/fork', async (ctx) => {
    const user = requireAuth(ctx);
    const source = requireProject(ctx);
    if (source.kind !== 'game') {
      throw new HttpError(400, 'a chat has no files to fork');
    }
    const body = await readJson(ctx.req);
    const name = requireString(body.name, 'name', { max: MAX_PROJECT_NAME });

    const requested = body.slug === undefined ? slugify(name) : body.slug;
    const checked = checkSlug(requested);
    if (!checked.ok) throw new HttpError(400, `${checked.reason} (pass an explicit slug)`);
    const slug = checked.slug;
    if (ctx.db.prepare('SELECT 1 FROM projects WHERE slug = ?').get(slug)) {
      throw new HttpError(409, `the slug '${slug}' is taken`);
    }

    const srcDir = projectDirFor(ctx, source);
    const dstDir = projectDirFor(ctx, { slug });
    // Both directories are locked: the source must not be committed to
    // mid-clone, and the destination is new but shares the same lock table.
    await ctx.mutex.run(source.slug, async () => {
      if (await isRepo(dstDir)) throw new HttpError(409, 'that directory already exists');
      // A clone copies history, not the working tree, so a save still waiting
      // for its commit lands first or the fork would be missing the line typed
      // a moment ago (files/pending.js).
      await ctx.pending.settleLocked(source.slug);
      await forkRepo(srcDir, dstDir);
    });

    const now = new Date().toISOString();
    const row = tx(ctx.db, () => {
      // Open, like any other new game — and open whatever the original was,
      // because a copy is its own game and inherits nothing about who may
      // touch it. Its type it does inherit: the files are the same game.
      const info = ctx.db
        .prepare(
          `INSERT INTO projects (slug, name, kind, type, created_by, created_at, open_edit, updated_at)
           VALUES (?, ?, 'game', ?, ?, ?, 1, ?)`,
        )
        .run(slug, name, typeOf(ctx, source), user.id, now, now);
      const id = Number(info.lastInsertRowid);
      // The copy starts with the same two chats every game gets, and a fresh
      // thread in each: a fork is the files and the helpers, not the
      // conversation that produced them. A copy of a game still in Game
      // Design is still in it, with its one room.
      const work = source.type === DESIGN_TYPE ? startDesign(ctx.db, id, now)
        : startChats(ctx.db, id, user.id, now);
      // A copy is the copier's game. Whoever wrote the original is named in
      // its history, which is where that belongs.
      addAuthor(ctx.db, id, user.id, user.id, now);
      // The builder is in the copy's Building like any game's. The original's
      // own helpers stay with the original: a fork is the files, and the rooms
      // they were listening in do not survive it.
      // Says where it came from, in the thread, where a kid will see it.
      ctx.db
        .prepare(
          `INSERT INTO messages (project_id, chat_id, kind, body, created_at)
           VALUES (?, ?, 'system', ?, ?)`,
        )
        .run(id, work.id, `This game started as a copy of "${source.name}".`, now);
      return ctx.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    });

    ctx.broker.broadcast('project.new', { slug: row.slug, name: row.name, kind: row.kind });
    json(ctx.res, 201, projectPublic(ctx, row, user));
  });

  // Who may change this game. ⚠️ Authors-only even when the game is open:
  // open means anybody may work on it, not that anybody may decide who does.
  r.post('/api/projects/:slug/authors', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { write: true, anyone: true });
    requireAuthor(ctx.db, project, user);
    const body = await readJson(ctx.req);
    const id = Number(body.user_id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'not a user id');
    const person = ctx.db
      .prepare('SELECT id, display_name FROM users WHERE id = ? AND deleted = 0 AND studio_access = 1')
      .get(id);
    if (!person) throw new HttpError(404, 'no such person');

    addAuthor(ctx.db, project.id, person.id, user.id);
    ctx.broker.broadcast('project.updated', {
      slug: project.slug, name: project.name, archived: project.archived === 1,
    });
    json(ctx.res, 201, { authors: listAuthors(ctx.db, project.id) });
  });

  r.delete('/api/projects/:slug/authors/:user_id', (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { write: true, anyone: true });
    requireAuthor(ctx.db, project, user);
    const id = Number(ctx.params.user_id);
    if (!Number.isInteger(id)) throw new HttpError(404, 'no such person');

    removeAuthor(ctx.db, project.id, id);
    ctx.broker.broadcast('project.updated', {
      slug: project.slug, name: project.name, archived: project.archived === 1,
    });
    json(ctx.res, 200, { authors: listAuthors(ctx.db, project.id) });
  });

  // Open: anybody in the studio may change this game. An author's decision,
  // and only an author's — see the note above.
  r.post('/api/projects/:slug/open', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { write: true, anyone: true });
    requireAuthor(ctx.db, project, user);
    const body = await readJson(ctx.req);
    const open = optionalBool(body.open_edit, 'open_edit');
    if (open === undefined) throw new HttpError(400, 'open_edit is required');

    ctx.db.prepare('UPDATE projects SET open_edit = ? WHERE id = ?').run(open ? 1 : 0, project.id);
    ctx.broker.broadcast('project.updated', {
      slug: project.slug, name: project.name, archived: project.archived === 1,
    });
    json(ctx.res, 200, { open_edit: open });
  });

  // Publishing lists a game in the public catalog. It does not change who can
  // play it — every game has always been playable by link (spec.md §7); this
  // is only about being findable.
  r.post('/api/projects/:slug/publish', async (ctx) => {
    requireAuth(ctx);
    const project = requireProject(ctx, { write: true });
    if (project.kind !== 'game') {
      throw new HttpError(400, 'a chat has nothing to publish');
    }
    const body = await readJson(ctx.req);
    const published = body.published === undefined ? true : body.published;
    if (typeof published !== 'boolean') {
      throw new HttpError(400, 'published must be a boolean');
    }
    // Published, whoever earned an achievement while it was not is paid for
    // it now (server/joy.js).
    tx(ctx.db, () => {
      ctx.db.prepare('UPDATE projects SET published = ? WHERE id = ?')
        .run(published ? 1 : 0, project.id);
      if (published) settleJoy(ctx.db, { ...project, published: 1 });
    });
    ctx.broker.broadcast('project.updated', {
      slug: project.slug, name: project.name, archived: project.archived === 1, published,
    });
    json(ctx.res, 200, { slug: project.slug, published });
  });

  // The arc's ratchet (spec/ §6, ideas/doneness.md): how many stamps the game
  // holds, moved one at a time by an editor — forward when they judge the
  // next one earned, back for a press by mistake. The stamps are a person's
  // judgement and a column, never a file: no write_file can move them. A chat
  // has no game and so no arc.
  r.post('/api/projects/:slug/stage', async (ctx) => {
    requireAuth(ctx);
    const project = requireProject(ctx, { write: true });
    if (project.kind !== 'game') throw new HttpError(400, 'a chat has no arc');
    const body = await readJson(ctx.req);
    const { stage } = body;
    const arc = arcFor(typeOf(ctx, project));
    if (!Number.isInteger(stage) || stage < 0 || stage > arc.length) {
      throw new HttpError(400, `stage must be a whole number from 0 to ${arc.length}`);
    }
    if (Math.abs(stage - (project.stage ?? 0)) !== 1) {
      throw new HttpError(409, 'a stamp is earned or taken back one at a time');
    }
    ctx.db.prepare('UPDATE projects SET stage = ? WHERE id = ?').run(stage, project.id);
    ctx.broker.broadcast('project.updated', {
      slug: project.slug, name: project.name, archived: project.archived === 1, stage,
    });
    json(ctx.res, 200, { slug: project.slug, stage });
  });

  // Both doors are the *originator's* — the person who made the game,
  // `created_by`, not its editors and not an open game's whole studio: putting
  // a game away and bringing it back is about the game, not about editing it
  // (spec/ §11).
  const originatorsProject = (ctx, verb) => {
    const user = requireAuth(ctx);
    const slug = requireSlug(ctx.params.slug);
    const project = ctx.db.prepare('SELECT * FROM projects WHERE slug = ?').get(slug);
    if (!project) throw new HttpError(404, 'no such project');
    project.archived = isArchived(project) ? 1 : 0;
    if (project.created_by !== user.id) {
      throw new HttpError(403, `${project.name} is not yours to ${verb} — only whoever made it can`);
    }
    return project;
  };

  // Never a published game's: a game people can find is not one to quietly
  // stop, so it is unpublished first, in the same menu. Nothing in the body
  // is read.
  r.post('/api/projects/:slug/archive', async (ctx) => {
    const project = originatorsProject(ctx, 'archive');
    // A game's door alone: a chat is never archived (helpers.js) — the
    // announcements included, which are one.
    if (project.kind === 'chat') throw new HttpError(409, 'a chat is never archived');
    if (project.archived) throw new HttpError(409, 'project is archived');
    if (project.published) {
      throw new HttpError(409, `${project.name} is published — unpublish it first`);
    }

    // Whatever the game still owes history lands before the door shuts, so
    // an archived game's Versions is complete the moment it is archived.
    await ctx.pending.settle(project.slug);
    ctx.db.prepare('UPDATE projects SET archived = 1 WHERE id = ?').run(project.id);
    ctx.broker.broadcast('project.updated', {
      slug: project.slug, name: project.name, archived: true,
    });
    json(ctx.res, 200, { slug: project.slug, archived: true });
  });

  // The way back, and the same person's. Archiving destroyed nothing —
  // `archived` is one bit, and the files, the chats, the scores and the
  // editors were never touched — so this settles nothing and asks nothing:
  // an archived tree owes no commit. `npm run unarchive` stays for the game
  // whose originator has been removed, which nobody here can bring back.
  r.post('/api/projects/:slug/unarchive', (ctx) => {
    const project = originatorsProject(ctx, 'unarchive');
    if (!project.archived) throw new HttpError(409, 'project is not archived');
    ctx.db.prepare('UPDATE projects SET archived = 0 WHERE id = ?').run(project.id);
    ctx.broker.broadcast('project.updated', {
      slug: project.slug, name: project.name, archived: false,
    });
    json(ctx.res, 200, { slug: project.slug, archived: false });
  });
}
