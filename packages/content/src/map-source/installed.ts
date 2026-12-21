import { isLanguage, MAP_FINGERPRINT, MapsIndexEntry, type MapTextLanguage } from '@open-northland/data';
import {
  EDITOR_DOCUMENT_SUFFIX,
  type FormatStep,
  isMapFileSuffix,
  isRefusalReason,
  MAP_FORMAT_VERSION,
  MAX_STORED_MAP_FILES,
  type MapContentNames,
  type MapFileSuffix,
  type MapFiles,
  type MapValidation,
  mapStageRefusals,
  Release,
  readsMapFormat,
  type ShapeCache,
  type StageRefusals,
  VALIDATION_STAGES,
  type ValidationStage,
  validateMap,
} from '@open-northland/map-format';
import type { LocalSourceRecord } from '../local-import/source.js';
import { SHOWN_REFUSALS, type ShownRefusal } from '../map/refusal-text.js';
import { isMapId } from '../transfer/documents.js';

/** The stored record layout. A reader reads this version and lifts an older record of an editor map
 *  through `RECORD_STEPS`; a store leaves a newer build's record in place. */
export const INSTALLED_MAP_RECORD_VERSION = 7;

/** One step: a stored record of layout `from`, as JSON, in the layout of `from + 1`; the reader sets
 *  its `version`. Pure: it reads the record alone, and keeps its `source`, `mapId`, `entryId`,
 *  `revision` and `index.provenance`, which every layout holds as they are. */
export interface RecordStep {
  readonly from: number;
  readonly lift: (raw: Readonly<Record<string, unknown>>) => Record<string, unknown>;
}

/** The step from each older layout an editor map's record was stored in, oldest first: a bump of
 *  `INSTALLED_MAP_RECORD_VERSION` adds the one from the layout before. Layout 7 is the first one
 *  carried; a catalogue download or a converted import is rebuilt instead. */
export const RECORD_STEPS: readonly RecordStep[] = [];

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

/** One stage that refuses a map's documents, as a record keeps it: its first reasons, without the
 *  places they lie at, and how many more it has. */
export interface CheckedStage {
  readonly stage: ValidationStage;
  readonly refusals: readonly ShownRefusal[];
  readonly omitted: number;
}

/** What the game makes of an editor map's stored documents, found by the save that wrote them, so a
 *  list tells a draft without reading its documents. */
export interface SavedCheck {
  /** The data pack whose names the documents were checked against, null for a build that does not
   *  know its pack; with the record's `irVersion` it names the content the verdict holds for. */
  readonly pack: string | null;
  /** The release that saved the documents; empty when the record does not say. */
  readonly release: string;
  /** The client build whose stages found the verdict, null for a build that does not know it; a list
   *  under another build trusts none of it, since that build may check otherwise. */
  readonly build: string | null;
  /** The `MAP_FORMAT_VERSION` the check, and the record's row and fingerprint with it, were made
   *  under; null when the record does not say. */
  readonly format: number | null;
  /** Every stage that refuses the documents, in stage order; none for a map the game plays. */
  readonly refused: readonly CheckedStage[];
}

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
  /** What its last save found its documents to be. */
  readonly check: SavedCheck;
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
  /** The content version the files were converted for, or an editor map's row was made for; another
   *  build rebuilds a converted map from its source or downloads it again, and makes an editor map's
   *  row again (`listingDue`). */
  readonly irVersion: number;
  /** The `MAP_FORMAT_VERSION` the stored documents are written in. Another build treats a converted
   *  map of another format as it treats another content version, and serves an editor map of an
   *  older one lifted. */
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
  /** Present exactly on a map of the editor. A converted map is checked when it is installed. */
  readonly editor?: EditorMapFacts;
}

/** Whether `record`'s store holds the editor's document of the map, which its listed files name. */
export function holdsEditorDocument(record: Pick<InstalledMapRecord, 'suffixes'>): boolean {
  return record.suffixes.includes(EDITOR_DOCUMENT_SUFFIX);
}

/** Whether the author moved a map of the editor into the bin. */
export function inBin(record: Pick<InstalledMapRecord, 'editor'>): boolean {
  return record.editor !== undefined && record.editor.binnedAt !== null;
}

/**
 * What a save leaves `files`, an editor map's stored documents, to be: every stage the game's loader
 * refuses them at, as it reads them, assets left out, against the content `names`. `shapes` keeps
 * what the check parsed for the next save of the same map.
 */
export function savedCheck(
  files: Extract<MapFiles, { readonly copy: 'whole' }>,
  names: MapContentNames,
  stamp: CheckStamp,
  shapes?: ShapeCache,
): SavedCheck {
  return checkOf(validateMap(files, names, undefined, shapes), names, stamp);
}

/** What a build stamps a check with. */
export type CheckStamp = Pick<SavedCheck, 'pack' | 'release' | 'build'>;

/** The check a record keeps of documents the loader read as `read`. */
export function checkOf(read: MapValidation, names: MapContentNames, stamp: CheckStamp): SavedCheck {
  const stages: readonly StageRefusals[] = read.ok
    ? []
    : read.map === null
      ? [read]
      : mapStageRefusals(read.map, null, names);
  return { ...stamp, format: MAP_FORMAT_VERSION, refused: stages.map(checkedStage) };
}

