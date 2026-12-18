// core.mjs: the config, discovery and the HTML helpers both tools share.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  KitError, anchorsOf, attrs, cli, clip, config, decode, discover, esc, files, flat, glob, h1sOf,
  hasType, headOf, humanize, keyOf, ldNodes, ldOf, length, linksOf, metaOf, metas, noindex,
  robotsOf, routeOf, setAttr, strip, textOf, titlesOf, urlOf,
} from '../core.mjs';
import { RAW, copy, write } from './helpers.mjs';

const ok = RAW.bare;

test('config fills the defaults and resolves the 404 template against the config dir', () => {
  const c = config({ ...ok, notFound: { template: 't/404.html', stylesheet: 'a.css' },
    og: { dir: '/cards/' }, gate: { skip: [{ check: 'h1', because: 'a landing without one' }] },
    viewport: false, twitter: '@kit', commit: 'abc' }, '/base');
  assert.equal(c.site, 'https://example.github.io/kit/');
  assert.equal(c.origin, 'https://example.github.io');
  assert.equal(c.base, '/kit/');
  assert.equal(c.lang, 'en');
  assert.equal(c.locale, 'en_US');
  assert.equal(c.og.dir, 'cards');
  assert.equal(c.og.format, 'auto');
  assert.equal(c.notFound.template, path.resolve('/base', 't/404.html'));
  assert.equal(c.notFound.stylesheet, 'a.css');
  assert.equal(c.viewport, false);
  assert.deepEqual(c.gate.skip, [{ check: 'h1', because: 'a landing without one' }]);
  assert.equal(c.types[0].re.test('blog/2026/x.html'), true);
  const d = config(ok);
  assert.equal(d.notFound.template, '');
  assert.equal(d.viewport, true);
  assert.equal(d.llms.intro, '');
});

