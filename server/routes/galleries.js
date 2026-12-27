// A gallery's own routes (server/galleries.js, ideas/galleries.md). Reading
// one is a project's GET; these put things in, change them, take them out,
// and hand the studio a thing's bytes to show.
import { json, noContent, HttpError } from '../http/respond.js';
import { readJson } from '../http/body.js';
import { requireAuth } from '../auth.js';
import { serveFile } from '../http/static.js';
import { putMedia, mediaPath } from '../media.js';
import {
  assertRoom, addItem, nameFrom, requireItem, changeItem, removeItem, changeGallery, mediaIn,
  editItem, restoreItem, setShareLink, roomFor, FULL, toggleItemReaction,
} from '../galleries.js';
import { requireProject, requireString } from './helpers.js';

// One emoji, however many code points it takes — a message's cap.
const MAX_EMOJI_BYTES = 32;

function requireGallery(ctx, opts) {
  const project = requireProject(ctx, opts);
  if (project.kind !== 'gallery') throw new HttpError(409, `${project.name} is not a gallery`);
  return project;
}

// Every change to a gallery is one event: a tab with it open fetches it again.
// The broker stamps `updated_at` on it, as on a game's write.
const changed = (ctx, project) => ctx.broker.broadcast('gallery.changed', { project_slug: project.slug });

export function galleryRoutes(r) {
  // The file's bytes as the body, its name in `?name=`. ⚠️ The content type
  // must be application/octet-stream, for readJson's reason: a game on the
  // games origin is same-site, and a POST it could make without a preflight
  // — multipart, a form, plain text — would arrive here with the operator's
  // cookie. This one needs a preflight, and the studio never grants one.
  r.post('/api/projects/:slug/items', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    const declared = (ctx.req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (declared !== 'application/octet-stream') {
      throw new HttpError(415, 'expected content-type: application/octet-stream');
    }
    assertRoom(ctx.db, project, user);

    let media;
    try {
      // Not destroyed when putMedia stops reading: that would tear down the
      // socket before a 413 or a 415 could be written, and the person would
      // be told the connection dropped instead of why (server/http/body.js).
      // Made clean before it is stored — a movie's by ffmpeg, so the answer
      // waits the second or two that copying it takes (server/clean.js).
      media = await putMedia(ctx.db, ctx.mediaDir, ctx.req.iterator({ destroyOnReturn: false }), {
        room: roomFor(ctx.db, user), full: FULL, tools: ctx.compressor?.tools,
      });
    } catch (err) {
      ctx.req.pause();
      throw err;
    }
    const item = addItem(ctx.db, project, user, media, nameFrom(ctx.query.get('name'), media.mime));
    changed(ctx, project);
    // Afterwards, in the background: the answer never waits for ffmpeg.
    ctx.compressor?.queue(media.hash);
    json(ctx.res, 201, item);
  });

  r.patch('/api/projects/:slug/items/:id', async (ctx) => {
    requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    const item = requireItem(ctx.db, project, ctx.params.id);
    const updated = changeItem(ctx.db, project, item, await readJson(ctx.req));
    changed(ctx, project);
    json(ctx.res, 200, updated);
  });

  // A picture edited in the studio: the new bytes as the body, under the
  // upload's content-type lock and for the upload's reason.
  r.put('/api/projects/:slug/items/:id/media', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    const item = requireItem(ctx.db, project, ctx.params.id);
    const declared = (ctx.req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (declared !== 'application/octet-stream') {
      throw new HttpError(415, 'expected content-type: application/octet-stream');
    }
    let media;
    try {
      media = await putMedia(ctx.db, ctx.mediaDir, ctx.req.iterator({ destroyOnReturn: false }), {
        room: roomFor(ctx.db, user) + item.size, full: FULL, tools: ctx.compressor?.tools,
      });
    } catch (err) {
      ctx.req.pause();
      throw err;
    }
    const updated = editItem(ctx.db, project, item, media);
    changed(ctx, project);
    ctx.compressor?.queue(media.hash);
    json(ctx.res, 200, updated);
  });

  r.post('/api/projects/:slug/items/:id/original', (ctx) => {
    requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    const updated = restoreItem(ctx.db, project, requireItem(ctx.db, project, ctx.params.id));
    changed(ctx, project);
    json(ctx.res, 200, updated);
  });

  // Toggle an emoji on a thing: on if you had not put it there, off if you
  // had. ⚠️ Everybody's, as a message's is (routes/messages.js) — no `write`
  // asked of the gallery, so somebody who may not change it can still say
  // what they think of a picture in it, archived or not. Its own event and
  // not `gallery.changed`: nothing about the gallery moved, so it is not
  // read again and its row keeps its place in the sidebar.
  r.post('/api/projects/:slug/items/:id/reactions/toggle', async (ctx) => {
    const user = requireAuth(ctx);
    const project = requireGallery(ctx);
    const emoji = requireString((await readJson(ctx.req)).emoji, 'emoji');
    if (Buffer.byteLength(emoji, 'utf8') > MAX_EMOJI_BYTES) {
      throw new HttpError(400, `emoji must be at most ${MAX_EMOJI_BYTES} bytes`);
    }
    const item = requireItem(ctx.db, project, ctx.params.id);
    const action = toggleItemReaction(ctx.db, item, user, emoji);
    ctx.broker.broadcast('gallery.reaction', {
      project_slug: project.slug,
      item_id: item.id,
      user_id: user.id,
      user_name: user.display_name,
      emoji,
      action,
    });
    json(ctx.res, 200, { action });
  });

  r.delete('/api/projects/:slug/items/:id', (ctx) => {
    requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    removeItem(ctx.db, project, requireItem(ctx.db, project, ctx.params.id));
    changed(ctx, project);
    noContent(ctx.res);
  });

  // The words, the colours, the picture at the top and the order.
  r.patch('/api/projects/:slug/gallery', async (ctx) => {
    requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    changeGallery(ctx.db, project, await readJson(ctx.req));
    changed(ctx, project);
    noContent(ctx.res);
  });

  // The share link (spec/ §7): a POST makes one, replacing any there was —
  // the old link is a 404 from now — and a DELETE stops sharing. Editors
  // only, as any change to the gallery is.
  r.post('/api/projects/:slug/gallery/link', (ctx) => {
    requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    const token = setShareLink(ctx.db, project, true);
    changed(ctx, project);
    json(ctx.res, 201, { share_token: token });
  });

  r.delete('/api/projects/:slug/gallery/link', (ctx) => {
    requireAuth(ctx);
    const project = requireGallery(ctx, { write: true });
    setShareLink(ctx.db, project, false);
    changed(ctx, project);
    noContent(ctx.res);
  });

  // A thing's bytes, for the studio to show — to anybody in it, as every
  // project is. ⚠️ Only a hash this gallery shows, so knowing a hash reaches
  // nothing. The kind was sniffed going in and nothing a browser runs got in
  // (server/media.js); `sandbox` is the second lock, in case one ever does.
  // The name is the bytes, so it never changes and may be kept for good.
  r.get('/api/projects/:slug/media/:hash', async (ctx) => {
    requireAuth(ctx);
    const project = requireGallery(ctx);
    const media = mediaIn(ctx.db, project, ctx.params.hash);
    if (!media) throw new HttpError(404, 'not found');
    await serveFile(ctx.req, ctx.res, mediaPath(ctx.mediaDir, media), {
      'Cache-Control': 'private, max-age=31536000, immutable',
      'Content-Security-Policy': 'sandbox',
    });
  });
}
