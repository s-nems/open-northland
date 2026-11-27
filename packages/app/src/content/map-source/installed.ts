import { isLanguage, MAP_FINGERPRINT, MapsIndexEntry, type MapTextLanguage } from '@open-northland/data';
import { isMapFileSuffix, MAP_FORMAT_VERSION, type MapFileSuffix } from '@open-northland/data/map-format';
import type { LocalSourceRecord } from '../local-import/source.js';
import { isMapId } from '../transfer/documents.js';

/** The stored record layout; a reader accepts exactly this version. A store drops an older record
 *  and leaves a newer build's in place. */
export const INSTALLED_MAP_RECORD_VERSION = 7;

/** The web budget of downloads and the maps converted from a player's files, retained sources
 *  included. Only catalogue downloads are evictable; local maps stay until removed. The editor's maps
 *  stay out of it, bounded by the browser's quota alone. The desktop keeps its files on disk without
 *  an aggregate budget. */
export const MAX_INSTALLED_MAP_BYTES = 512 * 1024 * 1024;

/** What a stored map's documents were made from: an original map, converted for one content version
 *  and rebuilt from its archive or downloaded again for another, or the editor, whose documents are
 *  the map itself and are kept without an archive. */
const INSTALLED_MAP_SOURCES = ['original', 'editor'] as const;
type InstalledMapSource = (typeof INSTALLED_MAP_SOURCES)[number];

/** What the library lists of a map of the editor beside its row, read without its documents. */
export interface EditorMapFacts {
  /** The map's size in cells. */
  readonly width: number;
  readonly height: number;
  /** The map it was copied from (`meta.origin.copyOf`); null for one made anew. */
  readonly copyOf: string | null;
  /** When the author moved it into the bin, ms since the epoch; null while it is in the library. A map
   *  in the bin is none the game lists or the editor opens. */
  readonly binnedAt: number | null;
}

/** One installed catalogue or user map: its listing row and what it was made from and for. */
export interface InstalledMapRecord {
  readonly version: typeof INSTALLED_MAP_RECORD_VERSION;
  readonly source: InstalledMapSource;
  /** Identifies this exact installation, including sidecars outside the playable fingerprint. */
  readonly revision: string;
  readonly mapId: string;
  readonly entryId: string;
  readonly fingerprint: string;
  /** The content version the files were converted for, or an editor map last saved under; another
   *  build rebuilds a converted map from its source or downloads it again. */
  readonly irVersion: number;
  /** The `MAP_FORMAT_VERSION` the documents were written in, which another build treats as it treats
   *  another content version. */
  readonly mapFormat: number;
  /** The languages the catalogue listed for a download, a local import's converted table's otherwise; a
   *  catalogue map whose listing gained or lost one since (a translation overlay) is an update. */
  readonly languages: readonly MapTextLanguage[];
  /** The `maps-index.json` row, with its `catalog` or `user` provenance. */
  readonly index: MapsIndexEntry;
  readonly installedAt: number;
  /** The bytes of every stored file. */
  readonly size: number;
  /** The map's documents, its sub-maps' and its assets. */
  readonly suffixes: readonly MapFileSuffix[];
  /** Present exactly on a map of the editor. */
  readonly editor?: EditorMapFacts;
}

/** Whether the author moved a map of the editor into the bin. */
export function inBin(record: Pick<InstalledMapRecord, 'editor'>): boolean {
  return record.editor !== undefined && record.editor.binnedAt !== null;
}

/** Whether this build plays an installed map as stored: its documents are in this build's map
 *  format and, for a converted map, were converted for content of `irVersion`. An editor map names
 *  its content by slug, so a content rebuild never hides it. */
export function convertedFor(
  record: Pick<InstalledMapRecord, 'source' | 'irVersion' | 'mapFormat'>,
  irVersion: number,
): boolean {
  return (
    record.mapFormat === MAP_FORMAT_VERSION && (record.source === 'editor' || record.irVersion === irVersion)
  );
}

/** One map's downloaded files, ready to store. */
export interface InstallableMap {
  readonly record: InstalledMapRecord;
  readonly files: ReadonlyMap<MapFileSuffix, Uint8Array>;
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
/** The last instant a `Date` holds, ms since the epoch: ±100,000,000 days. */
const LAST_DATE_MS = 8.64e15;
/** An instant a record stores, which a date can show. */
const isInstant = (value: unknown): value is number => isCount(value) && value <= LAST_DATE_MS;

const isLanguageList = (value: unknown): value is MapTextLanguage[] =>
  Array.isArray(value) && value.every(isLanguage);
const isSource = (value: unknown): value is InstalledMapSource =>
  INSTALLED_MAP_SOURCES.some((source) => source === value);
const isSuffixList = (value: unknown): value is MapFileSuffix[] =>
  Array.isArray(value) && value.every(isMapFileSuffix) && value.includes('.json');
const isPositiveCount = (value: unknown): value is number => isCount(value) && value > 0;

/** The editor's facts of a stored record, or null when they are not well formed. */
function editorFacts(raw: unknown): EditorMapFacts | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (
    !isPositiveCount(r.width) ||
    !isPositiveCount(r.height) ||
    (r.copyOf !== null && (typeof r.copyOf !== 'string' || !isMapId(r.copyOf))) ||
    (r.binnedAt !== null && !isInstant(r.binnedAt))
  )
    return null;
  return { width: r.width, height: r.height, copyOf: r.copyOf, binnedAt: r.binnedAt };
}

