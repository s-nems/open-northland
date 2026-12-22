import {
  assetOfSuffix,
  documentOfSuffix,
  type FormatStep,
  isPictureType,
  type MapFileSuffix,
  type MapPart,
  storedFileKind,
} from '@open-northland/map-format';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import { diag } from '@open-northland/platform/log';
import { localInputBytes } from '../local-import/input.js';
import {
  type LocalSourceRecord,
  localSourceRecord,
  type RetainedLocalSource,
} from '../local-import/source.js';
import { isMapId } from '../transfer/documents.js';
import type { ContentFetch } from '../url.js';
import { storedMapFetch } from './files.js';
import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstallableMap,
  InstalledMapChangedError,
  type InstalledMapRecord,
  installedRecord,
  liftedRecord,
  listingDue,
  MAX_INSTALLED_MAP_BYTES,
  MigrationNotKeptError,
  newerRecord,
  RECORD_STEPS,
  type RecordStep,
  reproducibleRecord,
  retainedEntries,
  storedRevision,
} from './installed.js';
import { type ListingRefresh, pageListingRefresh } from './listing-refresh.js';
import { shownMapPicture } from './picture.js';
import { servedMapFiles } from './served-files.js';
import { browserInstalledMapStorage, desktopInstalledMapStorage } from './storage.js';

export { browserInstalledMapStorage, desktopInstalledMapStorage } from './storage.js';

export interface SourceChanges {
  readonly expected?: LocalSourceRecord;
  readonly drop: readonly string[];
  readonly put?: RetainedLocalSource;
}

/** The files of a stored map a write leaves in place, from the stored map at `revision`. */
export interface KeptFiles {
  readonly revision: string;
  readonly suffixes: readonly MapFileSuffix[];
}

/** One map's files to store: the whole map, or with `keep` the files that change. */
export interface MapWrite extends InstallableMap {
  readonly keep?: KeptFiles;
}

/** The raw storage under an installed-map store: records, and the files where the store keeps them. */
export interface InstalledMapStorage {
  records(): Promise<readonly unknown[]>;
  readSource(entryId: string): Promise<RetainedLocalSource | null>;
  /** A record and its files from one storage revision: every file, or the documents alone. */
  readMap(
    mapId: string,
    part?: MapPart,
  ): Promise<{ readonly record: unknown; readonly files: ReadonlyMap<MapFileSuffix, Uint8Array> }>;
  readFile(mapId: string, suffix: MapFileSuffix): Promise<Uint8Array | null>;
  /** The suffixes of every stored map file by map id, read without the files; null where the storage
   *  cannot tell without reading them. */
  fileSuffixes(): Promise<ReadonlyMap<string, ReadonlySet<MapFileSuffix>> | null>;
  /** Drops the named maps' records and files, then stores the new maps, as one step. A write with
   *  `keep` replaces the stored map's other files and rejects with `InstalledMapChangedError` when the
   *  stored map is at another revision or lacks a kept file. Rejects with `MapStorageFullError` when
   *  the browser or the disk has no room. */
  commit(drop: readonly string[], put: readonly MapWrite[], sources: SourceChanges): Promise<void>;
}

/** A stored record this build does not read: a newer build's, an older layout's no step lifts, or
 *  one not well formed, as it was stored. */
export interface UnreadableRecord {
  readonly mapId: string;
  readonly why: 'newer' | 'older' | 'broken';
  readonly raw: unknown;
  /** Whether its map comes back without it (`reproducibleRecord`): the next write drops such a record
   *  of this or an older layout. The store keeps every other one, its files with it, and never
   *  writes over it. */
  readonly reproducible: boolean;
}

/** Everything the store holds of maps, as a list of them shows it without their files. */
export interface StoredInventory {
  readonly maps: readonly InstalledMapRecord[];
  readonly unreadable: readonly UnreadableRecord[];
  /** The files each readable map lists and the store lacks, by map id, for the maps that lack any;
   *  null where the storage cannot tell without reading them. */
  readonly missing: ReadonlyMap<string, readonly MapFileSuffix[]> | null;
}