/** A stage that refuses a map as a record keeps it: its first reasons, as a list tells them. */
export function checkedStage({ stage, refusals, omitted }: StageRefusals): CheckedStage {
  return {
    stage,
    refusals: refusals
      .slice(0, SHOWN_REFUSALS)
      .map(({ reason, params }) => ({ reason, params: shown(params) })),
    omitted: omitted + Math.max(0, refusals.length - SHOWN_REFUSALS),
  };
}

/** Whether this build plays an installed map as stored: a converted map's documents are in this
 *  build's map format and were converted for content of `irVersion`; an editor map's are in a format
 *  this build reads, lifted by `steps` as its store serves them. An editor map names its content by slug, so a content
 *  rebuild never hides it. */
export function convertedFor(
  record: Pick<InstalledMapRecord, 'source' | 'irVersion' | 'mapFormat'>,
  irVersion: number,
  steps?: readonly FormatStep[],
): boolean {
  return record.source === 'editor'
    ? readsMapFormat(record.mapFormat, steps)
    : record.mapFormat === MAP_FORMAT_VERSION && record.irVersion === irVersion;
}

/** One map's downloaded files, ready to store. */
export interface InstallableMap {
  readonly record: InstalledMapRecord;
  readonly files: ReadonlyMap<MapFileSuffix, Uint8Array>;
}

/** A store revision: a UUID. */
const REVISION = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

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
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= MAX_STORED_MAP_FILES &&
  value.every(isMapFileSuffix);
const isPositiveCount = (value: unknown): value is number => isCount(value) && value > 0;

/** The editor's facts of a stored record, or null when they are not well formed; its check is read
 *  whatever it holds, so no check refuses an author's map. */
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
  return {
    width: r.width,
    height: r.height,
    copyOf: r.copyOf,
    binnedAt: r.binnedAt,
    check: readCheck(r.check),
  };
}

/** A parser's or schema's own words, which no reason shows a player. */
const DETAIL_PARAM = 'detail';

/** `params` as a record keeps them: without the parser's words. */
function shown(params: ShownRefusal['params']): ShownRefusal['params'] {
  return Object.fromEntries(Object.entries(params).filter(([name]) => name !== DETAIL_PARAM));
}

/** Bounds on what a list reads back of a stored refusal, well past what the format's findings carry:
 *  a longer text is cut and further parameters are left out, the reason kept. */
const MAX_KEPT_PARAMS = 8;
const MAX_KEPT_PARAM_CHARS = 1024;
const MAX_BUILD_CHARS = 128;
const DATA_PACK_DIGEST = /^[0-9a-f]{64}$/;

const isRecordOf = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A stored refusal of `stage`, none for a reason this build does not know. */
function readRefusal(raw: unknown, stage: ValidationStage): ShownRefusal[] {
  if (!isRecordOf(raw) || !isRefusalReason(raw.reason) || !raw.reason.startsWith(`${stage}.`)) return [];
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(isRecordOf(raw.params) ? raw.params : {}).slice(
    0,
    MAX_KEPT_PARAMS,
  )) {
    if (typeof value === 'string') params[name] = value.slice(0, MAX_KEPT_PARAM_CHARS);
    else if (typeof value === 'number' && Number.isSafeInteger(value)) params[name] = value;
  }
  return [{ reason: raw.reason, params }];
}

/**
 * A stored check as this build reads it. Another build may name reasons otherwise and the record is
 * the author's only copy, so what does not read is left out rather than the record refused: a stage
 * without a reason goes, and an unreadable pack, release or build is unknown.
 */
function readCheck(raw: unknown): SavedCheck {
  const stored = isRecordOf(raw) ? raw : {};
  const pack = typeof stored.pack === 'string' && DATA_PACK_DIGEST.test(stored.pack) ? stored.pack : null;
  const release = Release.safeParse(stored.release);
  const build =
    typeof stored.build === 'string' && stored.build.length <= MAX_BUILD_CHARS ? stored.build : null;
  const refused: CheckedStage[] = [];
  for (const item of Array.isArray(stored.refused) ? stored.refused.slice(0, VALIDATION_STAGES.length) : []) {
    if (!isRecordOf(item) || !Array.isArray(item.refusals)) continue;
    const order = VALIDATION_STAGES.findIndex((stage) => stage === item.stage);
    const stage = VALIDATION_STAGES[order];
    const last = refused.at(-1);
    if (stage === undefined || (last !== undefined && VALIDATION_STAGES.indexOf(last.stage) >= order))
      continue;
    const refusals = item.refusals.slice(0, SHOWN_REFUSALS).flatMap((refusal) => readRefusal(refusal, stage));
    const listed = Math.min(item.refusals.length, SHOWN_REFUSALS);
    const omitted = (isCount(item.omitted) ? item.omitted : 0) + listed - refusals.length;
    if (refusals.length > 0) refused.push({ stage, refusals, omitted });
  }
  const format = isCount(stored.format) ? stored.format : null;
  return { pack, release: release.success ? release.data : '', build, format, refused };
}

