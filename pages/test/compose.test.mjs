// compose.mjs: the page is derived from the crate (generators, formats, the maze's size and
// passages), refuses sources it cannot read, and passes the site-kit SEO step and gate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  REPO, ROOT, compose, formatsOf, generatorsOf, landing, list, main, mazeOf,
} from '../compose.mjs';
import { config } from '../site-kit/core.mjs';
import { check } from '../site-kit/links.mjs';
import { apply } from '../site-kit/seo.mjs';

const tmp = () => fs.mkdtempSync(path.join(process.env.SITE_KIT_TMP ?? os.tmpdir(), 'compose-'));
const sink = () => ({ text: '', write(chunk) { this.text += chunk; return true; } });

test('mazeOf: size and passages, each passage counted once; anything else is refused', () => {
  const two = 'var maze = {"links":[[[0,0],[1,0]],[[1,0],[0,0]]],"x":2,"y":1};\nfunction f() {}';
  assert.deepEqual(mazeOf(two), { x: 2, y: 1, passages: 1 });
  assert.throws(() => mazeOf('const maze = {};'), /first line is not/);
  // The maze the page draws is perfect: cells - 1 passages.
  const real = mazeOf(fs.readFileSync(path.join(ROOT, 'pages/src/maze.js'), 'utf8'));
  assert.equal(real.passages, real.x * real.y - 1);
});

test('generatorsOf and formatsOf read the crate; a generator without its doc line is refused',
  () => {
    const generators = generatorsOf(path.join(ROOT, 'src/generator'));
    assert.ok(generators.length >= 4);
    for (const g of generators) {
      assert.match(g.file, /^[a-z_]+\.rs$/);
      assert.notEqual(g.file, 'mod.rs');
      assert.ok(g.name && g.text.length > 10, g.file);
    }
    assert.deepEqual(formatsOf(path.join(ROOT, 'src/output')), ['ASCII', 'JSON', 'PNG']);
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'mod.rs'), '');
    fs.writeFileSync(path.join(dir, 'odd.rs'), '// no module doc\n');
    assert.throws(() => generatorsOf(dir), /odd\.rs: no "\/\/! Name: description" line/);
  });

test('list joins with commas and "and"', () => {
  assert.equal(list([]), '');
  assert.equal(list(['a']), 'a');
  assert.equal(list(['a', 'b']), 'a and b');
  assert.equal(list(['a', 'b', 'c']), 'a, b and c');
});

test('landing: every fact comes from its input, escaped, and every partial is filled', () => {
  const html = landing({
    maze: { x: 3, y: 2, passages: 5 },
    generators: [{ file: 'g.rs', name: 'G <1>', text: 'carves & links' }],
    formats: ['TXT'],
    commit: '0123456789abcdef',
  });
  assert.match(html, /^<!DOCTYPE html>\n<html lang="en">/);
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
  assert.match(html, /<title>maze-rs: perfect mazes carved in Rust<\/title>/);
  assert.match(html, /1 generators, TXT output/);
  assert.match(html, /6 cells and 5 passages/);
  assert.match(html, /aria-label="A 3 by 2 maze/);
  assert.match(html, /G &lt;1&gt;/);
  assert.match(html, /carves &amp; links/);
  assert.match(html, new RegExp(`href="${REPO}/blob/master/src/generator/g\\.rs"`));
  assert.match(html, new RegExp(`href="${REPO}/commit/0123456789abcdef">0123456</a>`));
  assert.match(html, /<script defer src="js\/maze\.js"><\/script>/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.doesNotMatch(html, /\{\{|site-kit:doc|undefined/);
});

test('compose writes the landing, which passes the site-kit SEO step and gate', () => {
  const out = tmp();
  const page = compose(out, 'abc1234def');
  assert.equal(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), page);
  // The files pages/build.sh adds beside it.
  for (const f of ['assets/site.css', 'assets/flowbite.min.js', 'assets/app.js', 'js/maze.js']) {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), '');
  }
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'pages/site-kit.json'), 'utf8'));
  const cfg = config({ ...raw, og: { ...raw.og, format: 'svg' } });
  apply(out, cfg);
  assert.deepEqual(check(out, cfg).findings, []);
  const built = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(built, /<link rel="canonical" href="https:\/\/korczis\.github\.io\/maze-rs\/">/);
  for (const f of ['sitemap.xml', 'robots.txt', 'llms.txt', '404.html']) {
    assert.ok(fs.existsSync(path.join(out, f)), f);
  }
});

test('the command line: usage without an out dir, the page with one', () => {
  const err = sink();
  assert.equal(main([], err), 2);
  assert.match(err.text, /usage/);
  const out = tmp();
  assert.equal(main([out]), 0);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'),
    new RegExp(`${REPO}/commit/master">master</a>`));
});
