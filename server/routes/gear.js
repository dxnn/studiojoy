import { json, HttpError } from '../http/respond.js';
import { readJson, readRaw } from '../http/body.js';
import { requireAuth } from '../auth.js';
import {
  GEAR_PRICE, MAKES_A_WEEK, MAX_GEAR_BYTES,
  avatarOf, buyGear, changeGear, gearBytes, gearPiece, listGear, madeThisWeek, makeGear, pinGear, wearGear,
} from '../gear.js';
import { joyOf, stashOf } from '../joy.js';

// The wardrobe (server/gear.js, spec.md §6): every piece of gear, making one,
// buying one, and wearing what is yours. Studio routes, so studio accounts
// only — a player earns joy on the games origin and has nowhere to spend it
// yet.
export function gearRoutes(r) {
  r.get('/api/gear', (ctx) => {
    const user = requireAuth(ctx);
    json(ctx.res, 200, {
      gear: listGear(ctx.db, user.id),
      wearing: avatarOf(ctx.db, user.id),
      joy: joyOf(ctx.db, user.id),
      stash: stashOf(ctx.db, user.id),
      price: GEAR_PRICE,
      made_this_week: madeThisWeek(ctx.db, user.id),
      makes_a_week: MAKES_A_WEEK,
    });
  });

  // One piece, as you see it, with every version it has had.
  r.get('/api/gear/:id', (ctx) => {
    const user = requireAuth(ctx);
    json(ctx.res, 200, gearPiece(ctx.db, user.id, Number(ctx.params.id)));
  });

  // One piece's picture, at `?v=` or the newest. A version never changes, so
  // one named is cached for good; the newest is asked for again each time.
  r.get('/api/gear/:id/picture', (ctx) => {
    requireAuth(ctx);
    sendGearPicture(ctx, ctx.db);
  });

  // A new piece: the PNG as the body, the slot and name in the address — the
  // studio collection's shape.
  r.post('/api/gear', async (ctx) => {
    const user = requireAuth(ctx);
    const bytes = await readPng(ctx);
    json(ctx.res, 201, makeGear(ctx.db, user.id, {
      slot: ctx.query.get('slot'), name: ctx.query.get('name'), bytes,
    }));
  });

  // A piece changed by its maker: the same shape as making one, and its next
  // version.
  r.put('/api/gear/:id', async (ctx) => {
    const user = requireAuth(ctx);
    const bytes = await readPng(ctx);
    json(ctx.res, 200, changeGear(ctx.db, user.id, Number(ctx.params.id), {
      name: ctx.query.get('name'), bytes,
    }));
  });

  // `{version}` pins the piece as it is bought; `{}` is always the newest.
  // ⚠️ A JSON body, always: it is what makes a game on the same site need a
  // preflight to spend somebody's joy (readJson).
  r.post('/api/gear/:id/buy', async (ctx) => {
    const user = requireAuth(ctx);
    const body = await readJson(ctx.req, 256);
    json(ctx.res, 201, buyGear(ctx.db, user.id, Number(ctx.params.id), new Date(), body.version ?? null));
  });

  // `{version}`: the one you keep, or null for always the newest.
  r.put('/api/gear/:id/pin', async (ctx) => {
    const user = requireAuth(ctx);
    const body = await readJson(ctx.req, 256);
    json(ctx.res, 200, pinGear(ctx.db, user.id, Number(ctx.params.id), body?.version ?? null));
  });

  // What your avatar wears: `{head, body, legs}`, each a piece you own of that
  // slot or null for the bare shape; a slot left out is left as it is.
  r.put('/api/me/avatar', async (ctx) => {
    const user = requireAuth(ctx);
    json(ctx.res, 200, wearGear(ctx.db, user.id, await readJson(ctx.req, 256)));
  });
}

// ⚠️ A piece's PNG, declared as one: image/png is not a type a page on the
// same site may send without a preflight, which is readJson's reason for its
// own check.
async function readPng(ctx) {
  const declared = (ctx.req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (declared !== 'image/png') throw new HttpError(415, 'expected content-type: image/png');
  return readRaw(ctx.req, MAX_GEAR_BYTES);
}

// A piece's picture at `?v=`, cached for good, or the newest, asked for again
// every time — the studio's address and the games origin's alike.
export function sendGearPicture(ctx, db, missing = 'no such gear') {
  const asked = ctx.query.get('v');
  const version = asked === null ? null : Number(asked);
  const bytes = Number.isInteger(version) || version === null
    ? gearBytes(db, Number(ctx.params.id), version) : null;
  if (!bytes) throw new HttpError(404, missing);
  ctx.res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': String(bytes.length),
    'Cache-Control': version === null ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  if (ctx.req.method === 'HEAD') return ctx.res.end();
  return ctx.res.end(Buffer.from(bytes));
}