export interface InstalledMapStore {
  /** The readable records. An editor map's record whose cache of its documents is due (`listingDue`)
   *  lists by the cache it holds, and a store with a `relist` makes it again behind the list. */
  list(): Promise<readonly InstalledMapRecord[]>;
  /** The record of `mapId` with its cache made again if it was due, which whoever needs the map's
   *  fingerprint or row to be this build's waits for; null for a map the store does not list. */
  fresh(mapId: string): Promise<InstalledMapRecord | null>;
  /** The records and what they lack, read without a map's files. */
  inventory(): Promise<StoredInventory>;
  /** Waits for the records the lists so far found due to be made again behind them, and answers
   *  whether any was due since the last ask, so a shown list reads them again. */
  relisted(): Promise<boolean>;
  sources(): Promise<readonly LocalSourceRecord[]>;
  readSource(entryId: string): Promise<RetainedLocalSource | null>;
  /** The files stored under `mapId`, as stored, while the store keeps a record of it this build does
   *  not read and does not rebuild, for the player to save; null otherwise. */
  keptFiles(mapId: string): Promise<ReadonlyMap<MapFileSuffix, Uint8Array> | null>;
  /** Removes for good the record the store keeps unread under `mapId` and its files, nothing else;
   *  rejects with `InstalledMapChangedError` and removes nothing when it keeps no such record. */
  removeKept(mapId: string): Promise<void>;
  /** Replaces one complete map pack and, for a local import, its retained input. An editor map is a
   *  pack of its own without one. Rejects with `InstalledMapChangedError`, writing nothing, a map
   *  whose id a record the store keeps unread holds (`UnreadableRecord.reproducible`). */
  install(
    entryId: string,
    maps: readonly InstallableMap[],
    source?: RetainedLocalSource,
    expectedSource?: LocalSourceRecord,
  ): Promise<void>;
  /** Stores a new map pack as `install` does, but only while the store holds no record of its entry
   *  or of any of its maps, readable or not; otherwise rejects with `InstalledMapChangedError` and
   *  writes nothing, so a map made under a new id never replaces another. */
  installNew(entryId: string, maps: readonly InstallableMap[]): Promise<void>;
  /** Removes an entry; with `revision`, only while its map is at that revision, else rejects with
   *  `InstalledMapChangedError` and removes nothing. */
  remove(entryId: string, revision?: string): Promise<void>;
  /** Stores `record` over the stored map at revision `base` in one step, writing `files` and keeping
   *  the other files `record` lists, and answers the record as stored. A stored asset is never written
   *  again. A record of a newer map format must hold every document, and is written only once the
   *  stored files are kept (`keepBeforeMigration`), else rejects with `MigrationNotKeptError`. The
   *  store trusts `record.size`, which the web budget counts. */
  update(
    record: InstalledMapRecord,
    files: ReadonlyMap<MapFileSuffix, Uint8Array>,
    base: string,
  ): Promise<InstalledMapRecord>;
  /** The files the store serves of the map, by suffix: the stored files its record lists, and for a
   *  map stored in an older format its documents lifted to this one (`servedMapFiles`). Rejects for a
   *  map no longer at the record's revision. */
  servedFiles(record: InstalledMapRecord): Promise<ReadonlyMap<MapFileSuffix, Uint8Array>>;
  /** A fetch that serves the map's `/maps/` paths as `servedFiles` does: its documents from one read,
   *  each asset read when fetched. */
  fetchFor(record: InstalledMapRecord): ContentFetch;
  /** Where the picture the map's row names shows from: the author's, or an editor map's terrain
   *  preview; null without one, for a file `shownMapPicture` refuses, or while it cannot be read. */
  pictureUrl(record: InstalledMapRecord): Promise<string | null>;
}

