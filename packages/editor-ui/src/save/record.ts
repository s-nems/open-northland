import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
  savedCheck,
} from '@open-northland/content/map-source/installed';
import { IR_VERSION } from '@open-northland/data/ir-version';
import type { MapSave } from '@open-northland/editor/io';
import type { MapContent } from '@open-northland/editor/model';
import {
  editorDocumentSuffix,
  MAP_FORMAT_VERSION,
  type MapContentNames,
  type MapFileSuffix,
  type ShapeCache,
} from '@open-northland/map-format';
import { CLIENT_BUILD, DATA_PACK } from '@open-northland/platform/build-version';

/** What a save checks the map's stored documents with: the content's names and the release saving. */
export interface SaveCheckInputs {
  readonly names: MapContentNames;
  readonly release: string;
  /** What the saves of one session parsed, kept for its next save. */
  readonly shapes?: ShapeCache;
}

/** The files a save writes: its documents as UTF-8 and its assets. `keptEditor`, an editor's document
 *  this build leaves out (`readEditorDocument`), takes the place of the one the save wrote, so it stays
 *  stored for a build that reads it and an open here says why it is left out. */
export function savedFiles(save: MapSave, keptEditor?: string): Map<MapFileSuffix, Uint8Array> {
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>(save.assets);
  for (const [suffix, text] of save.documents) files.set(suffix, encoder.encode(text));
  if (keptEditor !== undefined) files.set(editorDocumentSuffix(null), encoder.encode(keptEditor));
  return files;
}

/**
 * The library's record of `map` once `save` is written: `sizes` holds the bytes of every file the map
 * then has, `savedAt` dates the map in the library, an editor map's row naming its last save, and the
 * stored documents are checked as the game's loader reads them, which the map lists read back.
 */
export function editorRecord(
  map: MapContent,
  save: MapSave,
  sizes: ReadonlyMap<MapFileSuffix, number>,
  revision: string,
  savedAt: number,
  checked: SaveCheckInputs,
): InstalledMapRecord {
  const mapId = map.meta.header.map;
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
      copyOf: map.meta.origin.copyOf?.map ?? null,
      binnedAt: null,
      check: savedCheck(
        { copy: 'whole', ...save.saved.stored, assets: null },
        checked.names,
        {
          pack: DATA_PACK,
          release: checked.release,
          build: CLIENT_BUILD,
        },
        checked.shapes,
      ),
    },
  };
}
