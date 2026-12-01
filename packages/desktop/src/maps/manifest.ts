import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_STORED_MAP_FILES, type MapFileSuffix } from '@open-northland/data/map-format';
import { presentEntry } from './disk.js';
import {
  INSTALLED_MAP_GENERATION,
  MAX_INSTALLED_MAP_FILE_BYTES,
  MAX_INSTALLED_MAP_RECORD_BYTES,
  parseInstalledMapId,
  parseInstalledMapSuffix,
} from './installed.js';
import { readBoundedFile } from './local-input.js';
import { holdsSource, parseStoredSource, type StoredSource } from './local-source.js';

export const MANIFEST_VERSION = 7;
export const MANIFEST = 'installed.json';
export const GENERATIONS = 'files';
/** The first version that kept a player's original files of a local import; the layout of a source
 *  entry has not changed since. */
export const FIRST_SOURCE_MANIFEST_VERSION = 2;
/** The first version whose maps of the player's own and kept unread folders a later build carries
 *  over; the layout of a map entry and of that list has not changed since. */
export const FIRST_OWN_MAPS_MANIFEST_VERSION = 7;
/** Bounds the one read of the manifest, which holds records and never a map's files: a design value
 *  far above a profile of thousands of maps. */
export const MAX_MANIFEST_BYTES = 256 * 1024 * 1024;
/** Bounds the entries of an older manifest checked on disk, sources and editor maps each: far above
 *  what one player imports or authors. */
export const MAX_OLDER_ENTRIES = 5000;
/** Bounds the folders a manifest keeps unread, which a lost manifest fills with every folder there. */
export const MAX_KEPT_FOLDERS = 100_000;
/** The app's record of a map converted from an original (`source`), and the provenance of one
 *  downloaded from the catalogue (`index.provenance.kind`): what a download or a rebuild brings back. */
const CONVERTED_SOURCE = 'original';
const CATALOGUE_PROVENANCE = 'catalog';

export interface StoredMap {
  readonly mapId: string;
  readonly folder: string;
  readonly record: Record<string, unknown>;
  readonly suffixes: readonly MapFileSuffix[];
}

export interface Manifest {
  readonly maps: StoredMap[];
  readonly sources: StoredSource[];
  /** Folders of the player's files this build cannot read, never cleaned away. */
  readonly unreadable: readonly string[];
}

/** The manifest on disk, and whether the generation folders beside it are this build's to clean. */
export interface LiveManifest {
  readonly manifest: Manifest;
  readonly owned: boolean;
}

const emptyManifest = (unreadable: readonly string[] = []): Manifest => ({
  maps: [],
  sources: [],
  unreadable,
});

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Invalid map metadata');
  return value as Record<string, unknown>;
}

