// site-kit core: what seo.mjs (the post-build step) and links.mjs (the gate) share. The config
// and its validation, the discovery of a built site's pages, routes and URLs, and the small HTML
// reading and writing helpers. Node only, no dependency: a built static site is the input, so
// Zola, Hugo, Astro, Vite, Cargo-built and hand-written sites all look the same here.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

/** Title and description limits, the site-audit skill's `seo.title` and `seo.description`. */
export const TITLE = { min: 10, max: 65 };
export const DESCRIPTION = { min: 50, max: 170 };
/** The kit's own head block; everything between the markers is rewritten on every run. */
export const BEGIN = '<!-- site-kit:begin -->';
export const END = '<!-- site-kit:end -->';
/** The line that marks an llms.txt as the kit's own (regenerated) rather than the site's. */
export const LLMS_MARK = 'Derived by site-kit from every page\'s title and description.';
/** Schema.org types whose pages are OpenGraph articles. */
export const ARTICLES = new Set([
  'Article', 'BlogPosting', 'NewsArticle', 'TechArticle', 'ScholarlyArticle', 'Report',
  'HowTo',
]);

const CONFIG_KEYS = new Set([
  'site', 'name', 'description', 'lang', 'locale', 'twitter', 'exclude', 'types', 'jsonld',
  'og', 'notFound', 'llms', 'viewport', 'gate', 'commit',
]);
const OG_KEYS = new Set(['dir', 'format', 'renderer', 'background', 'accent', 'label']);
const FORMATS = ['auto', 'png', 'svg'];

export class KitError extends Error {}

/** Throws a KitError: the CLIs print its message and exit 1 (2 for usage). */
export function refuse(reason) {
  throw new KitError(reason);
}

/** Code points, as the audit counts them. */
export const length = (s) => [...s].length;

/** Whitespace collapsed and trimmed. */
export const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Text cut at a word to at most `max` code points, ending in an ellipsis when cut. */
export function clip(text, max) {
  const t = flat(text);
  if (length(t) <= max) return t;
  const cut = [...t].slice(0, max - 1).join('');
  const word = cut.lastIndexOf(' ');
  // Cut at a word unless that loses more than half; a cut text stays within its range.
  return `${(word > max / 2 ? cut.slice(0, word) : cut).replace(/[\s,.;:–—-]+$/, '')}…`;
}