/** The listing row a stored record holds: null for one whose shape this build does not read, and
 *  `'foreign'` for a row of another map or of a provenance its record may not have. */
function listingRow(r: Readonly<Record<string, unknown>>): MapsIndexEntry | 'foreign' | null {
  const index = MapsIndexEntry.safeParse(r.index);
  if (!index.success) return null;
  const kind = index.data.provenance?.kind;
  const own =
    index.data.id === r.mapId &&
    (kind === 'catalog' || kind === 'user') &&
    // The editor's maps are their author's own.
    (r.source !== 'editor' || kind === 'user');
  return own ? index.data : 'foreign';
}

/** The row an editor map lists by while the one its record holds does not read. */
function unlistedRow(mapId: string, fingerprint: string): MapsIndexEntry {
  return { id: mapId, fingerprint, minimap: false, provenance: { kind: 'user', folder: mapId } };
}

/**
 * Whether the fingerprint, row, languages and check an editor map's record caches have to be made
 * again: under another build, content version or map format, or when `raw`'s stored row does not read.
 */
export function listingDue(
  record: InstalledMapRecord,
  raw: unknown,
  running: { readonly build: string | null; readonly irVersion: number },
): boolean {
  if (record.editor === undefined) return false;
  return (
    record.editor.check.build !== running.build ||
    record.editor.check.format !== MAP_FORMAT_VERSION ||
    record.irVersion !== running.irVersion ||
    !isRecordOf(raw) ||
    listingRow(raw) === null
  );
}

/** A stored record this build reads, or null. */
export function installedRecord(raw: unknown): InstalledMapRecord | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (
    r.version !== INSTALLED_MAP_RECORD_VERSION ||
    !isSource(r.source) ||
    typeof r.revision !== 'string' ||
    !REVISION.test(r.revision) ||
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
  // An editor map's row is a cache of its documents: one that does not read is no reason to hide the
  // author's map, so the map lists by its id until the row is made again.
  const index = listingRow(r) ?? (r.source === 'editor' ? unlistedRow(r.mapId, r.fingerprint) : null);
  if (index === null || index === 'foreign') return null;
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
    index,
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

/** The revision a stored record names, of any layout, or null for none. */
export function storedRevision(raw: unknown): string | null {
  const revision = isRecordOf(raw) ? raw.revision : undefined;
  return typeof revision === 'string' && REVISION.test(revision) ? revision : null;
}

/**
 * An editor map's record of an older layout, lifted step by step to this one and read; null for any
 * other record, for a layout no chain of `steps` lifts, and for one the steps make into a record that
 * does not read or names another map, entry or revision.
 */
export function liftedRecord(
  raw: unknown,
  steps: readonly RecordStep[] = RECORD_STEPS,
): InstalledMapRecord | null {
  if (!isRecordOf(raw) || raw.source !== 'editor' || !isCount(raw.version)) return null;
  let lifted: Readonly<Record<string, unknown>> = raw;
  try {
    for (let from = raw.version; from < INSTALLED_MAP_RECORD_VERSION; from++) {
      const step = steps.find((item) => item.from === from);
      if (step === undefined) return null;
      lifted = { ...step.lift(lifted), version: from + 1 };
    }
  } catch {
    // A step meets what an older build or a hand stored; what it cannot lift stays unread.
    return null;
  }
  const record = raw.version < INSTALLED_MAP_RECORD_VERSION ? installedRecord(lifted) : null;
  const same = (key: 'mapId' | 'entryId' | 'revision') => record?.[key] === raw[key];
  return record?.source === 'editor' && same('mapId') && same('entryId') && same('revision') ? record : null;
}

/**
 * Whether a stored record this build does not read names a map that comes back without it: one
 * converted from the catalogue, or from a player's file the store keeps (`keptSources`, by entry).
 * Every other record, an editor map's above all, may be its owner's only copy and stays.
 */
export function reproducibleRecord(raw: unknown, keptSources: ReadonlySet<string>): boolean {
  if (!isRecordOf(raw) || raw.source !== 'original') return false;
  if (typeof raw.entryId === 'string' && keptSources.has(raw.entryId)) return true;
  const provenance = isRecordOf(raw.index) && isRecordOf(raw.index.provenance) ? raw.index.provenance : {};
  return provenance.kind === 'catalog';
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

/** A write that would move a stored map into a newer map format, refused since its stored files in
 *  the older format could not be kept first: the map stays as it was, readable in that format. */
export class MigrationNotKeptError extends Error {
  constructor() {
    super('The stored map in its older format was not kept');
    this.name = 'MigrationNotKeptError';
  }
}

/** A removal of an author's map the system's trash refused (or a Flatpak's trash portal takes no
 *  folders) on the desktop: the map stays where it lay for the page to keep in its own bin. */
export class MapNotTrashedError extends Error {
  constructor() {
    super('The system trash refused the map');
    this.name = 'MapNotTrashedError';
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
