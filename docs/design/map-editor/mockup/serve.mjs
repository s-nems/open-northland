// Static server for the mockup. It serves the repository root, because the pages link the game's
// HUD stylesheet, fonts and chrome art in place. Usage: node docs/design/map-editor/mockup/serve.mjs [port]

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = 5231;
const HOST = '127.0.0.1';
const MOCKUP_PATH = '/docs/design/map-editor/mockup/';
const REPOSITORY_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const port = Number(process.argv[2] ?? DEFAULT_PORT);

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, `http://${HOST}`).pathname);
  let file = normalize(join(REPOSITORY_ROOT, path));
  if (!file.startsWith(REPOSITORY_ROOT) || path.split('/').some((part) => part.startsWith('.'))) return refuse(response);
  if (path.endsWith('/')) file = join(file, 'index.html');
  const type = CONTENT_TYPES[extname(file)];
  if (type === undefined || !isFile(file)) return refuse(response);
  response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  createReadStream(file).pipe(response);
}).listen(port, HOST, () => {
  console.log(`Mockup: http://${HOST}:${port}${MOCKUP_PATH}`);
});

function isFile(file) {
  try {
    return statSync(file).isFile() && file.split(sep).every((part) => part !== 'node_modules');
  } catch {
    return false;
  }
}

function refuse(response) {
  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end('Not found');
}
