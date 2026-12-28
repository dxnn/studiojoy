import { json } from '../http/respond.js';
import { requireAuth } from '../auth.js';
import { questsFor } from '../quests.js';
import { trophiesOf } from '../achievements.js';

// Your own quests (server/quests.js, spec/ §3, §6): every ladder as the step
// you are on, your rank, and what this read has just paid — a quest is
// settled by being asked about, as the week's chips are. Yours alone: nobody
// else's quests are anybody's to read, though their rank is on their page.
export function questRoutes(r) {
  r.get('/api/quests', async (ctx) => {
    const user = requireAuth(ctx);
    json(ctx.res, 200, await questsFor(ctx.db, ctx.gamesDir, user.id));
  });

  // Your own trophy case (server/achievements.js): somebody else's comes with
  // their page.
  r.get('/api/trophies', async (ctx) => {
    const user = requireAuth(ctx);
    json(ctx.res, 200, { trophies: await trophiesOf(ctx.db, ctx.gamesDir, user.id) });
  });
}
