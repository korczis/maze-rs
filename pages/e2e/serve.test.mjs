// serve.mjs: GitHub Pages' addressing over a built directory, its 404 page, and its command line.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BASE, main, resolve, serve } from './serve.mjs';

const SERVE = fileURLToPath(new URL('./serve.mjs', import.meta.url));

/** A small built site in a temporary directory. */
function site() {
  const dir = fs.mkdtempSync(path.join(process.env.SITE_KIT_TMP ?? os.tmpdir(), 'serve-'));
  const files = {
    'index.html': '<h1>home</h1>',
    '404.html': '<h1>missing</h1>',
    'a.html': 'a',
    'docs/index.html': 'docs',
    'style.css': 'body{}',
    'data.bin': 'x',
  };
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}

test('resolve: the base path, index files, extensionless pages and nothing outside', () => {
  const dir = site();
  const at = (p) => resolve(dir, p) && path.relative(dir, resolve(dir, p));
  assert.equal(at(BASE), 'index.html');
  assert.equal(at(`${BASE}a`), 'a.html');
  assert.equal(at(`${BASE}a.html`), 'a.html');
  assert.equal(at(`${BASE}docs`), path.join('docs', 'index.html'));
  assert.equal(at(`${BASE}docs/`), path.join('docs', 'index.html'));
  assert.equal(at(`${BASE}missing`), null);
  assert.equal(at('/elsewhere/a.html'), null);
  assert.equal(at(`${BASE}%E0%A4%A`), null);
  assert.equal(at(`${BASE}..%2F..%2Fetc%2Fpasswd`), null);
});

test('serve: 200 with the type of the file, 404 with the site\'s page, HEAD without a body',
  async () => {
    const dir = site();
    const server = await serve(dir);
    const root = `http://127.0.0.1:${server.address().port}${BASE}`;
    try {
      const home = await fetch(root);
      assert.equal(home.status, 200);
      assert.match(home.headers.get('content-type'), /^text\/html/);
      assert.equal(await home.text(), '<h1>home</h1>');
      assert.match((await fetch(`${root}style.css`)).headers.get('content-type'), /^text\/css/);
      assert.equal((await fetch(`${root}data.bin`)).headers.get('content-type'),
        'application/octet-stream');
      const missing = await fetch(`${root}no/such/page`);
      assert.equal(missing.status, 404);
      assert.equal(await missing.text(), '<h1>missing</h1>');
      const head = await fetch(root, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(await head.text(), '');
    } finally {
      await new Promise((ok) => server.close(ok));
    }
  });

/** A stream that keeps what it is given. */
const sink = () => ({ text: '', write(chunk) { this.text += chunk; return true; } });

test('the command line: usage without a built site, the address once it listens', async () => {
  const err = sink();
  assert.equal(await main([], sink(), err), 2);
  assert.match(err.text, /usage/);
  assert.equal(await main([os.tmpdir()], sink(), sink()), 2);
  const out = sink();
  const server = await main([site(), '0'], out, sink());
  try {
    assert.match(out.text, /^http:\/\/127\.0\.0\.1:\d+\/maze-rs\/\n$/);
    assert.equal((await fetch(out.text.trim())).status, 200);
  } finally {
    await new Promise((ok) => server.close(ok));
  }
  // As a process, as package scripts and the site-audit run start it.
  const usage = spawnSync(process.execPath, [SERVE], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
  const child = spawn(process.execPath, [SERVE, site()], { stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise((ok) => child.stdout.once('data', (d) => ok(String(d).trim())));
  assert.equal((await fetch(line)).status, 200);
  child.kill();
});
