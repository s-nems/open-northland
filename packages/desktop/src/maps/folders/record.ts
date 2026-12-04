import type { FileFacts, MetaFacts } from './folder.js';

/** The app's record layout (`INSTALLED_MAP_RECORD_VERSION`) a folder's record is made in: a layout
 *  bump on the page bumps it here, or every folder lists as a record the page keeps unread. */
export const FOLDER_RECORD_VERSION = 7;
/** What a record made from a folder holds in place of the caches the page makes of its documents
 *  (fingerprint, row, languages, check): values no build's cache takes, so the page makes them again. */
const UNKNOWN_FINGERPRINT = '0'.repeat(64);
const NO_IR_VERSION = 0;

/**
 * The record of an author's map made from its folder alone, at store revision `revision`: what the
 * disk tells (id, format, size, files, cells, origin, newest change) and no cache of what its
 * documents mean, which the page's list makes again (`listingDue`) and stores over this one.
 */
export function folderRecord(
  mapId: string,
  revision: string,
  meta: MetaFacts,
  cells: { readonly width: number; readonly height: number },
  files: FileFacts,
): Record<string, unknown> {
  const facts = [...files.values()];
  return {
    version: FOLDER_RECORD_VERSION,
    source: 'editor',
    revision,
    mapId,
    entryId: mapId,
    fingerprint: UNKNOWN_FINGERPRINT,
    irVersion: NO_IR_VERSION,
    mapFormat: meta.mapFormat,
    languages: [],
    installedAt: Math.round(Math.max(0, ...facts.map((fact) => fact.mtimeMs))),
    size: facts.reduce((sum, fact) => sum + fact.size, 0),
    suffixes: [...files.keys()].sort(),
    editor: { width: cells.width, height: cells.height, copyOf: meta.copyOf, binnedAt: null, check: {} },
  };
}
