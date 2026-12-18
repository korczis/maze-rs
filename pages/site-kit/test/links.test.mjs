// links.mjs: the gate. A positive control (the bare fixture after seo.mjs passes), the broken
// fixture's planted defects found exactly, and one negative control per check: a passing site
// with one thing broken must fail on that check, naming the file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CHECKS, check, fileOf, internal, main } from '../links.mjs';
import { apply } from '../seo.mjs';
import { RAW, cfgOf, copy, read, sink, write } from './helpers.mjs';

const SITE = 'https://example.github.io/kit/';
const cfg = cfgOf('bare', { og: { format: 'svg' } });

/** A copy of the bare fixture after seo.mjs: it passes the gate. */
function passing() {
  const dir = copy('bare');
  apply(dir, cfg);
  return dir;
}

/** Edits file `f` of `dir` with `fn`. */
const edit = (dir, f, fn) => fs.writeFileSync(path.join(dir, f), fn(read(dir, f)));

/** The findings of `dir` as [check, file, what]. */
const findings = (dir, c = cfg) => check(dir, c).findings.map((f) => [f.check, f.file, f.what]);

test('positive control: the bare fixture after seo.mjs has no finding', () => {
  const r = check(passing(), cfg);
  assert.deepEqual(r.findings, []);
  assert.equal(r.pages, 6);
  assert.equal(r.skipped.length, 1);
});

test('broken: exactly the planted defects, and none of the links that are fine', () => {
  const dir = copy('broken');
  const c = cfgOf('broken');
  apply(dir, c);
  assert.deepEqual(findings(dir, c), [
    ['fragment', 'docs/index.html', '../#docs names no #docs on index.html'],
    ['link', 'index.html', 'missing/ names no file of the site'],
    ['fragment', 'index.html', 'docs/#nope names no #nope on docs/index.html'],
    ['fragment', 'index.html', 'href="#" is a dead link'],
    ['link', 'index.html', 'img/missing.png names no file of the site'],
    ['orphan', 'lost/index.html', 'not reachable by links from the landing'],
  ]);
  const skip = cfgOf('broken', { gate: { skip: [
    { check: 'orphan', because: 'lost/ is reached from a search form' }] } });
  const r = check(dir, skip);
  assert.equal(r.findings.some((f) => f.check === 'orphan'), false);
  assert.deepEqual(r.exempt, [{ check: 'orphan', because: 'lost/ is reached from a search form' }]);
  assert.throws(() => check(dir, cfgOf('broken', { gate: { skip: [
    { check: 'nope', because: 'x' }] } })), /gate.skip: no check 'nope'/);
  assert.ok(CHECKS.includes('404'));
});

test('negative controls: canonical, og tags and the card', () => {
  const cases = [
    ['canonical', 'about/index.html', (h) => h.replace(/<link rel="canonical"[^>]*>/, ''),
      '0 canonical links'],
    ['canonical', 'about/index.html', (h) => h.replace(`href="${SITE}about/"`,
      `href="${SITE}docs/"`), `canonical ${SITE}docs/, not ${SITE}about/`],
    ['og', 'about/index.html', (h) => h.replace(/<meta name="twitter:card"[^>]*>/, ''),
      'no twitter:card'],
    ['og', 'about/index.html', (h) => h.replace(`content="${SITE}og/about.svg"`,
      'content="og/about.svg"'), 'og:image og/about.svg is not absolute'],
    ['card', 'about/index.html', (h) => h.replace(`${SITE}og/about.svg`, `${SITE}og/none.svg`),
      `og:image ${SITE}og/none.svg is no file of the site`],
  ];
  for (const [id, file, fn, what] of cases) {
    const dir = passing();
    edit(dir, file, fn);
    assert.deepEqual(findings(dir).filter(([c]) => c === id), [[id, file, what]], what);
  }
  const dir = passing();
  write(dir, { 'og/about.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
    'og/docs.png': Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
      Buffer.from([0, 0, 0, 100, 0, 0, 0, 100])]), 'og/other.jpg': 'jpeg' });
  edit(dir, 'docs/index.html', (h) => h.replace(`${SITE}og/docs.svg`, `${SITE}og/docs.png`));
  edit(dir, 'docs/guide.html', (h) => h.replace(`${SITE}og/docs-guide.svg`, `${SITE}og/other.jpg`));
  edit(dir, 'blog/2026/hello/index.html', (h) => h.replace(`${SITE}og/blog-2026-hello.svg`,
    'https://cdn.example.com/card.png'));
  assert.deepEqual(findings(dir), [
    ['card', 'about/index.html', 'og:image og/about.svg is not a 1200x630 card'],
    ['card', 'docs/index.html', 'og:image og/docs.png is not a 1200x630 card'],
  ]);
});

