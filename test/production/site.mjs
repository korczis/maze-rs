#!/usr/bin/env node
// The production check: the published maze page, drawn the way a visitor's browser draws it.
// pages.yml's Verify production job runs it against the address it just published, once that
// address serves the commit it was built from (revision.txt). It fails on any console error, page
// error, failed request or answer of 400 and above from the site, and when:
//   - js/maze.js does not define the maze (its size and the links between cells);
//   - the canvas is not sized for that maze, or draws no cell (only the red wall colour);
//   - no-such-page.html does not answer 404.
//
// usage: node test/production/site.mjs <base-url>
//   exit 0 clean, 1 on any finding, 2 on bad arguments
import { chromium } from 'playwright';

const arg = process.argv[2];
if (!arg) {
  console.error('site.mjs: a base URL is required, e.g. https://korczis.github.io/maze-rs/');
  process.exit(2);
}
const base = new URL(arg.endsWith('/') ? arg : `${arg}/`);
const findings = [];
const fail = (what) => findings.push(what);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  page.on('console', (m) => { if (m.type() === 'error') fail(`console error: ${m.text()}`); });
  page.on('pageerror', (e) => fail(`page error: ${e.message}`));
  page.on('requestfailed', (r) => fail(`request failed: ${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => {
    if (r.url().startsWith(base.href) && r.status() >= 400) fail(`${r.url()} answered ${r.status()}`);
  });

  const res = await page.goto(base.href, { waitUntil: 'load' });
  if (!res || res.status() !== 200) throw new Error(`home answered ${res ? res.status() : 'nothing'}`);

  const maze = await page.evaluate(() => (typeof maze === 'object' && maze
    ? { x: maze.x, y: maze.y, links: Array.isArray(maze.links) ? maze.links.length : -1 }
    : null));
  if (!maze || !(maze.x > 0 && maze.y > 0 && maze.links > 0)) {
    fail(`js/maze.js defines no maze: ${JSON.stringify(maze)}`);
  } else {
    // Count the pixels the maze painted: the canvas background is red, cells and passages are not.
    const drawn = await page.evaluate(() => {
      const c = document.getElementById('canvas');
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let cells = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] && !(data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60)) cells += 1;
      }
      return { width: c.width, height: c.height, cells };
    });
    if (drawn.width < maze.x || drawn.height < maze.y) {
      fail(`canvas ${drawn.width}x${drawn.height} is smaller than the ${maze.x}x${maze.y} maze`);
    }
    // At least one pixel per cell: an empty or half-drawn maze fails.
    if (drawn.cells < maze.x * maze.y) {
      fail(`the canvas painted ${drawn.cells} cell pixels for ${maze.x * maze.y} cells`);
    }
  }
  await page.close();

  const missing = await (await browser.newPage()).goto(new URL('no-such-page.html', base).href);
  if (!missing || missing.status() !== 404) fail(`no-such-page.html answered ${missing?.status()}`);
} catch (e) {
  fail(`check aborted: ${e.message}`);
} finally {
  await browser.close();
}

if (findings.length) {
  console.log(`FAIL ${findings.length} finding(s) on ${base.href}`);
  for (const f of findings) console.log(`  - ${f}`);
  process.exit(1);
}
console.log(`PASS ${base.href}: the maze is defined and drawn`);
