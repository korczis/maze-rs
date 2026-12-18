// site-kit seo: the post-build step that brings any built static site to the owner's SEO bar.
//
//   node seo.mjs <built dir> [--config site-kit.json] [--site URL] [--name N]
//                [--description D] [--lang L] [--commit SHA] [--check]
//
// Per HTML page it adds what is missing and repairs what is wrong, never duplicating a tag the
// page already has: <html lang>, the viewport, one <title> of 10-65 characters, one meta
// description of 50-170, robots, one absolute canonical of the page itself, OpenGraph and
// Twitter tags with a per-page card (og.mjs), and JSON-LD: WebSite on the landing, a schema.org
// type per path pattern (config `types`, WebPage by default) and a BreadcrumbList derived from
// the path. The page's own tags stay where they are (repaired in place when invalid); what the
// kit adds sits in one block between <!-- site-kit:begin --> and <!-- site-kit:end -->, which
// every run removes and derives again. Then it writes sitemap.xml (exactly the indexable pages),
// robots.txt (or adds its Sitemap: line), llms.txt (unless the site wrote its own) and, when
// missing, 404.html from a template. Running it twice changes nothing; --check writes nothing
// and exits 1 when a run would change a file (for a site whose built files are committed).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARTICLES, BEGIN, DESCRIPTION, END, LLMS_MARK, TITLE, attrs, cli, clip, discover, esc, flat,
  h1sOf, hasType, headOf, humanize, keyOf, ldNodes, ldOf, length, linksOf, metaOf, metas,
  noindex, refuse, robotsOf, setAttr, strip, textOf, titlesOf, urlOf,
} from './core.mjs';
import { card, cardName, format, render } from './og.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SEP = ' · ';

/** A title within 10-65 characters: kept when it is, clipped when long, completed when short. */
export function fitTitle(title, cfg) {
  let t = flat(title);
  const n = length(t);
  if (n >= TITLE.min && n <= TITLE.max) return t;
  if (n > TITLE.max) return clip(t, TITLE.max);
  if (!t.includes(cfg.name)) t = t ? `${t}${SEP}${cfg.name}` : cfg.name;
  if (length(t) < TITLE.min) t = `${t}: ${cfg.description}`;
  return clip(t, TITLE.max);
}

/** A description within 50-170 characters: kept, clipped, or completed by the site's own. */
export function fitDescription(text, cfg) {
  const d = flat(text);
  const n = length(d);
  if (n >= DESCRIPTION.min && n <= DESCRIPTION.max) return d;
  if (n > DESCRIPTION.max) return clip(d, DESCRIPTION.max);
  return clip(`${d ? `${d.replace(/[.\s]*$/, '')}. ` : ''}${cfg.description}`, DESCRIPTION.max);
}

/** A title without the site's name after it (` · Name`, ` | Name`, ` - Name`). */
export function baseTitle(title, name) {
  const quoted = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return flat(title).replace(new RegExp(`\\s+[·|–—:-]\\s+${quoted}$`), '') || name;
}

/** The schema.org type of a page: the first matching config pattern, else the default. */
export const typeOf = (cfg, page) =>
  cfg.types.find((t) => t.re.test(page.file))?.type ?? (page.route ? 'WebPage' : '');

/** `TechArticle` is `Tech article`. */
export const typeLabel = (type) =>
  type.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ [A-Z]/g, (m) => m.toLowerCase());

/** JSON for a script element: `<` escaped, so no text can end the element. */
export const ldJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** The text of a document's first paragraph, in its <main> when it has one. */
function lead(html) {
  const main = /<main\b[\s\S]*?<\/main\s*>/i.exec(html)?.[0] ?? html;
  const paragraphs = [...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)].map((m) => textOf(m[1]));
  return paragraphs.find((p) => length(p) >= DESCRIPTION.min) ?? paragraphs.find(Boolean) ?? '';
}

/** A document whose <html> has a lang and which has a <head>. */
function prepare(html, cfg) {
  let out = html.replace(/<html\b[^>]*>/i, (tag) =>
    (/\slang\s*=/i.test(tag) ? tag : setAttr(tag, 'lang', cfg.lang)));
  if (headOf(out).start >= 0) return out;
  // No <head>, or one whose end tag was left out (HTML allows both): make it explicit.
  if (/<head\b[^>]*>/i.test(out)) {
    return out.replace(/<body\b|<\/html\s*>|$/i, (m) => `</head>\n${m}`);
  }
  return out.replace(/<html\b[^>]*>/i, (tag) => `${tag}\n<head>\n</head>`);
}