/** The config, validated, with every default filled in. `dir` resolves relative paths. */
export function config(raw = {}, dir = process.cwd()) {
  for (const key of Object.keys(raw)) {
    if (!CONFIG_KEYS.has(key)) refuse(`config: unknown key '${key}'`);
  }
  let site;
  try {
    site = new URL(raw.site);
  } catch {
    refuse(`config: site '${raw.site ?? ''}' is not an absolute URL`);
  }
  if (!/^https?:$/.test(site.protocol) || !site.pathname.endsWith('/') || site.search) {
    refuse(`config: site '${raw.site}' must be http(s), end with / and have no query`);
  }
  const name = flat(raw.name);
  if (!name) refuse('config: name is required');
  const description = flat(raw.description);
  const n = length(description);
  if (n < DESCRIPTION.min || n > DESCRIPTION.max) {
    refuse(`config: description must be ${DESCRIPTION.min}-${DESCRIPTION.max} characters, ` +
      `not ${n}`);
  }
  const og = { dir: 'og', format: 'auto', renderer: 'rsvg-convert', background: '#0b1a3a',
    accent: '#1d4ed8', label: '', ...raw.og };
  for (const key of Object.keys(og)) if (!OG_KEYS.has(key)) refuse(`config: unknown og.${key}`);
  if (!FORMATS.includes(og.format)) refuse(`config: og.format must be ${FORMATS.join(', ')}`);
  for (const c of [og.background, og.accent]) {
    if (!/^#[0-9a-f]{6}$/i.test(c)) refuse(`config: og colour '${c}' is not #rrggbb`);
  }
  og.dir = og.dir.replace(/^\/+|\/+$/g, '');
  const types = (raw.types ?? []).map((t) => {
    if (!t || typeof t.match !== 'string' || !/^[A-Z][A-Za-z]+$/.test(t.type ?? '')) {
      refuse(`config: types entry ${JSON.stringify(t)} needs match and a schema.org type`);
    }
    return { match: t.match, type: t.type, re: glob(t.match) };
  });
  const skip = (raw.gate?.skip ?? []).map((s) => {
    if (!s || !s.check || !flat(s.because)) {
      refuse(`config: gate.skip entry ${JSON.stringify(s)} needs check and because`);
    }
    return { check: s.check, because: flat(s.because) };
  });
  const notFound = raw.notFound ?? {};
  return {
    site: site.href,
    origin: site.origin,
    base: site.pathname,
    name,
    description,
    lang: raw.lang ?? 'en',
    locale: raw.locale ?? 'en_US',
    twitter: raw.twitter ?? '',
    exclude: (raw.exclude ?? []).map(glob),
    types,
    jsonld: { website: raw.jsonld?.website ?? {} },
    og,
    notFound: {
      template: notFound.template ? path.resolve(dir, notFound.template) : '',
      stylesheet: notFound.stylesheet ?? '',
    },
    llms: { intro: flat(raw.llms?.intro) },
    viewport: raw.viewport !== false,
    gate: { skip },
    commit: raw.commit ?? '',
  };
}

/** A glob over a site-relative file path: `**` any depth, `*` and `?` inside one segment. */
export function glob(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      const slash = pattern[i + 2] === '/';
      re += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** The command line of both tools: `<dir>` plus the config file and its overrides. */
export function cli(argv, extra = {}) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: 'string' },
      site: { type: 'string' },
      name: { type: 'string' },
      description: { type: 'string' },
      lang: { type: 'string' },
      commit: { type: 'string' },
      ...extra,
    },
  });
  if (positionals.length !== 1) refuse('usage');
  const file = values.config ?? (fs.existsSync('site-kit.json') ? 'site-kit.json' : '');
  const raw = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  for (const key of ['site', 'name', 'description', 'lang', 'commit']) {
    if (values[key] !== undefined) raw[key] = values[key];
  }
  const cfg = config(raw, file ? path.dirname(path.resolve(file)) : process.cwd());
  return { dir: positionals[0], cfg, values };
}

/** Every file under `dir` (relative, sorted), but dot-directories and node_modules. */
export function files(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...files(dir, r));
    else out.push(r);
  }
  return out.sort();
}

/** The route a page file serves: `docs/index.html` is `docs/`, `index.html` is ``. */
export const routeOf = (file) => (file === 'index.html' || file.endsWith('/index.html')
  ? file.slice(0, -'index.html'.length) : file);

/** The site's pages: every HTML document, but excluded, redirect and fragment files. */
export function discover(dir, cfg) {
  const pages = [];
  const skipped = [];
  for (const file of files(dir)) {
    if (!/\.html?$/i.test(file)) continue;
    const html = fs.readFileSync(path.join(dir, file), 'utf8');
    let why = '';
    if (cfg.exclude.some((re) => re.test(file))) why = 'excluded by the config';
    else if (!/<html[\s>]/i.test(html)) why = 'a fragment (no <html>)';
    else if (metas(html).some((m) => /^refresh$/i.test(m['http-equiv'] ?? ''))) why = 'a redirect';
    if (why) skipped.push({ file, why });
    else pages.push({ file, route: routeOf(file), html, notFound: file === '404.html' });
  }
  return { pages, skipped };
}

/** The canonical URL of a route. */
export const urlOf = (cfg, route) => `${cfg.site}${route}`;

/** A URL's key for comparing: no hash or query, `index.html` dropped, as the audit's keyOf. */
export function keyOf(u) {
  const x = new URL(u);
  x.hash = '';
  x.search = '';
  x.pathname = x.pathname.replace(/\/index\.html?$/i, '/');
  return x.href;
}

