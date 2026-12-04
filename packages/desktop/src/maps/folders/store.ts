import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MAP_DOCUMENT_SUFFIXES, type MapFileSuffix } from '@open-northland/map-format';
import { ownTitleOf } from '@open-northland/map-import/map-versions';
import { isFullDisk, type MapDisk, nodeMapDisk, presentEntry } from '../disk.js';
import { MAX_INSTALLED_MAP_FILE_BYTES, parseInstalledMapId, parseInstalledMapSuffix } from '../installed.js';
import { readBoundedFile } from '../local-input.js';
import { storageFolder } from '../manifest.js';
import { type MapWrite, parseMapWrites } from '../store.js';
import { type CachedFolder, readFolderCache, writeFolderCache } from './cache.js';
import {
  contentRevision,
  type FileFact,
  type FileFacts,
  factsOf,
  folderDigest,
  mapFileName,
  mapFilesIn,
  metaFactsOf,
  sameStats,
  sha256,
  terrainSizeOf,
} from './folder.js';
import { rollForward, writeLooseFiles } from './journal.js';
import { folderNameBudget, freeFolderName, namedFrom } from './naming.js';
import { folderRecord } from './record.js';

/** What a commit of author's maps answers: `notTrashed` when the system's trash refused a map's folder,
 *  which then stays where it lay. */
export type AuthorMapCommit = 'committed' | 'full' | 'changed' | 'notTrashed';

/** A map the store holds deeper than any folder of its fits within the path limit. */
export class MapsFolderTooDeep extends Error {}

type Entry = CachedFolder;

/** The title in the map's own language the meta document among `files` gives; null without one. */
function titleOfWrite(files: MapWrite['files']): string | null {
  const meta = files.find(([suffix]) => suffix === MAP_DOCUMENT_SUFFIXES.meta)?.[1];
  if (meta === undefined) return null;
  try {
    return ownTitleOf(JSON.parse(new TextDecoder().decode(meta)));
  } catch {
    return null;
  }
}

/**
 * The author's maps as loose files, one folder per map under `root` named after its title, its files
 * named as in its zip. The disk is the truth: the store finds its maps by each folder's meta document
 * at its first call, and `cachePath` only spares reading files again whose size and time it knows.
 * A record's revision is the page's last write while the files are the ones it wrote, and otherwise
 * one named by the files' digest, so a write over a folder somebody changed answers `changed`.
 * Every call shares one queue with the versions of these maps, and none follows a symbolic link.
 */
