// A generated map's script as the game reads it: the served script document lowered over the
// generated content, as the map entry lowers it before it builds the world.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contentDir } from './dir.mjs';

let mapFormat;

/** The map format's module from the built workspace; throws when the workspace is not built. */
async function builtMapFormat() {
  mapFormat ??= await import('../../packages/map-format/dist/index.js');
  return mapFormat;
}

let content;

/** The generated content's rows, read once. */
function contentRows() {
  content ??= JSON.parse(readFileSync(resolve(contentDir(), 'ir.json'), 'utf8'));
  return content;
}

/** One of map `mapId`'s documents by its kind as its file holds it, or undefined when it has none. */
export async function servedDocument(mapId, kind) {
  const { MAP_DOCUMENT_SUFFIXES } = await builtMapFormat();
  const path = resolve(contentDir(), 'maps', `${mapId}${MAP_DOCUMENT_SUFFIXES[kind]}`);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
}

/**
 * The script and authored units served under `mapId`, a map's id or a sub-map's `<map id>.sub-<id>`,
 * as the world build reads them beside its texts and its map's meta, or undefined for one without a
 * script document. Throws when the document is not the format's or does not lower.
 */
export async function loweredScript(mapId) {
  const { ScriptDocument, filmIds, listedForMultiplayer, lowerScript, recordingIds } = await builtMapFormat();
  const raw = await servedDocument(mapId, 'script');
  if (raw === undefined) return undefined;
  const texts = (await servedDocument(mapId, 'texts'))?.texts;
  // A map id holds no dot, so a sub-map's name starts with its map's.
  const [map] = mapId.split('.');
  const meta = await servedDocument(map, 'meta');
  const main = map === mapId ? undefined : await servedDocument(map, 'script');
  return lowerScript(ScriptDocument.parse(raw), contentRows(), {
    ...(texts === undefined ? {} : { texts }),
    ...(main?.sharedCounters === undefined ? {} : { sharedCounters: main.sharedCounters }),
    ...(meta === undefined
      ? {}
      : {
          subMaps: meta.subMaps.map((subMap) => subMap.id),
          recordings: recordingIds(meta.assets ?? []),
          films: filmIds(meta.assets ?? []),
          multiplayer: map === mapId && listedForMultiplayer(meta.listing.types),
        }),
  });
}