test('negative controls: JSON-LD and breadcrumbs', () => {
  let dir = passing();
  edit(dir, 'about/index.html', (h) => h.replace('{"@context"', '{"@context":,'));
  assert.deepEqual(findings(dir).map(([c, f]) => [c, f]), [['jsonld', 'about/index.html'],
    ['jsonld', 'about/index.html'], ['breadcrumb', 'about/index.html']]);
  dir = passing();
  edit(dir, 'about/index.html', (h) => h.replace('"@type":"BreadcrumbList"', '"@type":"Thing"'));
  assert.deepEqual(findings(dir), [['breadcrumb', 'about/index.html',
    'no BreadcrumbList with items']]);
  dir = passing();
  edit(dir, 'index.html', (h) => h.replace(/<script type="application\/ld\+json">.*<\/script>/,
    '<script type="application/ld+json">{"name":"no type"}</script>'));
  assert.deepEqual(findings(dir), [['jsonld', 'index.html', 'no JSON-LD with @context and @type']]);
});

test('negative controls: title, description, lang, h1 and noindex', () => {
  const cases = [
    ['title', (h) => h.replace(/(<title>[^<]*<\/title>)/, '$1$1'), '2 <title> elements'],
    ['title', (h) => h.replace(/<title>[^<]*<\/title>/, `<title>${'x'.repeat(70)}</title>`),
      'title of 70 characters'],
    ['description', (h) => h.replace(/<meta name="description"[^>]*>/, ''),
      '0 meta descriptions'],
    ['description', (h) => h.replace(/(<meta name="description" content=")[^"]*/, '$1Short'),
      'description of 5 characters'],
    ['lang', (h) => h.replace(' lang="en"', ''), 'no <html lang>'],
    ['h1', (h) => h.replace('</main>', '<h1>Again</h1></main>'), '2 <h1> elements'],
  ];
  for (const [id, fn, what] of cases) {
    const dir = passing();
    edit(dir, 'about/index.html', fn);
    assert.deepEqual(findings(dir), [[id, 'about/index.html', what]], what);
  }
  const dir = passing();
  edit(dir, 'about/index.html', (h) => h.replace('index, follow, max-image-preview:large',
    'noindex'));
  assert.deepEqual(findings(dir), [['noindex', 'about/index.html', 'robots says noindex'],
    ['sitemap', 'sitemap.xml', `${SITE}about/ is no indexable page`]]);
});

test('negative controls: sitemap, robots, llms.txt and 404', () => {
  const cases = [
    [(d) => fs.rmSync(path.join(d, 'sitemap.xml')), [
      ['link', '404.html', '/kit/sitemap.xml names no file of the site'],
      ['sitemap', 'sitemap.xml', 'missing']]],
    [(d) => edit(d, 'sitemap.xml', (x) => x.replace(`<url><loc>${SITE}about/</loc></url>`,
      '<url><loc>https://elsewhere.org/about/</loc></url>')),
    [['sitemap', 'sitemap.xml', 'https://elsewhere.org/about/ is not on ' + SITE],
      ['sitemap', 'sitemap.xml', `${SITE}about/ is not listed`]]],
    [(d) => fs.rmSync(path.join(d, 'robots.txt')), [['robots', 'robots.txt', 'missing']]],
    [(d) => write(d, { 'robots.txt': 'User-agent: *\n' }),
      [['robots', 'robots.txt', `no "Sitemap: ${SITE}sitemap.xml" line`]]],
    [(d) => write(d, { 'llms.txt': '  \n' }), [['llms', 'llms.txt', 'missing or empty']]],
    [(d) => fs.rmSync(path.join(d, '404.html')), [['404', '404.html', 'missing']]],
    [(d) => edit(d, '404.html', (x) => x.replaceAll('href="/kit/"', 'href="/elsewhere/"')),
      [['404', '404.html', 'does not link to the landing']]],
  ];
  for (const [fn, want] of cases) {
    const dir = passing();
    fn(dir);
    assert.deepEqual(findings(dir), want);
  }
});

