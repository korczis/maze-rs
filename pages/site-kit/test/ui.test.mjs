// ui/: every partial documents exactly the slots it uses, fills cleanly, speaks Flowbite v4
// tokens with 44 px targets, and composes into pages that pass seo.mjs and the gate. The theme
// store runs against a fake window. The browser half (Flowbite's collapse, Alpine's toggle, the
// pre-paint script) runs in test/audit.sh, which audits a site built from these partials in
// Chromium with the site-audit skill.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { config, esc } from '../core.mjs';
import { check } from '../links.mjs';
import { apply } from '../seo.mjs';
import { KEY, boot, themeStore } from '../ui/theme.mjs';
import { UI, documented, each, fill, markup, partials, read, used } from '../ui/slots.mjs';
import { ROOT, copy, write } from './helpers.mjs';

test('every partial documents exactly the slots it uses', () => {
  const names = partials();
  assert.ok(names.length >= 12, names.join(', '));
  for (const name of names) {
    const text = read(name);
    assert.match(text, /^<!-- site-kit:doc\n {2}ui\//, name);
    assert.deepEqual([...documented(text)].sort(), [...used(text)].sort(), name);
    assert.doesNotMatch(markup(text), /site-kit:doc/, name);
  }
  assert.deepEqual([...documented('<p>no doc</p>')], []);
});

test('fill refuses a slot without a value and a value without a slot; each joins', () => {
  assert.throws(() => fill('nav-item', { href: '/', text: 'Home' }),
    /no value for \{\{current\}\}/);
  assert.throws(() => fill('skip-link', { text: 'Skip', extra: 1 }), /no slot \{\{extra\}\}/);
  const items = each('nav-item', [
    { href: '/a/', text: 'A', current: 'aria-current="page"' },
    { href: '/b/', text: esc('B & C'), current: '' }]);
  assert.equal(items.split('\n').length, 2);
  assert.match(items, /aria-current="page"/);
  assert.match(items, /B &amp; C/);
  assert.doesNotMatch(items, /\{\{|site-kit:doc/);
});

test('Flowbite v4 tokens only, and every control a 44 px target', () => {
  for (const name of partials()) {
    const html = markup(read(name));
    assert.doesNotMatch(html, /\b(?:text|bg|border)-(?:gray|slate|blue)-\d/, name);
    for (const m of html.matchAll(/<(a|button)\b[^>]*>/g)) {
      if (name === 'skip-link') continue;
      assert.match(m[0], /\b(?:min-h-11|h-11)\b/, `${name}: ${m[0].slice(0, 60)}`);
    }
  }
  const tokens = partials().map((n) => read(n)).join('\n');
  for (const t of ['bg-neutral-primary', 'text-heading', 'text-body', 'border-default',
    'rounded-base', 'bg-brand', 'text-fg-brand']) assert.ok(tokens.includes(t), t);
});

test('navbar collapses under md through Flowbite; the toggle and head follow Flowbite dark mode',
  () => {
    const nav = read('navbar');
    const toggle = /data-collapse-toggle="([^"]+)"[^>]*aria-controls="([^"]+)"/.exec(nav);
    assert.equal(toggle[1], toggle[2]);
    assert.match(nav, new RegExp(`id="${toggle[1]}" class="hidden [^"]*md:flex`));
    assert.match(nav, /<button data-collapse-toggle[^>]*md:hidden/);
    assert.match(nav, /class="fixed start-0 top-0 z-40/);
    const theme = read('theme-toggle');
    assert.match(theme, /id="theme-toggle"[^>]*x-data[^>]*@click="\$store.theme.toggle\(\)"/);
    assert.match(theme, /class="h-5 w-5 dark:hidden"[\s\S]*class="hidden h-5 w-5 dark:block"/);
    const head = read('head');
    assert.ok(head.indexOf("'color-theme'") < head.indexOf('rel="stylesheet"'));
    assert.match(read('footer'), /grid grid-cols-2 gap-8 sm:grid-cols-3/);
    assert.match(read('breadcrumb'), /aria-label="Breadcrumb"/);
  });

test('site.css: Flowbite v4 theme and plugin, class dark mode, a 16 px base, x-cloak', () => {
  const css = fs.readFileSync(path.join(UI, 'site.css'), 'utf8');
  assert.match(css, /@import "tailwindcss" source\(none\);/);
  assert.match(css, /@import "flowbite\/src\/themes\/default";/);
  assert.match(css, /@plugin "flowbite\/plugin";/);
  assert.match(css, /@custom-variant dark \(&:where\(\.dark, \.dark \*\)\);/);
  assert.match(css, /html \{\n {4}font-size: 100%;/);
  assert.match(css, /body \{\n {4}font-size: 1rem;/);
  assert.match(css, /\[x-cloak\] \{\n {2}display: none !important;/);
  assert.match(fs.readFileSync(path.join(UI, 'app.js'), 'utf8'), /boot\(Alpine, window\);/);
});

function fakeWindow(dark) {
  const classes = new Set(dark ? ['dark'] : []);
  const w = {
    classes,
    events: [],
    stored: new Map(),
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
  };
  w.localStorage = { setItem: (k, v) => w.stored.set(k, v) };
  w.document = {
    documentElement: { classList: {
      contains: (c) => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    } },
    dispatchEvent: (e) => w.events.push(e.type),
  };
  return w;
}

test('theme store: starts from html.dark, toggles, remembers color-theme, announces dark-mode',
  () => {
    const w = fakeWindow(false);
    const store = themeStore(w);
    assert.equal(store.dark, false);
    store.toggle();
    assert.equal(store.dark, true);
    assert.equal(w.classes.has('dark'), true);
    assert.equal(w.stored.get(KEY), 'dark');
    store.toggle();
    assert.equal(w.classes.has('dark'), false);
    assert.equal(w.stored.get('color-theme'), 'light');
    assert.deepEqual(w.events, ['dark-mode', 'dark-mode']);
    assert.equal(themeStore(fakeWindow(true)).dark, true);
  });

test('boot registers $store.theme, exposes window.Alpine and starts Alpine', () => {
  const calls = [];
  const Alpine = { store: (name, s) => calls.push([name, typeof s.toggle]),
    start: () => calls.push(['start']) };
  const w = fakeWindow(true);
  assert.equal(boot(Alpine, w), Alpine);
  assert.equal(w.Alpine, Alpine);
  assert.deepEqual(calls, [['theme', 'function'], ['start']]);
});

/** A page composed from every partial, as an adopting site's layout would. */
function page(site, route, title, body) {
  const depth = route.split('/').length - 1;
  const root = depth ? '../'.repeat(depth) : './';
  const navItems = each('nav-item', [
    { href: `${root}`, text: 'Home', current: route ? '' : 'aria-current="page"' },
    { href: `${root}docs/`, text: 'Docs', current: route === 'docs/' ? 'aria-current="page"' : '' },
  ]);
  const column = (heading, links) => fill('footer-column', { title: heading,
    links: each('footer-link', links) });
  const crumb = route ? fill('breadcrumb', { home: root, home_text: site.name,
    items: '', current: esc(title) }) : '';
  return [
    '<!doctype html>', '<html lang="en">', '<head>',
    fill('head', { stylesheet: `${root}assets/site.css`, theme_color: '#1d4ed8' }), '</head>',
    '<body class="bg-neutral-primary text-body">',
    fill('skip-link', { text: 'Skip to the content' }),
    fill('navbar', { home: root, mark: 'K', name: site.name, nav_items: navItems,
      theme_toggle: fill('theme-toggle', { label: 'Dark mode' }),
      actions: fill('nav-cta', { href: 'https://github.com/', text: 'Source' }),
      menu_label: 'Open the main menu' }),
    `<main id="main" class="pt-16">${crumb}<h1>${esc(title)}</h1><p>${body}</p></main>`,
    fill('footer', { home: root, mark: 'K', name: site.name, about: 'A site built from the kit.',
      columns: [column('Site', [{ href: `${root}docs/`, text: 'Docs' }]),
        column('More', [{ href: `${root}sitemap.xml`, text: 'Sitemap' },
          { href: `${root}llms.txt`, text: 'llms.txt' }])].join('\n'),
      legal: 'MIT licence.', credits: '' }),
    fill('scripts', { flowbite_js: `${root}assets/flowbite.min.js`,
      app_js: `${root}assets/app.js` }),
    '</body>', '</html>', ''].join('\n');
}

test('a site composed from the partials passes seo.mjs and the gate', () => {
  const raw = { site: 'https://example.github.io/ui/', name: 'UI Kit',
    description: 'A site composed from the partials of site-kit, checked by its own gate.',
    og: { format: 'svg' }, notFound: { stylesheet: 'assets/site.css' } };
  const dir = copy();
  write(dir, {
    'index.html': page(raw, '', 'UI Kit', 'The landing of a site that the kit\'s partials ' +
      'compose: navbar, breadcrumb, footer and theme toggle.'),
    'docs/index.html': page(raw, 'docs/', 'Docs', 'The documentation page of the composed ' +
      'site, one level below the landing, with its breadcrumb.'),
    'assets/site.css': '', 'assets/flowbite.min.js': '', 'assets/app.js': '',
  });
  const cfg = config(raw);
  apply(dir, cfg);
  assert.deepEqual(check(dir, cfg).findings, []);
  assert.match(fs.readFileSync(path.join(dir, '404.html'), 'utf8'),
    /<link rel="stylesheet" href="\/ui\/assets\/site.css">/);
  assert.ok(fs.existsSync(path.join(ROOT, 'templates', '404.html')));
});