export interface InstalledMapStoreOptions {
  /** Bytes the store may hold before evicting whole entries; null keeps everything. */
  readonly budget: number | null;
  /** The steps an older editor record is lifted by, `RECORD_STEPS` unless a test reads a layout of
   *  its own. */
  readonly steps?: readonly RecordStep[];
  /** The steps a map stored in an older format is lifted by, the format's own unless a test stands
   *  a format in. */
  readonly formatSteps?: readonly FormatStep[];
  /** Makes again what an editor map's record caches of its documents, when a list finds it due;
   *  without it every record lists as stored. */
  readonly relist?: ListingRefresh;
  /** Keeps the files of map `mapId` as stored, in an older map format, before a write moves it into a
   *  newer one, and answers whether it kept them. Without it no such write goes through. */
  readonly keepBeforeMigration?: (
    mapId: string,
    files: ReadonlyMap<MapFileSuffix, Uint8Array>,
  ) => Promise<boolean>;
}

function rawMapId(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const mapId = (raw as Record<string, unknown>).mapId;
  return typeof mapId === 'string' && isMapId(mapId) ? mapId : null;
}

/** What the storage holds, as this build reads it. */
interface StoredRecords {
  /** One record per map id: this layout's first, then the older editor records lifted. */
  readonly valid: readonly InstalledMapRecord[];
  /** The map ids of the editor records whose cache of their documents is due (`listingDue`). */
  readonly due: ReadonlySet<string>;
  /** Map ids of the reproducible records this build cannot read, a newer build's left out: the next
   *  write drops them. */
  readonly rebuilt: readonly string[];
  readonly unreadable: readonly UnreadableRecord[];
  readonly sources: readonly LocalSourceRecord[];
}

/** Why this build does not read a stored record, by the layout version it names. */
function unreadableWhy(raw: unknown): UnreadableRecord['why'] {
  if (newerRecord(raw)) return 'newer';
  const version =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).version : undefined;
  return typeof version === 'number' && version < INSTALLED_MAP_RECORD_VERSION ? 'older' : 'broken';
}

/** The map ids of the records the store keeps unread and never drops or writes over. */
const keptIds = (stored: StoredRecords): ReadonlySet<string> =>
  new Set(stored.unreadable.filter((record) => !record.reproducible).map((record) => record.mapId));

/** The maps and local sources that leave with `entries`, and the maps of every rebuilt record; never
 *  a map of another entry or a kept record's, whatever a source lists. */
function leaving(
  stored: StoredRecords,
  entries: ReadonlySet<string>,
): { readonly maps: readonly string[]; readonly sources: readonly string[] } {
  const sources = stored.sources.filter((item) => entries.has(item.entryId));
  const stays = new Set([
    ...keptIds(stored),
    ...stored.valid.filter((record) => !entries.has(record.entryId)).map((record) => record.mapId),
  ]);
  return {
    maps: [
      ...new Set([
        ...stored.rebuilt,
        ...stored.valid.filter((record) => entries.has(record.entryId)).map((record) => record.mapId),
        ...sources.flatMap((item) => item.maps.map((map) => map.mapId)),
      ]),
    ].filter((mapId) => !stays.has(mapId)),
    sources: sources.map((item) => item.entryId),
  };
}

/** Whether the store holds a record of entry `entryId` or of any of `maps`, readable or not. */
function holds(stored: StoredRecords, entryId: string, maps: readonly InstallableMap[]): boolean {
  const ids = new Set(maps.map((map) => map.record.mapId));
  return (
    stored.valid.some((record) => record.entryId === entryId || ids.has(record.mapId)) ||
    stored.unreadable.some((record) => ids.has(record.mapId)) ||
    stored.sources.some((item) => item.entryId === entryId)
  );
}

export class LocalSourceChangedError extends Error {
  constructor() {
    super('Local source changed during conversion');
    this.name = 'LocalSourceChangedError';
  }
}

/** What every document's file name ends with, in every map format. */
const DOCUMENT_EXTENSION = '.json';

