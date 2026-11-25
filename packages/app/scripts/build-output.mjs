import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Where `vite build` writes (packages/app/vite.config.ts) and how its manifest is read.

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const APP_DIST = resolve(app, 'dist');
export const APP_SOURCE_MAPS = resolve(app, 'dist-sourcemaps');
export const MANIFEST_FILE = resolve(APP_DIST, '.vite/manifest.json');

export function readManifest() {
  return JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'));
}

/** The manifest key of the HTML entry every URL mode boots through. */
export function entryKey(manifest) {
  const key = Object.keys(manifest).find((candidate) => manifest[candidate].isEntry);
  if (key === undefined) throw new Error('no entry chunk in the vite manifest');
  return key;
}

/**
 * Every manifest key the roots reach through static imports, stopping at dynamic ones, mapped to the
 * key that first imported it (null for a root), so a caller can name the path that pulled a chunk in.
 */
export function staticImporters(manifest, roots) {
  const importers = new Map(roots.map((root) => [root, null]));
  const queue = [...roots];
  for (const key of queue) {
    for (const imported of manifest[key]?.imports ?? []) {
      if (importers.has(imported)) continue;
      importers.set(imported, key);
      queue.push(imported);
    }
  }
  return importers;
}

/**
 * The dynamic imports of the entry's static closure, among them every URL mode's entry module: bundling
 * can move the route table from the entry into one of its static dependencies.
 */
export function routeKeys(manifest, entry) {
  const keys = [...staticImporters(manifest, [entry]).keys()];
  return new Set(keys.flatMap((key) => manifest[key]?.dynamicImports ?? []));
}
