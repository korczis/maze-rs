// Shared by the tests: fixture copies in a temporary directory, a tree's content hash, configs,
// and a writable stream that keeps what it was given.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../core.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURES = path.join(ROOT, 'test', 'fixtures');

/** Whether rsvg-convert runs here. PNG cards need it; the SVG fallback does not. */
export function hasRenderer() {
  const probe = spawnSync('rsvg-convert', ['--version']);
  return !probe.error && probe.status === 0;
}

/** The `skip` option of a test that renders PNG cards: false, or the reason it cannot run. */
export const NEEDS_RENDERER = hasRenderer() ? false
  : 'rsvg-convert is not installed (brew install librsvg, apt-get install librsvg2-bin), so no ' +
    'PNG card can be rendered; the SVG fallback is tested instead';

/** The card format an `auto` run writes here: png with the renderer, else the svg fallback. */
export const CARDS = hasRenderer() ? 'png' : 'svg';

/** A fresh copy of fixture `name` (or an empty dir) in a temporary directory. */
export function copy(name) {
  const dir = fs.mkdtempSync(path.join(process.env.SITE_KIT_TMP ?? os.tmpdir(), 'site-kit-'));
  if (name) fs.cpSync(path.join(FIXTURES, name), dir, { recursive: true });
  return dir;
}

/** Writes `files` ({path: text}) under `dir`. */
export function write(dir, files) {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
}

/** The sha256 of every file under `dir`, by path. */
export function tree(dir, rel = '') {
  const out = {};
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(out, tree(dir, r));
    else {
      out[r] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, r))).digest('hex');
    }
  }
  return out;
}

export const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8');

const DESCRIPTION = 'A small demo site that site-kit brings to the owner\'s site bar: SEO, ' +
  'cards and site files.';

/** The raw config of each fixture. */
export const RAW = {
  bare: {
    site: 'https://example.github.io/kit/',
    name: 'Kit Demo',
    description: DESCRIPTION,
    types: [{ match: 'blog/**', type: 'BlogPosting' }, { match: 'docs/**', type: 'TechArticle' }],
  },
  partial: {
    site: 'https://example.org/',
    name: 'Partial Kit',
    lang: 'cs',
    locale: 'cs_CZ',
    description: 'The partial fixture: a site that already has some of its tags, a few of them ' +
      'wrong.',
    exclude: ['drafts/**'],
    og: { format: 'svg' },
  },
  broken: {
    site: 'https://example.github.io/broken/',
    name: 'Broken Links',
    description: 'A fixture whose links fail in every way the gate knows, for its negative ' +
      'controls.',
    og: { format: 'svg' },
  },
};

/** The validated config of a fixture, with `extra` merged over its raw config. */
export const cfgOf = (name, extra = {}) => config({ ...RAW[name], ...extra });

/** A stream that keeps its text. */
export function sink() {
  const s = { text: '', write(chunk) {
    s.text += chunk;
    return true;
  } };
  return s;
}
