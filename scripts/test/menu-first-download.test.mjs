import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { clientBuildIdentity } from '../../packages/app/build/client-version.ts';
import {
  APP_SOURCE_MAPS,
  entryKey,
  MANIFEST_FILE,
  readManifest,
  routeKeys,
  staticImporters,
} from '../../packages/app/scripts/build-output.mjs';
import { bundledSources, loadMaps } from '../report/symbolicate.mjs';

// Reads the production build `npm run build` leaves behind: the manifest gives the chunks the menu's
// first download loads, each chunk's hidden source map the modules bundled into it.

const MENU_ENTRY = 'src/entries/main-menu/index.ts';
const EDITOR_ENTRY = 'src/entries/editor/index.ts';
/** The editor entry and its catalogue, which the menu reaches only through dynamic imports. */
const EDITOR_MODULES = ['packages/app/src/entries/editor/', 'packages/app/src/i18n/editor/'];

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const maps = existsSync(MANIFEST_FILE) ? loadMaps(APP_SOURCE_MAPS) : null;
// A build of older sources would prove nothing about these ones; build.json names the sources built.
const skip =
  maps === null
    ? 'no app build in packages/app/dist; run npm run build first'
    : maps.build?.client !== clientBuildIdentity(repoRoot)
      ? 'the app build in packages/app/dist is not of the current sources; run npm run build first'
      : false;

const isEditorModule = (source) => EDITOR_MODULES.some((prefix) => source.startsWith(prefix));

/** How the first download reached `key`: the import chain from a root down to it. */
function importChain(importers, key) {
  const chain = [];
  for (let at = key; at !== null; at = importers.get(at)) chain.unshift(at);
  return chain.join(' > ');
}

test("the menu's first download carries no editor module or catalogue", { skip }, () => {
  const manifest = readManifest();
  const entry = entryKey(manifest);
  const routes = routeKeys(manifest, entry);
  assert.ok(
    routes.has(MENU_ENTRY) && routes.has(EDITOR_ENTRY),
    `the menu or the editor is no route of ${entry}`,
  );
  const editorChunk = manifest[EDITOR_ENTRY].file;
  assert.ok(
    bundledSources(maps, basename(editorChunk))?.some(isEditorModule),
    `${editorChunk} names no editor module`,
  );
  const importers = staticImporters(manifest, [entry, MENU_ENTRY]);
  const carried = [];
  for (const key of importers.keys()) {
    const file = manifest[key].file;
    if (!file.endsWith('.js')) continue;
    const sources = bundledSources(maps, basename(file));
    assert.ok(sources !== null, `${file} has no source map in ${APP_SOURCE_MAPS}`);
    const editor = sources.filter(isEditorModule);
    if (editor.length > 0)
      carried.push(`${file} (${importChain(importers, key)}) carries ${editor.join(', ')}`);
  }
  assert.deepEqual(carried, []);
});
