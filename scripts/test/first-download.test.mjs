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

// Reads the production build `npm run build` leaves behind: the manifest gives the chunks and
// stylesheets the menu's and a match's first downloads load, each chunk's hidden source map the modules
// bundled into it.

/** Under it a missing build or one of another client identity fails instead of skipping. */
const REQUIRE_BUILD = process.env.ON_REQUIRE_APP_BUILD === 'on';

/** Manifest keys are relative to the app; source map paths to the repository. */
const APP = 'packages/app/';
const MENU_ENTRY = 'src/entries/main-menu/index.ts';
/** A match, which a player who never opens the editor plays as well. */
const MAP_ENTRY = 'src/entries/map.ts';
/** A relayed game's lobby (`?relay=`), which hands over to a match. */
const RELAY_ENTRY = 'src/entries/relay.ts';
/** The entries whose first download this test bounds. */
const FIRST_DOWNLOAD_ENTRIES = [MENU_ENTRY, MAP_ENTRY, RELAY_ENTRY];
/** The JavaScript Ogg Opus decoder, a chunk of its own fetched only where a browser decodes no Ogg Opus. */
const OPUS_DECODER_ENTRY = '../content/src/audio/opus-decoder.ts';
const OPUS_DECODER_SOURCES = [
  'packages/content/src/audio/opus-decoder.ts',
  'packages/formats/src/audio/opus.ts',
];
const EDITOR_ENTRY = 'src/entries/editor.ts';
const EDITOR_DIR = 'src/editor/';
/** The editor entry, its catalogue and the editor package, which the app bundles into the editor's own
 *  chunks. */
const EDITOR_SOURCE_PREFIXES = [
  `${APP}${EDITOR_ENTRY}`,
  `${APP}${EDITOR_DIR}`,
  `${APP}src/i18n/editor/`,
  'packages/editor/',
];

/** The bundler's shared interop helpers, a chunk of no repository module that it emits without a map. */
const BUNDLER_RUNTIME_CHUNK = 'rolldown-runtime';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

/** Why there is no build to read, or null; the client identity hashes the client packages' sources
 *  and the lockfile, not every input of the build, so the gate builds right before this test. */
function missingBuild() {
  if (!existsSync(MANIFEST_FILE)) return { reason: 'no app build in packages/app/dist', maps: null };
  if (!existsSync(APP_SOURCE_MAPS)) return { reason: `no source maps in ${APP_SOURCE_MAPS}`, maps: null };
  const maps = loadMaps(APP_SOURCE_MAPS);
  if (maps.build === null) return { reason: `no build.json in ${APP_SOURCE_MAPS}`, maps };
  if (maps.build.client !== clientBuildIdentity(repoRoot))
    return { reason: 'the app build in packages/app/dist is of another client identity', maps };
  return { reason: null, maps };
}

const { reason, maps } = missingBuild();
const skip = reason !== null && !REQUIRE_BUILD && `${reason}; run npm run build first`;

const isEditorSource = (source) => EDITOR_SOURCE_PREFIXES.some((prefix) => source.startsWith(prefix));

/** How the first download reached `key`: the import chain from a root down to it. */
function importChain(importers, key) {
  const chain = [];
  for (let at = key; at !== null; at = importers.get(at)) chain.unshift(at);
  return chain.join(' > ');
}

function sourcesOf(chunk) {
  if (chunk.name === BUNDLER_RUNTIME_CHUNK) return [];
  const sources = bundledSources(maps, basename(chunk.file));
  assert.ok(sources !== null, `${chunk.file} has no source map in ${APP_SOURCE_MAPS}`);
  return sources;
}

/** Each chunk the first download of an entry in {@link FIRST_DOWNLOAD_ENTRIES} loads, with the import
 *  chain that pulled it in. */
function* firstDownloadChunks(manifest, entry) {
  for (const root of FIRST_DOWNLOAD_ENTRIES) {
    const importers = staticImporters(manifest, [entry, root]);
    for (const key of importers.keys()) {
      const chunk = manifest[key];
      yield { chunk, via: `${chunk.file} (${importChain(importers, key)})` };
    }
  }
}

test("the menu's, a relayed game's and a match's first downloads carry no editor module, catalogue or stylesheet", {
  skip,
}, () => {
  assert.equal(reason, null, `ON_REQUIRE_APP_BUILD=on: ${reason}`);
  const manifest = readManifest();
  const entry = entryKey(manifest);
  const routes = routeKeys(manifest, entry);
  const missing = [...FIRST_DOWNLOAD_ENTRIES, EDITOR_ENTRY].filter((key) => !routes.has(key));
  assert.deepEqual(missing, [], `no route of ${entry}`);
  const editor = manifest[EDITOR_ENTRY];
  const editorKeys = [...staticImporters(manifest, [EDITOR_ENTRY, ...(editor.dynamicImports ?? [])]).keys()];
  const editorSources = editorKeys
    .filter((key) => manifest[key].file.endsWith('.js'))
    .flatMap((key) => sourcesOf(manifest[key]));
  for (const prefix of EDITOR_SOURCE_PREFIXES) {
    assert.ok(
      editorSources.some((source) => source.startsWith(prefix)),
      `the editor's chunks bundle nothing under ${prefix}`,
    );
  }
  // A stylesheet the menu's own lazy import shares lies in a chunk the editor entry imports.
  const editorChunks = editorKeys.filter(
    (key) => manifest[key].file.endsWith('.js') && sourcesOf(manifest[key]).some(isEditorSource),
  );
  const editorStyles = new Set(editorChunks.flatMap((key) => manifest[key].css ?? []));
  assert.ok(editorStyles.size > 0, `${EDITOR_ENTRY} loads no stylesheet`);

  const carried = [];
  for (const { chunk, via } of firstDownloadChunks(manifest, entry)) {
    const styles = (chunk.css ?? []).filter((style) => editorStyles.has(style));
    if (styles.length > 0) carried.push(`${via} loads the editor's stylesheet ${styles.join(', ')}`);
    if (!chunk.file.endsWith('.js')) continue;
    const sources = sourcesOf(chunk).filter(isEditorSource);
    if (sources.length > 0) carried.push(`${via} carries ${sources.join(', ')}`);
  }
  assert.deepEqual(carried, []);
});

test("the menu's, a relayed game's and a match's first downloads carry no Ogg Opus decoder", { skip }, () => {
  assert.equal(reason, null, `ON_REQUIRE_APP_BUILD=on: ${reason}`);
  const manifest = readManifest();
  const entry = entryKey(manifest);
  const decoder = manifest[OPUS_DECODER_ENTRY];
  assert.ok(decoder?.isDynamicEntry === true, `${OPUS_DECODER_ENTRY} is no chunk of its own`);
  const carried = [];
  for (const { chunk, via } of firstDownloadChunks(manifest, entry)) {
    if (!chunk.file.endsWith('.js')) continue;
    const sources = sourcesOf(chunk).filter((source) => OPUS_DECODER_SOURCES.includes(source));
    if (sources.length > 0) carried.push(`${via} carries ${sources.join(', ')}`);
  }
  assert.deepEqual(carried, []);
});
