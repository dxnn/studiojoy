// Nothing scrolls the body sideways at 390px.
//
// A phone in portrait is 390 CSS pixels and narrow.css's media queries are
// written against it. The rule is only about the *document*: the studio has
// several deliberate sideways scrollers inside it — the chat pills, the
// helper chips, a wide table, a diff — and each of those scrolls in its own
// box on purpose (spec/ §17). What must never happen is the page itself
// moving under a thumb, because then every surface is 400px wide and the
// right-hand edge of everything is off the screen.
//
// One assertion, every surface, and it needs a browser: layout at a width is
// the one thing a DOM stand-in has no opinion about at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signIn } from '../helpers.js';
import { openStudio, pageFor } from './browser.js';

// Every page the centre can show for a game, by id (public/game-types.js):
// its four tabs — the Overview, Chat, Edit and Test, which is `play` — and
// the pages inside them. The ids are the code's and hold still whatever the
// buttons say, which is why a test uses them.
const EVERY_GAME = [
  'overview', 'scores', 'versions', 'chat', 'edit', 'pics', 'hear', 'controls', 'achievements', 'code', 'play',
];

// The pages with no game open: the four places, and your own.
const PLACES = ['/', '/chats', '/galleries', '/crew', '/wardrobe'];

// What each template adds to Edit.
const TYPED = {
  'visual-novel': ['story'], quiz: ['quiz'], arcade: [], adventure: ['adventure'], racing: ['track'],
  knockdown: ['world'], rollball: ['level'],
};

// The document's own width against the viewport's, and — only if it has
// overflowed — what is sticking out, because otherwise a failure is a riddle.
const sidewaysScroll = (page) => page.evaluate(() => {
  const root = document.documentElement;
  const over = root.scrollWidth - root.clientWidth;
  if (over <= 0) return { over: 0, wide: [] };
  const edge = root.clientWidth;
  const wide = [...document.querySelectorAll('body *')]
    .filter((el) => el.getBoundingClientRect().right > edge + 1)
    .map((el) => `${el.tagName.toLowerCase()}`
      + `${el.className ? `.${String(el.className).split(' ')[0]}` : ''}`
      + ` (to ${Math.round(el.getBoundingClientRect().right)}px)`);
  return { over, wide: [...new Set(wide)].slice(0, 6) };
});

async function studio(t, template) {
  const { app, browser } = await openStudio(t);
  await signIn(app);
  await app.client.json('POST', '/api/projects', {
    body: { name: 'Tank', slug: 'tank', ...(template ? { template } : {}) },
  });
  // ⚠️ A touch context, not merely a narrow one. A phone is both, and the
  // coarse-pointer rule raises every field to 16px — bigger text is what
  // overflows, so a sweep at 390px with a fine pointer would measure a page
  // narrower than the one anybody has.
  const page = await pageFor(browser, app, app.client, { touch: true });
  return { app, page };
}

// A surface at a time rather than all of them in one test: which one moved is
// the whole of the information.
async function sweep(t, template, modes) {
  const { app, page } = await studio(t, template);
  for (const mode of modes) {
    const url = mode === 'chat' ? `${app.base}/p/tank` : `${app.base}/p/tank?mode=${mode}`;
    await page.goto(url);
    // The centre has painted. Without this a mode that is slow to render is
    // measured empty, which passes and means nothing. The row of tabs is on
    // every page of a game — along the foot of the screen at this width.
    await page.locator('.pane.show .tabs').waitFor();
    const { over, wide } = await sidewaysScroll(page);
    assert.equal(over, 0, `${mode} scrolls the page ${over}px sideways: ${wide.join(', ')}`);
  }
}

test('no place scrolls the page sideways at 390px, nor the sidebar', async (t) => {
  const { app, page } = await studio(t, null);
  for (const path of PLACES) {
    await page.goto(`${app.base}${path}`);
    await page.locator('.pane.show .bar').waitFor();
    const { over, wide } = await sidewaysScroll(page);
    assert.equal(over, 0, `${path} scrolls the page ${over}px sideways: ${wide.join(', ')}`);
  }
  // The sidebar is a page of its own here, behind the bar's menu button.
  await page.locator('.pane.show .menu-button').click();
  await page.locator('.pane.side.show .new-game').waitFor();
  const { over, wide } = await sidewaysScroll(page);
  assert.equal(over, 0, `the sidebar scrolls the page ${over}px sideways: ${wide.join(', ')}`);
});

test('no mode of a game scrolls the page sideways at 390px', async (t) => {
  await sweep(t, null, EVERY_GAME);
});

for (const [template, extra] of Object.entries(TYPED)) {
  test(`no mode of the ${template} template scrolls the page sideways at 390px`, async (t) => {
    await sweep(t, template, [...extra, ...EVERY_GAME]);
  });
}

// On a phone (spec/ §17): the game's bar is one row however long the name
// and at the top of the screen on every page, the tabs are along its foot,
// and no page is taller than its pane — Write's was, and its Save-state bar
// sat off the foot of the screen where no finger reached.
test('the bar holds still at the top and the tabs at the foot, over every page', async (t) => {
  const { app, page } = await studio(t, 'visual-novel');
  await app.client.json('PATCH', '/api/projects/tank', {
    body: { name: 'A game with a name far too long for one row of a phone' },
  });
  for (const mode of [...TYPED['visual-novel'], ...EVERY_GAME]) {
    await page.goto(`${app.base}/p/tank?mode=${mode}`);
    await page.locator('.pane.show .tabs').waitFor();
    const at = await page.evaluate(() => {
      const bar = document.querySelector('.pane.show > .game-bar').getBoundingClientRect();
      const tabs = document.querySelector('.pane.show > .tabs').getBoundingClientRect();
      const pane = document.querySelector('.pane.show');
      return {
        top: bar.top, bar: bar.height, foot: Math.round(window.innerHeight - tabs.bottom),
        over: pane.scrollHeight - pane.clientHeight,
      };
    });
    assert.equal(at.top, 0, `${mode}: the bar is at the top`);
    assert.ok(at.bar < 72, `${mode}: the bar is one row, not ${at.bar}px`);
    assert.equal(at.foot, 0, `${mode}: the tabs are along the foot`);
    assert.ok(at.over <= 0, `${mode} is ${at.over}px taller than its pane`);
  }
});

// A thumb reaches every tab from every page, a page inside one included.
test('each tab pressed from a page inside another opens it', async (t) => {
  const { app, page } = await studio(t, 'visual-novel');
  await page.goto(`${app.base}/p/tank?mode=pics`);
  const tab = (name) => page.locator('.pane.show .tabs button.tab', { hasText: name });
  for (const [name, mode] of [['Test', 'play'], ['Overview', 'overview'], ['Edit', 'edit']]) {
    await tab(name).click();
    await page.waitForFunction((want) => new URL(location.href).searchParams.get('mode') === want, mode);
    assert.equal(await tab(name).getAttribute('aria-current'), 'page', `${name} is the one lit`);
  }
});

// The one surface reachable with no account, and the first thing a phone
// sees. Its own test because it needs the cookie thrown away.
test('the sign-in page does not scroll sideways at 390px', async (t) => {
  const { app, page } = await studio(t, null);
  await page.context().clearCookies();
  await page.goto(`${app.base}/`);
  await page.locator('input[type="password"]').waitFor();
  const { over, wide } = await sidewaysScroll(page);
  assert.equal(over, 0, `the sign-in page scrolls ${over}px sideways: ${wide.join(', ')}`);
});
