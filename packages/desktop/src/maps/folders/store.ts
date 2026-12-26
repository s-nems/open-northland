import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MAP_DOCUMENT_SUFFIXES, type MapFileSuffix, mapPartHolds } from '@open-northland/map-format';
import {
  freeVersionName,
  manualVersionName,
  mapZipVersion,
  ownTitleOf,
} from '@open-northland/map-import/map-versions';
import type { MapsFolderProblem } from '@open-northland/map-import/maps-folder';
import { isFullDisk, type MapDisk, nodeMapDisk, presentEntry } from '../disk.js';
import {
  MAX_INSTALLED_MAP_FILE_BYTES,
  parseInstalledMapId,
  parseInstalledMapSuffix,
  parseMapPart,
} from '../installed.js';
import { readBoundedFile } from '../local-input.js';
import { storageFolder } from '../manifest.js';
import { type MapWrite, parseMapWrites } from '../store.js';
import {
  type FolderEntry,
  type MapsEntry,
  readFolderCache,
  writeFolderCache,
  type ZipEntry,
} from './cache.js';
import {
  contentRevision,
  type FileFact,
  factsOf,
  folderDigest,
  mapFileName,
  mapFilesIn,
  metaFactsOf,
  sameStats,
  sha256,
} from './folder.js';
import { discardWrite, finishSave, writeLooseFiles } from './journal.js';
import { folderNameBudget, freeFolderName, namedFrom, VERSIONS_FOLDER } from './naming.js';
import type { MapsFolderListing } from './problems.js';
import { emptyScanMemory, scanMapsFolder } from './scan.js';
import { zipBytes, zipMapFiles } from './zip-entry.js';

/** What a commit of author's maps answers: `notTrashed` when the system's trash refused a map's folder,
 *  which then stays where it lay for the page to keep in its own bin. */
export type AuthorMapCommit = 'committed' | 'full' | 'changed' | 'notTrashed';

/** How unpacking a map's zip into a folder ended: `changed` when the zip holds no longer what the list
 *  showed, which then stays where it lay, as on a full disk. */
export type ZipUnpack = 'unpacked' | 'changed' | 'full';

/** A map the store holds deeper than any folder of its fits within the path limit. */
export class MapsFolderTooDeep extends Error {}

/** Whether `record` names a map the author moved into the app's bin. */
function inAppBin(record: Record<string, unknown>): boolean {
  const editor = record.editor;
  if (typeof editor !== 'object' || editor === null) return false;
  return typeof (editor as Record<string, unknown>).binnedAt === 'number';
}

/** The title in the map's own language the meta document among `files` gives; null without one. */
function titleOfWrite(files: Iterable<readonly [MapFileSuffix, Uint8Array]>): string | null {
  const meta = [...files].find(([suffix]) => suffix === MAP_DOCUMENT_SUFFIXES.meta)?.[1];
  if (meta === undefined) return null;
  try {
    return ownTitleOf(JSON.parse(new TextDecoder().decode(meta)));
  } catch {
    return null;
  }
}

/**
 * The author's maps in the maps folder `root`: one folder per map named after its title, its files
 * loose and named as in its zip, and the map zips a person put there, served in place and read-only.
 * The disk is the truth: a scan (`rescan`, and the first call) reads the folder's top level and lists
 * what it cannot use as problems, and `cachePath` only spares reading files again whose size and time
 * it knows. A record's revision is the page's last write while the files are the ones it wrote, and
 * otherwise one named by the files' digest, so a write over a folder somebody changed answers
 * `changed`. Every call shares one queue with the versions of these maps, and none follows a symbolic
 * link. Nothing the store cannot read is ever written to or deleted.
 */