export function metadata(value: unknown): Record<string, unknown> {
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

function parseStoredMap(raw: unknown): StoredMap {
  const map = object(raw);
  const mapId = parseInstalledMapId(map.mapId);
  const record = metadata(map.record);
  if (
    record.mapId !== mapId ||
    typeof map.folder !== 'string' ||
    !INSTALLED_MAP_GENERATION.test(map.folder) ||
    !Array.isArray(map.suffixes) ||
    map.suffixes.length === 0 ||
    map.suffixes.length > MAX_STORED_MAP_FILES
  )
    throw new Error('Invalid installed-map entry');
  // Any file name of the syntax every map format keeps: a later build's map may hold other documents.
  const suffixes = map.suffixes.map(parseInstalledMapSuffix);
  if (new Set(suffixes).size !== suffixes.length) throw new Error('Invalid installed-map files');
  return { mapId, record, folder: map.folder, suffixes };
}

function keptFolders(raw: unknown): readonly string[] {
  if (!Array.isArray(raw) || raw.length > MAX_KEPT_FOLDERS) throw new Error('Invalid installed-map manifest');
  return raw.map((folder: unknown) => {
    if (typeof folder !== 'string' || !INSTALLED_MAP_GENERATION.test(folder))
      throw new Error('Invalid installed-map manifest');
    return folder;
  });
}

export const namedFolders = (live: Manifest): readonly string[] => [
  ...[...live.maps, ...live.sources].map((item) => item.folder),
  ...live.unreadable,
];

/** The manifest as `version` writes it. */
export const manifestText = (version: number, live: Manifest): string =>
  JSON.stringify({ version, maps: live.maps, sources: live.sources, unreadable: live.unreadable });

/** A folder of the store itself, never a symbolic link out of the profile. */
export async function storageFolder(path: string): Promise<boolean> {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (info?.isSymbolicLink()) throw new Error('Symbolic storage directory');
  return info !== undefined;
}

/** Whether `path` is a folder holding every file `map` lists as a regular file within the cap. */
async function holdsMap(path: string, map: StoredMap): Promise<boolean> {
  if ((await presentEntry(path))?.isDirectory() !== true) return false;
  for (const suffix of map.suffixes) {
    const file = await presentEntry(join(path, `${map.mapId}${suffix}`));
    if (file === null || !file.isFile() || file.size > MAX_INSTALLED_MAP_FILE_BYTES) return false;
  }
  return true;
}

/** The generation folder an untrusted entry names, or null when it names none. */
function namedFolder(raw: unknown): string | null {
  const folder = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).folder : null;
  return typeof folder === 'string' && INSTALLED_MAP_GENERATION.test(folder) ? folder : null;
}

const fields = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/**
 * Whether an untrusted map entry's record shows its map comes back without it: converted from an
 * original and either downloaded from the catalogue or imported from a file whose source entry
 * `carried` holds. Any other entry, an editor map or one that does not say, is the player's own.
 */
function reproducible(raw: unknown, carried: ReadonlySet<string>): boolean {
  const record = fields(fields(raw).record);
  if (record.source !== CONVERTED_SOURCE) return false;
  const provenance = fields(fields(record.index).provenance);
  return (
    provenance.kind === CATALOGUE_PROVENANCE ||
    (typeof record.entryId === 'string' && carried.has(record.entryId))
  );
}

/**
 * Entries of an older manifest checked on disk: each one `read` parses, of its own id and of a folder
 * no earlier entry took, whose files `holds` finds, is kept; the folder of any other is kept unread.
 */
async function checkedEntries<T extends { readonly folder: string }>(
  raws: readonly unknown[],
  taken: Set<string>,
  unreadable: Set<string>,
  read: (raw: unknown) => { readonly item: T; readonly id: string },
  holds: (item: T) => Promise<boolean>,
): Promise<T[]> {
  if (raws.length > MAX_OLDER_ENTRIES) throw new Error('Invalid installed-map manifest');
  const ids = new Set<string>();
  const kept: T[] = [];
  for (const raw of raws) {
    let parsed: { readonly item: T; readonly id: string } | null;
    try {
      parsed = read(raw);
    } catch {
      parsed = null;
    }
    if (
      parsed !== null &&
      !ids.has(parsed.id) &&
      !taken.has(parsed.item.folder) &&
      (await holds(parsed.item))
    ) {
      ids.add(parsed.id);
      taken.add(parsed.item.folder);
      kept.push(parsed.item);
      continue;
    }
    const folder = namedFolder(raw);
    if (folder !== null) unreadable.add(folder);
  }
  return kept;
}

/**
 * What a build keeps of an older manifest: the original files of each local import (from version 2)
 * for the app to rebuild their maps from, and every map but a reproducible one and the folders kept
 * unread (from version 7). Catalogue downloads and the maps of a carried import come back and are
 * not read.
 */
