import { randomUUID } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { MAX_MAP_FILES, type MapFileSuffix } from '@open-northland/data/map-format';
import { type MapDisk, nodeMapDisk } from './disk.js';
import {
  INSTALLED_MAP_GENERATION,
  MAX_INSTALLED_MAP_RECORD_BYTES,
  parseInstalledMapFileWrite,
  parseInstalledMapId,
  parseInstalledMapSuffix,
} from './installed.js';

import { readBoundedFile } from './local-input.js';
import {
  holdsSource,
  parseSourceRecord,
  parseSourceWrite,
  parseStoredSource,
  readSource,
  type StoredSource,
  writeSource,
} from './local-source.js';

export const MANIFEST_VERSION = 7;
/** The first version that kept a player's original files of a local import; their layout has not
 *  changed since. */
export const FIRST_SOURCE_MANIFEST_VERSION = 2;
const MANIFEST = 'installed.json';
const PARTIAL_MANIFEST = `${MANIFEST}.partial`;
const GENERATIONS = 'files';
/** Bounds the one read of the manifest, which holds records and never a map's files: a design value
 *  far above a profile of thousands of maps. */
export const MAX_MANIFEST_BYTES = 256 * 1024 * 1024;
/** Bounds the source entries read from an older manifest, far above the imports one player keeps. */
export const MAX_OLDER_SOURCES = 5000;
/** Bounds one IPC request, not the total installed collection. */
const MAX_COMMIT_BYTES = 512 * 1024 * 1024;
const MAX_COMMIT_MAPS = 5000;
/** The error codes of a disk, or a user's disk quota, with no room left. */
const FULL_DISK_CODES: ReadonlySet<string> = new Set(['ENOSPC', 'EDQUOT']);

/** What a commit answers the page. A full disk, and a stored map that left the revision a write keeps
 *  files from, are answers, not failures: an IPC rejection reaches the page with its message alone. */
export type MapCommitOutcome = 'committed' | 'full' | 'changed';

interface StoredMap {
  readonly mapId: string;
  readonly folder: string;
  readonly record: Record<string, unknown>;
  readonly suffixes: readonly MapFileSuffix[];
}
/** The files of the stored map a write keeps from its live generation, which must be at `revision`. */
interface KeptFiles {
  readonly revision: string;
  readonly suffixes: readonly MapFileSuffix[];
}
interface MapWrite {
  readonly mapId: string;
  readonly record: Record<string, unknown>;
  readonly files: readonly (readonly [MapFileSuffix, Uint8Array])[];
  readonly keep?: KeptFiles;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Invalid map metadata');
  return value as Record<string, unknown>;
}
function metadata(value: unknown): Record<string, unknown> {
  const record = object(value);
  parseInstalledMapId(record.mapId);
  if (typeof record.revision !== 'string' || !INSTALLED_MAP_GENERATION.test(record.revision))
    throw new Error('Invalid map revision');
  // The app owns the record schema; the shell owns containment and bounded persistence.
  const json = JSON.stringify(record);
  if (Buffer.byteLength(json) > MAX_INSTALLED_MAP_RECORD_BYTES)
    throw new Error('Map metadata exceeds the size limit');
  return JSON.parse(json) as Record<string, unknown>;
}
function keptFiles(raw: unknown): KeptFiles {
  const value = object(raw);
  if (
    typeof value.revision !== 'string' ||
    !INSTALLED_MAP_GENERATION.test(value.revision) ||
    !Array.isArray(value.suffixes) ||
    value.suffixes.length > MAX_MAP_FILES
  )
    throw new Error('Invalid kept map files');
  return { revision: value.revision, suffixes: value.suffixes.map(parseInstalledMapSuffix) };
}
function writes(raw: unknown, sourceBytes = 0): MapWrite[] {
  if (!Array.isArray(raw) || raw.length > MAX_COMMIT_MAPS) throw new Error('Invalid map batch');
  let total = sourceBytes;
  const ids = new Set<string>();
  return raw.map((item: unknown) => {
    const value = object(item);
    const record = metadata(value.record);
    total += Buffer.byteLength(JSON.stringify(record));
    if (total > MAX_COMMIT_BYTES) throw new Error('Map batch exceeds the size limit');
    const mapId = parseInstalledMapId(record.mapId);
    if (ids.has(mapId)) throw new Error('Duplicate map id');
    ids.add(mapId);
    const keep = value.keep === undefined ? undefined : keptFiles(value.keep);
    const kept = keep?.suffixes.length ?? 0;
    if (!Array.isArray(value.files) || (value.files.length === 0 && keep === undefined))
      throw new Error('Invalid map files');
    if (value.files.length + kept > MAX_MAP_FILES) throw new Error('Map holds too many files');
    const seen = new Set<string>(keep?.suffixes);
    if (seen.size !== kept) throw new Error('Duplicate map file');
    const files = value.files.map((pair: unknown): readonly [MapFileSuffix, Uint8Array] => {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('Invalid map file');
      const parsed = parseInstalledMapFileWrite(mapId, pair[0], pair[1]);
      if (seen.has(parsed.suffix)) throw new Error('Duplicate map file');
      seen.add(parsed.suffix);
      total += parsed.bytes.byteLength;
      if (total > MAX_COMMIT_BYTES) throw new Error('Map batch exceeds the size limit');
      return [parsed.suffix, parsed.bytes.slice()];
    });
    if (!seen.has('.json')) throw new Error('Map terrain is missing');
    return { mapId, record, files, ...(keep === undefined ? {} : { keep }) };
  });
}

