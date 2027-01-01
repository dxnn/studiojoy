// The Wizard (spec/ §6, public/wizard.js): the arc walked a step at a time,
// on one page, with one button a kid presses on a phone. Geometry and a real
// pointer are what this needs a browser for — the ratchet itself is
// test/api-projects.test.js, the arcs test/arc.test.js and the page's own
// rules test/wizard.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signIn } from '../helpers.js';
import { openStudio, pageFor, PHONE } from './browser.js';
import { arcFor } from '../../public/arc.js';

// ⚠️ Held by id, never by the words on the page. A stamp's name, its principle
// and its asks are somebody's to reword on any afternoon, and a check that
// fails when they do is a check that stops the rewording. What is asserted is
// which stamp the page is on (`data-stamp`), that the studio numbers it, and
// that an ask is sent to the builder's room exactly as public/arc.js writes it.
const BLANK = arcFor(null);
const stampAt = (i) => BLANK[i];

// ⚠️ Rewritten 2027-01-01, when the line at the top of Building became the
// Wizard, and not run since: an agent cannot run these (CLAUDE.md).
test('the Wizard is one step on a phone, a press earns it, and an ask is sent without leaving', async (t) => {
  const { app, browser } = await openStudio(t);
  await signIn(app);
  const made = await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  const page = await pageFor(browser, app, app.client, { width: PHONE, touch: true });

  // No chat has a line of the arc any more.
  await page.goto(`${app.base}/p/tank?chat=${made.body.chat.id}`);
  await page.locator('textarea').waitFor();
  assert.equal(await page.locator('.arc').count(), 0);

  // A blank game: the first step, numbered by the page, since no name
  // carries a number — and nothing sideways on a phone.
  await page.goto(`${app.base}/p/tank?mode=wizard`);
  const step = page.locator('.wizard-step');
  await step.waitFor();
  assert.equal(await step.getAttribute('data-stamp'), stampAt(0).id);
  assert.equal(await step.textContent(), `Step 1: ${stampAt(0).name}`);
  const wide = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.equal(wide[0], wide[1], 'the page does not scroll sideways');
  // Its own field is a field a phone does not zoom in on.
  const field = page.locator('.wizard input, .wizard textarea').first();
  const size = await field.evaluate((f) => parseFloat(getComputedStyle(f).fontSize));
  assert.ok(size >= 16, `the Wizard's box is ${size}px`);

  // The button is a thumb's size, and earning a step shows the next in place.
  const earn = page.locator('.wizard-done');
  const box = await earn.boundingBox();
  assert.ok(box.height >= 32, `the earn button is ${box.height}px tall`);
  await earn.click();
  await page.locator(`.wizard-step[data-stamp="${stampAt(1).id}"]`).waitFor();
  assert.equal(await step.textContent(), `Step 2: ${stampAt(1).name}`);
  assert.equal(app.db.prepare("SELECT stage FROM projects WHERE slug = 'tank'").get().stage, 1);
  assert.match(page.url(), /mode=wizard/);

  // An ask is sent to the builder's room, word for word, and the page stays.
  const [ask] = stampAt(1).asks;
  await page.getByRole('button', { name: ask.label, exact: true }).click();
  const last = () => app.db.prepare('SELECT body, chat_id FROM messages WHERE user_id IS NOT NULL ORDER BY id DESC LIMIT 1').get();
  for (let tries = 0; tries < 50 && !last(); tries += 1) await page.waitForTimeout(100);
  const sent = last();
  assert.ok(sent, 'the ask reached the studio');
  assert.ok(sent.body.startsWith(ask.text), 'the ask, as arc.js writes it');
  assert.equal(sent.chat_id, made.body.chat.id, 'in the builder’s room');
  assert.match(page.url(), /mode=wizard/);

  // Every step opens under it, the one the game is on marked.
  await page.getByRole('button', { name: 'Every step' }).click();
  assert.equal(await page.locator('.arc-steps .arc-next').count(), BLANK.length);
});

test('a game with every stamp earned has the Wizard last on its Overview, and nothing to do', async (t) => {
  const { app, browser } = await openStudio(t);
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  // The ratchet moves one stamp at a time.
  for (let stage = 1; stage <= BLANK.length; stage += 1) {
    await app.client.json('POST', '/api/projects/tank/stage', { body: { stage } });
  }
  const page = await pageFor(browser, app, app.client, { width: PHONE, touch: true });
  await page.goto(`${app.base}/p/tank?mode=overview`);
  await page.locator('.overview-cards').waitFor();
  const names = await page.locator('.overview-cards > *').evaluateAll((cards) => cards.map((c) => c.textContent));
  assert.match(names.at(-1), /^Wizard/, 'done: the last card');
  await page.goto(`${app.base}/p/tank?mode=wizard`);
  await page.locator('.wizard').waitFor();
  assert.equal(await page.locator('.wizard-done').count(), 0);
});
