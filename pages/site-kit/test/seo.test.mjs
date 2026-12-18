// seo.mjs: the post-build step over the three fixtures, its idempotency, its pieces and its CLI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { config, headOf, ldOf, ldNodes, metaOf, metas, strip, titlesOf } from '../core.mjs';
import { check } from '../links.mjs';
import { pngSize } from '../og.mjs';
import {
  additions, apply, baseTitle, emit, fitDescription, fitTitle, graph, llms, main, notFoundPage,
  read as readPage, robots, sitemap, typeLabel, typeOf,
} from '../seo.mjs';
import {
  CARDS, NEEDS_RENDERER, RAW, cfgOf, copy, read, sink, tree, write,
} from './helpers.mjs';

const head = (html) => headOf(html).head;
const meta = (html, key) => metaOf(metas(head(html)), key).map((m) => m.content);
const graphOf = (html) => ldOf(html).filter((b) => !b.error).flatMap((b) => ldNodes(b.data))
  .filter((n) => n['@type'] && n['@type'] !== 'ListItem');

test('bare: every page gets the whole head, the site its files, and the gate passes',
  { skip: NEEDS_RENDERER }, () => {
  const dir = copy('bare');
  const cfg = cfgOf('bare');
  const r = apply(dir, cfg);
  assert.equal(r.pages, 6);
  assert.equal(r.indexable, 5);
  assert.equal(r.format, 'png');
  assert.equal(r.cards, 5);
  assert.deepEqual(r.skipped, [{ file: 'partials/snippet.html', why: 'a fragment (no <html>)' }]);
  assert.deepEqual(r.warnings, []);

  const landing = read(dir, 'index.html');
  assert.match(landing, /<html lang="en">/);
  assert.deepEqual(titlesOf(head(landing)).map((t) => t.text),
    ['Kit Demo: A small demo site that site-kit brings to the owner\'s…']);
  assert.deepEqual(meta(landing, 'description'), [RAW.bare.description]);
  assert.match(landing, /<link rel="canonical" href="https:\/\/example.github.io\/kit\/">/);
  assert.deepEqual(meta(landing, 'og:type'), ['website']);
  assert.deepEqual(meta(landing, 'og:image'), ['https://example.github.io/kit/og/index.png']);
  const site = graphOf(landing);
  assert.deepEqual(site.map((n) => n['@type']), ['WebSite']);
  assert.equal(site[0]['@id'], 'https://example.github.io/kit/#website');

  // A page without a <head>: one is made, and its short description completed.
  const about = read(dir, 'about/index.html');
  assert.match(about, /<html lang="en">\n<head>\n<!-- site-kit:begin -->/);
  assert.deepEqual(titlesOf(head(about)).map((t) => t.text), ['About · Kit Demo']);
  assert.equal(meta(about, 'description')[0], `Who writes this. ${RAW.bare.description}`);

  // A <head> without its end tag; a title cut from a long h1; the type of its pattern.
  const guide = read(dir, 'docs/guide.html');
  assert.match(guide, /<!-- site-kit:end -->\n<\/head>\n<body>/);
  const title = titlesOf(head(guide))[0].text;
  assert.ok(title.length <= 65 && title.endsWith(' · Kit Demo'), title);
  assert.deepEqual(meta(guide, 'og:type'), ['article']);
  const [article, crumbs] = graphOf(guide);
  assert.equal(article['@type'], 'TechArticle');
  assert.ok(article.headline);
  assert.deepEqual(crumbs.itemListElement.map((i) => i.name),
    ['Kit Demo', 'Documentation', article.name]);

  // A section without a page of its own is left out of the trail.
  const post = graphOf(read(dir, 'blog/2026/hello/index.html'));
  assert.equal(post[0]['@type'], 'BlogPosting');
  assert.deepEqual(post.find((n) => n['@type'] === 'BreadcrumbList').itemListElement
    .map((i) => i.item), ['https://example.github.io/kit/',
    'https://example.github.io/kit/blog/2026/hello/']);

  // The viewport and lang the page had are kept, not doubled.
  const docs = read(dir, 'docs/index.html');
  assert.equal(meta(docs, 'viewport').length, 1);
  assert.equal((docs.match(/lang=/g) ?? []).length, 1);

  assert.deepEqual(pngSize(fs.readFileSync(path.join(dir, 'og/docs-guide.png'))),
    { width: 1200, height: 630 });
  assert.match(read(dir, 'og/docs-guide.svg'), /Tech article/);
  assert.equal(read(dir, 'sitemap.xml').split('<loc>').length - 1, 5);
  assert.match(read(dir, 'sitemap.xml'), /<url><loc>https:\/\/example.github.io\/kit\/<\/loc>/);
  assert.equal(read(dir, 'robots.txt'),
    'User-agent: *\nAllow: /\n\nSitemap: https://example.github.io/kit/sitemap.xml\n');
  const text = read(dir, 'llms.txt');
  assert.match(text, /^# Kit Demo\n\n> A small demo site/);
  assert.match(text, /## Documentation\n\n- \[Documentation\].*\n- \[Getting started/);
  assert.match(text, /## Blog\n/);
  const notFound = read(dir, '404.html');
  assert.match(notFound, /<a href="\/kit\/"/);
  assert.match(notFound, /<style>/);
  assert.deepEqual(meta(notFound, 'robots'), ['noindex, follow']);
  assert.equal(meta(notFound, 'og:title').length, 0);
  assert.doesNotMatch(notFound, /rel="canonical"/);

  assert.deepEqual(check(dir, cfg).findings, []);
});

test('idempotent: a second run changes no byte, and --check agrees', () => {
  for (const name of ['bare', 'partial', 'broken']) {
    const dir = copy(name);
    const cfg = cfgOf(name);
    const first = apply(dir, cfg);
    assert.ok(first.changed.length > 0, name);
    const after = tree(dir);
    const second = apply(dir, cfg);
    assert.deepEqual(second.changed, [], name);
    assert.deepEqual(tree(dir), after, name);
    assert.deepEqual(apply(dir, cfg, { write: false }).changed, [], name);
  }
});

test('partial: own tags kept and repaired in place, nothing doubled, own files respected', () => {
  const dir = copy('partial');
  const cfg = cfgOf('partial');
  const r = apply(dir, cfg);
  assert.deepEqual(r.skipped, [
    { file: 'drafts/wip.html', why: 'excluded by the config' },
    { file: 'old/index.html', why: 'a redirect' }]);
  assert.equal(r.warnings.length, 2);
  assert.match(r.warnings[0], /bad-ld.html: its own JSON-LD does not parse/);
  assert.match(r.warnings[1], /mirror\/index.html: canonical names https:\/\/example.org\/docs\//);
  assert.equal(r.format, 'svg');

  const landing = read(dir, 'index.html');
  assert.match(landing, /<html lang="cs">/);
  assert.match(landing, /<title>Partial · Partial Kit<\/title>/);
  assert.equal(meta(landing, 'description')[0], `Too short. ${RAW.partial.description}`);
  assert.match(landing, /<link rel="canonical" href="https:\/\/example.org\/">/);
  assert.deepEqual(meta(landing, 'og:image'), ['https://example.org/img/og.jpg']);
  assert.deepEqual(meta(landing, 'twitter:image'), ['https://example.org/img/og.jpg']);
  assert.deepEqual(meta(landing, 'twitter:card'), ['summary']);
  assert.equal(meta(landing, 'og:image:width').length, 0);
  assert.equal(graphOf(landing).filter((n) => n['@type'] === 'WebSite').length, 1);
  assert.equal(fs.existsSync(path.join(dir, 'og/index.svg')), false);

  const docs = read(dir, 'docs/index.html');
  assert.equal(titlesOf(head(docs))[0].text.length <= 65, true);
  assert.match(docs, /<link rel="canonical" href="https:\/\/example.org\/docs\/">/);
  assert.deepEqual(meta(docs, 'og:url'), ['https://example.org/docs/']);
  assert.equal(graphOf(docs).filter((n) => n['@type'] === 'BreadcrumbList').length, 1);

  const dup = read(dir, 'docs/dup.html');
  assert.equal(titlesOf(head(dup)).length, 1);
  assert.equal(meta(dup, 'description').length, 1);
  assert.equal((dup.match(/rel="canonical"/g) ?? []).length, 1);
  assert.deepEqual(meta(dup, 'og:title'), ['An own OpenGraph title']);

  assert.match(read(dir, 'mirror/index.html'), /href="https:\/\/example.org\/docs\/"/);
  assert.deepEqual(meta(read(dir, 'hidden/index.html'), 'robots'), ['noindex']);
  assert.match(read(dir, 'docs/bad-ld.html'), /"@type": <\/script>/);
  assert.equal(read(dir, 'drafts/wip.html'), fs.readFileSync(path.join(
    import.meta.dirname, 'fixtures/partial/drafts/wip.html'), 'utf8'));

  const map = read(dir, 'sitemap.xml');
  assert.match(map, /<loc>https:\/\/example.org\/docs\/<\/loc><lastmod>2026-11-30<\/lastmod>/);
  assert.doesNotMatch(map, /gone|mirror|hidden|404/);
  assert.equal(read(dir, 'robots.txt'),
    'User-agent: *\nDisallow: /drafts/\n\nSitemap: https://example.org/sitemap.xml\n');
  assert.match(read(dir, 'llms.txt'), /own llms.txt, which the kit keeps/);
  assert.match(read(dir, '404.html'), /<title>Not here · Partial Kit<\/title>/);

  assert.deepEqual(check(dir, cfg).findings.map((f) => [f.check, f.file]), [
    ['jsonld', 'docs/bad-ld.html'], ['noindex', 'hidden/index.html'],
    ['canonical', 'mirror/index.html']]);
});

test('fitTitle and fitDescription keep, clip or complete, and are stable', () => {
  const cfg = cfgOf('bare');
  for (const t of ['Ten chars!', 'x'.repeat(65), 'A'.repeat(90), 'Short', '', 'Kit']) {
    const once = fitTitle(t, cfg);
    assert.ok(once.length >= 10 && once.length <= 65, `${t} -> ${once}`);
    assert.equal(fitTitle(once, cfg), once);
  }
  assert.equal(fitTitle('Ten chars!', cfg), 'Ten chars!');
  assert.equal(fitTitle('Short', cfg), 'Short · Kit Demo');
  assert.match(fitTitle('', cfg), /^Kit Demo: A small demo site .*…$/);
  const k = config({ ...RAW.bare, name: 'K' });
  assert.match(fitTitle('K', k), /^K: A small demo/);
  for (const d of [RAW.bare.description, 'w '.repeat(120), 'Short.', '']) {
    const once = fitDescription(d, cfg);
    assert.ok(once.length >= 50 && once.length <= 170, `${d} -> ${once}`);
    assert.equal(fitDescription(once, cfg), once);
  }
  assert.equal(fitDescription('', cfg), RAW.bare.description);
});

test('names and types', () => {
  assert.equal(baseTitle('Guide · Kit Demo', 'Kit Demo'), 'Guide');
  assert.equal(baseTitle('Guide | Kit Demo', 'Kit Demo'), 'Guide');
  assert.equal(baseTitle('Kit Demo', 'Kit Demo'), 'Kit Demo');
  assert.equal(baseTitle('', 'Kit (Demo)'), 'Kit (Demo)');
  assert.equal(typeLabel('TechArticle'), 'Tech article');
  const cfg = cfgOf('bare', { types: [{ match: 'index.html', type: 'SoftwareSourceCode' }] });
  assert.equal(typeOf(cfg, { file: 'index.html', route: '' }), 'SoftwareSourceCode');
  assert.equal(typeOf(cfgOf('bare'), { file: 'index.html', route: '' }), '');
  assert.equal(typeOf(cfgOf('bare'), { file: 'x.html', route: 'x.html' }), 'WebPage');
});

test('graph: the root gets its pattern type, never a second WebSite; article headlines', () => {
  const cfg = cfgOf('bare', { types: [{ match: 'index.html', type: 'SoftwareSourceCode' },
    { match: 'site.html', type: 'WebSite' }], jsonld: { website: { publisher: 'Kit' } } });
  const page = (file, route, html) => readPage({ file, route, html, notFound: false }, cfg);
  const root = page('index.html', '', '<html><head></head><body><h1>Kit</h1></body></html>');
  const g = graph(root, cfg, new Map());
  assert.deepEqual(g.map((n) => n['@type']), ['WebSite', 'SoftwareSourceCode']);
  assert.equal(g[0].publisher, 'Kit');
  assert.equal(g[1]['@id'], 'https://example.github.io/kit/#softwaresourcecode');
  const site = page('site.html', 'site.html', '<html><head></head><body></body></html>');
  assert.deepEqual(graph(site, cfg, new Map()).map((n) => n['@type']), ['BreadcrumbList']);
});

test('additions: no viewport when the config says so, a twitter handle when it gives one', () => {
  const cfg = cfgOf('bare', { viewport: false, twitter: '@kit' });
  const info = readPage({ file: 'a.html', route: 'a.html', notFound: false,
    html: '<html><head></head><body><h1>A page</h1></body></html>' }, cfg);
  const tags = additions(info, cfg, new Map(), 'https://example.github.io/kit/og/a.svg');
  assert.equal(tags.some((t) => t.includes('viewport')), false);
  assert.ok(tags.includes('<meta name="twitter:site" content="@kit">'));
  assert.ok(tags.includes('<meta property="og:image:type" content="image/svg+xml">'));
});

test('emit: nothing to add leaves the head as it is; an inline </head> gets no indentation', () => {
  const cfg = cfgOf('bare');
  const html = '<html lang="en"><head><title>Ten chars!</title></head><body></body></html>';
  const info = readPage({ file: 'x.html', route: 'x.html', html, notFound: false }, cfg);
  assert.equal(emit(info, [], info.head), html);
  const out = emit(info, ['<meta name="a" content="b">'], info.head);
  assert.equal(out, '<html lang="en"><head><title>Ten chars!</title>' +
    '<!-- site-kit:begin -->\n  <meta ' +
    'name="a" content="b">\n<!-- site-kit:end -->\n</head><body></body></html>');
  assert.equal(strip(out), html);
});

test('the 404 page: the site\'s template and stylesheet, and a refused unknown slot', () => {
  const dir = copy();
  write(dir, {
    'own.html': '<html lang="{{lang}}"><head>{{stylesheet}}</head><body>' +
      '<a href="{{home}}">{{name}}</a></body></html>',
    'bad.html': '<html>{{nope}}</html>',
  });
  const cfg = config({ ...RAW.bare, notFound: { template: 'own.html', stylesheet: 'site.css' } },
    dir);
  assert.equal(notFoundPage(cfg), '<html lang="en"><head><link rel="stylesheet" ' +
    'href="/kit/site.css"></head><body><a href="/kit/">Kit Demo</a></body></html>');
  const bad = config({ ...RAW.bare, notFound: { template: 'bad.html' } }, dir);
  assert.throws(() => notFoundPage(bad), /unknown slot \{\{nope\}\}/);
});

test('site files: lastmod from the page or the old sitemap; robots kept, appended, new', () => {
  const cfg = cfgOf('bare');
  const page = (route, extra = '') => readPage({ file: route ? `${route}index.html` : 'index.html',
    route, notFound: false,
    html: `<html><head>${extra}</head><body><h1>${route || 'Home'}</h1></body></html>` }, cfg);
  const infos = [page(''), page('a/', '<meta property="article:modified_time" ' +
    'content="2026-12-01T10:00:00Z">'), page('b/')];
  const previous = '<url><loc>https://example.github.io/kit/b/</loc><lastmod>2026-01-02</lastmod>' +
    '</url><url><loc>https://example.github.io/kit/a/</loc><lastmod>2020-01-01</lastmod></url>';
  const map = sitemap(infos, cfg, previous);
  assert.match(map, /kit\/a\/<\/loc><lastmod>2026-12-01<\/lastmod>/);
  assert.match(map, /kit\/b\/<\/loc><lastmod>2026-01-02<\/lastmod>/);
  assert.match(map, /kit\/<\/loc><\/url>/);
  const line = 'Sitemap: https://example.github.io/kit/sitemap.xml';
  assert.equal(robots(cfg, `User-agent: *\n${line}\n`), `User-agent: *\n${line}\n`);
  assert.equal(robots(cfg, 'User-agent: *\n\n\n'), `User-agent: *\n\n${line}\n`);
  assert.equal(robots(cfg, '  \n'), `User-agent: *\nAllow: /\n\n${line}\n`);
  const intro = config({ ...RAW.bare, llms: { intro: 'Read the guide first.' } });
  assert.match(llms(infos, intro), /> A small demo.*\n\nRead the guide first.\n\n## Pages/);
});

test('cards: a name taken by another route gets a hash; no renderer means SVG cards', () => {
  const dir = copy();
  const page = (title) => `<html><head><title>${title}</title></head><body><h1>${title}</h1>` +
    '</body></html>';
  write(dir, { 'index.html': page('Home of it all'), 'a/b/index.html': page('Section a b'),
    'a-b/index.html': page('Section a-b') });
  const cfg = cfgOf('bare', { og: { renderer: 'no-such-renderer-site-kit' } });
  const r = apply(dir, cfg);
  assert.equal(r.format, 'svg');
  const cards = fs.readdirSync(path.join(dir, 'og')).sort();
  assert.equal(cards.length, 3);
  assert.ok(cards.includes('a-b.svg'));
  assert.ok(cards.some((c) => /^a-b-[0-9a-f]{8}\.svg$/.test(c)));
  assert.match(read(dir, 'a/b/index.html'), /og\/a-b(-[0-9a-f]{8})?\.svg/);
});

test('cards: a stale or missing PNG is rendered again even when its SVG did not change',
  { skip: NEEDS_RENDERER }, () => {
  const png = copy('bare');
  apply(png, cfgOf('bare'));
  fs.rmSync(path.join(png, 'og/about.png'));
  assert.deepEqual(apply(png, cfgOf('bare')).changed, ['og/about.png']);
  assert.equal(fs.existsSync(path.join(png, 'og/about.png')), true);
});

test('apply refuses a directory that is not there', () => {
  assert.throws(() => apply('/no/such/site-kit/dir', cfgOf('bare')), /no directory/);
});

test('main: exit codes, --check, usage and errors', () => {
  const dir = copy('bare');
  const cfgDir = copy();
  write(cfgDir, { 'site-kit.json': JSON.stringify(RAW.bare), 'bad.json': '{"site":' });
  const conf = path.join(cfgDir, 'site-kit.json');
  let out = sink();
  let err = sink();
  assert.equal(main([dir, '--config', conf, '--check'], out, err), 1);
  assert.match(out.text, /would change index.html/);
  assert.match(out.text, /skipped partials\/snippet.html/);
  assert.equal(main([dir, '--config', conf], out = sink(), err), 0);
  assert.match(out.text, new RegExp(`seo: 6 pages \\(5 indexable\\), 5 ${CARDS} cards, ` +
    `${CARDS === 'png' ? 19 : 14} file\\(s\\) changed`));
  assert.equal(main([dir, '--config', conf, '--check'], out = sink(), err), 0);
  assert.match(out.text, /0 file\(s\) would change/);
  const p = copy('partial');
  write(cfgDir, { 'p.json': JSON.stringify(RAW.partial) });
  assert.equal(main([p, '--config', path.join(cfgDir, 'p.json')], sink(), err = sink()), 0);
  assert.match(err.text, /warning docs\/bad-ld.html/);
  assert.equal(main([], sink(), err = sink()), 2);
  assert.match(err.text, /^usage: node seo.mjs/);
  assert.equal(main([dir, '--nope'], sink(), err = sink()), 2);
  assert.equal(main([dir, '--config', path.join(cfgDir, 'bad.json')], sink(), err = sink()), 1);
  assert.match(err.text, /^seo: /);
  assert.equal(main(['/no/such/dir', '--config', conf], sink(), err = sink()), 1);
  assert.match(err.text, /seo: no directory/);
});