export function createAuthorMapStore(
  root: string,
  cachePath: string,
  trash: (path: string) => Promise<void>,
  disk: MapDisk = nodeMapDisk,
  log: (message: string) => void = (message) => console.warn(message),
) {
  let pending: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const result = pending.then(run);
    pending = result.catch(() => undefined);
    return result;
  };
  let held: Map<string, Entry> | undefined;
  /** Whether `held` differs from the cache on disk. */
  let dirty = false;

  /** The entry of a folder whose facts were read again: the cached record while the content is the
   *  same, else one made from the folder. */
  const entryOf = async (
    folder: string,
    mapId: string,
    files: FileFacts,
    cached: Entry | undefined,
  ): Promise<Entry> => {
    if (cached !== undefined && folderDigest(files) === folderDigest(cached.files))
      return { ...cached, folder, files };
    const path = join(root, folder);
    const meta = await metaFactsOf(path, mapId);
    const record = folderRecord(
      mapId,
      contentRevision(folderDigest(files)),
      meta,
      await terrainSizeOf(path, mapId),
      files,
    );
    const named = cached?.named ?? namedFrom(folder, meta.title, mapId, folderNameBudget(root, mapId));
    return { folder, named, record, files };
  };
  /** The map folder `name` holds; null for an entry that is no folder. */
  const found = async (name: string, cached: Entry | undefined): Promise<Entry | null> => {
    const path = join(root, name);
    if ((await presentEntry(path))?.isDirectory() !== true) return null;
    await rollForward(disk, path);
    const { mapId, stats } = await mapFilesIn(path);
    const same = cached?.record.mapId === mapId ? cached : undefined;
    if (same !== undefined && sameStats(same.files, stats)) return same;
    return entryOf(name, mapId, await factsOf(path, mapId, stats, same?.files), same);
  };
  const saveCache = async (): Promise<void> => {
    if (held === undefined || !dirty) return;
    dirty = false;
    await writeFolderCache(disk, cachePath, held.values()).catch((error: unknown) => {
      dirty = true;
      log(`Could not write the maps folder cache: ${String(error)}`);
    });
  };
  // Seam of a later scan: what a person put into the maps folder (a zip, a folder without one meta
  // document) is skipped here, and read again only at the next start.
  const load = async (): Promise<Map<string, Entry>> => {
    if (held !== undefined) return held;
    const cache = await readFolderCache(cachePath);
    const maps = new Map<string, Entry>();
    for (const name of (await storageFolder(root)) ? (await readdir(root)).sort() : []) {
      if (name.startsWith('.')) continue;
      try {
        const entry = await found(name, cache.get(name));
        if (entry === null) continue;
        const mapId = String(entry.record.mapId);
        if (maps.has(mapId)) log(`Maps folder: ${name} holds map ${mapId} again; left out`);
        else maps.set(mapId, entry);
      } catch (error) {
        log(`Maps folder: ${name} left out: ${String(error)}`);
      }
    }
    held = maps;
    dirty = true;
    await saveCache();
    return maps;
  };
  /** `entry` checked against its folder, its record made again from the files where they changed;
   *  null once its folder is gone. */
  const current = async (mapId: string, entry: Entry): Promise<Entry | null> => {
    const maps = await load();
    const path = join(root, entry.folder);
    if (!(await storageFolder(path))) {
      maps.delete(mapId);
      dirty = true;
      return null;
    }
    await rollForward(disk, path);
    const { mapId: holds, stats } = await mapFilesIn(path);
    if (holds !== mapId) throw new Error('A map folder holds another map');
    if (sameStats(entry.files, stats)) return entry;
    const next = await entryOf(entry.folder, mapId, await factsOf(path, mapId, stats, entry.files), entry);
    maps.set(mapId, next);
    dirty = true;
    return next;
  };
  /** The bytes of one listed file of `entry`, which must be the ones its facts name. */
  const fileOf = async (entry: Entry, suffix: MapFileSuffix): Promise<Uint8Array> => {
    const mapId = String(entry.record.mapId);
    const path = join(root, entry.folder, mapFileName(mapId, suffix));
    const bytes = await readBoundedFile(path, MAX_INSTALLED_MAP_FILE_BYTES);
    if (sha256(bytes) !== entry.files.get(suffix)?.sha256) throw new Error('A map file changed while read');
    return bytes;
  };
  const listed = (entry: Entry): readonly MapFileSuffix[] =>
    (Array.isArray(entry.record.suffixes) ? entry.record.suffixes : []).flatMap((suffix: unknown) =>
      typeof suffix === 'string' && entry.files.has(suffix as MapFileSuffix) ? [suffix as MapFileSuffix] : [],
    );

  /** A new folder for map `mapId` titled `title`, its name free in `root` and within the path limit. */
  const newFolder = async (mapId: string, title: string | null): Promise<string> => {
    const budget = folderNameBudget(root, mapId);
    const taken = (await storageFolder(root)) ? await readdir(root) : [];
    const name = budget < 1 ? null : freeFolderName(title, mapId, budget, taken);
    if (name === null) throw new MapsFolderTooDeep('The maps folder lies too deep for a map folder');
    if (!(await storageFolder(root))) await disk.mkdir(root);
    await disk.mkdir(join(root, name));
    return name;
  };
  /** Writes `map` into its folder, a new one for a map the store does not hold, and remembers it. */
  const write = async (maps: Map<string, Entry>, map: MapWrite): Promise<void> => {
    const entry = maps.get(map.mapId);
    const folder = entry?.folder ?? (await newFolder(map.mapId, titleOfWrite(map.files)));
    const path = join(root, folder);
    try {
      const present =
        entry === undefined ? new Map<MapFileSuffix, unknown>() : (await mapFilesIn(path)).stats;
      const kept = new Set([...map.files.map(([suffix]) => suffix), ...(map.keep?.suffixes ?? [])]);
      await writeLooseFiles(
        disk,
        path,
        new Map(map.files.map(([suffix, bytes]) => [mapFileName(map.mapId, suffix), bytes])),
        [...present.keys()]
          .filter((suffix) => !kept.has(suffix))
          .map((suffix) => mapFileName(map.mapId, suffix)),
      );
    } catch (error) {
      if (entry === undefined) await disk.remove(path).catch(() => undefined);
      throw error;
    }
    const written = new Map(map.files.map(([suffix, bytes]) => [suffix, sha256(bytes)]));
    const { stats } = await mapFilesIn(path);
    const known = new Map<MapFileSuffix, FileFact>(entry?.files ?? []);
    for (const [suffix, stat] of stats) {
      const hash = written.get(suffix);
      if (hash !== undefined) known.set(suffix, { ...stat, sha256: hash });
    }
    const files = await factsOf(path, map.mapId, stats, known);
    maps.set(map.mapId, { folder, named: entry?.named ?? true, record: map.record, files });
    dirty = true;
  };
  /** Whether every write that keeps files finds its map at the revision it was made against. */
  const writable = async (maps: Map<string, Entry>, put: readonly MapWrite[]): Promise<boolean> => {
    for (const map of put) {
      if (map.keep === undefined) continue;
      const entry = maps.get(map.mapId);
      const now = entry === undefined ? null : await current(map.mapId, entry);
      if (now === null || now.record.revision !== map.keep.revision) return false;
      if (map.keep.suffixes.some((suffix) => !now.files.has(suffix))) return false;
    }
    return true;
  };

  return {
    serial,
    /** The maps folder, made where it is missing, for the system's file manager to show. */
    shownFolder: () =>
      serial(async () => {
        if (!(await storageFolder(root))) await disk.mkdir(root);
        return root;
      }),
    /** The folder of map `mapId`, or null for a map the store does not hold; called within `serial`. */
    async folderOf(mapId: string): Promise<string | null> {
      const entry = (await load()).get(mapId);
      if (entry === undefined) return null;
      const path = join(root, entry.folder);
      return (await storageFolder(path)) ? path : null;
    },
    list: () => serial(async () => [...(await load()).values()].map((entry) => entry.record)),
    holds: (mapId: string) => serial(async () => (await load()).has(mapId)),
    readFile: (rawId: unknown, rawSuffix: unknown) => {
      const mapId = parseInstalledMapId(rawId);
      const suffix = parseInstalledMapSuffix(rawSuffix);
      return serial(async () => {
        const entry = (await load()).get(mapId);
        const now = entry === undefined ? null : await current(mapId, entry);
        return now === null || !listed(now).includes(suffix) ? null : fileOf(now, suffix);
      });
    },
    readMap: (rawId: unknown) => {
      const mapId = parseInstalledMapId(rawId);
      return serial(async () => {
        const entry = (await load()).get(mapId);
        const now = entry === undefined ? null : await current(mapId, entry);
        if (now === null) return { record: null, files: [] };
        const files: (readonly [string, Uint8Array])[] = [];
        for (const suffix of listed(now)) files.push([suffix, await fileOf(now, suffix)]);
        await saveCache();
        return { record: now.record, files };
      });
    },
    /**
     * Sends the folders of `drop` to the system's trash, versions and all, and writes `rawPut`, each
     * map whole or over the files a `keep` names. A write that keeps files of a map no longer at its
     * revision answers `changed` and writes nothing; a refused trash stops the commit there.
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
        if (!(await writable(maps, put))) {
          await saveCache();
          return 'changed';
        }
        try {
          for (const mapId of drop) {
            const entry = maps.get(mapId);
            if (entry === undefined || put.some((map) => map.mapId === mapId)) continue;
            const path = join(root, entry.folder);
            if (await storageFolder(path)) await trash(path).catch(() => Promise.reject(new TrashRefused()));
            maps.delete(mapId);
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
    /** Renames the folder of map `mapId` after the map's title as it stands, while the game gave the
     *  folder its name; a refused rename is tried again at the next call. */
    renameAfterTitle: (rawId: unknown): Promise<void> => {
      const mapId = parseInstalledMapId(rawId);
      return serial(async () => {
        const maps = await load();
        const entry = maps.get(mapId);
        if (entry === undefined || !entry.named || !(await storageFolder(join(root, entry.folder)))) return;
        const { title } = await metaFactsOf(join(root, entry.folder), mapId);
        const budget = folderNameBudget(root, mapId);
        if (budget < 1 || namedFrom(entry.folder, title, mapId, budget)) return;
        const taken = (await readdir(root)).filter((name) => name !== entry.folder);
        const name = freeFolderName(title, mapId, budget, taken);
        if (name === null) return;
        try {
          await disk.rename(join(root, entry.folder), join(root, name));
        } catch (error) {
          log(`Could not rename the folder of map ${mapId}: ${String(error)}`);
          return;
        }
        maps.set(mapId, { ...entry, folder: name });
        dirty = true;
        await disk.flushFolder(root).catch(() => undefined);
        await saveCache();
      });
    },
  };
}

/** The system's trash refused a map's folder. */
class TrashRefused extends Error {}

export type AuthorMapStore = ReturnType<typeof createAuthorMapStore>;
