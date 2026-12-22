import { json, HttpError } from '../http/respond.js';
import { readJson, readRaw } from '../http/body.js';
import { requireAuth } from '../auth.js';
import {
  MAX_DECORATION_BYTES, awardDecoration, decorationBytes, listDecorations, makeDecoration,
} from '../decorations.js';

// The decoration challenge (server/decorations.js, spec/ §6): the tree,
// making a decoration, and an admin giving one more joy. Studio routes, so
// studio accounts only.
export function decorationRoutes(r) {
  r.get('/api/decorations', (ctx) => {
    const user = requireAuth(ctx);
    json(ctx.res, 200, listDecorations(ctx.db, user.id));
  });

  // A decoration never changes, so its picture is cached for good.
  r.get('/api/decorations/:id/picture', (ctx) => {
    requireAuth(ctx);
    const bytes = decorationBytes(ctx.db, Number(ctx.params.id));
    if (!bytes) throw new HttpError(404, 'no such decoration');
    ctx.res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, max-age=31536000, immutable',
    });
    if (ctx.req.method === 'HEAD') return ctx.res.end();
    return ctx.res.end(Buffer.from(bytes));
  });

  // A new one: the PNG as the body, the shape and name in the address — as
  // gear is made. ⚠️ Declared as a PNG: image/png is not a type a page on the
  // same site may send without a preflight, and this route makes joy.
  r.post('/api/decorations', async (ctx) => {
    const user = requireAuth(ctx);
    const declared = (ctx.req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (declared !== 'image/png') throw new HttpError(415, 'expected content-type: image/png');
    const bytes = await readRaw(ctx.req, MAX_DECORATION_BYTES);
    json(ctx.res, 201, makeDecoration(ctx.db, user.id, {
      shape: ctx.query.get('shape'), name: ctx.query.get('name'), bytes,
    }));
  });

  // `{joy}`, from an admin, to whoever made it. ⚠️ A JSON body, always: it is
  // what makes a game on the same site need a preflight (readJson).
  r.post('/api/decorations/:id/award', async (ctx) => {
    const user = requireAuth(ctx);
    if (user.admin !== 1) throw new HttpError(403, 'only a studio admin can do that');
    const body = await readJson(ctx.req, 256);
    json(ctx.res, 201, awardDecoration(ctx.db, user, Number(ctx.params.id), body.joy));
  });
}
