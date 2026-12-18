// site-kit og: the Open Graph card of a page, 1200x630, drawn as SVG from what the page already
// says (its title, description, type and URL) and rendered to PNG by rsvg-convert (librsvg:
// `brew install librsvg`, `apt-get install librsvg2-bin`). Without the renderer the card stays
// an SVG (og.format "auto"), which the gate and the audit accept as image/svg+xml; og.format "png"
// refuses to fall back. Adapted from the sig site's card (scripts/og.mjs there); nothing on a card
// is typed per page.
import { spawnSync } from 'node:child_process';
import { esc, flat, refuse } from './core.mjs';

export const WIDTH = 1200;
export const HEIGHT = 630;
const FONT = "Inter, 'DejaVu Sans', Helvetica, Arial, sans-serif";

/** Words wrapped into at most `lines` lines of about `chars` characters; a cut ends in …. */
export function wrap(text, chars, lines) {
  const out = [];
  let line = '';
  for (const word of flat(text).split(' ')) {
    const w = word.length > chars ? `${word.slice(0, chars - 1)}…` : word;
    const next = line ? `${line} ${w}` : w;
    if (next.length <= chars) {
      line = next;
      continue;
    }
    out.push(line);
    line = w;
    if (out.length === lines) {
      out[lines - 1] = `${out[lines - 1].replace(/[\s,.;:]+$/, '')}…`;
      return out;
    }
  }
  out.push(line);
  return out;
}

/** The name of a route's card file: `docs/guide.html` is `docs-guide`, the landing `index`. */
export const cardName = (route) =>
  route.replace(/\/$/, '').replace(/\.html?$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-') || 'index';

const tspans = (lines, x, y, step) =>
  lines.map((l, i) => `<tspan x="${x}" y="${y + i * step}">${esc(l)}</tspan>`).join('');

/** The SVG of a card: `c` has name, label, title, description, url and an optional commit. */
export function card(c, colours) {
  const title = wrap(c.title, 30, 3);
  const top = 250 - (title.length - 1) * 34;
  const desc = wrap(c.description, 62, title.length > 2 ? 2 : 3);
  const pill = c.label;
  const pillWidth = 36 + pill.length * 14;
  const text = (attributes, inner) => {
    const list = Object.entries(attributes).map(([k, v]) => ` ${k}="${v}"`).join('');
    return `<text font-family="${FONT}"${list}>${inner}</text>`;
  };
  const size = `width="${WIDTH}" height="${HEIGHT}"`;
  const host = c.url.replace(/^https?:\/\//, '');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 ${WIDTH} ${HEIGHT}">`,
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
    `<stop offset="0" stop-color="${colours.background}"/>`,
    '<stop offset="1" stop-color="#030712"/></linearGradient>',
    '<radialGradient id="glow" cx="1" cy="0" r="0.9">',
    `<stop offset="0" stop-color="${colours.accent}" stop-opacity="0.55"/>`,
    `<stop offset="1" stop-color="${colours.accent}" stop-opacity="0"/></radialGradient></defs>`,
    `<rect ${size} fill="url(#bg)"/>`,
    `<rect ${size} fill="url(#glow)"/>`,
    `<rect x="0" y="${HEIGHT - 10}" width="${WIDTH}" height="10" fill="${colours.accent}"/>`,
    `<rect x="72" y="64" width="64" height="64" rx="16" fill="${colours.accent}"/>`,
    text({ x: 104, y: 109, 'text-anchor': 'middle', 'font-size': 36, 'font-weight': 800,
      fill: '#ffffff' }, esc([...c.name][0].toUpperCase())),
    text({ x: 156, y: 108, 'font-size': 34, 'font-weight': 700, fill: '#ffffff' },
      esc(wrap(c.name, 24, 1)[0])),
    `<rect x="${WIDTH - 72 - pillWidth}" y="74" width="${pillWidth}" height="44" rx="22" ` +
      'fill="#ffffff" fill-opacity="0.12"/>',
    text({ x: WIDTH - 72 - pillWidth / 2, y: 104, 'text-anchor': 'middle', 'font-size': 22,
      'font-weight': 600, fill: '#e2e8f0' }, esc(pill)),
    text({ 'font-size': 60, 'font-weight': 800, fill: '#ffffff' }, tspans(title, 72, top, 70)),
    text({ 'font-size': 28, fill: '#cbd5e1' }, tspans(desc, 72, top + title.length * 70 + 10, 40)),
    text({ x: 72, y: 574, 'font-size': 26, 'font-weight': 600, fill: '#93c5fd' },
      esc(wrap(host, 60, 1)[0])),
    ...(c.commit ? [text({ x: WIDTH - 72, y: 574, 'text-anchor': 'end', 'font-size': 24,
      fill: '#94a3b8' }, esc(`commit ${c.commit.slice(0, 7)}`))] : []),
    '</svg>',
    '',
  ].join('\n');
}

/** The width and height of a PNG, or null when the bytes are no PNG. */
export function pngSize(bytes) {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** The width and height an SVG's root declares, or null. */
export function svgSize(text) {
  const root = /<svg\b[^>]*>/i.exec(text);
  if (!root) return null;
  const w = /\swidth="(\d+)"/.exec(root[0]);
  const h = /\sheight="(\d+)"/.exec(root[0]);
  if (w && h) return { width: Number(w[1]), height: Number(h[1]) };
  const box = /\sviewBox="0 0 (\d+) (\d+)"/.exec(root[0]);
  return box ? { width: Number(box[1]), height: Number(box[2]) } : null;
}

/** The card format this run writes: 'png' when the renderer runs, else 'svg' (or a refusal). */
export function format(og) {
  if (og.format === 'svg') return 'svg';
  const probe = spawnSync(og.renderer, ['--version']);
  if (!probe.error) return 'png';
  if (og.format === 'png') {
    refuse(`og: ${og.renderer} could not run (${probe.error.code}); install librsvg ` +
      '(brew install librsvg, apt-get install librsvg2-bin) or set og.format "auto"');
  }
  return 'svg';
}

/** The PNG bytes of an SVG card, rendered by `renderer`. */
export function render(svg, renderer, name) {
  const r = spawnSync(renderer, ['-w', String(WIDTH), '-h', String(HEIGHT), '-f', 'png'],
    { input: svg, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 || !pngSize(r.stdout)) {
    refuse(`og: ${renderer} refused the card '${name}' (exit ${r.status}): ` +
      `${String(r.stderr).trim()}`);
  }
  return r.stdout;
}