/** What a page says and what it lacks, read without the kit's block. */
export function read(page, cfg) {
  const html = prepare(strip(page.html), cfg);
  const { head } = headOf(html);
  const list = metas(head);
  const titles = titlesOf(head);
  const descriptions = metaOf(list, 'description');
  const h1 = h1sOf(html)[0] ?? '';
  const last = page.route.replace(/\/$/, '').split('/').pop();
  let fallback = h1 || humanize(last) || cfg.name;
  if (page.notFound) fallback = 'Page not found';
  const title = titles.length
    ? fitTitle(titles[0].text || fallback, cfg)
    : fitTitle(fallback.includes(cfg.name) ? fallback : `${clip(fallback, 45)}${SEP}${cfg.name}`,
      cfg);
  let description;
  if (descriptions.length) description = fitDescription(descriptions[0].content, cfg);
  else if (!page.route) description = cfg.description;
  else description = fitDescription(lead(html) || h1, cfg);
  const robots = robotsOf(list);
  const canonical = linksOf(head, 'canonical')[0]?.href;
  let canonicalUrl = urlOf(cfg, page.route);
  if (canonical !== undefined) {
    const resolved = new URL(canonical, urlOf(cfg, page.route)).href;
    if (new URL(resolved).origin === cfg.origin && keyOf(resolved) !== keyOf(canonicalUrl)) {
      canonicalUrl = resolved;
    }
  }
  const base = baseTitle(title, cfg.name);
  return {
    ...page,
    html,
    head,
    list,
    titles,
    title,
    description,
    robots,
    canonical: canonicalUrl,
    label: page.route ? clip(h1 || base, 80) : cfg.name,
    base,
    type: typeOf(cfg, page),
    indexable: !page.notFound && !noindex(robots) &&
      keyOf(canonicalUrl) === keyOf(urlOf(cfg, page.route)),
    blocks: ldOf(html),
  };
}

/** The head with its own tags repaired in place: one title, one description, one canonical, and
 * absolute og:url and image addresses. */
function repair(info, cfg) {
  const pageUrl = urlOf(cfg, info.route);
  const seen = { title: 0, description: 0, canonical: 0 };
  const absolute = (value) => new URL(value, pageUrl).href;
  return info.head
    .replace(/(\n[ \t]*)?<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, (m, lead0 = '') => {
      if (seen.title++) return '';
      if (info.titles[0].text === info.title) return m;
      const open = /^(?:\n[ \t]*)?(<title\b[^>]*>)/i.exec(m)[1];
      return `${lead0}${open}${esc(info.title)}</title>`;
    })
    .replace(/(\n[ \t]*)?<meta\b[^>]*>/gi, (m, lead0 = '') => {
      const tag = m.slice(lead0.length);
      const a = attrs(tag);
      const key = (a.name ?? a.property ?? '').toLowerCase();
      if (key === 'description') {
        if (seen.description++) return '';
        if (a.content === info.description) return m;
        return lead0 + setAttr(tag, 'content', info.description);
      }
      if (['og:url', 'og:image', 'og:image:url', 'twitter:image'].includes(key) && a.content) {
        const abs = absolute(a.content);
        return abs === a.content ? m : lead0 + setAttr(tag, 'content', abs);
      }
      return m;
    })
    .replace(/(\n[ \t]*)?<link\b[^>]*>/gi, (m, lead0 = '') => {
      const tag = m.slice(lead0.length);
      const a = attrs(tag);
      if (!(a.rel ?? '').toLowerCase().split(/\s+/).includes('canonical')) return m;
      if (seen.canonical++) return '';
      return a.href === info.canonical ? m : lead0 + setAttr(tag, 'href', info.canonical);
    });
}

/** The BreadcrumbList of a page: the landing, every ancestor that is a page, the page. */
function breadcrumbs(info, cfg, byRoute) {
  const crumbs = [[cfg.name, cfg.site]];
  const parts = info.route.replace(/\/$/, '').split('/');
  for (let i = 1; i < parts.length; i++) {
    const route = `${parts.slice(0, i).join('/')}/`;
    const anc = byRoute.get(route);
    if (anc) crumbs.push([anc.label, urlOf(cfg, route)]);
  }
  crumbs.push([info.label, urlOf(cfg, info.route)]);
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, item], i) => ({
      '@type': 'ListItem', position: i + 1, name, item,
    })),
  };
}

