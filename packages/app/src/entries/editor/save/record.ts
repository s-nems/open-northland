import { IR_VERSION } from '@open-northland/data/ir-version';
import { MAP_FORMAT_VERSION, type MapFileSuffix } from '@open-northland/data/map-format';
import type { MapSave } from '@open-northland/editor/io';
import type { MapContent } from '@open-northland/editor/model';
import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
} from '../../../content/map-source/installed.js';

/** The files a save writes: its documents as UTF-8 and its assets. */
export function savedFiles(save: MapSave): Map<MapFileSuffix, Uint8Array> {
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>(save.assets);
  for (const [suffix, text] of save.documents) files.set(suffix, encoder.encode(text));
  return files;
}

/**
 * The library's record of `map` once `save` is written: `sizes` holds the bytes of every file the map
 * then has, and `savedAt` dates the map in the library, an editor map's row naming its last save.
 */
export function editorRecord(
  map: MapContent,
  save: MapSave,
  sizes: ReadonlyMap<MapFileSuffix, number>,
  revision: string,
  savedAt: number,
): InstalledMapRecord {
  const mapId = map.meta.identity.id;
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'editor',
    revision,
    mapId,
    entryId: mapId,
    fingerprint: save.saved.fingerprint,
    irVersion: IR_VERSION,
    mapFormat: MAP_FORMAT_VERSION,
    languages: save.languages,
    index: save.index,
    installedAt: savedAt,
    size: save.suffixes.reduce((sum, suffix) => sum + (sizes.get(suffix) ?? 0), 0),
    suffixes: save.suffixes,
    editor: {
      width: map.main.terrain.width,
      height: map.main.terrain.height,
      copyOf: map.meta.origin.copyOf ?? null,
      binnedAt: null,
    },
  };
}
