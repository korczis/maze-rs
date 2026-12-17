// Loads every module of the kit, so the coverage threshold judges each one even when no other
// test imports it: a module no test runs shows up uncovered instead of missing from the report.
import assert from 'node:assert/strict';
import test from 'node:test';
import { files } from '../core.mjs';
import { ROOT } from './helpers.mjs';

test('every module of the kit loads and exports something', async () => {
  const modules = files(ROOT).filter((f) => f.endsWith('.mjs') && !f.startsWith('test/'));
  assert.deepEqual(modules, ['core.mjs', 'links.mjs', 'og.mjs', 'seo.mjs', 'ui/slots.mjs',
    'ui/theme.mjs']);
  for (const m of modules) {
    const exports = await import(new URL(`../${m}`, import.meta.url));
    assert.ok(Object.keys(exports).length > 0, m);
  }
});