function isFullDisk(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code !== undefined && FULL_DISK_CODES.has(code);
}

interface Manifest {
  readonly maps: StoredMap[];
  readonly sources: StoredSource[];
  /** Folders of an older manifest's local sources this build cannot read: the player's files, never
   *  cleaned away. */
  readonly unreadable: readonly string[];
}

/** The manifest on disk, and whether the generation folders beside it are this build's to clean. */
interface LiveManifest {
  readonly manifest: Manifest;
  readonly owned: boolean;
}

/** The generation folder an untrusted source entry names, or null when it names none. */
function namedFolder(raw: unknown): string | null {
  const folder = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).folder : null;
  return typeof folder === 'string' && INSTALLED_MAP_GENERATION.test(folder) ? folder : null;
}

/**
 * What this build keeps of an older manifest: the original files of each local import, the one thing
 * read across versions, for the app to rebuild its maps from. The folder of an entry this build cannot
 * parse, or whose files are not all there, is kept unread. Converted maps are not read: catalogue maps
 * install again and local ones are rebuilt.
 */
async function olderManifest(root: string, data: Record<string, unknown>): Promise<Manifest> {
  if (typeof data.version !== 'number' || data.version < FIRST_SOURCE_MANIFEST_VERSION)
    return { maps: [], sources: [], unreadable: [] };
  if (!Array.isArray(data.sources) || data.sources.length > MAX_OLDER_SOURCES)
    throw new Error('Invalid installed-map manifest');
  const sources: StoredSource[] = [];
  const unreadable = new Set<string>();
  for (const raw of data.sources as unknown[]) {
    const source = await intactSource(root, raw, sources);
    const folder = namedFolder(raw);
    if (source !== null) sources.push(source);
    else if (folder !== null) unreadable.add(folder);
  }
  const named = new Set(sources.map((item) => item.folder));
  return { maps: [], sources, unreadable: [...unreadable].filter((folder) => !named.has(folder)) };
}

/** `raw` as a source entry of its own entry and folder whose files are all on disk, else null. */
async function intactSource(
  root: string,
  raw: unknown,
  earlier: readonly StoredSource[],
): Promise<StoredSource | null> {
  let source: StoredSource;
  try {
    source = parseStoredSource(raw);
  } catch {
    return null;
  }
  if (earlier.some((item) => item.record.entryId === source.record.entryId || item.folder === source.folder))
    return null;
  return (await holdsSource(join(root, GENERATIONS, source.folder), source)) ? source : null;
}

async function manifest(root: string): Promise<LiveManifest> {
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedFile(join(root, MANIFEST), MAX_MANIFEST_BYTES);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { manifest: { maps: [], sources: [], unreadable: [] }, owned: true };
    throw error;
  }
  const data = object(JSON.parse(new TextDecoder().decode(bytes)));
  // An older version's generations stay until this build commits. A newer version belongs to a newer
  // build, whose files this one must not touch.
  if (typeof data.version === 'number' && data.version < MANIFEST_VERSION)
    return { manifest: await olderManifest(root, data), owned: false };
  if (
    data.version !== MANIFEST_VERSION ||
    !Array.isArray(data.maps) ||
    !Array.isArray(data.sources) ||
    !Array.isArray(data.unreadable) ||
    data.unreadable.length > MAX_OLDER_SOURCES
  )
    throw new Error('Invalid installed-map manifest');
  const unreadable = data.unreadable.map((folder: unknown) => {
    if (typeof folder !== 'string' || !INSTALLED_MAP_GENERATION.test(folder))
      throw new Error('Invalid installed-map manifest');
    return folder;
  });
  const maps = data.maps.map((raw: unknown) => {
    const map = object(raw);
    const mapId = parseInstalledMapId(map.mapId);
    const record = metadata(map.record);
    if (
      record.mapId !== mapId ||
      typeof map.folder !== 'string' ||
      !INSTALLED_MAP_GENERATION.test(map.folder) ||
      !Array.isArray(map.suffixes)
    )
      throw new Error('Invalid installed-map entry');
    const suffixes = map.suffixes.map(parseInstalledMapSuffix);
    if (!suffixes.includes('.json') || new Set(suffixes).size !== suffixes.length)
      throw new Error('Invalid installed-map files');
    return { mapId, record, folder: map.folder, suffixes };
  });
  return { manifest: { maps, sources: data.sources.map(parseStoredSource), unreadable }, owned: true };
}

