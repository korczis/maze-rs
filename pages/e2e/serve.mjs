#!/usr/bin/env node
// A static server with GitHub Pages' semantics, for the Playwright suite and the site-audit run
// on a local build: the built directory is served under the production base path (/maze-rs/),
// `x/` is `x/index.html`, `x` may be `x.html`, and every missing address under the base answers
// 404 with the site's own 404.html, as Pages does.
//
//   node pages/e2e/serve.mjs <built dir> [port]   # port 0 (the default) picks a free one
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const BASE = '/maze-rs/';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/** The file a request path names under `dir`, or null. */
export function resolve(dir, urlPath) {
  if (!urlPath.startsWith(BASE)) return null;
  let rel;
  try {
    rel = decodeURIComponent(urlPath.slice(BASE.length));
  } catch {
    return null;
  }
  const candidates = rel === '' || rel.endsWith('/') ? [`${rel}index.html`]
    : [rel, `${rel}.html`, `${rel}/index.html`];
  for (const c of candidates) {
    const file = path.resolve(dir, c);
    if (!file.startsWith(path.resolve(dir) + path.sep)) return null;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

/** Starts the server on `port` (0: any free one); resolves to the server once it listens. */
export function serve(dir, port = 0) {
  const server = http.createServer((req, res) => {
    const file = resolve(dir, new URL(req.url, 'http://localhost').pathname);
    const status = file ? 200 : 404;
    const body = file ? fs.readFileSync(file) : fs.readFileSync(path.join(dir, '404.html'));
    const type = TYPES[path.extname(file ?? '404.html')] ?? 'application/octet-stream';
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)));
}

/** The command line: serves `<dir>` and prints its address; 2 and a usage line without a site. */
export async function main(argv, out = process.stdout, err = process.stderr) {
  const [dir, port = '0'] = argv;
  if (!dir || !fs.existsSync(path.join(dir, '404.html'))) {
    err.write('usage: node serve.mjs <built dir with 404.html> [port]\n');
    return 2;
  }
  const server = await serve(dir, Number(port));
  out.write(`http://127.0.0.1:${server.address().port}${BASE}\n`);
  return server;
}

if (import.meta.main) main(process.argv.slice(2)).then((r) => r === 2 && process.exit(2));
