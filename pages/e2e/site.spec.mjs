// The published site as a reader's browser sees it, in four projects (390 and 1280 px, light and
// dark). The pages come from the build's own sitemap.xml, never a typed list. Every page answers
// 200 with one <h1>, raises no console error, loads nothing from another origin (no CDN), does
// not scroll sideways (at 320 px either) and has no axe-core WCAG 2.2 AA violation; the navbar,
// the theme toggle, the maze (drawn to fit, redrawn on resize and on a theme change) and the 404
// page work; and the browser code the site ships (js/maze.js, assets/app.js, assets/theme.mjs)
// runs in every line.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as base } from '@playwright/test';
import { BASE, serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
// SITE_DIR, relative to the working directory, else _site/ at the repository root.
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR)
  : path.resolve(HERE, '../../_site');
const PRODUCTION = 'https://korczis.github.io/maze-rs/';
const AXE = require.resolve('axe-core/axe.min.js');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const test = base.extend({
  // One server per worker, on a free port, with GitHub Pages' semantics.
  origin: [async ({}, use) => {
    const server = await serve(SITE, 0);
    await use(`http://127.0.0.1:${server.address().port}`);
    await new Promise((ok) => server.close(ok));
  }, { scope: 'worker' }],
  root: async ({ origin }, use) => use(`${origin}${BASE}`),
  // Every console error, page error, failed or refused request and request to another origin.
  problems: async ({ page, origin }, use) => {
    const found = [];
    page.on('console', (m) => {
      if (m.type() === 'error') found.push(`console: ${m.text()}`);
    });
    page.on('pageerror', (e) => found.push(`page error: ${e.message}`));
    page.on('requestfailed', (r) => found.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
    page.on('response', (r) => {
      if (r.status() >= 400) found.push(`${r.status()}: ${r.url()}`);
    });
    page.on('request', (r) => {
      if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) {
        found.push(`another origin: ${r.url()}`);
      }
    });
    await use(found);
  },
});

const dark = (testInfo) => testInfo.project.use.colorScheme === 'dark';
const mobile = (testInfo) => testInfo.project.use.viewport.width < 768;

/** The pages the build's sitemap lists, as paths under the base. */
async function pagesOf(request, root) {
  const xml = await (await request.get(`${root}sitemap.xml`)).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].slice(PRODUCTION.length));
}

/** axe-core's WCAG 2.2 AA violations of the page as it is now: `rule: targets`. */
async function axe(page) {
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
  const result = await page.evaluate((tags) => window.axe.run(document,
    { runOnly: { type: 'tag', values: tags } }), TAGS);
  return result.violations
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

/** How much wider than the screen the page is. */
const overflow = (page) => page.evaluate(() =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The canvas: its size, its container's width, the painted pixels and the wall colour. */
const canvas = (page) => page.evaluate(() => {
  const c = document.getElementById('canvas');
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let painted = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]) painted += 1;
  // The top-left corner is always wall.
  const wall = [...c.getContext('2d').getImageData(0, 0, 1, 1).data.slice(0, 3)];
  return { width: c.width, height: c.height, box: c.parentElement.clientWidth, painted, wall,
    cells: window.maze.x * window.maze.y };
});

test('every page in the sitemap is clean: 200, one h1, no error, no CDN, no sideways scroll, AA',
  async ({ page, request, root, problems }, testInfo) => {
    const pages = await pagesOf(request, root);
    expect(pages).toContain('');
    for (const p of pages) {
      const res = await page.goto(root + p, { waitUntil: 'networkidle' });
      expect(res.status(), p).toBe(200);
      await expect(page.locator('h1'), p).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.classList.contains('dark')), p)
        .toBe(dark(testInfo));
      expect(await overflow(page), `${p} scrolls sideways`).toBeLessThanOrEqual(0);
      expect(await axe(page), p).toEqual([]);
    }
    expect(problems).toEqual([]);
  });

test('nothing scrolls sideways at 320 px, and the maze still fits', async ({ page, root, problems }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(root, { waitUntil: 'networkidle' });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const c = await canvas(page);
  expect(c.width).toBeLessThanOrEqual(c.box);
  expect(problems).toEqual([]);
});

