// No field's text is under 16px on a touchscreen (spec/ §17).
//
// The rule exists because iOS Safari zooms the page in when it focuses a
// field smaller than that, and leaves it zoomed until somebody pinches back
// out — the studio's fields were 12 to 15px, so tapping the composer left the
// studio about 7% wider than the phone, on every message. One `!important`
// rule in `base.css` under `@media (pointer: coarse)`.
//
// Nothing could check it before this file. The rule is a computed font size
// under a media query, so a DOM stand-in cannot see it and a narrow viewport
// does not trigger it: it needs a browser reporting a coarse pointer, which
// is asserted first (see assertCoarse — a check that runs without the query
// passes while testing nothing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signIn } from '../helpers.js';
import { openStudio, pageFor, assertCoarse } from './browser.js';

// The smallest a field may be. Not a constant shared with the stylesheet on
// purpose: this is the number iOS Safari cares about, and if somebody lowers
// the rule the test should fail rather than follow it.
const FLOOR = 16;

// Every field a finger can land in, with what it measures. Anything a person
// cannot type into is left out — a checkbox has no text to zoom towards.
const measureFields = (page) => page.evaluate(() => {
  const skip = ['hidden', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'button'];
  return [...document.querySelectorAll('input, textarea, select')]
    .filter((el) => !skip.includes(el.type))
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => ({
      what: `${el.tagName.toLowerCase()}${el.type ? `[${el.type}]` : ''}`
        + `${el.className ? `.${String(el.className).split(' ')[0]}` : ''}`,
      size: parseFloat(getComputedStyle(el).fontSize),
    }));
});

const under = (fields) => fields.filter((f) => f.size < FLOOR);

async function game(t) {
  const { app, browser } = await openStudio(t);
  await signIn(app);
  await app.client.json('POST', '/api/projects', { body: { name: 'Tank', slug: 'tank' } });
  return { app, browser };
}

// The first thing anybody touches, and the one surface reachable with no
// account at all — so it is checked without one.
test('no field on the sign-in form is under 16px on a touchscreen', async (t) => {
  const { app, browser } = await game(t);
  const page = await pageFor(browser, app, app.client, { touch: true });
  await page.context().clearCookies();
  await page.goto(`${app.base}/`);
  await page.locator('input[type="password"]').waitFor();
  await assertCoarse(page);

  const fields = await measureFields(page);
  assert.ok(fields.length >= 2, `the form has its fields (found ${fields.length})`);
  assert.deepEqual(under(fields), [], `every field is at least ${FLOOR}px`);
});

test('no field in a game is under 16px on a touchscreen', async (t) => {
  const { app, browser } = await game(t);
  const page = await pageFor(browser, app, app.client, { touch: true });
  await page.goto(`${app.base}/p/tank`);
  // Chat's cards first, each with a box to say something in…
  await page.locator('.room-card').first().waitFor();
  await assertCoarse(page);

  const cards = await measureFields(page);
  assert.ok(cards.length >= 1, 'a room’s card has a field');
  assert.deepEqual(under(cards), [], `every field is at least ${FLOOR}px`);

  // …and then a room, whose composer is the field everybody types in.
  await page.locator('.room-open').first().click();
  await page.locator('.composer textarea').waitFor();
  const fields = await measureFields(page);
  assert.ok(fields.length >= 1, 'the composer is a field on this surface');
  assert.deepEqual(under(fields), [], `every field is at least ${FLOOR}px`);
});

const sizeOf = (l) => l.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));

// The URL is the view (spec/ §17), so a file opens without driving the mode
// row — a row of labels this test has no business knowing, and one that is on
// trial anyway.
const openFile = async (app, browser, path) => {
  const page = await pageFor(browser, app, app.client, { touch: true });
  await page.goto(`${app.base}/p/tank?mode=code&file=${path}`);
  return page;
};

// ⚠️ The trap spec/ §17 names by hand: a highlighted file is a
// transparent-ink textarea over a <pre> twin holding the colours, so the two
// must wear the same type. Raise the field for the touchscreen and leave the
// <pre> behind and the colours shear off the text.
//
// ⚠️ `index.html` and not any file: the twin exists only where there is
// highlighting to hold, and `langFor` (public/highlight.js) knows js, css and
// html and nothing else. A `.md` file gets a bare textarea, no twin, and this
// test times out looking for one — which is how it was first written.
test('a highlighted file and its <pre> twin are raised together', async (t) => {
  const { app, browser } = await game(t);
  const page = await openFile(app, browser, 'index.html');
  const area = page.locator('.editor .code textarea');
  await area.waitFor();
  await assertCoarse(page);

  const field = await sizeOf(area);
  const twin = await sizeOf(page.locator('.editor .code-hl'));
  assert.ok(field >= FLOOR, `the field is at least ${FLOOR}px (got ${field})`);
  assert.equal(twin, field, 'the <pre> twin wears the same type as the field');
});

// The other half, and the reason it is here: a file with no highlighting is a
// plain textarea outside `.code`, so code-editor.css's rule does not reach it
// and base.css's is the only thing holding it up. Nothing was checking that
// the general rule covers the field the specific one misses.
test('a plain file is raised by the general rule, not the editor\'s', async (t) => {
  const { app, browser } = await game(t);
  const page = await openFile(app, browser, 'BRIEF.md');
  const area = page.locator('.editor textarea');
  await area.waitFor();
  await assertCoarse(page);

  assert.equal(
    await page.locator('.editor .code-hl').count(), 0,
    'a file with no language has no twin to keep level',
  );
  const field = await sizeOf(area);
  assert.ok(field >= FLOOR, `the field is at least ${FLOOR}px (got ${field})`);
});
