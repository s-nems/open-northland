import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { APP_DIST, entryKey, readManifest, routeKeys, staticImporters } from './build-output.mjs';

// Sum static JavaScript dependencies per URL entry; exclude stylesheets, images and lazy subroutes.
// Gzip each file separately to match separate HTTP responses. This report sets no size gate.

const manifest = readManifest();

function measure(keys) {
  const files = new Set();
  for (const member of staticImporters(manifest, keys).keys()) {
    const file = manifest[member]?.file;
    if (file?.endsWith('.js') === true) files.add(file);
  }
  let raw = 0;
  let gzip = 0;
  for (const file of files) {
    const bytes = readFileSync(resolve(APP_DIST, file));
    raw += bytes.length;
    gzip += gzipSync(bytes).length;
  }
  return { chunks: files.size, raw, gzip };
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;

const entry = entryKey(manifest);
const rows = [{ label: 'shell (every mode)', ...measure([entry]) }];
for (const routeKey of routeKeys(manifest, entry)) {
  if (!routeKey.startsWith('src/entries/')) continue;
  const label = routeKey.replace(/^src\/entries\//, '').replace(/(\/index)?\.ts$/, '');
  rows.push({ label, ...measure([entry, routeKey]) });
}
rows.sort((a, b) => b.gzip - a.gzip);

const largest = Object.values(manifest)
  .filter((chunk) => chunk.file.endsWith('.js'))
  .map((chunk) => statSync(resolve(APP_DIST, chunk.file)).size)
  .reduce((a, b) => Math.max(a, b), 0);

console.log('\nJavaScript per entry module (static import closure):');
for (const row of rows) {
  console.log(
    `  ${row.label.padEnd(20)}${String(row.chunks).padStart(3)} chunks  ${kb(row.raw).padStart(10)}  gzip ${kb(row.gzip).padStart(9)}`,
  );
}
console.log(`  largest single chunk: ${kb(largest)}\n`);