/** The kit's JSON-LD graph of a page: only the nodes the page's own JSON-LD lacks. */
export function graph(info, cfg, byRoute) {
  const nodes = info.blocks.filter((b) => !b.error).flatMap((b) => ldNodes(b.data));
  const has = (type) => nodes.some((n) => hasType(n, type));
  const out = [];
  const url = urlOf(cfg, info.route);
  if (!info.route && !has('WebSite')) {
    out.push({
      '@type': 'WebSite', '@id': `${cfg.site}#website`, url: cfg.site, name: cfg.name,
      description: cfg.description, inLanguage: cfg.lang, ...cfg.jsonld.website,
    });
  }
  if (info.type && info.type !== 'WebSite' && !has(info.type)) {
    const node = {
      '@type': info.type,
      '@id': info.route ? url : `${cfg.site}#${info.type.toLowerCase()}`,
      url,
      name: info.label,
      description: info.description,
      inLanguage: cfg.lang,
      isPartOf: { '@id': `${cfg.site}#website` },
    };
    if (ARTICLES.has(info.type)) node.headline = clip(info.base, 110);
    out.push(node);
  }
  if (info.route && !nodes.some((n) => hasType(n, 'BreadcrumbList') &&
    Array.isArray(n.itemListElement) && n.itemListElement.length)) {
    out.push(breadcrumbs(info, cfg, byRoute));
  }
  return out;
}

/** The tags the kit adds to a page's head; `image` is its card's URL, or '' when it has one. */
export function additions(info, cfg, byRoute, image) {
  const tags = [];
  const has = (key) => metaOf(info.list, key).length > 0;
  const meta = (attr, key, value) => `<meta ${attr}="${key}" content="${esc(value)}">`;
  const add = (attr, key, value) => {
    if (!has(key)) tags.push(meta(attr, key, value));
  };
  if (cfg.viewport) add('name', 'viewport', 'width=device-width, initial-scale=1');
  if (!info.titles.length) tags.push(`<title>${esc(info.title)}</title>`);
  add('name', 'description', info.description);
  const robots = info.notFound ? 'noindex, follow' : 'index, follow, max-image-preview:large';
  add('name', 'robots', robots);
  if (info.notFound) return tags;
  const url = info.canonical;
  if (!linksOf(info.head, 'canonical').length) {
    tags.push(`<link rel="canonical" href="${esc(url)}">`);
  }
  const ogType = !info.route || !ARTICLES.has(info.type) ? 'website' : 'article';
  const own = metaOf(info.list, 'og:image')[0]?.content;
  const picture = own ? new URL(own, url).href : image;
  const alt = `${info.base}, ${cfg.name}`;
  add('property', 'og:type', ogType);
  add('property', 'og:site_name', cfg.name);
  add('property', 'og:locale', cfg.locale);
  add('property', 'og:title', info.title);
  add('property', 'og:description', info.description);
  add('property', 'og:url', url);
  if (!own) {
    tags.push(meta('property', 'og:image', image));
    tags.push(meta('property', 'og:image:type', image.endsWith('.png') ? 'image/png'
      : 'image/svg+xml'));
    tags.push(meta('property', 'og:image:width', '1200'));
    tags.push(meta('property', 'og:image:height', '630'));
    add('property', 'og:image:alt', alt);
  }
  add('name', 'twitter:card', 'summary_large_image');
  if (cfg.twitter) add('name', 'twitter:site', cfg.twitter);
  add('name', 'twitter:title', info.title);
  add('name', 'twitter:description', info.description);
  add('name', 'twitter:image', picture);
  if (!own) add('name', 'twitter:image:alt', alt);
  const g = graph(info, cfg, byRoute);
  if (g.length) {
    tags.push(`<script type="application/ld+json">${
      ldJson({ '@context': 'https://schema.org', '@graph': g })}</script>`);
  }
  return tags;
}

