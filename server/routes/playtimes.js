// Playtimes over HTTP (server/playtimes.js, spec/ §6).
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, json } from '../http/respond.js';
import { readJson } from '../http/body.js';
import { requireAuth } from '../auth.js';
import { requireProject, projectDirFor } from './helpers.js';
import { canEdit } from '../authors.js';
import {
  upcomingPlaytimes, comingPlaytimes, setPlaytime, cancelPlaytime, goToPlaytime,
} from '../playtimes.js';
import { LIBRARY_FILE } from '../rooms.js';

export function playtimeRoutes(r) {
  const changed = (ctx, project) => {
    const playtimes = upcomingPlaytimes(ctx.db, project.id);
    ctx.broker.broadcast('playtimes.changed', { project_slug: project.slug, playtimes });
    return playtimes;
  };

  // Every playtime coming, whichever game's: everybody in the studio is asked
  // to each, so everybody is told of each.
  r.get('/api/playtimes', (ctx) => {
    requireAuth(ctx);
    json(ctx.res, 200, comingPlaytimes(ctx.db));
  });

  // Who is playing together now: every room somebody is in, whichever game's
  // — an archived one is put away, and not listed — with who is in it, by
  // alias, and the room's link. ⚠️ The link carries the room's **invite**
  // (server/rooms.js): followed by somebody with no account it lets them in
  // as a guest, so it is told here, to the studio, and never by the games
  // origin's own list. `playing.changed` on the stream says to ask again.
  r.get('/api/playing', (ctx) => {
    const user = requireAuth(ctx);
    const game = ctx.db.prepare("SELECT slug, name FROM projects WHERE id = ? AND kind = 'game' AND archived = 0");
    json(ctx.res, 200, (ctx.rooms?.list(user.id) ?? []).flatMap((r) => {
      const g = game.get(r.game);
      return g && ctx.gamesUrl ? [{
        slug: g.slug,
        name: g.name,
        room: r.room,
        players: r.players,
        full: r.players.length >= r.max,
        mine: r.mine,
        url: `${ctx.gamesUrl}/${g.slug}/?room=${r.room}&invite=${r.invite}`,
      }] : [];
    }));
  });

  // Anybody in the studio names a time: it asks people to a game and changes
  // nothing of it. Only for a game that can be played together.
  r.post('/api/projects/:slug/playtimes', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { write: true, anyone: true, files: true });
    if (!fs.existsSync(path.join(projectDirFor(ctx, project), LIBRARY_FILE))) {
      throw new HttpError(409, 'this game is not one to play together yet');
    }
    const body = await readJson(ctx.req);
    setPlaytime(ctx.db, user.id, project.id, body.at);
    json(ctx.res, 201, { playtimes: changed(ctx, project) });
  });

  // Anybody says they are in, and anybody takes it back: it is about them
  // and changes nothing of the game. PUT is in, DELETE is out.
  const going = (on) => (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx);
    if (!goToPlaytime(ctx.db, user.id, project.id, Number(ctx.params.id), on)) {
      throw new HttpError(404, 'no such playtime');
    }
    json(ctx.res, 200, { playtimes: changed(ctx, project) });
  };
  r.put('/api/projects/:slug/playtimes/:id/going', going(true));
  r.delete('/api/projects/:slug/playtimes/:id/going', going(false));

  // Whoever named it calls it off, or anybody who may change the game.
  r.delete('/api/projects/:slug/playtimes/:id', (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx);
    const id = Number(ctx.params.id);
    const playtime = ctx.db.prepare('SELECT made_by FROM playtimes WHERE id = ? AND project_id = ?').get(id, project.id);
    if (!playtime) throw new HttpError(404, 'no such playtime');
    if (playtime.made_by !== user.id && !canEdit(ctx.db, project, user)) {
      throw new HttpError(403, 'that playtime is not yours to call off');
    }
    cancelPlaytime(ctx.db, project.id, id);
    json(ctx.res, 200, { playtimes: changed(ctx, project) });
  });
}
