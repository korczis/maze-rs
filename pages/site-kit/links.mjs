// site-kit links: the build gate of a static site, the static mirror of the site-audit skill's
// SEO, site-file and link categories, run after seo.mjs and before deploy.
//
//   node links.mjs <built dir> [--config site-kit.json] [--site URL] ...
//
// It refuses (exit 1, every finding listed, `file: what [check]`) a site where
//   link       an internal href or src names no file of the site (a directory is its
//              index.html; `x` may be served as `x.html` or `x/index.html`, as on GitHub Pages)
//   fragment   a #fragment names no id or a[name] on its target page; `href="#"` is a dead link;
//              #top is any page's top; hash routes (#/x, #!x, #k=v) are client state, not ids
//   orphan     a page is not reachable by links from the landing (404.html excepted)
//   canonical  a page has not exactly one canonical, or it is not the page's own absolute URL
//   og         og:title, og:description, og:url, og:image (absolute) or twitter:card is missing
//   card       the og:image of the site is no file, or a PNG or SVG card is not 1200x630
//   jsonld     a JSON-LD block does not parse, or the page has none with @context and @type
//   breadcrumb a page below the landing has no BreadcrumbList with items
//   title, description, lang, h1, noindex
//              one <title> of 10-65 characters, one meta description of 50-170, <html lang>,
//              exactly one <h1>, no noindex but on the 404 page
//   sitemap    sitemap.xml is missing, names a URL off the site, or does not list exactly the
//              indexable pages
//   robots     robots.txt is missing or has no Sitemap: line naming sitemap.xml
//   llms       llms.txt is missing or empty
//   404        404.html is missing or does not link to the landing
// A check the config lists under gate.skip ({check, because}) is not judged; every run prints
// it with its reason. Exit 0 pass, 1 findings, 2 usage. Derived from the sig site's gate.
import fs from 'node:fs';
import path from 'node:path';
import {
  DESCRIPTION, TITLE, anchorsOf, attrs, cli, discover, h1sOf, hasType, headOf, keyOf, ldNodes,
  ldOf, length, linksOf, metaOf, metas, noindex, refuse, robotsOf, titlesOf, urlOf,
} from './core.mjs';
import { pngSize, svgSize } from './og.mjs';

export const CHECKS = [
  'link', 'fragment', 'orphan', 'canonical', 'og', 'card', 'jsonld', 'breadcrumb', 'title',
  'description', 'lang', 'h1', 'noindex', 'sitemap', 'robots', 'llms', '404',
];