/** The document with its head repaired and the kit's block before </head>. */
export function emit(info, tags, head) {
  const { start, end } = headOf(info.html);
  let html = info.html.slice(0, start) + head + info.html.slice(end);
  if (!tags.length) return html;
  const close = /<\/head\s*>/i.exec(html).index;
  const lineStart = html.lastIndexOf('\n', close - 1) + 1;
  const before = html.slice(lineStart, close);
  const ind0 = /^[ \t]*$/.test(before) ? before : '';
  const ind = `${ind0}  `;
  const block = `${BEGIN}\n${tags.map((t) => ind + t).join('\n')}\n${ind0}${END}\n${ind0}`;
  html = html.slice(0, close) + block + html.slice(close);
  return html;
}

/** The 404 page from the config's template, or the kit's. */
export function notFoundPage(cfg) {
  const file = cfg.notFound.template || path.join(HERE, 'templates', '404.html');
  const template = fs.readFileSync(file, 'utf8');
  const stylesheet = cfg.notFound.stylesheet
    ? `<link rel="stylesheet" href="${esc(cfg.base + cfg.notFound.stylesheet)}">`
    : `<style>${fs.readFileSync(path.join(HERE, 'templates', '404.css'), 'utf8').trim()}</style>`;
  const values = { lang: cfg.lang, name: esc(cfg.name), home: esc(cfg.base), stylesheet };
  const out = template.replace(/\{\{([a-z_]+)\}\}/g, (m, slot) => {
    if (!(slot in values)) refuse(`404 template ${file}: unknown slot {{${slot}}}`);
    return values[slot];
  });
  return out;
}