test('the navbar collapses behind a 44 px button under md and shows its links from md',
  async ({ page, root, problems }, testInfo) => {
    await page.goto(root);
    const button = page.locator('[data-collapse-toggle="site-menu"]');
    const menu = page.locator('#site-menu');
    if (mobile(testInfo)) {
      await expect(menu).toBeHidden();
      const box = await button.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await button.click();
      await expect(menu).toBeVisible();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await menu.getByRole('link', { name: 'Generators' }).click();
      await expect(page).toHaveURL(/#generators$/);
      await button.click();
      await expect(menu).toBeHidden();
    } else {
      await expect(button).toBeHidden();
      await expect(menu.getByRole('link')).toHaveCount(3);
      await menu.getByRole('link', { name: 'The maze' }).click();
      await expect(page).toHaveURL(/#maze$/);
    }
    for (const control of await page.locator('nav[aria-label="Main"] a:visible, ' +
      'nav[aria-label="Main"] button:visible').all()) {
      const box = await control.boundingBox();
      expect(box.height, await control.innerText()).toBeGreaterThanOrEqual(44);
    }
    expect(problems).toEqual([]);
  });

test('the maze is drawn to fit its card, every cell painted, and redrawn when the window resizes',
  async ({ page, root, problems }) => {
    await page.goto(root, { waitUntil: 'networkidle' });
    const before = await canvas(page);
    expect(before.width).toBeGreaterThanOrEqual(50);
    expect(before.width).toBeLessThanOrEqual(before.box);
    expect(before.painted).toBeGreaterThanOrEqual(before.cells);
    const size = page.viewportSize();
    await page.setViewportSize({ width: size.width < 768 ? 1024 : 360, height: size.height });
    await expect.poll(async () => (await canvas(page)).width).not.toBe(before.width);
    const after = await canvas(page);
    expect(after.width).toBeLessThanOrEqual(after.box);
    expect(after.painted).toBeGreaterThanOrEqual(after.cells);
    expect(problems).toEqual([]);
  });

test('the theme toggle flips the scheme, redraws the walls in its colour and is remembered',
  async ({ page, root, problems }, testInfo) => {
    await page.goto(root, { waitUntil: 'networkidle' });
    const html = page.locator('html');
    const toggle = page.locator('#theme-toggle');
    const start = dark(testInfo);
    const wall = (await canvas(page)).wall;
    await expect(toggle).toHaveAttribute('aria-pressed', String(start));
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', String(!start));
    expect(await html.evaluate((h) => h.classList.contains('dark'))).toBe(!start);
    await expect.poll(async () => (await canvas(page)).wall).not.toEqual(wall);
    expect(await page.evaluate(() => localStorage.getItem('color-theme')))
      .toBe(start ? 'light' : 'dark');
    await page.reload();
    expect(await html.evaluate((h) => h.classList.contains('dark'))).toBe(!start);
    expect(await axe(page)).toEqual([]);
    await page.locator('#theme-toggle').click();
    expect(await html.evaluate((h) => h.classList.contains('dark'))).toBe(start);
    expect(problems).toEqual([]);
  });

test('the head carries canonical, OpenGraph and JSON-LD; the facts on the page match the maze',
  async ({ page, root }) => {
    await page.goto(root);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', PRODUCTION);
    await expect(page.locator('meta[property="og:image"]'))
      .toHaveAttribute('content', /^https:\/\/korczis\.github\.io\/maze-rs\/og\/.+\.(png|svg)$/);
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents())
      .flatMap((t) => [].concat(JSON.parse(t)['@graph'] ?? JSON.parse(t)));
    expect(ld.map((n) => n['@type'])).toContain('WebSite');
    const maze = await page.evaluate(() => ({ x: window.maze.x, y: window.maze.y }));
    await expect(page.locator('#maze p').first())
      .toContainText(`${(maze.x * maze.y).toLocaleString('en-US')} cells`);
    await expect(page.locator('#canvas'))
      .toHaveAttribute('aria-label', new RegExp(`^A ${maze.x} by ${maze.y} maze`));
  });

test('a missing address answers 404 with the site\'s own page, which leads home',
  async ({ page, root }) => {
    const res = await page.goto(`${root}no/such/page`);
    expect(res.status()).toBe(404);
    await expect(page.locator('h1')).toHaveText('This page does not exist');
    expect(await axe(page)).toEqual([]);
    await page.getByRole('link', { name: 'Back to maze-rs' }).click();
    await expect(page).toHaveURL(root);
    await expect(page.locator('h1')).toHaveText('maze-rs');
  });

test('the browser code the site ships runs in every line', async ({ page, root }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-light', 'one project measures the coverage');
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  await page.goto(root, { waitUntil: 'networkidle' });
  await page.locator('#theme-toggle').click();
  await page.locator('#theme-toggle').click();
  const { width } = await canvas(page);
  await page.setViewportSize({ width: 500, height: 800 });
  await expect.poll(async () => (await canvas(page)).width).not.toBe(width);
  const seen = new Map();
  for (const entry of await page.coverage.stopJSCoverage()) {
    const file = entry.url.slice(root.length);
    if (!/^(assets|js)\//.test(file) || /\.min\.js$|alpine/.test(file)) continue;
    const unrun = entry.functions.flatMap((f) => f.ranges).filter((r) => r.count === 0)
      .map((r) => entry.source.slice(r.startOffset, r.endOffset).trim()).filter(Boolean);
    seen.set(file, unrun);
  }
  for (const file of ['js/maze.js', 'assets/app.js', 'assets/theme.mjs']) {
    expect(seen.has(file), `${file} never loaded`).toBe(true);
    expect(seen.get(file), `${file}: code no test ran`).toEqual([]);
  }
});