/** A stored record this build reads, or null. */
export function installedRecord(raw: unknown): InstalledMapRecord | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (
    r.version !== INSTALLED_MAP_RECORD_VERSION ||
    !isSource(r.source) ||
    typeof r.revision !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.revision) ||
    typeof r.mapId !== 'string' ||
    !isMapId(r.mapId) ||
    typeof r.entryId !== 'string' ||
    !isMapId(r.entryId) ||
    typeof r.fingerprint !== 'string' ||
    !MAP_FINGERPRINT.test(r.fingerprint) ||
    !isCount(r.irVersion) ||
    !isCount(r.mapFormat) ||
    !isLanguageList(r.languages) ||
    !isInstant(r.installedAt) ||
    !isCount(r.size) ||
    !isSuffixList(r.suffixes)
  )
    return null;
  const index = MapsIndexEntry.safeParse(r.index);
  if (
    !index.success ||
    index.data.id !== r.mapId ||
    (index.data.provenance?.kind !== 'catalog' && index.data.provenance?.kind !== 'user') ||
    // The editor's maps are their author's own.
    (r.source === 'editor' && index.data.provenance.kind !== 'user')
  )
    return null;
  const editor = r.source === 'editor' ? editorFacts(r.editor) : null;
  if (r.source === 'editor' ? editor === null : r.editor !== undefined) return null;
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: r.source,
    revision: r.revision,
    mapId: r.mapId,
    entryId: r.entryId,
    fingerprint: r.fingerprint,
    irVersion: r.irVersion,
    mapFormat: r.mapFormat,
    languages: r.languages,
    index: index.data,
    installedAt: r.installedAt,
    size: r.size,
    suffixes: r.suffixes,
    ...(editor === null ? {} : { editor }),
  };
}

/** Whether a stored record carries a layout of a newer build than this one. */
export function newerRecord(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null) return false;
  const { version } = raw as Record<string, unknown>;
  return typeof version === 'number' && version > INSTALLED_MAP_RECORD_VERSION;
}

interface EntryGroup {
  readonly entryId: string;
  readonly installedAt: number;
  readonly size: number;
  readonly protected: boolean;
}

function groups(records: readonly InstalledMapRecord[]): EntryGroup[] {
  const byEntry = new Map<string, EntryGroup>();
  for (const record of records) {
    const group = byEntry.get(record.entryId);
    byEntry.set(record.entryId, {
      entryId: record.entryId,
      installedAt: Math.max(group?.installedAt ?? 0, record.installedAt),
      size: (group?.size ?? 0) + record.size,
      protected: group?.protected === true || record.index.provenance?.kind === 'user',
    });
  }
  return [...byEntry.values()];
}

/** A write made against a revision the stored map has left, refused on every platform. */
export class InstalledMapChangedError extends Error {
  constructor() {
    super('Installed map changed before writing');
    this.name = 'InstalledMapChangedError';
  }
}

/** The one error a full store reaches the page as, on every platform: the web budget, the browser's
 *  quota or a full disk under the desktop store. */
export class MapStorageFullError extends Error {
  /** Set when the web budget refused the map: the bytes of the maps and sources it never evicts,
   *  and the budget they count against. */
  readonly kept: { readonly bytes: number; readonly budget: number } | undefined;

  constructor(options?: ErrorOptions & { readonly kept?: MapStorageFullError['kept'] }) {
    super('No space left to store the map', options);
    this.name = 'MapStorageFullError';
    this.kept = options?.kept;
  }
}

/** Local sources and their maps are never evicted. Downloaded packs leave oldest first. The editor's
 *  maps are neither counted nor evicted, and storing one evicts nothing. */
export function retainedEntries(
  stored: readonly InstalledMapRecord[],
  incoming: readonly InstalledMapRecord[],
  budget: number = MAX_INSTALLED_MAP_BYTES,
  sources: readonly LocalSourceRecord[] = [],
  source?: LocalSourceRecord,
): ReadonlySet<string> {
  const incomingEntries = new Set(incoming.map((record) => record.entryId));
  const [fresh] = groups(incoming);
  if (fresh === undefined || incomingEntries.size !== 1) throw new Error('One install holds one entry');
  if (incoming.some((record) => record.source === 'editor'))
    return new Set([fresh.entryId, ...stored.map((record) => record.entryId)]);
  const authored = stored.filter((record) => record.source === 'editor').map((record) => record.entryId);
  const incomingSize = fresh.size + (source?.size ?? 0);
  const older = new Map(
    groups(stored.filter((record) => record.entryId !== fresh.entryId && record.source !== 'editor')).map(
      (group) => [group.entryId, group],
    ),
  );
  for (const item of sources) {
    if (item.entryId === fresh.entryId) continue;
    const group = older.get(item.entryId);
    older.set(item.entryId, {
      entryId: item.entryId,
      installedAt: group?.installedAt ?? 0,
      size: (group?.size ?? 0) + item.size,
      protected: true,
    });
  }
  const keep = new Set([fresh.entryId, ...authored]);
  let protectedBytes = 0;
  for (const group of older.values())
    if (group.protected) {
      keep.add(group.entryId);
      protectedBytes += group.size;
    }
  const available = Math.max(0, budget - protectedBytes);
  if (incomingSize > available) throw new MapStorageFullError({ kept: { bytes: protectedBytes, budget } });
  let bytes = protectedBytes + incomingSize;
  const evictable = [...older.values()]
    .filter((group) => !group.protected)
    .sort((a, b) => b.installedAt - a.installedAt || (a.entryId < b.entryId ? -1 : 1));
  for (const group of evictable) {
    if (bytes + group.size > budget) continue;
    keep.add(group.entryId);
    bytes += group.size;
  }
  return keep;
}