async function olderManifest(
  root: string,
  version: number,
  data: Record<string, unknown>,
): Promise<Manifest> {
  if (version < FIRST_SOURCE_MANIFEST_VERSION) return emptyManifest();
  if (!Array.isArray(data.sources)) throw new Error('Invalid installed-map manifest');
  const folder = (name: string) => join(root, GENERATIONS, name);
  const taken = new Set<string>();
  const unreadable = new Set<string>();
  const sources = await checkedEntries(
    data.sources as unknown[],
    taken,
    unreadable,
    (raw) => {
      const item = parseStoredSource(raw);
      return { item, id: item.record.entryId };
    },
    (item) => holdsSource(folder(item.folder), item),
  );
  let maps: StoredMap[] = [];
  if (version >= FIRST_OWN_MAPS_MANIFEST_VERSION) {
    if (!Array.isArray(data.maps)) throw new Error('Invalid installed-map manifest');
    const carried = new Set(sources.map((item) => item.record.entryId));
    maps = await checkedEntries(
      (data.maps as unknown[]).filter((raw) => !reproducible(raw, carried)),
      taken,
      unreadable,
      (raw) => {
        const item = parseStoredMap(raw);
        return { item, id: item.mapId };
      },
      (item) => holdsMap(folder(item.folder), item),
    );
    for (const kept of keptFolders(data.unreadable)) unreadable.add(kept);
  }
  const kept = [...unreadable].filter((name) => !taken.has(name));
  if (kept.length > MAX_KEPT_FOLDERS) throw new Error('Invalid installed-map manifest');
  return { maps, sources, unreadable: kept };
}

/** The generation folders under `root`; none before the store made its folder of them. */
async function generationFolders(root: string): Promise<readonly string[]> {
  const files = join(root, GENERATIONS);
  if (!(await storageFolder(root)) || !(await storageFolder(files))) return [];
  return (await readdir(files)).filter((name) => INSTALLED_MAP_GENERATION.test(name));
}

/** Without a manifest, a folder of generations is the player's files of a lost manifest, kept unread. */
async function lostManifest(root: string): Promise<Manifest> {
  const folders = await generationFolders(root);
  if (folders.length > MAX_KEPT_FOLDERS) throw new Error('Too many unnamed map folders');
  return emptyManifest(folders);
}

/** The manifest of `root` as a build writing `version` reads it. An older version's generations stay
 *  until that build commits; a newer version belongs to a newer build, whose files it must not touch.
 *  An entry of this version that does not read is passed over, its folder kept unread, so one damaged
 *  entry hides no other map; one that names no folder leaves every folder no read entry names kept
 *  unread, since any of them may be its. */
export async function readManifest(root: string, version: number): Promise<LiveManifest> {
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedFile(join(root, MANIFEST), MAX_MANIFEST_BYTES);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { manifest: await lostManifest(root), owned: true };
    throw error;
  }
  const data = object(JSON.parse(new TextDecoder().decode(bytes)));
  if (typeof data.version === 'number' && data.version < version)
    return { manifest: await olderManifest(root, data.version, data), owned: false };
  if (data.version !== version || !Array.isArray(data.maps) || !Array.isArray(data.sources))
    throw new Error('Invalid installed-map manifest');
  const unreadable = new Set(keptFolders(data.unreadable));
  let folderLost = false;
  /** The entries `parse` reads; one it refuses is passed over, its folder kept unread. */
  const readable = <T>(raws: readonly unknown[], parse: (raw: unknown) => T): T[] =>
    raws.flatMap((raw) => {
      try {
        return [parse(raw)];
      } catch {
        const folder = namedFolder(raw);
        if (folder === null) folderLost = true;
        else unreadable.add(folder);
        return [];
      }
    });
  const maps = readable(data.maps, parseStoredMap);
  const sources = readable(data.sources, parseStoredSource);
  if (folderLost) {
    const named = new Set([...maps, ...sources].map((item) => item.folder));
    for (const folder of await generationFolders(root)) if (!named.has(folder)) unreadable.add(folder);
  }
  if (unreadable.size > MAX_KEPT_FOLDERS) throw new Error('Invalid installed-map manifest');
  return { manifest: { maps, sources, unreadable: [...unreadable] }, owned: true };
}
