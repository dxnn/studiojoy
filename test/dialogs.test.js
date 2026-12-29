// What a dialog does with an answer it did not want (public/dialogs.js). A
// dialog that closes on a refusal has told somebody the thing was done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install, all, textOf, press } from './dom-stand-in.js';

// ⚠️ Before main.js, which reads `document` on the way in.
install();
globalThis.requestAnimationFrame = () => 0;

const { S } = await import('../public/main.js');
const { dialogFor } = await import('../public/dialogs.js');

const button = (tree, words) => all(tree).find((n) => n.tag === 'button' && textOf(n) === words);

// It ignored the answer to its DELETE and closed, so a helper the studio had
// refused to delete was gone from the dialog and still in every game.
test('a helper that could not be deleted is still asked about, and it is said', async () => {
  S.me = { id: 1, display_name: 'Dann' };
  S.agents = [{ id: 3, name: 'Pip' }];
  S.projects = [];
  S.project = null;
  S.dialog = { kind: 'delete-agent', agent: S.agents[0] };
  const asked = [];
  globalThis.fetch = async (url, opts = {}) => {
    asked.push(`${opts.method ?? 'GET'} ${url}`);
    return new Response(JSON.stringify({ error: 'only whoever made a helper can delete it' }), {
      status: 403, headers: { 'content-type': 'application/json' },
    });
  };

  await press(button(dialogFor(S.dialog), 'Delete helper'));
  assert.deepEqual(asked, ['DELETE /api/agents/3'], 'and the list is not read again as if it had worked');
  assert.equal(S.dialog?.kind, 'delete-agent', 'the question stays open');
  assert.equal(S.banner.bad, true);
  assert.match(S.banner.message, /only whoever made a helper/);
  S.dialog = null;
});
