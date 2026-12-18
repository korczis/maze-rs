// site-kit ui/slots.mjs: reads the partials of ui/ and fills their slots, for a site that builds
// its pages in JavaScript (a Vite plugin, a plain-HTML build script, the kit's tests). A site on
// Zola, Hugo or another template engine copies the markup instead and writes its own expressions
// where the slots are. Each partial starts with a <!-- site-kit:doc ... --> comment that names
// its slots; fill() drops it, refuses a slot without a value and a value without a slot, and
// inserts values as HTML (escape text with esc() of core.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const UI = path.dirname(fileURLToPath(import.meta.url));
const DOC = /^<!-- site-kit:doc\n([\s\S]*?)\n-->\n/;
const SLOT = /\{\{([a-z_]+)\}\}/g;

/** The names of the partials. */
export const partials = () =>
  fs.readdirSync(UI).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5)).sort();

/** The text of a partial. */
export const read = (name) => fs.readFileSync(path.join(UI, `${name}.html`), 'utf8');

/** The slots a partial's doc comment names. */
export const documented = (text) =>
  new Set([...(DOC.exec(text)?.[1] ?? '').matchAll(/^\s{4}\{\{([a-z_]+)\}\}/gm)].map((m) => m[1]));

/** The markup of a partial, without its doc comment. */
export const markup = (text) => text.replace(DOC, '');

/** The slots the markup uses. */
export const used = (text) => new Set([...markup(text).matchAll(SLOT)].map((m) => m[1]));

/** A partial (by name) with every slot filled; a missing or unknown slot is refused. */
export function fill(name, values) {
  const text = read(name);
  const slots = used(text);
  for (const s of slots) {
    if (!(s in values)) throw new Error(`ui/${name}.html: no value for {{${s}}}`);
  }
  for (const k of Object.keys(values)) {
    if (!slots.has(k)) throw new Error(`ui/${name}.html: no slot {{${k}}}`);
  }
  return markup(text).replace(SLOT, (_, s) => values[s]).trimEnd();
}

/** A partial filled once per entry of `list`, joined by newlines. */
export const each = (name, list) => list.map((values) => fill(name, values)).join('\n');
