// The two command lines as a CI job runs them: `node seo.mjs` then `node links.mjs`, with their
// exit codes (the in-process main() tests cover the branches; this covers the entry points).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { RAW, ROOT, copy, write } from './helpers.mjs';

const run = (script, args) => spawnSync(process.execPath, [path.join(ROOT, script), ...args],
  { encoding: 'utf8' });

test('seo.mjs then links.mjs as processes: 0 when the site passes, 1 when it does not', () => {
  const conf = copy();
  write(conf, { 'kit.json': JSON.stringify({ ...RAW.bare, og: { format: 'svg' } }),
    'broken.json': JSON.stringify(RAW.broken) });
  const bare = copy('bare');
  const kit = ['--config', path.join(conf, 'kit.json')];
  assert.equal(run('seo.mjs', [bare, ...kit, '--check']).status, 1);
  assert.equal(run('seo.mjs', [bare, ...kit]).status, 0);
  assert.equal(run('seo.mjs', [bare, ...kit, '--check']).status, 0);
  const pass = run('links.mjs', [bare, ...kit]);
  assert.equal(pass.status, 0, pass.stderr);
  const broken = copy('broken');
  const b = ['--config', path.join(conf, 'broken.json')];
  assert.equal(run('seo.mjs', [broken, ...b]).status, 0);
  const fail = run('links.mjs', [broken, ...b]);
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /6 finding\(s\)/);
  assert.equal(run('links.mjs', []).status, 2);
});