/** The live files a write keeps, or null when the stored map is not the one it was made against. */
function keptPaths(
  root: string,
  live: Manifest,
  map: MapWrite,
  drop: ReadonlySet<string>,
): readonly string[] | null {
  if (map.keep === undefined) return [];
  const { revision, suffixes } = map.keep;
  const stored = live.maps.find((item) => item.mapId === map.mapId);
  if (
    stored === undefined ||
    drop.has(map.mapId) ||
    stored.record.revision !== revision ||
    suffixes.some((suffix) => !stored.suffixes.includes(suffix))
  )
    return null;
  return suffixes.map((suffix) => join(root, GENERATIONS, stored.folder, `${map.mapId}${suffix}`));
}

const namedFolders = (live: Manifest): readonly string[] => [
  ...[...live.maps, ...live.sources].map((item) => item.folder),
  ...live.unreadable,
];

/** A folder of the store itself, never a symbolic link out of the profile. */
async function storageFolder(path: string): Promise<boolean> {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (info?.isSymbolicLink()) throw new Error('Symbolic storage directory');
  return info !== undefined;
}

/**
 * Files are immutable per generation; publishing one manifest commits both metadata and the pack, and
 * a write may keep a stored map's other files from its live generation. Every file a manifest names is
 * flushed before the manifest replaces the previous one. Reads and writes share a queue so cleanup
 * cannot remove a generation while a snapshot reads it.
 */
