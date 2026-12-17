// The published site's pages, composed from the site-kit partials (site-kit/ui/) and derived from
// the crate itself: the generators and their one-line descriptions come from the `//!` doc of
// each src/generator/*.rs, the output formats from src/output/*.rs, and the maze's size and
// passage count from src/maze.js, the maze the page draws. Nothing on the page is typed twice.
//
//   node pages/compose.mjs <out dir> [commit]
//
// Writes <out>/index.html; pages/build.sh adds the stylesheet, the scripts, then the site-kit SEO
// step and the gate.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc } from './site-kit/core.mjs';
import { each, fill } from './site-kit/ui/slots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.dirname(HERE);
export const REPO = 'https://github.com/korczis/maze-rs';
const NAME = 'maze-rs';
const MARK = 'M';

/** The maze of src/maze.js: its first line is `var maze = {...};`. */
export function mazeOf(text) {
  const line = text.split('\n', 1)[0];
  const m = /^var maze = (\{.*\});$/.exec(line);
  if (!m) throw new Error('src/maze.js: the first line is not `var maze = {...};`');
  const maze = JSON.parse(m[1]);
  // Every passage is listed once in each direction; a passage is an unordered pair of cells.
  const passages = new Set(maze.links.map((l) => l.map(String).sort().join('|')));
  return { x: maze.x, y: maze.y, passages: passages.size };
}

/** The generators: file, name and description from the first `//! Name: text` line. */
export function generatorsOf(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.rs') && f !== 'mod.rs').sort()
    .map((file) => {
      const doc = /^\/\/! ([^:]+): (.+)$/m.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (!doc) throw new Error(`${file}: no "//! Name: description" line`);
      return { file, name: doc[1], text: doc[2] };
    });
}

/** The output formats: one per src/output/*.rs, upper-cased (ascii -> ASCII). */
export const formatsOf = (dir) => fs.readdirSync(dir)
  .filter((f) => f.endsWith('.rs') && f !== 'mod.rs').sort()
  .map((f) => f.slice(0, -3).toUpperCase());