/** HTML escape for text and double-quoted attribute values. */
export const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The text of HTML entities. */
export const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return String.fromCodePoint(n);
  }
  return NAMED[e.toLowerCase()] ?? m;
});

/** The attributes of one start tag, names lowercased, values decoded. */
export function attrs(tag) {
  const out = {};
  const body = tag.replace(/^<[a-z0-9]+/i, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

/** A start tag with `name` set to `value` (added when absent). */
export function setAttr(tag, name, value) {
  const re = new RegExp(`(\\s${name}\\s*=\\s*)(?:"[^"]*"|'[^']*'|[^\\s>]+)`, 'i');
  if (re.test(tag)) return tag.replace(re, `$1"${esc(value)}"`);
  return tag.replace(/\s*\/?>$/, (end) => ` ${name}="${esc(value)}"${end.trim()}`);
}

/** The head of a document: its HTML and where it ends; '' when there is none. */
export function headOf(html) {
  const open = /<head\b[^>]*>/i.exec(html);
  const close = /<\/head\s*>/i.exec(html);
  if (!open || !close || close.index < open.index) return { head: '', start: -1, end: -1 };
  const start = open.index + open[0].length;
  return { head: html.slice(start, close.index), start, end: close.index };
}

/** Every <meta> of a document as its attributes, with the tag itself under `tag`. */
export const metas = (html) =>
  [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => ({ ...attrs(m[0]), tag: m[0] }));

/** The metas named `key` (by name or property). */
export const metaOf = (list, key) =>
  list.filter((m) => (m.name ?? m.property ?? '').toLowerCase() === key);

/** The <link>s whose rel has `rel`. */
export const linksOf = (html, rel) =>
  [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => ({ ...attrs(m[0]), tag: m[0] }))
    .filter((l) => (l.rel ?? '').toLowerCase().split(/\s+/).includes(rel));

/** The <title> elements: their tag and decoded text. */
export const titlesOf = (html) =>
  [...html.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)]
    .map((m) => ({ tag: m[0], text: flat(decode(m[1])) }));

/** The JSON-LD blocks: their tag, and the parsed data or the parse error. */
export function ldOf(html) {
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  return [...html.matchAll(re)].map((m) => {
    try {
      return { tag: m[0], data: JSON.parse(m[1]) };
    } catch (e) {
      return { tag: m[0], error: e.message };
    }
  });
}

/** Every object node of JSON-LD data, depth first. */
export function ldNodes(data) {
  const out = [];
  const visit = (x) => {
    if (Array.isArray(x)) x.forEach(visit);
    else if (x && typeof x === 'object') {
      out.push(x);
      Object.values(x).forEach(visit);
    }
  };
  visit(data);
  return out;
}

/** Whether a JSON-LD node has `type`. */
export const hasType = (node, type) => [].concat(node['@type'] ?? []).includes(type);

/** Visible text of an HTML fragment: no tags, scripts or styles, entities decoded. */
export const textOf = (html) => flat(decode(html
  .replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')));

/** The <h1> texts of a document. */
export const h1sOf = (html) =>
  [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map((m) => textOf(m[1]));

/** The id and a[name] anchors of a document. */
export function anchorsOf(html) {
  const out = new Set();
  for (const m of html.matchAll(/<[a-z][a-z0-9-]*\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (a.id) out.add(a.id);
    if (/^<a\b/i.test(m[0]) && a.name) out.add(a.name);
  }
  return out;
}

/** A document without the kit's own head block (and the indentation it brought). */
export const strip = (html) =>
  html.replace(new RegExp(`${BEGIN}[\\s\\S]*?${END}\\n[ \\t]*`, 'g'), '');

/** The robots directives of a document's metas. */
export const robotsOf = (list) => metaOf(list, 'robots').map((m) => m.content ?? '').join(', ');

/** Whether robots directives keep a page out of the index. */
export const noindex = (robots) => /\b(noindex|none)\b/i.test(robots);

/** A path segment as words: `getting-started.html` is `Getting started`. */
export function humanize(segment) {
  const words = segment.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : '';
}