export function createAuthorMapStore(
  root: string,
  cachePath: string,
  /** Moves a map's folder away; `fromBin` says the map already left the list for the app's bin, so a
   *  shell may keep it in the profile's own trash where the system refuses it. A refusal rejects. */
  trash: (path: string, fromBin: boolean) => Promise<void>,
  disk: MapDisk = nodeMapDisk,
  log: (message: string) => void = (message) => console.warn(message),
) {
  let pending: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const result = pending.then(run);
    pending = result.catch(() => undefined);
    return result;
  };
  let held: Map<string, MapsEntry> | undefined;
  let problems: readonly MapsFolderProblem[] = [];
  const memory = emptyScanMemory();
  /** Whether `held` differs from the cache on disk. */
  let dirty = false;
  /** The files of the zip last served, while it keeps its bytes. */
  let served: { readonly sha256: string; readonly files: ReadonlyMap<MapFileSuffix, Uint8Array> } | undefined;

  const saveCache = async (): Promise<void> => {
    if (held === undefined || !dirty) return;
    dirty = false;
    await writeFolderCache(disk, cachePath, held.values()).catch((error: unknown) => {
      dirty = true;
      log(`Could not write the maps folder cache: ${String(error)}`);
    });
  };
  /** Reads the maps folder again; an entry that kept its sizes and times is not read. */
  const scan = async (): Promise<Map<string, MapsEntry>> => {
    // What the store wrote, renamed or unpacked since the last scan is known as it left it.
    const holding =
      held === undefined ? [...(await readFolderCache(cachePath)).values()] : [...held.values()];
    memory.known = new Map([...memory.known, ...holding.map((entry) => [entry.name, entry] as const)]);
    memory.holders = new Map(holding.map((entry) => [String(entry.record.mapId), entry.name]));
    const scanned = await scanMapsFolder(root, disk, memory);
    // A caller may hold the map of the last scan: it sees this one.
    held ??= new Map();
    held.clear();
    for (const [mapId, entry] of scanned.maps) held.set(mapId, entry);
    problems = scanned.problems;
    dirty = true;
    await saveCache();
    return held;
  };
  const load = async (): Promise<Map<string, MapsEntry>> => held ?? scan();
  const pathOf = (entry: MapsEntry): string => join(root, entry.name);

  /** `entry` checked against the disk, its sizes and times alone; on a difference the maps folder is
   *  read again and the entry as that scan finds it answered, null once it holds the map no more. */
  const current = async (mapId: string, entry: MapsEntry): Promise<MapsEntry | null> => {
    const path = pathOf(entry);
    const stat = await presentEntry(path);
    if (entry.kind === 'zip') {
      if (stat?.isFile() === true && stat.size === entry.size && stat.mtimeMs === entry.mtimeMs) return entry;
    } else if (stat?.isDirectory() === true) {
      const listed = await finishSave(disk, path)
        .then(() => mapFilesIn(path))
        .catch(() => null);
      if (listed?.mapId === mapId && sameStats(entry.files, listed.stats)) return entry;
    }
    return (await scan()).get(mapId) ?? null;
  };
  /** The files of the zip `entry` names, which must hold the bytes it was listed with. */
  const zipFilesOf = async (entry: ZipEntry): Promise<ReadonlyMap<MapFileSuffix, Uint8Array>> => {
    if (served?.sha256 === entry.sha256) return served.files;
    const bytes = await zipBytes(pathOf(entry));
    if (sha256(bytes) !== entry.sha256) throw new FileChanged();
    const read = await zipMapFiles(bytes);
    if (!('files' in read) || read.mapId !== entry.record.mapId) throw new FileChanged();
    served = { sha256: entry.sha256, files: read.files };
    return read.files;
  };
  /** The bytes of one listed file of `entry`, which must be the ones its facts name. */
  const fileOf = async (entry: MapsEntry, suffix: MapFileSuffix): Promise<Uint8Array> => {
    if (entry.kind === 'zip') {
      const bytes = (await zipFilesOf(entry)).get(suffix);
      if (bytes === undefined) throw new FileChanged();
      return bytes;
    }
    const mapId = String(entry.record.mapId);
    const bytes = await readBoundedFile(
      join(pathOf(entry), mapFileName(mapId, suffix)),
      MAX_INSTALLED_MAP_FILE_BYTES,
    );
    if (sha256(bytes) !== entry.files.get(suffix)?.sha256) throw new FileChanged();
    return bytes;
  };
  /** What `read` makes of map `mapId` as the disk holds it now; null once the store holds it no more.
   *  A file changed under the same size and time shows only in its digest: the entry is then read
   *  again whole, once. */
  const readCurrent = async <T>(mapId: string, read: (entry: MapsEntry) => Promise<T>): Promise<T | null> => {
    const entry = (await load()).get(mapId);
    const now = entry === undefined ? null : await current(mapId, entry);
    if (now === null) return null;
    try {
      return await read(now);
    } catch (error) {
      if (!(error instanceof FileChanged)) throw error;
      held?.delete(mapId);
      memory.known = new Map([...memory.known].filter(([name]) => name !== now.name));
      const again = (await scan()).get(mapId);
      return again === undefined ? null : read(again);
    }
  };
  const listed = (entry: MapsEntry): readonly MapFileSuffix[] =>
    (Array.isArray(entry.record.suffixes) ? entry.record.suffixes : []).flatMap((suffix: unknown) =>
      typeof suffix === 'string' && (entry.kind === 'zip' || entry.files.has(suffix as MapFileSuffix))
        ? [suffix as MapFileSuffix]
        : [],
    );

  /** A folder this call makes for map `mapId` titled `title`, its name free in `root` and within the
   *  path limit; a name the file system holds already, however it folds names, takes the next ` (n)`. */
  const newFolder = async (mapId: string, title: string | null): Promise<string> => {
    const budget = folderNameBudget(root, mapId);
    const tooDeep = () => new MapsFolderTooDeep('The maps folder lies too deep for a map folder');
    if (budget < 1) throw tooDeep();
    if (!(await storageFolder(root))) await disk.mkdir(root);
    const taken = await readdir(root);
    for (;;) {
      const name = freeFolderName(title, mapId, budget, taken);
      if (name === null) throw tooDeep();
      try {
        await disk.makeFolder(join(root, name));
        return name;
      } catch (error) {
        if ((error as NodeJS.ErrnoException | null)?.code !== 'EEXIST') throw error;
        taken.push(name);
      }
    }
  };
  /** Takes away what a failed first write left in `name`, the folder `newFolder` made for it: the map's
   *  files `written` and the save's own, then the folder once empty. Anything else keeps it there. */
  const discardFolder = async (name: string, written: Iterable<string>): Promise<void> => {
    const path = join(root, name);
    await discardWrite(disk, path, written).catch(() => undefined);
    await disk.removeFolder(path).catch(() => undefined);
  };
  /** The folder entry of `name` after a write of `written`, its other files' facts kept from `known`. */
  const writtenEntry = async (
    name: string,
    mapId: string,
    named: boolean,
    record: Record<string, unknown>,
    written: ReadonlyMap<MapFileSuffix, Uint8Array>,
    known: FolderEntry['files'],
  ): Promise<FolderEntry> => {
    const path = join(root, name);
    const { stats } = await mapFilesIn(path);
    const facts = new Map<MapFileSuffix, FileFact>(known);
    for (const [suffix, stat] of stats) {
      const bytes = written.get(suffix);
      if (bytes !== undefined) facts.set(suffix, { ...stat, sha256: sha256(bytes) });
    }
    return { kind: 'folder', name, named, record, files: await factsOf(path, mapId, stats, facts) };
  };
  /** Writes `map` into its folder, a new one for a map the store does not hold, and remembers it; a
   *  zip takes only the page's record over its own. */
  const write = async (maps: Map<string, MapsEntry>, map: MapWrite): Promise<void> => {
    const entry = maps.get(map.mapId);
    if (entry?.kind === 'zip') {
      maps.set(map.mapId, { ...entry, record: map.record });
      dirty = true;
      return;
    }
    const name = entry?.name ?? (await newFolder(map.mapId, titleOfWrite(map.files)));
    const path = join(root, name);
    const writes = new Map(map.files.map(([suffix, bytes]) => [mapFileName(map.mapId, suffix), bytes]));
    try {
      const present =
        entry === undefined ? new Map<MapFileSuffix, unknown>() : (await mapFilesIn(path)).stats;
      const kept = new Set([...map.files.map(([suffix]) => suffix), ...(map.keep?.suffixes ?? [])]);
      await writeLooseFiles(
        disk,
        path,
        map.mapId,
        writes,
        [...present.keys()]
          .filter((suffix) => !kept.has(suffix))
          .map((suffix) => mapFileName(map.mapId, suffix)),
      );
    } catch (error) {
      if (entry === undefined) await discardFolder(name, writes.keys());
      throw error;
    }
    const written = new Map(map.files);
    maps.set(
      map.mapId,
      await writtenEntry(
        name,
        map.mapId,
        entry?.named ?? true,
        map.record,
        written,
        entry?.files ?? new Map(),
      ),
    );
    dirty = true;
  };
  /** Whether every write that keeps files finds its map at the revision it was made against; a zip,
   *  read-only, takes a record alone, over all its files. */
  const writable = async (maps: Map<string, MapsEntry>, put: readonly MapWrite[]): Promise<boolean> => {
    for (const map of put) {
      const entry = maps.get(map.mapId);
      if (map.keep === undefined) {
        if (entry?.kind === 'zip') return false;
        continue;
      }
      const now = entry === undefined ? null : await current(map.mapId, entry);
      if (now === null || now.record.revision !== map.keep.revision) return false;
      if (now.kind === 'zip' && (map.files.length > 0 || map.keep.suffixes.length !== listed(now).length))
        return false;
      if (now.kind === 'folder' && map.keep.suffixes.some((suffix) => !now.files.has(suffix))) return false;
    }
    return true;
  };

  /** The entries of `drop` as the disk holds them now, the maps `put` writes left out; null when one
   *  no longer holds the map the person chose to remove. */
  const droppable = async (
    maps: Map<string, MapsEntry>,
    drop: readonly string[],
    put: readonly MapWrite[],
  ): Promise<MapsEntry[] | null> => {
    const entries: MapsEntry[] = [];
    for (const mapId of drop) {
      const entry = maps.get(mapId);
      if (entry === undefined || put.some((map) => map.mapId === mapId)) continue;
      const now = await current(mapId, entry);
      if (now === null) return null;
      entries.push(now);
    }
    return entries;
  };

  /** Unpacks the zip `entry` into a new folder named after its title and moves the zip into that
   *  folder's `Versions/` under the manual version name; on any failure what the unpack wrote goes and
   *  the zip stays where it lay. */
  const unpackZip = async (maps: Map<string, MapsEntry>, entry: ZipEntry): Promise<ZipUnpack> => {
    const mapId = String(entry.record.mapId);
    const zipPath = pathOf(entry);
    const bytes = await zipBytes(zipPath);
    if (sha256(bytes) !== entry.sha256) return 'changed';
    const files = await zipFilesOf(entry);
    const facts = await mapZipVersion(bytes);
    const name = await newFolder(mapId, titleOfWrite(files));
    const path = join(root, name);
    const writes = new Map([...files].map(([suffix, file]) => [mapFileName(mapId, suffix), file]));
    const versions = join(path, VERSIONS_FOLDER);
    let madeVersions = false;
    try {
      await writeLooseFiles(disk, path, mapId, writes, []);
      await disk.makeFolder(versions);
      madeVersions = true;
      const kept = manualVersionName(facts?.title ?? null, facts?.label ?? null, facts?.revision ?? null);
      await disk.rename(zipPath, join(versions, freeVersionName(kept, [])));
      await disk.flushFolder(root).catch(() => undefined);
    } catch (error) {
      if (madeVersions) await disk.removeFolder(versions).catch(() => undefined);
      await discardFolder(name, writes.keys());
      if (isFullDisk(error)) return 'full';
      throw error;
    }
    const unpacked = await writtenEntry(name, mapId, true, entry.record, files, new Map());
    const revision = contentRevision(folderDigest(unpacked.files));
    maps.set(mapId, { ...unpacked, record: { ...entry.record, revision } });
    dirty = true;
    return 'unpacked';
  };

  return {
    serial,
    /** The maps folder, made where it is missing, for the system's file manager to show. */
    shownFolder: () =>
      serial(async () => {
        // A link in its place is shown as it is: the listing names it as a problem.
        if ((await presentEntry(root)) === null) await disk.mkdir(root);
        return root;
      }),
    /** Reads the maps folder again and answers what the page lists of it beyond the records. */
    rescan: (): Promise<MapsFolderListing> =>
      serial(async () => {
        const maps = await scan();
        const zips = [...maps.values()].flatMap((entry) =>
          entry.kind === 'zip' ? [{ mapId: String(entry.record.mapId), name: entry.name }] : [],
        );
        return { zips, problems };
      }),
    /** The folder of map `mapId`, or null for a map the store holds in no folder of its own; called
     *  within `serial`. */
    async folderOf(mapId: string): Promise<string | null> {
      const entry = (await load()).get(mapId);
      if (entry?.kind !== 'folder') return null;
      const path = pathOf(entry);
      return (await storageFolder(path)) ? path : null;
    },
    list: () => serial(async () => [...(await load()).values()].map((entry) => entry.record)),
    holds: (mapId: string) => serial(async () => (await load()).has(mapId)),
    readFile: (rawId: unknown, rawSuffix: unknown) => {
      const mapId = parseInstalledMapId(rawId);
      const suffix = parseInstalledMapSuffix(rawSuffix);
      return serial(async () =>
        readCurrent(mapId, async (now) => (listed(now).includes(suffix) ? fileOf(now, suffix) : null)),
      );
    },
    readMap: (rawId: unknown, rawPart?: unknown) => {
      const mapId = parseInstalledMapId(rawId);
      const part = parseMapPart(rawPart);
      return serial(async () => {
        const read = await readCurrent(mapId, async (now) => {
          const files: (readonly [string, Uint8Array])[] = [];
          for (const suffix of listed(now))
            if (mapPartHolds(part, suffix)) files.push([suffix, await fileOf(now, suffix)]);
          return { record: now.record, files };
        });
        await saveCache();
        return read ?? { record: null, files: [] };
      });
    },
    /**
     * Sends the folders or zips of `drop` to the system's trash, versions and all, and writes `rawPut`,
     * each map whole or over the files a `keep` names. A write that keeps files of a map no longer at
     * its revision, one that writes a file of a zip, or a map to remove that its place no longer holds,
     * answers `changed` and changes nothing; a refused trash stops the commit there.
     */
    commit: (drop: readonly string[], rawPut: unknown): Promise<AuthorMapCommit> => {
      const put = parseMapWrites(rawPut);
      if (put.some((map) => map.record.source !== 'editor')) throw new Error('Not an author map');
      // The meta document names the map's folder and, at the next start, the map.
      const meta = MAP_DOCUMENT_SUFFIXES.meta;
      if (
        put.some(
          (map) => !map.files.some(([suffix]) => suffix === meta) && !map.keep?.suffixes.includes(meta),
        )
      )
        throw new Error("An author's map holds its meta document");
      return serial(async () => {
        const maps = await load();
        const dropping = (await writable(maps, put)) ? await droppable(maps, drop, put) : null;
        if (dropping === null) {
          await saveCache();
          return 'changed';
        }
        try {
          for (const entry of dropping) {
            if ((await presentEntry(pathOf(entry))) !== null)
              await trash(pathOf(entry), inAppBin(entry.record)).catch(() =>
                Promise.reject(new TrashRefused()),
              );
            maps.delete(String(entry.record.mapId));
            dirty = true;
          }
          for (const map of put) await write(maps, map);
        } catch (error) {
          await saveCache();
          if (error instanceof TrashRefused) return 'notTrashed';
          if (isFullDisk(error)) return 'full';
          throw error;
        }
        await saveCache();
        return 'committed';
      });
    },
    /** Unpacks map `mapId`, served from a zip in the maps folder, into a folder of its own, where the
     *  editor writes it, and keeps the zip as a version there. */
    unpack: (rawId: unknown): Promise<ZipUnpack> => {
      const mapId = parseInstalledMapId(rawId);
      return serial(async () => {
        const maps = await load();
        const entry = maps.get(mapId);
        const now = entry === undefined ? null : await current(mapId, entry);
        if (now?.kind !== 'zip') return 'changed';
        const unpacked = await unpackZip(maps, now);
        await saveCache();
        return unpacked;
      });
    },
    /** Renames the folder of map `mapId` after the map's title as it stands, while the game gave the
     *  folder its name; a refused rename is tried again at the next call. */
    renameAfterTitle: (rawId: unknown): Promise<void> => {
      const mapId = parseInstalledMapId(rawId);
      return serial(async () => {
        const maps = await load();
        const entry = maps.get(mapId);
        if (entry?.kind !== 'folder' || !entry.named || !(await storageFolder(pathOf(entry)))) return;
        const { title } = await metaFactsOf(pathOf(entry), mapId);
        const budget = folderNameBudget(root, mapId);
        if (budget < 1 || namedFrom(entry.name, title, mapId, budget)) return;
        const taken = (await readdir(root)).filter((name) => name !== entry.name);
        const name = freeFolderName(title, mapId, budget, taken);
        if (name === null) return;
        try {
          await disk.rename(pathOf(entry), join(root, name));
        } catch (error) {
          log(`Could not rename the folder of map ${mapId}: ${String(error)}`);
          return;
        }
        maps.set(mapId, { ...entry, name });
        dirty = true;
        await disk.flushFolder(root).catch(() => undefined);
        await saveCache();
      });
    },
  };
}

/** The system's trash refused a map's folder. */
class TrashRefused extends Error {}

/** A map file holds other bytes than the store listed it with, under the same size and time. */
class FileChanged extends Error {
  constructor() {
    super('A map file changed while read');
  }
}

export type AuthorMapStore = ReturnType<typeof createAuthorMapStore>;
