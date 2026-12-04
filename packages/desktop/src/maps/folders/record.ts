import type { MapFileSuffix } from '@open-northland/map-format';
import type { MapFacts } from './documents.js';
import type { FileFacts } from './folder.js';

/** The app's record layout (`INSTALLED_MAP_RECORD_VERSION`) a folder's record is made in: a layout
 *  bump on the page bumps it here, or every folder lists as a record the page keeps unread. */
export const FOLDER_RECORD_VERSION = 7;
/** What a record made from the disk holds in place of the caches the page makes of its documents
 *  (fingerprint, languages, check): values no build's cache takes, so the page makes them again. */
const UNKNOWN_FINGERPRINT = '0'.repeat(64);
const NO_IR_VERSION = 0;

/** What a record says of a map's files: their names, their bytes and their newest change. */
export interface StoredFiles {
  readonly suffixes: readonly MapFileSuffix[];
  readonly size: number;
  /** ms since the epoch. */
  readonly changedAt: number;
}

export function storedFilesOf(files: FileFacts): StoredFiles {
  const facts = [...files.values()];
  return {
    suffixes: [...files.keys()],
    size: facts.reduce((sum, fact) => sum + fact.size, 0),
    changedAt: Math.max(0, ...facts.map((fact) => fact.mtimeMs)),
  };
}

/**
 * The record of an author's map made from its files alone, at store revision `revision`: what the
 * disk tells (id, format, title, version, size, files, cells, origin, newest change), so its card
 * names it at once, and no cache of what its documents mean, which the page's list makes again
 * (`listingDue`) and stores over this one.
 */
export function mapRecord(
  mapId: string,
  revision: string,
  facts: MapFacts,
  files: StoredFiles,
): Record<string, unknown> {
  return {
    version: FOLDER_RECORD_VERSION,
    source: 'editor',
    revision,
    mapId,
    entryId: mapId,
    fingerprint: UNKNOWN_FINGERPRINT,
    irVersion: NO_IR_VERSION,
    mapFormat: facts.mapFormat,
    languages: [],
    index: {
      id: mapId,
      fingerprint: UNKNOWN_FINGERPRINT,
      minimap: false,
      provenance: { kind: 'user', folder: mapId },
      name: facts.title,
      ...(facts.version === null ? {} : { version: facts.version }),
    },
    installedAt: Math.round(files.changedAt),
    size: files.size,
    suffixes: [...files.suffixes].sort(),
    editor: { width: facts.width, height: facts.height, copyOf: facts.copyOf, binnedAt: null, check: {} },
  };
}