const HASH_ROUTE = /^(?:[/!]|[^#]*=)/;

/** The file an internal URL path names, or null: `''` and `x/` are index.html. */
export function fileOf(dir, rel) {
  const candidates = rel === '' || rel.endsWith('/') ? [`${rel}index.html`]
    : [rel, `${rel}.html`, `${rel}/index.html`];
  return candidates.find((f) => {
    const p = path.join(dir, f);
    return fs.existsSync(p) && fs.statSync(p).isFile();
  }) ?? null;
}

/** The site-relative path of `ref` from the page at `from`, or null when it is not the site's. */
export function internal(cfg, ref, from) {
  if (/^(?:mailto|tel|data|javascript|blob|about):/i.test(ref)) return null;
  let u;
  try {
    u = new URL(ref, from);
  } catch {
    return null;
  }
  if (u.origin !== cfg.origin || !u.pathname.startsWith(cfg.base)) return null;
  let rel = u.pathname.slice(cfg.base.length);
  try {
    rel = decodeURIComponent(rel);
  } catch {
    // a malformed escape stays as written; fileOf then finds no such file
  }
  return { rel, hash: u.hash.slice(1), bare: ref.startsWith('#') || ref === '' };
}

/** The references of a document: [tag, attribute value] for every a, link, script, img, source,
 * iframe, video and audio, plus the <base href> its relative references resolve against. */
function references(html) {
  const out = [];
  for (const m of html.matchAll(/<(a|link|script|img|source|iframe|video|audio)\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const name = m[1].toLowerCase();
    const value = name === 'a' || name === 'link' ? a.href : a.src;
    if (value !== undefined) out.push({ tag: name, value: value.trim(), rel: a.rel ?? '' });
  }
  const base = /<base\b[^>]*>/i.exec(headOf(html).head);
  return { refs: out, base: base ? attrs(base[0]).href : undefined };
}

/** Every finding of the built site at `dir`; none is a pass. */
export function check(dir, cfg) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) refuse(`no directory ${dir}`);
  const skip = new Map(cfg.gate.skip.map((s) => [s.check, s.because]));
  for (const id of skip.keys()) if (!CHECKS.includes(id)) refuse(`gate.skip: no check '${id}'`);
  const findings = [];
  const find = (check, file, what) => {
    if (!skip.has(check)) findings.push({ check, file, what });
  };
  const { pages, skipped } = discover(dir, cfg);
  const html = new Map(pages.map((p) => [p.file, p]));
  const anchors = new Map();
  const anchorsAt = (file) => {
    if (!anchors.has(file)) anchors.set(file, anchorsOf(html.get(file).html));
    return anchors.get(file);
  };
  const edges = new Map(pages.map((p) => [p.file, new Set()]));
  const indexable = [];

  for (const page of pages) {
    const own = urlOf(cfg, page.route);
    const { refs, base } = references(page.html);
    // 404.html is served at any missing address, so it resolves against the site's root.
    const from = new URL(base ?? '', page.notFound ? cfg.site : own).href;
    for (const r of refs) {
      if (r.value === '#') {
        if (r.tag === 'a') find('fragment', page.file, 'href="#" is a dead link');
        continue;
      }
      const target = internal(cfg, r.value, from);
      if (!target) continue;
      const file = target.bare && !base ? page.file : fileOf(dir, target.rel);
      if (!file) {
        find('link', page.file, `${r.value} names no file of the site`);
        continue;
      }
      if (html.has(file) && file !== page.file) edges.get(page.file).add(file);
      const hash = target.hash;
      if (hash && hash !== 'top' && !HASH_ROUTE.test(hash) && html.has(file) &&
        !anchorsAt(file).has(hash)) {
        find('fragment', page.file, `${r.value} names no #${hash} on ${file}`);
      }
    }
    if (page.notFound) continue;
    const { head } = headOf(page.html);
    const list = metas(head);
    const hidden = noindex(robotsOf(list));
    if (hidden) find('noindex', page.file, 'robots says noindex');
    const titles = titlesOf(head);
    if (titles.length !== 1) find('title', page.file, `${titles.length} <title> elements`);
    else if (length(titles[0].text) < TITLE.min || length(titles[0].text) > TITLE.max) {
      find('title', page.file, `title of ${length(titles[0].text)} characters`);
    }
    const descriptions = metaOf(list, 'description');
    if (descriptions.length !== 1) {
      find('description', page.file, `${descriptions.length} meta descriptions`);
    } else {
      const n = length((descriptions[0].content ?? '').trim());
      if (n < DESCRIPTION.min || n > DESCRIPTION.max) {
        find('description', page.file, `description of ${n} characters`);
      }
    }
    if (!/<html\b[^>]*\slang\s*=\s*["']?[^\s"'>]/i.test(page.html)) {
      find('lang', page.file, 'no <html lang>');
    }
    const h1 = h1sOf(page.html).length;
    if (h1 !== 1) find('h1', page.file, `${h1} <h1> elements`);
    const canonical = linksOf(head, 'canonical');
    if (canonical.length !== 1) find('canonical', page.file, `${canonical.length} canonical links`);
    else if (keyOf(new URL(canonical[0].href ?? '', own).href) !== keyOf(own)) {
      find('canonical', page.file, `canonical ${canonical[0].href}, not ${own}`);
    } else if (!hidden) indexable.push(page);
    const first = (key) => (metaOf(list, key)[0]?.content ?? '').trim();
    const missing = ['og:title', 'og:description', 'og:url', 'og:image', 'twitter:card']
      .filter((k) => !first(k));
    if (missing.length) find('og', page.file, `no ${missing.join(', ')}`);
    const image = first('og:image');
    if (image) card(dir, cfg, page, image, find);
    const blocks = ldOf(page.html);
    for (const b of blocks.filter((x) => x.error)) {
      find('jsonld', page.file, `JSON-LD that does not parse: ${b.error}`);
    }
    const nodes = blocks.filter((b) => !b.error).flatMap((b) => ldNodes(b.data));
    const context = blocks.some((b) => !b.error && [].concat(b.data).some((d) => d?.['@context']));
    if (!context || !nodes.some((n) => n['@type'])) {
      find('jsonld', page.file, 'no JSON-LD with @context and @type');
    }
    if (page.route && !nodes.some((n) => hasType(n, 'BreadcrumbList') &&
      Array.isArray(n.itemListElement) && n.itemListElement.length)) {
      find('breadcrumb', page.file, 'no BreadcrumbList with items');
    }
  }

  // Reachability from the landing, as a crawler finds pages.
  const reached = new Set(html.has('index.html') ? ['index.html'] : []);
  if (!reached.size) find('orphan', 'index.html', 'no landing page');
  for (const queue = [...reached]; queue.length;) {
    for (const next of edges.get(queue.shift())) {
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  for (const page of pages) {
    if (!page.notFound && !reached.has(page.file)) {
      find('orphan', page.file, 'not reachable by links from the landing');
    }
  }
  siteFiles(dir, cfg, indexable, find);
  return { pages: pages.length, skipped, findings, exempt: cfg.gate.skip };
}

/** The og:image of a page: a file of the site, and a 1200x630 card when PNG or SVG. */
function card(dir, cfg, page, image, find) {
  if (!/^https?:\/\//i.test(image)) {
    find('og', page.file, `og:image ${image} is not absolute`);
    return;
  }
  const target = internal(cfg, image, cfg.site);
  if (!target) return;
  const file = fileOf(dir, target.rel);
  if (!file) {
    find('card', page.file, `og:image ${image} is no file of the site`);
    return;
  }
  const bytes = fs.readFileSync(path.join(dir, file));
  let size = 'any';
  if (/\.png$/i.test(file)) size = pngSize(bytes);
  else if (/\.svg$/i.test(file)) size = svgSize(bytes.toString('utf8'));
  if (size !== 'any' && (!size || size.width !== 1200 || size.height !== 630)) {
    find('card', page.file, `og:image ${file} is not a 1200x630 card`);
  }
}

/** sitemap.xml, robots.txt, llms.txt and 404.html. */
function siteFiles(dir, cfg, indexable, find) {
  const read = (f) => (fs.existsSync(path.join(dir, f))
    ? fs.readFileSync(path.join(dir, f), 'utf8') : undefined);
  const map = `${cfg.site}sitemap.xml`;
  const sitemap = read('sitemap.xml');
  if (sitemap === undefined) find('sitemap', 'sitemap.xml', 'missing');
  else {
    const locs = [...sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
    const want = new Set(indexable.map((p) => keyOf(urlOf(cfg, p.route))));
    const listed = new Set();
    for (const loc of locs) {
      if (!loc.startsWith(cfg.site)) {
        find('sitemap', 'sitemap.xml', `${loc} is not on ${cfg.site}`);
        continue;
      }
      listed.add(keyOf(loc));
      if (!want.has(keyOf(loc))) find('sitemap', 'sitemap.xml', `${loc} is no indexable page`);
    }
    for (const key of want) {
      if (!listed.has(key)) find('sitemap', 'sitemap.xml', `${key} is not listed`);
    }
  }
  const robots = read('robots.txt');
  if (robots === undefined) find('robots', 'robots.txt', 'missing');
  else if (![...robots.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].some((m) => m[1] === map)) {
    find('robots', 'robots.txt', `no "Sitemap: ${map}" line`);
  }
  if (!read('llms.txt')?.trim()) find('llms', 'llms.txt', 'missing or empty');
  const notFound = read('404.html');
  if (notFound === undefined) find('404', '404.html', 'missing');
  else {
    const home = references(notFound).refs.some((r) => {
      const t = r.tag === 'a' && !r.value.startsWith('#') && internal(cfg, r.value, cfg.site);
      return t && fileOf(dir, t.rel) === 'index.html';
    });
    if (!home) find('404', '404.html', 'does not link to the landing');
  }
}

/** The command line; returns the exit code. */
export function main(argv, out = process.stdout, err = process.stderr) {
  try {
    const { dir, cfg } = cli(argv);
    const { pages, skipped, findings, exempt } = check(dir, cfg);
    for (const s of skipped) out.write(`  skipped ${s.file}: ${s.why}\n`);
    for (const e of exempt) out.write(`  exempt ${e.check}: ${e.because}\n`);
    if (findings.length) {
      err.write(`links: ${findings.length} finding(s) over ${pages} pages:\n`);
      for (const f of findings) err.write(`  ${f.file}: ${f.what} [${f.check}]\n`);
      return 1;
    }
    out.write(`links: ${pages} pages pass: every internal link and fragment resolves, every ` +
      'page is reachable, has its canonical, card and JSON-LD; sitemap, robots, llms.txt and ' +
      '404 hold\n');
    return 0;
  } catch (e) {
    const usage = e.message === 'usage' || /^ERR_PARSE_ARGS/.test(e.code);
    err.write(usage
      ? 'usage: node links.mjs <built dir> [--config site-kit.json] [--site URL] [--name N] ' +
        '[--description D]\n'
      : `links: ${e.message}\n`);
    return usage ? 2 : 1;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
