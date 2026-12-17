// Every npm lockfile of this public repository resolves its packages from the public registry
// only: an install through a private mirror writes the mirror's host into `resolved`, and the
// lockfile would publish it. A finding names the package, never the URL.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ROOT } from '../compose.mjs';

const PUBLIC = /^https:\/\/registry\.(npmjs\.org|yarnpkg\.com)\//;
const LOCKFILES = ['pages/package-lock.json', 'test/production/package-lock.json'];

/** The packages of a package-lock.json whose `resolved` is not on the public registry. */
const foreign = (lock) => Object.entries(lock.packages ?? {})
  .filter(([, p]) => p.resolved && !PUBLIC.test(p.resolved)).map(([name]) => name);

test('every lockfile resolves from the public registry only', () => {
  for (const file of LOCKFILES) {
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    assert.ok(Object.keys(lock.packages).length > 1, file);
    assert.deepEqual(foreign(lock), [], `${file}: packages resolved outside the public registry`);
  }
});

test('a package resolved anywhere else is named', () => {
  assert.deepEqual(foreign({ packages: {
    '': {},
    'node_modules/a': { resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz' },
    'node_modules/b': { resolved: 'http://mirror.invalid:4873/b/-/b-1.0.0.tgz' },
  } }), ['node_modules/b']);
  assert.deepEqual(foreign({}), []);
});