const STORE_LOCK = 'open-northland-installed-maps';
let pending: Promise<void> = Promise.resolve();
function mutate<T = void>(run: () => Promise<T>): Promise<T> {
  const result = pending.then(
    (): Promise<T> =>
      typeof navigator !== 'undefined' && navigator.locks !== undefined
        ? navigator.locks.request(STORE_LOCK, run)
        : run(),
  );
  pending = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export function createInstalledMapStore(
  storage: InstalledMapStorage,
  options: InstalledMapStoreOptions,
): InstalledMapStore {
  // One object URL per stored picture, so a list redrawn after an install does not leak them.
  const pictures = new Map<string, Promise<string | null>>();
  const steps = options.steps ?? RECORD_STEPS;
  const read = async (): Promise<StoredRecords> => {
    const raw = await storage.records();
    const valid: InstalledMapRecord[] = [];
    const taken = new Set<string>();
    const due = new Set<string>();
    const sources: LocalSourceRecord[] = [];
    const others: unknown[] = [];
    const take = (record: InstalledMapRecord | null, item: unknown): boolean => {
      if (record === null || taken.has(record.mapId)) return false;
      taken.add(record.mapId);
      valid.push(record);
      if (options.relist !== undefined && listingDue(record, item, options.relist.running))
        due.add(record.mapId);
      return true;
    };
    for (const item of raw) {
      const source = localSourceRecord(item);
      if (source !== null) sources.push(source);
      else if (!take(installedRecord(item), item)) others.push(item);
    }
    // An older editor record never takes the id of a record of this layout.
    const unread = others.filter((item) => !take(liftedRecord(item, steps), item));
    const keptSources = new Set(sources.map((item) => item.entryId));
    const unreadable: UnreadableRecord[] = [];
    for (const item of unread) {
      const mapId = rawMapId(item);
      // A second record naming a readable map's id is no map of its own: it neither lists, nor keeps
      // nor drops that map.
      if (mapId === null || taken.has(mapId)) continue;
      const reproducible = reproducibleRecord(item, keptSources);
      unreadable.push({ mapId, why: unreadableWhy(item), raw: item, reproducible });
    }
    const rebuilt = unreadable
      .filter((record) => record.reproducible && record.why !== 'newer')
      .map((record) => record.mapId);
    return { valid, due, rebuilt, unreadable, sources };
  };
  const forgetPictures = (mapIds: readonly string[]): void => {
    for (const [key, picture] of pictures)
      if (mapIds.some((mapId) => key.startsWith(`${mapId}:`))) {
        pictures.delete(key);
        void picture.then((url) => {
          if (url !== null) URL.revokeObjectURL(url);
        });
      }
  };
  // One rebuild per stored revision, and what each gave: a list shows it whether or not it was stored.
  const relists = new Map<string, Promise<InstalledMapRecord>>();
  const relisted = new Map<string, InstalledMapRecord>();
  const revisionKey = (record: InstalledMapRecord): string => `${record.mapId}:${record.revision}`;
  /** `record` with its cache made again and stored, its files as they are; as it is when its
   *  documents do not read. A record written since keeps what its writer stored. */
  const relist = async (record: InstalledMapRecord, refresh: ListingRefresh): Promise<InstalledMapRecord> => {
    if (record.editor === undefined) return record;
    try {
      const cache = await refresh.rebuilt(record, documentFetch(record));
      if (cache === null) return record;
      const { check, ...listing } = cache;
      const next = { ...record, ...listing, editor: { ...record.editor, check } };
      relisted.set(revisionKey(record), next);
      await mutate(async () => {
        const current = (await read()).valid.find((item) => item.mapId === record.mapId);
        if (current?.revision !== record.revision) return;
        const keep = { revision: record.revision, suffixes: record.suffixes };
        await storage.commit([], [{ record: next, files: new Map(), keep }], { drop: [] });
      });
      return next;
    } catch (error) {
      diag.warn('content', 'an editor map lists as stored', { mapId: record.mapId, error: String(error) });
      return relisted.get(revisionKey(record)) ?? record;
    }
  };
  const relistOnce = (record: InstalledMapRecord, refresh: ListingRefresh): Promise<InstalledMapRecord> => {
    const key = revisionKey(record);
    let made = relists.get(key);
    if (made === undefined) {
      made = relist(record, refresh);
      relists.set(key, made);
    }
    return made;
  };
  let relisting: Promise<unknown> = Promise.resolve();
  let relistedSinceAsked = false;
  /**
   * The readable records as a list shows them at once: a record whose cache is due lists by the one
   * it holds, or by the one already made again, and is made again behind the list, one map after
   * another, since each costs a read of its documents. `fresh` waits for one map's.
   */
  const listed = (stored: StoredRecords): readonly InstalledMapRecord[] => {
    const refresh = options.relist;
    if (refresh === undefined || stored.due.size === 0) return stored.valid;
    const due = stored.valid.filter((record) => stored.due.has(record.mapId));
    if (due.some((record) => !relists.has(revisionKey(record)))) relistedSinceAsked = true;
    relisting = relisting.then(async () => {
      for (const record of due) await relistOnce(record, refresh);
    });
    return stored.valid.map((record) => relisted.get(revisionKey(record)) ?? record);
  };
  const servedFiles = async (
    record: InstalledMapRecord,
    part: MapPart = 'whole',
  ): Promise<ReadonlyMap<MapFileSuffix, Uint8Array>> => {
    const stored = await storage.readMap(record.mapId, part);
    // The revision names the stored files, whatever layout their record was lifted from.
    if (storedRevision(stored.record) !== record.revision) throw new InstalledMapChangedError();
    return servedMapFiles(stored.files, record.suffixes, options.formatSteps);
  };
  /** A fetch that serves the map's documents as `fetchFor` does and none of its other files, read
   *  one by one: a listing reads no picture or recording. */
  const documentFetch = (record: InstalledMapRecord): ContentFetch => {
    let snapshot: Promise<ReadonlyMap<MapFileSuffix, Uint8Array>> | undefined;
    const read = async (): Promise<ReadonlyMap<MapFileSuffix, Uint8Array>> => {
      const suffixes = record.suffixes.filter((suffix) => suffix.endsWith(DOCUMENT_EXTENSION));
      const files = new Map<MapFileSuffix, Uint8Array>();
      for (const suffix of suffixes) {
        const bytes = await storage.readFile(record.mapId, suffix);
        if (bytes !== null) files.set(suffix, bytes);
      }
      return servedMapFiles(files, suffixes, options.formatSteps);
    };
    return storedMapFetch(record.mapId, async (suffix) => {
      snapshot ??= read();
      return (await snapshot).get(suffix) ?? null;
    });
  };
  /** Keeps the files `current` lists as stored, never lifted, before a write moves its map into a newer
   *  format; throws `MigrationNotKeptError` when they are not kept. */
  const keepOlderFormat = async (current: InstalledMapRecord): Promise<void> => {
    const keep = options.keepBeforeMigration;
    if (keep === undefined) throw new MigrationNotKeptError();
    const stored = await storage.readMap(current.mapId);
    if (storedRevision(stored.record) !== current.revision) throw new InstalledMapChangedError();
    const files = new Map([...stored.files].filter(([suffix]) => current.suffixes.includes(suffix)));
    const kept = await keep(current.mapId, files).catch(() => false);
    if (!kept) throw new MigrationNotKeptError();
  };
  const fetchFor = (record: InstalledMapRecord): ContentFetch => {
    let documents: Promise<ReadonlyMap<MapFileSuffix, Uint8Array>> | undefined;
    return storedMapFetch(record.mapId, async (suffix) => {
      // An asset's id starts the digest of its bytes, so a later revision that still stores it holds
      // the bytes this one lists.
      if (storedFileKind(suffix) === 'asset')
        return record.suffixes.includes(suffix) ? storage.readFile(record.mapId, suffix) : null;
      documents ??= servedFiles(record, 'documents');
      return (await documents).get(suffix) ?? null;
    });
  };
  /** Replaces one complete map pack; with `absent`, only while the store holds nothing of it. */
  const put = (
    entryId: string,
    maps: readonly InstallableMap[],
    source: RetainedLocalSource | undefined,
    expectedSource: LocalSourceRecord | undefined,
    absent: boolean,
  ): Promise<void> =>
    mutate(async () => {
      if (
        maps.length === 0 ||
        new Set(maps.map((map) => map.record.mapId)).size !== maps.length ||
        maps.some((map) => map.record.entryId !== entryId || installedRecord(map.record) === null)
      )
        throw new Error('Install must contain valid maps from one entry');
      // A player's converted maps are rebuilt from their retained input; the editor's maps are
      // their own source, and a catalogue pack is downloaded again.
      const local = (map: InstallableMap): boolean =>
        map.record.index.provenance?.kind === 'user' && map.record.source === 'original';
      const [first] = maps;
      if (
        maps.some(local) !== (source !== undefined) ||
        maps.some(
          (map) =>
            map.record.source !== first?.record.source ||
            map.record.index.provenance?.kind !== first.record.index.provenance?.kind,
        )
      )
        throw new Error('Local maps require their source');
      if (
        source !== undefined &&
        (localSourceRecord(source.record) === null ||
          source.record.entryId !== entryId ||
          source.record.name !== source.input.name ||
          source.record.size !== localInputBytes(source.input) ||
          source.record.maps.length !== maps.length ||
          source.record.maps.some((item) => !maps.some((map) => map.record.mapId === item.mapId)))
      )
        throw new Error('Source does not describe the installed map pack');
      const stored = await read();
      const { valid, sources } = stored;
      const kept = keptIds(stored);
      if ((absent && holds(stored, entryId, maps)) || maps.some((map) => kept.has(map.record.mapId)))
        throw new InstalledMapChangedError();
      if (expectedSource !== undefined) {
        const current = sources.find((item) => item.entryId === entryId);
        if (
          current === undefined ||
          current.fingerprint !== expectedSource.fingerprint ||
          current.name !== expectedSource.name ||
          current.size !== expectedSource.size ||
          JSON.stringify(current.maps) !== JSON.stringify(expectedSource.maps)
        )
          throw new LocalSourceChangedError();
      }
      const keep =
        options.budget === null
          ? null
          : retainedEntries(
              valid,
              maps.map((map) => map.record),
              options.budget,
              sources,
              source?.record,
            );
      const drop = leaving(
        stored,
        new Set([
          entryId,
          ...valid
            .filter((record) => keep !== null && !keep.has(record.entryId))
            .map((record) => record.entryId),
        ]),
      );
      await storage.commit(drop.maps, maps, {
        drop: drop.sources,
        ...(source === undefined ? {} : { put: source }),
        ...(expectedSource === undefined ? {} : { expected: expectedSource }),
      });
      forgetPictures(drop.maps);
    });
  return {
    async list() {
      return listed(await read());
    },
    async fresh(mapId) {
      const stored = await read();
      const record = stored.valid.find((item) => item.mapId === mapId);
      if (record === undefined) return null;
      return options.relist !== undefined && stored.due.has(mapId)
        ? relistOnce(record, options.relist)
        : record;
    },
    async relisted() {
      await relisting;
      const due = relistedSinceAsked;
      relistedSinceAsked = false;
      return due;
    },
    async inventory() {
      const [stored, present] = await Promise.all([read(), storage.fileSuffixes()]);
      const { unreadable } = stored;
      const valid = listed(stored);
      if (present === null) return { maps: valid, unreadable, missing: null };
      const missing = new Map<string, readonly MapFileSuffix[]>();
      for (const record of valid) {
        const held = present.get(record.mapId);
        const lacks = record.suffixes.filter((suffix) => held?.has(suffix) !== true);
        if (lacks.length > 0) missing.set(record.mapId, lacks);
      }
      return { maps: valid, unreadable, missing };
    },
    async sources() {
      return (await read()).sources;
    },
    async readSource(entryId) {
      return storage.readSource(entryId);
    },
    async keptFiles(mapId) {
      if (!keptIds(await read()).has(mapId)) return null;
      return (await storage.readMap(mapId)).files;
    },
    removeKept(mapId) {
      return mutate(async () => {
        if (!keptIds(await read()).has(mapId)) throw new InstalledMapChangedError();
        await storage.commit([mapId], [], { drop: [] });
        forgetPictures([mapId]);
      });
    },
    install: (entryId, maps, source, expectedSource) => put(entryId, maps, source, expectedSource, false),
    installNew: (entryId, maps) => put(entryId, maps, undefined, undefined, true),
    remove(entryId, revision) {
      return mutate(async () => {
        const stored = await read();
        if (
          revision !== undefined &&
          !stored.valid.some((record) => record.entryId === entryId && record.revision === revision)
        )
          throw new InstalledMapChangedError();
        const drop = leaving(stored, new Set([entryId]));
        await storage.commit(drop.maps, [], { drop: drop.sources });
        forgetPictures(drop.maps);
      });
    },
    update(record, files, base) {
      return mutate(async () => {
        const written = [...files.keys()];
        if (
          installedRecord(record) === null ||
          record.revision === base ||
          new Set(record.suffixes).size !== record.suffixes.length ||
          written.some((suffix) => !record.suffixes.includes(suffix))
        )
          throw new Error('An update stores a new record listing every file it writes');
        const stored = await read();
        const current = stored.valid.find((item) => item.mapId === record.mapId);
        if (current?.revision !== base) throw new InstalledMapChangedError();
        if (current.entryId !== record.entryId)
          throw new Error('An update keeps only files of the stored map');
        if (
          current.mapFormat < record.mapFormat &&
          record.suffixes.some((suffix) => documentOfSuffix(suffix) !== null && !files.has(suffix))
        )
          throw new Error('A write into a newer map format holds every document');
        const kept = record.suffixes.filter((suffix) => !files.has(suffix));
        if (kept.some((suffix) => !current.suffixes.includes(suffix)))
          throw new Error('An update keeps only files of the stored map');
        if (written.some((suffix) => assetOfSuffix(suffix) !== null && current.suffixes.includes(suffix)))
          throw new Error('A stored asset is never written again');
        if (current.mapFormat < record.mapFormat) await keepOlderFormat(current);
        const entry = stored.valid
          .filter((item) => item.entryId === record.entryId)
          .map((item) => (item.mapId === record.mapId ? record : item));
        const keep =
          options.budget === null
            ? null
            : retainedEntries(
                stored.valid,
                entry,
                options.budget,
                stored.sources,
                stored.sources.find((item) => item.entryId === record.entryId),
              );
        const drop = leaving(
          stored,
          new Set(
            stored.valid
              .filter((item) => keep !== null && !keep.has(item.entryId))
              .map((item) => item.entryId),
          ),
        );
        await storage.commit(drop.maps, [{ record, files, keep: { revision: base, suffixes: kept } }], {
          drop: drop.sources,
        });
        forgetPictures([...drop.maps, record.mapId]);
        return record;
      });
    },
    servedFiles,
    fetchFor,
    pictureUrl(record) {
      const id = record.index.picture;
      // The listing names the picture by its id alone; its file says whether it is a PNG or a WebP.
      const picture = record.suffixes.flatMap((suffix) => {
        const asset = assetOfSuffix(suffix);
        return asset !== null && asset.id === id && isPictureType(asset.type)
          ? [{ suffix, type: asset.type }]
          : [];
      })[0];
      if (id === undefined || picture === undefined) return Promise.resolve(null);
      const { type } = picture;
      const key = `${record.mapId}:${record.revision}`;
      const known = pictures.get(key);
      if (known !== undefined) return known;
      const url = storage.readFile(record.mapId, picture.suffix).then(
        (bytes) =>
          bytes === null || !shownMapPicture(type, bytes)
            ? null
            : URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type })),
        (error: unknown) => {
          // Read again at the next ask, unless the map changed meanwhile.
          if (pictures.get(key) === url) pictures.delete(key);
          diag.warn('content', 'a map picture is unreadable', { mapId: record.mapId, error: String(error) });
          return null;
        },
      );
      pictures.set(key, url);
      return url;
    },
  };
}

let platformStore: InstalledMapStore | null | undefined;

/** The installed-map store of the platform the page runs on, or null where IndexedDB is missing. */
export function installedMapStore(): InstalledMapStore | null {
  if (platformStore !== undefined) return platformStore;
  if (typeof indexedDB === 'undefined') {
    platformStore = null;
    return null;
  }
  const desktop = desktopMaps();
  platformStore =
    desktop === null
      ? createInstalledMapStore(browserInstalledMapStorage(), {
          budget: MAX_INSTALLED_MAP_BYTES,
          relist: pageListingRefresh(),
        })
      : createInstalledMapStore(desktopInstalledMapStorage(desktop), {
          budget: null,
          relist: pageListingRefresh(),
        });
  return platformStore;
}