test('no landing: every page is an orphan', () => {
  const dir = passing();
  fs.rmSync(path.join(dir, 'index.html'));
  const orphans = findings(dir).filter(([c]) => c === 'orphan').map(([, f]) => f);
  assert.deepEqual(orphans, ['index.html', 'about/index.html', 'blog/2026/hello/index.html',
    'docs/guide.html', 'docs/index.html']);
});

test('references: <base href>, a dead link only on <a>, escapes and schemes', () => {
  const dir = passing();
  edit(dir, 'docs/guide.html', (h) => h.replace('<head>', '<head><base href="/kit/">')
    .replace('</main>', '<a href="about/">About</a><a href="#install">Here</a>' +
      '<a href="%E0%A4%A">Bad escape</a><a href="http://[x">Bad URL</a>' +
      '<a href="tel:123">Call</a><link rel="x" href="#"></main>'));
  assert.deepEqual(findings(dir), [
    ['fragment', 'docs/guide.html', '#install names no #install on index.html'],
    ['link', 'docs/guide.html', '%E0%A4%A names no file of the site'],
  ]);
  const c = cfgOf('bare');
  assert.equal(internal(c, 'mailto:a@b.c', SITE), null);
  assert.equal(internal(c, 'http://[x', SITE), null);
  assert.equal(internal(c, '/other/', SITE), null);
  assert.equal(internal(c, 'https://example.org/kit/', SITE), null);
  assert.deepEqual(internal(c, '../a%20b/#x', `${SITE}docs/`), { rel: 'a b/', hash: 'x',
    bare: false });
  assert.equal(fileOf(dir, 'docs'), 'docs/index.html');
  assert.equal(fileOf(dir, 'docs/guide'), 'docs/guide.html');
  assert.equal(fileOf(dir, ''), 'index.html');
  assert.equal(fileOf(dir, 'nope/'), null);
});

test('main: exit 0 with the exemptions and skipped files listed, 1 with findings, 2 usage', () => {
  const dir = passing();
  const conf = copy();
  write(conf, { 'kit.json': JSON.stringify({ ...RAW.bare, gate: { skip: [
    { check: 'h1', because: 'the landing has its name in the logo' }] } }) });
  let out = sink();
  assert.equal(main([dir, '--config', path.join(conf, 'kit.json')], out, sink()), 0);
  assert.match(out.text, /skipped partials\/snippet.html: a fragment/);
  assert.match(out.text, /exempt h1: the landing has its name in the logo/);
  assert.match(out.text, /links: 6 pages pass/);
  const broken = copy('broken');
  write(conf, { 'b.json': JSON.stringify(RAW.broken) });
  apply(broken, cfgOf('broken'));
  const err = sink();
  assert.equal(main([broken, '--config', path.join(conf, 'b.json')], out = sink(), err), 1);
  assert.match(err.text, /links: 6 finding\(s\) over 4 pages:\n {2}docs\/index.html: /);
  assert.match(err.text, /\[orphan\]\n$/);
  const usage = sink();
  assert.equal(main([], sink(), usage), 2);
  assert.match(usage.text, /^usage: node links.mjs/);
  const missing = sink();
  assert.equal(main(['/no/such/dir', '--config', path.join(conf, 'b.json')], sink(), missing), 1);
  assert.match(missing.text, /^links: no directory/);
});