test('config refuses what it cannot use, each with its reason', () => {
  const bad = [
    [{ ...ok, nope: 1 }, /unknown key 'nope'/],
    [{ ...ok, site: 'not a url' }, /not an absolute URL/],
    [{ ...ok, site: undefined }, /site '' is not an absolute URL/],
    [{ ...ok, site: 'https://example.org/kit' }, /must be http\(s\), end with \//],
    [{ ...ok, site: 'ftp://example.org/' }, /must be http\(s\)/],
    [{ ...ok, site: 'https://example.org/?q=1' }, /no query/],
    [{ ...ok, name: '  ' }, /name is required/],
    [{ ...ok, description: 'Too short.' }, /description must be 50-170 characters, not 10/],
    [{ ...ok, og: { colour: 'red' } }, /unknown og.colour/],
    [{ ...ok, og: { format: 'gif' } }, /og.format must be auto, png, svg/],
    [{ ...ok, og: { accent: 'blue' } }, /og colour 'blue' is not #rrggbb/],
    [{ ...ok, types: [{ match: 'x/**', type: 'lowercase' }] }, /needs match and a schema.org/],
    [{ ...ok, types: [null] }, /types entry null/],
    [{ ...ok, gate: { skip: [{ check: 'h1' }] } }, /gate.skip entry .* needs check and because/],
    [{ ...ok, gate: { skip: [null] } }, /gate.skip entry null/],
  ];
  for (const [raw, re] of bad) assert.throws(() => config(raw), (e) => e instanceof KitError &&
    re.test(e.message), JSON.stringify(raw));
});

test('glob: ** spans directories, * and ? stay in one segment, the rest is literal', () => {
  assert.equal(glob('blog/**').test('blog/2026/a/index.html'), true);
  assert.equal(glob('**/draft.html').test('draft.html'), true);
  assert.equal(glob('**/draft.html').test('a/b/draft.html'), true);
  assert.equal(glob('docs/*.html').test('docs/a.html'), true);
  assert.equal(glob('docs/*.html').test('docs/a/b.html'), false);
  assert.equal(glob('v?.html').test('v1.html'), true);
  assert.equal(glob('a.b(c).html').test('a.b(c).html'), true);
  assert.equal(glob('a.b(c).html').test('aXb(c).html'), false);
});

test('clip cuts at a word, or hard when the word would lose more than half', () => {
  assert.equal(clip('short', 10), 'short');
  assert.equal(clip('one two three four five', 12), 'one two…');
  assert.equal(clip('ab ' + 'x'.repeat(40), 20), `ab ${'x'.repeat(16)}…`);
  assert.equal(length(clip('a'.repeat(100), 65)), 65);
  assert.equal(flat('  a \n b  '), 'a b');
  assert.equal(flat(undefined), '');
});

test('cli reads --config, a site-kit.json in the working directory, and overrides', () => {
  const dir = copy();
  write(dir, { 'cfg/kit.json': JSON.stringify(ok) });
  const a = cli(['site', '--config', path.join(dir, 'cfg/kit.json'), '--name', 'Other',
    '--lang', 'de', '--commit', 'c0ffee']);
  assert.equal(a.dir, 'site');
  assert.equal(a.cfg.name, 'Other');
  assert.equal(a.cfg.lang, 'de');
  assert.equal(a.cfg.commit, 'c0ffee');
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    assert.throws(() => cli(['site']), /site '' is not an absolute URL/);
    write(dir, { 'site-kit.json': JSON.stringify(ok) });
    assert.equal(cli(['site', '--description', ok.description]).cfg.site, ok.site);
  } finally {
    process.chdir(cwd);
  }
  assert.throws(() => cli([]), /usage/);
  assert.throws(() => cli(['a', 'b']), /usage/);
});

test('files skips dot directories and node_modules; discover sorts pages from the rest', () => {
  const dir = copy();
  write(dir, {
    'index.html': '<!doctype html><html><head></head><body></body></html>',
    'a/b.htm': '<html><head></head></html>',
    'frag.html': '<div>no html</div>',
    'go.html': '<html><head><meta http-equiv="Refresh" content="0; url=/"></head></html>',
    'drafts/x.html': '<html></html>',
    '.git/x.html': '<html></html>',
    'node_modules/x.html': '<html></html>',
    'style.css': '',
  });
  assert.deepEqual(files(dir), ['a/b.htm', 'drafts/x.html', 'frag.html', 'go.html', 'index.html',
    'style.css']);
  const { pages, skipped } = discover(dir, config({ ...ok, exclude: ['drafts/**'] }));
  assert.deepEqual(pages.map((p) => [p.file, p.route, p.notFound]), [
    ['a/b.htm', 'a/b.htm', false], ['index.html', '', false]]);
  assert.deepEqual(skipped, [
    { file: 'drafts/x.html', why: 'excluded by the config' },
    { file: 'frag.html', why: 'a fragment (no <html>)' },
    { file: 'go.html', why: 'a redirect' }]);
  fs.rmSync(dir, { recursive: true });
});

test('routes, URLs and keys', () => {
  assert.equal(routeOf('index.html'), '');
  assert.equal(routeOf('docs/index.html'), 'docs/');
  assert.equal(routeOf('docs/a.html'), 'docs/a.html');
  assert.equal(urlOf(config(ok), 'docs/'), 'https://example.github.io/kit/docs/');
  assert.equal(keyOf('https://x.org/a/index.html?q=1#h'), 'https://x.org/a/');
  assert.equal(humanize('getting-started_now.html'), 'Getting started now');
  assert.equal(humanize(''), '');
});

test('escaping and entities', () => {
  assert.equal(esc('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  assert.equal(decode('&amp;&lt;&gt;&quot;&apos;&nbsp;&#65;&#x42;&bogus;'), '&<>"\' AB&bogus;');
});

test('attributes: read in every quoting, set in place or added', () => {
  assert.deepEqual(attrs('<meta name="a" content=\'b c\' data-x=y async>'),
    { name: 'a', content: 'b c', 'data-x': 'y', async: '' });
  assert.deepEqual(attrs('<link rel=canonical href="x"/>'), { rel: 'canonical', href: 'x' });
  assert.equal(setAttr('<meta name="d" content="old">', 'content', 'n"ew'),
    '<meta name="d" content="n&quot;ew">');
  assert.equal(setAttr('<html>', 'lang', 'en'), '<html lang="en">');
  assert.equal(setAttr('<meta name="x" />', 'content', 'y'), '<meta name="x" content="y"/>');
});

test('reading a document: head, metas, links, titles, JSON-LD, text, h1s, anchors', () => {
  assert.deepEqual(headOf('<html><body></body></html>'), { head: '', start: -1, end: -1 });
  const html = [
    '<html><head><title> A  &amp; B </title><meta name="robots" content="noindex">',
    '<meta property="og:title" content="T"><link rel="Canonical alternate" href="c">',
    '<script type="application/ld+json">{"@graph":[{"@type":["A","B"],"x":{"@type":"C"}}]}',
    '</script><script type=application/ld+json>{bad</script></head>',
    '<body><h1 id="t">One <em>h1</em></h1><a name="n">x</a><span name="no"></span>',
    '<script>var x = "<h1>";</script><p>Text &amp; more</p></body></html>',
  ].join('');
  const { head } = headOf(html);
  assert.ok(head.startsWith('<title>'));
  const list = metas(head);
  assert.equal(metaOf(list, 'og:title')[0].content, 'T');
  assert.equal(robotsOf(list), 'noindex');
  assert.equal(noindex(robotsOf(list)), true);
  assert.equal(noindex('index, follow'), false);
  assert.equal(linksOf(head, 'canonical')[0].href, 'c');
  assert.deepEqual(titlesOf(head).map((t) => t.text), ['A & B']);
  const blocks = ldOf(html);
  assert.equal(blocks.length, 2);
  assert.match(blocks[1].error, /JSON/);
  const nodes = ldNodes(blocks[0].data);
  assert.equal(nodes.filter((n) => hasType(n, 'B')).length, 1);
  assert.equal(nodes.filter((n) => hasType(n, 'C')).length, 1);
  assert.equal(hasType({}, 'A'), false);
  assert.deepEqual(h1sOf(html), ['One h1']);
  assert.equal(textOf('<style>x{}</style><p>a <b>b</b></p>'), 'a b');
  assert.deepEqual([...anchorsOf(html)].sort(), ['n', 't']);
});

test('strip removes the kit block and the indentation it brought, nothing else', () => {
  const before = '<head>\n  <meta charset="utf-8">\n  </head>';
  const after = '<head>\n  <meta charset="utf-8">\n  <!-- site-kit:begin -->\n    <x>\n' +
    '  <!-- site-kit:end -->\n  </head>';
  assert.equal(strip(after), before);
  assert.equal(strip(before), before);
});
