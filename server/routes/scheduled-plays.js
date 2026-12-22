// Scheduled plays over HTTP (server/plays.js, spec/ §6).
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, json } from '../http/respond.js';
import { readJson } from '../http/body.js';
import { requireAuth } from '../auth.js';
import { requireProject, projectDirFor } from './helpers.js';
import { canEdit } from '../authors.js';
import { upcomingPlays, schedulePlay, cancelPlay } from '../plays.js';
import { LIBRARY_FILE } from '../rooms.js';

export function scheduledPlayRoutes(r) {
  const changed = (ctx, project) => {
    const plays = upcomingPlays(ctx.db, project.id);
    ctx.broker.broadcast('plays.changed', { project_slug: project.slug, plays });
    return plays;
  };

  // Anybody in the studio names a time: it asks people to a game and changes
  // nothing of it. Only for a game that can be played together.
  r.post('/api/projects/:slug/plays', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { write: true, anyone: true, files: true });
    if (!fs.existsSync(path.join(projectDirFor(ctx, project), LIBRARY_FILE))) {
      throw new HttpError(409, 'this game is not one to play together yet');
    }
    const body = await readJson(ctx.req);
    schedulePlay(ctx.db, user.id, project.id, body.at);
    json(ctx.res, 201, { plays: changed(ctx, project) });
  });

  // Whoever named it calls it off, or anybody who may change the game.
  r.delete('/api/projects/:slug/plays/:id', (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx);
    const id = Number(ctx.params.id);
    const play = ctx.db.prepare('SELECT made_by FROM scheduled_plays WHERE id = ? AND project_id = ?').get(id, project.id);
    if (!play) throw new HttpError(404, 'no such play');
    if (play.made_by !== user.id && !canEdit(ctx.db, project, user)) {
      throw new HttpError(403, 'that play is not yours to call off');
    }
    cancelPlay(ctx.db, project.id, id);
    json(ctx.res, 200, { plays: changed(ctx, project) });
  });
}
