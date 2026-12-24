import {
  assetOfSuffix,
  type FormatStep,
  isPictureType,
  type LoweringRows,
  type MapContentNames,
  mapRulesFingerprint,
  textLanguages,
  validateMap,
} from '@open-northland/map-format';
import { ownMapsIndexRow } from '@open-northland/map-import/index-entry';
import { readMapFiles } from '../map/documents.js';
import type { ContentFetch } from '../url.js';
import { checkOf, holdsEditorDocument, type InstalledMapRecord, type SavedCheck } from './installed.js';

/** What an editor map's record caches of its documents, as a save writes it. */
export type ListingCache = Pick<InstalledMapRecord, 'fingerprint' | 'irVersion' | 'languages' | 'index'> & {
  readonly check: SavedCheck;
};

/** What a running build makes a listing with: its content's names and rows, and what it stamps a
 *  check with. */
export interface RelistContent {
  readonly names: MapContentNames;
  readonly rows: LoweringRows;
  readonly irVersion: number;
  readonly pack: string | null;
  readonly build: string | null;
  /** The steps an older map format is lifted by, the format's own when absent. */
  readonly formatSteps?: readonly FormatStep[];
}

/**
 * What `record`'s map lists by under the running build, read from the documents `fetchFile` serves,
 * an older format's lifted: its rules fingerprint, its row, its languages and what the game makes of
 * it. Null for documents that do not read as a map's, whose record stays as it is.
 */
export async function rebuiltListing(
  record: InstalledMapRecord,
  fetchFile: ContentFetch,
  content: RelistContent,
): Promise<ListingCache | null> {
  const { files } = await readMapFiles(record.mapId, fetchFile, holdsEditorDocument(record));
  const read = validateMap(files, content.names, content.formatSteps);
  const { map } = read;
  if (map === null) return null;
  const fingerprint = mapRulesFingerprint(
    {
      ...map.main,
      items: map.meta.items,
      peoples: map.meta.peoples,
      balance: map.meta.balance,
    },
    [...map.subMaps].map(([id, scope]) => ({ id, ...scope })),
  );
  // The terrain preview is the one picture the store holds that the meta document does not list.
  const listed = new Set(map.meta.assets.map((asset) => asset.id));
  const preview = record.suffixes.flatMap((suffix) => {
    const asset = assetOfSuffix(suffix);
    return asset !== null && isPictureType(asset.type) && !listed.has(asset.id) ? [asset.id] : [];
  })[0];
  const { script, texts, briefing } = map.main;
  return {
    fingerprint,
    irVersion: content.irVersion,
    languages: textLanguages(texts),
    index: ownMapsIndexRow(
      { script, documents: { meta: map.meta, texts, briefing }, content: content.rows },
      fingerprint,
      map.meta.picture === undefined ? preview : undefined,
    ),
    check: checkOf(read, content.names, {
      pack: content.pack,
      release: map.meta.identity.saved?.release ?? '',
      build: content.build,
    }),
  };
}
