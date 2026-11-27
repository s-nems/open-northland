import { assetOfSuffix, type MapFileSuffix } from '@open-northland/data/map-format';
import { desktopMaps } from '../../view/platform/desktop-bridge.js';
import { localInputBytes } from '../local-import/input.js';
import {
  type LocalSourceRecord,
  localSourceRecord,
  type RetainedLocalSource,
} from '../local-import/source.js';
import { isMapId } from '../transfer/documents.js';
import type { ContentFetch } from '../url.js';
import { assetFileSuffix, mapFileContentType, storedMapFetch } from './files.js';
import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstallableMap,
  InstalledMapChangedError,
  type InstalledMapRecord,
  installedRecord,
  MAX_INSTALLED_MAP_BYTES,
  newerRecord,
  retainedEntries,
} from './installed.js';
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
  /** A record and its files from one storage revision. */
  readMap(
    mapId: string,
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

/** A stored record this build does not read: a newer build's, an older layout's, or one not well
 *  formed, as it was stored. */
export interface UnreadableRecord {
  readonly mapId: string;
  readonly why: 'newer' | 'older' | 'broken';
  readonly raw: unknown;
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
  list(): Promise<readonly InstalledMapRecord[]>;
  /** The records and what they lack, read without a map's files. */
  inventory(): Promise<StoredInventory>;
  sources(): Promise<readonly LocalSourceRecord[]>;
  readSource(entryId: string): Promise<RetainedLocalSource | null>;
  /** Replaces one complete map pack and, for a local import, its retained input. An editor map is a
   *  pack of its own without one. */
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
  /** Stores `record` over the stored map at revision `base`, writing `files` and keeping the other
   *  files `record` lists, in one step. A stored asset is never written again. The caller owns
   *  `record.size`, the bytes of every file the record lists after the write, and the store does not
   *  check it: the web budget counts it, so a size too small lets the store outgrow its budget and one
   *  too large evicts downloads or refuses the write early. */
  update(
    record: InstalledMapRecord,
    files: ReadonlyMap<MapFileSuffix, Uint8Array>,
    base: string,
  ): Promise<void>;
  /** A fetch that serves the map's `/maps/` paths. */
  fetchFor(record: InstalledMapRecord): ContentFetch;
  /** Where the map's authored picture shows from, or null when it has none. */
  pictureUrl(record: InstalledMapRecord): Promise<string | null>;
}

export interface InstalledMapStoreOptions {
  /** Bytes the store may hold before evicting whole entries; null keeps everything. */
  readonly budget: number | null;
}

function rawMapId(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const mapId = (raw as Record<string, unknown>).mapId;
  return typeof mapId === 'string' && isMapId(mapId) ? mapId : null;
}

/** What the storage holds, as this build reads it. */
interface StoredRecords {
  readonly valid: readonly InstalledMapRecord[];
  /** Map ids of the records this build cannot read, a newer build's left out. */
  readonly broken: readonly string[];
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

/** The maps and local sources that leave with `entries`, and the maps of every broken record. */
function leaving(
  stored: StoredRecords,
  entries: ReadonlySet<string>,
): { readonly maps: readonly string[]; readonly sources: readonly string[] } {
  const sources = stored.sources.filter((item) => entries.has(item.entryId));
  return {
    maps: [
      ...new Set([
        ...stored.broken,
        ...stored.valid.filter((record) => entries.has(record.entryId)).map((record) => record.mapId),
        ...sources.flatMap((item) => item.maps.map((map) => map.mapId)),
      ]),
    ],
    sources: sources.map((item) => item.entryId),
  };
}

/** Whether the store holds a record of entry `entryId` or of any of `maps`, readable or not. */
function holds(stored: StoredRecords, entryId: string, maps: readonly InstallableMap[]): boolean {
  const ids = new Set(maps.map((map) => map.record.mapId));
  return (
    stored.valid.some((record) => record.entryId === entryId || ids.has(record.mapId)) ||
    stored.broken.some((mapId) => ids.has(mapId)) ||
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

const STORE_LOCK = 'open-northland-installed-maps';
let pending: Promise<void> = Promise.resolve();
function mutate(run: () => Promise<void>): Promise<void> {
  const result = pending.then(() =>
    typeof navigator !== 'undefined' && navigator.locks !== undefined
      ? navigator.locks.request(STORE_LOCK, run)
      : run(),
  );
  pending = result.catch(() => undefined);
  return result;
}

export function createInstalledMapStore(
  storage: InstalledMapStorage,
  options: InstalledMapStoreOptions,
): InstalledMapStore {
  // One object URL per stored picture, so a list redrawn after an install does not leak them.
  const pictures = new Map<string, Promise<string | null>>();
  const read = async (): Promise<StoredRecords> => {
    const raw = await storage.records();
    const valid: InstalledMapRecord[] = [];
    const broken: string[] = [];
    const unreadable: UnreadableRecord[] = [];
    const sources: LocalSourceRecord[] = [];
    for (const item of raw) {
      const source = localSourceRecord(item);
      if (source !== null) {
        sources.push(source);
        continue;
      }
      const record = installedRecord(item);
      if (record !== null) {
        valid.push(record);
        continue;
      }
      const mapId = rawMapId(item);
      if (mapId === null) continue;
      const why = unreadableWhy(item);
      unreadable.push({ mapId, why, raw: item });
      if (why !== 'newer') broken.push(mapId);
    }
    return { valid, broken, unreadable, sources };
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
      if (absent && holds(stored, entryId, maps)) throw new InstalledMapChangedError();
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
      return (await read()).valid;
    },
    async inventory() {
      const [{ valid, unreadable }, present] = await Promise.all([read(), storage.fileSuffixes()]);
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
        const kept = record.suffixes.filter((suffix) => !files.has(suffix));
        if (current.entryId !== record.entryId || kept.some((suffix) => !current.suffixes.includes(suffix)))
          throw new Error('An update keeps only files of the stored map');
        if (written.some((suffix) => assetOfSuffix(suffix) !== null && current.suffixes.includes(suffix)))
          throw new Error('A stored asset is never written again');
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
      });
    },
    fetchFor(record) {
      let snapshot: Promise<ReadonlyMap<MapFileSuffix, Uint8Array>> | undefined;
      return storedMapFetch(record.mapId, async (suffix) => {
        snapshot ??= storage.readMap(record.mapId).then((stored) => {
          const current = installedRecord(stored.record);
          if (current === null || current.revision !== record.revision)
            throw new Error('Installed map changed before loading');
          return stored.files;
        });
        const files = await snapshot;
        return record.suffixes.includes(suffix) ? (files.get(suffix) ?? null) : null;
      });
    },
    pictureUrl(record) {
      const id = record.index.picture;
      const picture = id === undefined ? null : assetFileSuffix({ id, type: 'image/png' });
      if (picture === null || !record.suffixes.includes(picture)) return Promise.resolve(null);
      const key = `${record.mapId}:${record.revision}`;
      let url = pictures.get(key);
      if (url === undefined) {
        url = storage
          .readFile(record.mapId, picture)
          .then((bytes) =>
            bytes === null
              ? null
              : URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mapFileContentType(picture) })),
          );
        pictures.set(key, url);
      }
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
        })
      : createInstalledMapStore(desktopInstalledMapStorage(desktop), { budget: null });
  return platformStore;
}