/** "a, b and c" */
export const list = (items) => (items.length < 2 ? items.join('')
  : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

const C = {
  section: 'mx-auto max-w-screen-xl px-4 py-12 lg:px-6 lg:py-16',
  h2: 'mb-4 text-3xl font-extrabold tracking-tight text-heading',
  lead: 'mb-8 max-w-3xl text-lg text-body',
  card: 'flex h-full flex-col rounded-base border border-default bg-neutral-primary-soft p-6 ' +
    'shadow-xs',
  link: 'inline-flex min-h-11 items-center font-medium text-fg-brand hover:underline',
  primary: 'inline-flex min-h-11 items-center justify-center rounded-base bg-brand px-5 ' +
    'text-base font-medium text-white shadow-xs hover:bg-brand-strong focus:outline-none ' +
    'focus:ring-4 focus:ring-brand-medium',
  secondary: 'inline-flex min-h-11 items-center justify-center rounded-base border ' +
    'border-default-medium bg-neutral-secondary-medium px-5 text-base font-medium text-heading ' +
    'shadow-xs hover:bg-neutral-tertiary-medium focus:outline-none focus:ring-4 ' +
    'focus:ring-neutral-tertiary',
};

/** The landing page's HTML. */
export function landing({ maze, generators, formats, commit }) {
  const cells = maze.x * maze.y;
  const nav = each('nav-item', [
    { href: '#maze', text: 'The maze', current: '' },
    { href: '#generators', text: 'Generators', current: '' },
    { href: `${REPO}#usage`, text: 'Usage', current: '' },
  ]);
  const cards = generators.map((g) => `<li class="${C.card}">
          <h3 class="mb-2 text-xl font-bold tracking-tight text-heading">${esc(g.name)}</h3>
          <p class="mb-4 flex-1 text-body">${esc(g.text)}</p>
          <a class="${C.link}" href="${REPO}/blob/master/src/generator/${g.file}">src/generator/${g.file}</a>
        </li>`).join('\n        ');
  const link = (href, text) => ({ href, text: esc(text) });
  const footer = fill('footer', {
    home: './',
    mark: MARK,
    name: NAME,
    about: esc(`Perfect mazes carved in Rust by ${generators.length} generators, written as ` +
      `${list(formats)}, from a command line and a REST server.`),
    columns: [
      fill('footer-column', { title: 'Site', links: each('footer-link', [
        link('#maze', 'The maze'), link('#generators', 'Generators'),
        link('sitemap.xml', 'Sitemap'), link('llms.txt', 'llms.txt')]) }),
      fill('footer-column', { title: 'Project', links: each('footer-link', [
        link(REPO, 'Source'), link(`${REPO}#readme`, 'README'),
        link(`${REPO}/issues`, 'Issues'), link(`${REPO}/actions`, 'CI runs')]) }),
      fill('footer-column', { title: 'Generators', links: each('footer-link',
        generators.map((g) => link(`${REPO}/blob/master/src/generator/${g.file}`, g.name))) }),
    ].join('\n'),
    legal: `MIT licence. Built from <a class="${C.link}" href="${REPO}/commit/${esc(commit)}">` +
      `${esc(commit.slice(0, 7))}</a>.`,
    credits: '',
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
${fill('head', { stylesheet: 'assets/site.css', theme_color: '#1d4ed8' })}
<title>${NAME}: perfect mazes carved in Rust</title>
<meta name="description" content="${esc(`A ${maze.x} x ${maze.y} perfect maze drawn in the ` +
  `browser, and the Rust crate that carves it: ${list(generators.map((g) => g.name))}.`)}">
</head>
<body class="bg-neutral-primary text-body antialiased">
${fill('skip-link', { text: 'Skip to the content' })}
${fill('navbar', {
    home: './', mark: MARK, name: NAME, nav_items: nav,
    theme_toggle: fill('theme-toggle', { label: 'Dark mode' }),
    actions: fill('nav-cta', { href: REPO, text: 'Source on GitHub' }),
    menu_label: 'Open the main menu',
  })}
<main id="main" class="pt-16">
  <section class="${C.section}">
    <h1 class="mb-4 max-w-3xl text-4xl font-extrabold tracking-tight text-heading md:text-5xl">${NAME}</h1>
    <p class="${C.lead}">Perfect mazes carved in Rust: ${generators.length} generators, ${esc(list(formats))} output, a command line and a REST server. Below, one ${maze.x} x ${maze.y} maze from the generator, drawn in your browser.</p>
    <div class="flex flex-col gap-3 sm:flex-row">
      <a class="${C.primary}" href="#maze">See the maze</a>
      <a class="${C.secondary}" href="${REPO}#usage">Run it yourself</a>
    </div>
  </section>
  <section id="maze" class="${C.section}" aria-labelledby="maze-title">
    <h2 id="maze-title" class="${C.h2}">The maze</h2>
    <p class="${C.lead}">${cells.toLocaleString('en-US')} cells and ${maze.passages.toLocaleString('en-US')} passages: a spanning tree of the grid, so every cell is reachable from every other by exactly one path (cells - 1 passages). It is redrawn to fit your screen and follows the light and dark theme.</p>
    <figure class="rounded-base border border-default bg-neutral-primary-soft p-4 shadow-xs">
      <div class="mx-auto w-full max-w-3xl">
        <canvas id="canvas" class="mx-auto block max-w-full text-heading" role="img" aria-label="A ${maze.x} by ${maze.y} maze: dark walls, light passages" width="${maze.x}" height="${maze.y}"></canvas>
      </div>
      <figcaption class="mt-4 text-base text-body">The maze as <code>maze --format json</code> writes it, in <a class="${C.link}" href="js/maze.js">js/maze.js</a>.</figcaption>
    </figure>
  </section>
  <section id="generators" class="${C.section}" aria-labelledby="generators-title">
    <h2 id="generators-title" class="${C.h2}">Generators</h2>
    <p class="${C.lead}">Every generator carves a perfect maze from the seed it is given: the same seed, generator and size always carve the same maze.</p>
    <ul class="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        ${cards}
    </ul>
  </section>
</main>
${footer}
<script defer src="js/maze.js"></script>
${fill('scripts', { flowbite_js: 'assets/flowbite.min.js', app_js: 'assets/app.js' })}
</body>
</html>
`;
}

/** Writes <out>/index.html from the crate at `root`. */
export function compose(out, commit, root = ROOT) {
  const page = landing({
    maze: mazeOf(fs.readFileSync(path.join(root, 'pages/src/maze.js'), 'utf8')),
    generators: generatorsOf(path.join(root, 'src/generator')),
    formats: formatsOf(path.join(root, 'src/output')),
    commit,
  });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), page);
  return page;
}

/** The command line: 0 written, 2 and a usage line without an out dir. */
export function main(argv, err = process.stderr) {
  const [out, commit = 'master'] = argv;
  if (!out) {
    err.write('usage: node pages/compose.mjs <out dir> [commit]\n');
    return 2;
  }
  compose(out, commit);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