export function createDesktopMapStore(root: string, disk: MapDisk = nodeMapDisk) {
  let pending: Promise<unknown> = Promise.resolve();
  // One shell owns this profile. Listing thumbnails must not reparse the whole manifest per image.
  let current: Manifest | undefined;
  const partial = join(root, PARTIAL_MANIFEST);
  /** Removes the generation folders the live manifest does not name: what a crash or a failed cleanup
   *  left, and generations a commit replaced. */
  const clean = async (live: Manifest): Promise<void> => {
    if (!(await storageFolder(root)) || !(await storageFolder(join(root, GENERATIONS)))) return;
    const keep = new Set(namedFolders(live));
    const folders = await readdir(join(root, GENERATIONS));
    await Promise.allSettled(
      folders
        .filter((folder) => INSTALLED_MAP_GENERATION.test(folder) && !keep.has(folder))
        .map((folder) => disk.remove(join(root, GENERATIONS, folder))),
    );
  };
  const liveMaps = async (): Promise<Manifest> => {
    if (current !== undefined) return current;
    const read = await manifest(root);
    // No build reads a partial manifest, so one a crash left goes whatever the manifest's version; an
    // older version's generations stay until this build commits. Cleanup ends before the queue moves
    // on, and what it fails to remove is left to the next one.
    await Promise.allSettled([disk.remove(partial), ...(read.owned ? [clean(read.manifest)] : [])]);
    current = read.manifest;
    return current;
  };
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const result = pending.then(run);
    pending = result.catch(() => undefined);
    return result;
  };
  // A file system without hard links (FAT, exFAT, some network shares) keeps a flushed copy instead.
  const keepFile = (from: string, to: string): Promise<void> =>
    disk.link(from, to).catch(() => disk.copy(from, to));
  return {
    list: () =>
      serial(async () => {
        const live = await liveMaps();
        return [...live.maps, ...live.sources].map((item) => item.record);
      }),
    readSource: (rawId: unknown) => {
      const entryId = parseInstalledMapId(rawId);
      return serial(async () => {
        const source = (await liveMaps()).sources.find((item) => item.record.entryId === entryId);
        if (source === undefined) return null;
        const path = join(root, GENERATIONS, source.folder);
        if ((await lstat(path)).isSymbolicLink()) throw new Error('Symbolic source directory');
        return readSource(path, source);
      });
    },
    readFile: (rawId: unknown, rawSuffix: unknown) => {
      const mapId = parseInstalledMapId(rawId);
      const suffix = parseInstalledMapSuffix(rawSuffix);
      return serial(async () => {
        const map = (await liveMaps()).maps.find((item) => item.mapId === mapId);
        return map === undefined || !map.suffixes.includes(suffix)
          ? null
          : new Uint8Array(await readFile(join(root, GENERATIONS, map.folder, `${mapId}${suffix}`)));
      });
    },
    readMap: (rawId: unknown) => {
      const mapId = parseInstalledMapId(rawId);
      return serial(async () => {
        const map = (await liveMaps()).maps.find((item) => item.mapId === mapId);
        if (map === undefined) return { record: null, files: [] };
        const files = await Promise.all(
          map.suffixes.map(
            async (suffix): Promise<readonly [string, Uint8Array]> => [
              suffix,
              new Uint8Array(await readFile(join(root, GENERATIONS, map.folder, `${mapId}${suffix}`))),
            ],
          ),
        );
        return { record: map.record, files };
      });
    },
    commit: (
      rawDrop: unknown,
      rawPut: unknown,
      rawSources: unknown = { drop: [] },
    ): Promise<MapCommitOutcome> => {
      const changes = object(rawSources);
      if (!Array.isArray(changes.drop) || changes.drop.length > MAX_COMMIT_MAPS)
        throw new Error('Invalid source removals');
      const sourceDrop = new Set(changes.drop.map(parseInstalledMapId));
      const sourcePut = changes.put === undefined ? undefined : parseSourceWrite(changes.put);
      const expected = changes.expected === undefined ? undefined : parseSourceRecord(changes.expected);
      if (!Array.isArray(rawDrop) || rawDrop.length > MAX_COMMIT_MAPS)
        throw new Error('Invalid map removals');
      const drop = new Set(rawDrop.map(parseInstalledMapId));
      const put = writes(
        rawPut,
        sourcePut === undefined
          ? 0
          : sourcePut.record.size + Buffer.byteLength(JSON.stringify(sourcePut.record)),
      );
      return serial(async () => {
        const previous = await liveMaps();
        if (
          expected !== undefined &&
          JSON.stringify(
            previous.sources.find((item) => item.record.entryId === expected.entryId)?.record,
          ) !== JSON.stringify(expected)
        )
          throw new Error('Local source changed during conversion');
        const kept = put.map((map) => keptPaths(root, previous, map, drop));
        if (kept.includes(null)) return 'changed';
        const nextSources = previous.sources.filter(
          (item) => !sourceDrop.has(item.record.entryId) && item.record.entryId !== sourcePut?.record.entryId,
        );
        const next = previous.maps.filter(
          (map) => !drop.has(map.mapId) && !put.some((item) => item.mapId === map.mapId),
        );
        const staged: string[] = [];
        try {
          // A partial manifest the first read could not remove would refuse this commit's own.
          await disk.remove(partial);
          for (const path of [root, join(root, GENERATIONS)])
            if (!(await storageFolder(path))) await disk.mkdir(path);
          for (const [i, map] of put.entries()) {
            const folder = randomUUID();
            const path = join(root, GENERATIONS, folder);
            staged.push(folder);
            await disk.mkdir(path);
            for (const [suffix, bytes] of map.files)
              await disk.create(join(path, `${map.mapId}${suffix}`), bytes);
            for (const from of kept[i] ?? []) await keepFile(from, join(path, basename(from)));
            await disk.flushFolder(path);
            next.push({
              mapId: map.mapId,
              folder,
              record: map.record,
              suffixes: [...map.files.map(([suffix]) => suffix), ...(map.keep?.suffixes ?? [])],
            });
          }
          if (sourcePut !== undefined) {
            const folder = randomUUID();
            const path = join(root, GENERATIONS, folder);
            staged.push(folder);
            await disk.mkdir(path);
            nextSources.push(await writeSource(disk, path, sourcePut, folder));
            await disk.flushFolder(path);
          }
          await disk.flushFolder(join(root, GENERATIONS));
          await disk.create(
            partial,
            JSON.stringify({
              version: MANIFEST_VERSION,
              maps: next,
              sources: nextSources,
              unreadable: previous.unreadable,
            }),
          );
          await disk.rename(partial, join(root, MANIFEST));
        } catch (error) {
          // What the manifest on disk names is published. The folders this commit made beyond it and its
          // partial manifest go, whatever that manifest's version.
          current = undefined;
          const live = await liveMaps().catch(() => undefined);
          const named = new Set(live === undefined ? [] : namedFolders(live));
          await Promise.allSettled([
            disk.remove(partial),
            ...staged
              .filter((folder) => !named.has(folder))
              .map((folder) => disk.remove(join(root, GENERATIONS, folder))),
          ]);
          if (isFullDisk(error)) return 'full';
          throw error;
        }
        current = { maps: next, sources: nextSources, unreadable: previous.unreadable };
        // Publication already succeeded: a failed flush of the rename leaves it to the file system to
        // keep, and a failed cleanup to the next one; neither reports a failed installation.
        await disk.flushFolder(root).catch(() => undefined);
        await clean(current).catch(() => undefined);
        return 'committed';
      });
    },
  };
}
