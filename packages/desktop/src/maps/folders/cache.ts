import { randomBytes } from 'node:crypto';
import { isMapFileSuffix, MAX_STORED_MAP_FILES, type MapFileSuffix } from '@open-northland/map-format';
import type { MapDisk } from '../disk.js';
import { readBoundedFile } from '../local-input.js';
import { MAX_MANIFEST_BYTES, metadata, object } from '../manifest.js';
import type { FileFact, FileFacts } from './folder.js';

/** The layout of the cache file; a reader takes exactly its own and starts empty on any other. */
const CACHE_VERSION = 2;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const STAGE_ID_BYTES = 6;

/** What the store remembers of one map's folder between two starts, all of it checked against the disk. */
export interface FolderEntry {
  readonly kind: 'folder';
  /** The folder's name in the maps folder. */
  readonly name: string;
  /** Whether the game gave the folder that name, which it renames after the map's title; a name a
   *  person gave stays. */
  readonly named: boolean;
  /** The map's record, the page's last write or one made from the folder, at the revision that names
   *  the content `files` hold. */
  readonly record: Record<string, unknown>;
  readonly files: FileFacts;
}

/** What the store remembers of a map's zip a person put into the maps folder, served in place. */
export interface ZipEntry {
  readonly kind: 'zip';
  /** The zip's file name in the maps folder. */
  readonly name: string;
  /** Made from the zip at the revision its SHA-256 names; the page may store its caches over it. */
  readonly record: Record<string, unknown>;
  readonly size: number;
  readonly mtimeMs: number;
  readonly sha256: string;
}

export type MapsEntry = FolderEntry | ZipEntry;

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function cachedFiles(raw: unknown): FileFacts {
  if (!Array.isArray(raw) || raw.length > MAX_STORED_MAP_FILES) throw new Error('Invalid cached files');
  const files = new Map<MapFileSuffix, FileFact>();
  for (const item of raw) {
    if (!Array.isArray(item)) throw new Error('Invalid cached file');
    const [suffix, size, mtimeMs, sha256] = item as unknown[];
    if (!isMapFileSuffix(suffix) || !Number.isSafeInteger(size) || !isTime(mtimeMs))
      throw new Error('Invalid cached file');
    if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) throw new Error('Invalid cached file');
    files.set(suffix, { size: Number(size), mtimeMs, sha256 });
  }
  return files;
}

function cachedEntry(raw: unknown): MapsEntry {
  const item = object(raw);
  if (typeof item.name !== 'string') throw new Error('Invalid entry');
  const record = metadata(item.record);
  if (item.kind === 'zip') {
    const { size, mtimeMs, sha256 } = item;
    if (
      !Number.isSafeInteger(size) ||
      !isTime(mtimeMs) ||
      typeof sha256 !== 'string' ||
      !SHA256_HEX.test(sha256)
    )
      throw new Error('Invalid entry');
    return { kind: 'zip', name: item.name, record, size: Number(size), mtimeMs, sha256 };
  }
  if (item.kind !== 'folder' || typeof item.named !== 'boolean') throw new Error('Invalid entry');
  return { kind: 'folder', name: item.name, named: item.named, record, files: cachedFiles(item.files) };
}

/** The cache at `path` by entry name: empty when it is missing, unreadable or of another layout, and
 *  without an entry that does not read. */
export async function readFolderCache(path: string): Promise<ReadonlyMap<string, MapsEntry>> {
  const entries = new Map<string, MapsEntry>();
  let data: Record<string, unknown>;
  try {
    data = object(JSON.parse(new TextDecoder().decode(await readBoundedFile(path, MAX_MANIFEST_BYTES))));
  } catch {
    return entries;
  }
  if (data.version !== CACHE_VERSION || !Array.isArray(data.maps)) return entries;
  for (const raw of data.maps) {
    try {
      const entry = cachedEntry(raw);
      entries.set(entry.name, entry);
    } catch {
      // One entry that does not read costs it one more read of its files.
    }
  }
  return entries;
}

/** Replaces the cache at `path` with `entries` in one rename. */
export async function writeFolderCache(
  disk: MapDisk,
  path: string,
  entries: Iterable<MapsEntry>,
): Promise<void> {
  const maps = [...entries].map((entry) =>
    entry.kind === 'zip'
      ? entry
      : {
          ...entry,
          files: [...entry.files].map(([suffix, fact]) => [suffix, fact.size, fact.mtimeMs, fact.sha256]),
        },
  );
  const staged = `${path}.${randomBytes(STAGE_ID_BYTES).toString('hex')}.part`;
  try {
    await disk.create(staged, JSON.stringify({ version: CACHE_VERSION, maps }));
    await disk.rename(staged, path);
  } catch (error) {
    await disk.remove(staged).catch(() => undefined);
    throw error;
  }
}
