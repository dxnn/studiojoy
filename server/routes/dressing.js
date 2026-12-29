// Dressing over HTTP (server/dressing.js, spec/ §6): the pictures a project
// wears in the studio, read the same way whatever kind of project it is.
import { HttpError, json } from '../http/respond.js';
import { readRaw } from '../http/body.js';
import { requireAuth } from '../auth.js';
import { requireProject, projectDirFor } from './helpers.js';
import {
  isSlot, wears, dressingBytes, putDressing, dropDressing, MAX_DRESSING_BYTES,
} from '../dressing.js';

export function dressingRoutes(r) {
  const slotOf = (ctx) => {
    if (!isSlot(ctx.params.slot)) throw new HttpError(404, 'nothing is worn by that name');
    return ctx.params.slot;
  };

  // Everybody with the project open is told, as a write to a game's tree
  // tells them of its three: which project, and what it wears now.
  const changed = (ctx, project, slot) => {
    const dressing = wears(ctx.db, projectDirFor(ctx, project), project);
    ctx.broker.broadcast('dressing.changed', { project_slug: project.slug, slot, dressing });
    return dressing;
  };

  // One slot's picture: a game's out of its tree, a chat's or a gallery's
  // out of its row. ⚠️ `no-store`: the client holds what it fetched and asks
  // again only when told the picture changed (public/dressing.js).
  r.get('/api/projects/:slug/dressing/:slot', (ctx) => {
    requireAuth(ctx);
    const project = requireProject(ctx);
    const bytes = dressingBytes(ctx.db, projectDirFor(ctx, project), project, slotOf(ctx));
    if (!bytes) throw new HttpError(404, 'it wears nothing there');
    ctx.res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': String(bytes.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (ctx.req.method === 'HEAD') return ctx.res.end();
    return ctx.res.end(bytes);
  });

  // Put one on a chat or a gallery: the PNG as the body. ⚠️ Declared as a
  // PNG — not a type a page on the same site may send without a preflight —
  // and refused for a game, whose dressing is a file and goes in as one.
  r.put('/api/projects/:slug/dressing/:slot', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireProject(ctx, { write: true });
    const slot = slotOf(ctx);
    const declared = (ctx.req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (declared !== 'image/png') throw new HttpError(415, 'expected content-type: image/png');
    const bytes = await readRaw(ctx.req, MAX_DRESSING_BYTES);
    putDressing(ctx.db, project, slot, bytes, user.id);
    json(ctx.res, 200, { dressing: changed(ctx, project, slot) });
  });

  r.delete('/api/projects/:slug/dressing/:slot', (ctx) => {
    requireAuth(ctx);
    const project = requireProject(ctx, { write: true });
    const slot = slotOf(ctx);
    if (!dropDressing(ctx.db, project, slot)) throw new HttpError(404, 'it wears nothing there');
    json(ctx.res, 200, { dressing: changed(ctx, project, slot) });
  });
}