/** sitemap.xml: every indexable page, the landing first, with a lastmod it already had. */
export function sitemap(infos, cfg, previous = '') {
  const kept = new Map([...previous.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => [
    /<loc>([^<]+)<\/loc>/.exec(m[1])?.[1], /<lastmod>([^<]+)<\/lastmod>/.exec(m[1])?.[1],
  ]));
  const urls = infos.filter((i) => i.indexable).map((i) => {
    const loc = urlOf(cfg, i.route);
    const modified = metaOf(i.list, 'article:modified_time')[0]?.content?.slice(0, 10);
    const lastmod = modified || kept.get(loc);
    const mod = lastmod ? `<lastmod>${esc(lastmod)}</lastmod>` : '';
    return `  <url><loc>${esc(loc)}</loc>${mod}</url>`;
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', '']
    .join('\n');
}

/** robots.txt: the site's own with a Sitemap: line naming sitemap.xml, or a new one. */
export function robots(cfg, previous) {
  const map = `${cfg.site}sitemap.xml`;
  if (!previous?.trim()) return `User-agent: *\nAllow: /\n\nSitemap: ${map}\n`;
  const named = [...previous.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].some((m) => m[1] === map);
  if (named) return previous;
  return `${previous.replace(/\s*$/, '')}\n\nSitemap: ${map}\n`;
}

/** llms.txt: the site, then every indexable page by section, from titles and descriptions. */
export function llms(infos, cfg) {
  const pages = infos.filter((i) => i.indexable);
  const sections = new Map();
  for (const i of pages) {
    const top = i.route.includes('/') ? i.route.split('/')[0] : '';
    if (!sections.has(top)) sections.set(top, []);
    sections.get(top).push(i);
  }
  const lines = [`# ${cfg.name}`, '', `> ${cfg.description}`, ''];
  if (cfg.llms.intro) lines.push(cfg.llms.intro, '');
  const byRoute = new Map(pages.map((i) => [i.route, i]));
  for (const [top, list] of [...sections].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1
    : a.localeCompare(b)))) {
    const heading = top ? byRoute.get(`${top}/`)?.label ?? humanize(top) : 'Pages';
    lines.push(`## ${heading}`, '');
    for (const i of list) {
      lines.push(`- [${i.route ? i.base : cfg.name}](${urlOf(cfg, i.route)}): ${i.description}`);
    }
    lines.push('');
  }
  lines.push('## Optional', '', `- [Sitemap](${cfg.site}sitemap.xml)`, '', LLMS_MARK, '');
  return lines.join('\n');
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Brings the built site at `dir` to the bar; with `write: false` it only reports. */
export function apply(dir, cfg, { write = true } = {}) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) refuse(`no directory ${dir}`);
  const out = new Map();
  const at = (f) => path.join(dir, f);
  const existing = (f) => (fs.existsSync(at(f)) ? fs.readFileSync(at(f), 'utf8') : undefined);
  const warnings = [];
  const extra = [];
  if (existing('404.html') === undefined) {
    out.set('404.html', notFoundPage(cfg));
    extra.push({ file: '404.html', route: '404.html', html: out.get('404.html'), notFound: true });
  }
  const { pages, skipped } = discover(dir, cfg);
  const infos = [...pages, ...extra].sort((a, b) => a.route.localeCompare(b.route))
    .map((p) => read(p, cfg));
  const byRoute = new Map(infos.map((i) => [i.route, i]));
  const fmt = format(cfg.og);
  const names = new Set();
  const cards = [];
  for (const info of infos) {
    for (const b of info.blocks.filter((x) => x.error)) {
      warnings.push(`${info.file}: its own JSON-LD does not parse (${b.error})`);
    }
    if (!info.notFound && keyOf(info.canonical) !== keyOf(urlOf(cfg, info.route))) {
      warnings.push(`${info.file}: canonical names ${info.canonical}, so it is not in sitemap.xml`);
    }
    let image = '';
    if (!info.notFound && !metaOf(info.list, 'og:image').length) {
      let name = cardName(info.route);
      if (names.has(name)) name = `${name}-${sha(info.route).slice(0, 8)}`;
      names.add(name);
      image = `${cfg.site}${cfg.og.dir}/${name}.${fmt}`;
      cards.push({ name, svg: card({
        name: cfg.name,
        label: cfg.og.label || (info.route ? typeLabel(info.type) : 'Home'),
        title: info.route ? info.label : clip(cfg.description, 90),
        description: info.description,
        url: urlOf(cfg, info.route),
        commit: cfg.commit,
      }, cfg.og) });
    }
    out.set(info.file, emit(info, additions(info, cfg, byRoute, image), repair(info, cfg)));
  }
  out.set('sitemap.xml', sitemap(infos, cfg, existing('sitemap.xml')));
  out.set('robots.txt', robots(cfg, existing('robots.txt')));
  const ownLlms = existing('llms.txt');
  if (ownLlms === undefined || ownLlms.includes(LLMS_MARK)) out.set('llms.txt', llms(infos, cfg));
  const changed = [...out].filter(([f, text]) => existing(f) !== text).map(([f]) => f);
  const renders = [];
  for (const c of cards) {
    const svgFile = `${cfg.og.dir}/${c.name}.svg`;
    const pngFile = `${cfg.og.dir}/${c.name}.png`;
    const stale = existing(svgFile) !== c.svg;
    if (stale) changed.push(svgFile);
    if (fmt === 'png' && (stale || !fs.existsSync(at(pngFile)))) {
      changed.push(pngFile);
      renders.push(c);
    }
    out.set(svgFile, c.svg);
  }
  if (write) {
    for (const f of changed.filter((x) => out.has(x))) {
      fs.mkdirSync(path.dirname(at(f)), { recursive: true });
      fs.writeFileSync(at(f), out.get(f));
    }
    for (const c of renders) {
      fs.writeFileSync(at(`${cfg.og.dir}/${c.name}.png`), render(c.svg, cfg.og.renderer, c.name));
    }
  }
  return { pages: infos.length, skipped, changed: changed.sort(), format: fmt, cards: cards.length,
    warnings, indexable: infos.filter((i) => i.indexable).length };
}

/** The command line; returns the exit code. */
export function main(argv, out = process.stdout, err = process.stderr) {
  try {
    const { dir, cfg, values } = cli(argv, { check: { type: 'boolean' } });
    const r = apply(dir, cfg, { write: !values.check });
    for (const s of r.skipped) out.write(`  skipped ${s.file}: ${s.why}\n`);
    for (const w of r.warnings) err.write(`  warning ${w}\n`);
    for (const f of r.changed) out.write(`  ${values.check ? 'would change' : 'wrote'} ${f}\n`);
    out.write(`seo: ${r.pages} pages (${r.indexable} indexable), ${r.cards} ${r.format} cards, ` +
      `${r.changed.length} file(s) ${values.check ? 'would change' : 'changed'}\n`);
    return values.check && r.changed.length ? 1 : 0;
  } catch (e) {
    const usage = e.message === 'usage' || /^ERR_PARSE_ARGS/.test(e.code);
    err.write(usage
      ? 'usage: node seo.mjs <built dir> [--config site-kit.json] [--site URL] [--name N] ' +
        '[--description D] [--lang L] [--commit SHA] [--check]\n'
      : `seo: ${e.message}\n`);
    return usage ? 2 : 1;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
