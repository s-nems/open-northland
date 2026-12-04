import { randomBytes } from 'node:crypto';
import { isMapFileSuffix, MAX_STORED_MAP_FILES, type MapFileSuffix } from '@open-northland/map-format';
import type { MapDisk } from '../disk.js';
import { readBoundedFile } from '../local-input.js';
import { MAX_MANIFEST_BYTES, metadata, object } from '../manifest.js';
import type { FileFact, FileFacts } from './folder.js';

/** The layout of the cache file; a reader takes exactly its own and starts empty on any other. */
const CACHE_VERSION = 1;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const STAGE_ID_BYTES = 6;

/** What the store remembers of one map's folder between two starts, all of it checked against the disk. */
export interface CachedFolder {
  /** The folder's name in the maps folder. */
  readonly folder: string;
  /** Whether the game gave the folder that name, which it renames after the map's title; a name a
   *  person gave stays. */
  readonly named: boolean;
  /** The map's record, the page's last write or one made from the folder, at the revision that names
   *  the content `files` hold. */
  readonly record: Record<string, unknown>;
  readonly files: FileFacts;
}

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

function cachedFolder(raw: unknown): CachedFolder {
  const item = object(raw);
  if (typeof item.folder !== 'string' || typeof item.named !== 'boolean') throw new Error('Invalid entry');
  return {
    folder: item.folder,
    named: item.named,
    record: metadata(item.record),
    files: cachedFiles(item.files),
  };
}

/** The cache at `path` by folder name: empty when it is missing, unreadable or of another layout, and
 *  without an entry that does not read. */
export async function readFolderCache(path: string): Promise<ReadonlyMap<string, CachedFolder>> {
  const entries = new Map<string, CachedFolder>();
  let data: Record<string, unknown>;
  try {
    data = object(JSON.parse(new TextDecoder().decode(await readBoundedFile(path, MAX_MANIFEST_BYTES))));
  } catch {
    return entries;
  }
  if (data.version !== CACHE_VERSION || !Array.isArray(data.maps)) return entries;
  for (const raw of data.maps) {
    try {
      const entry = cachedFolder(raw);
      entries.set(entry.folder, entry);
    } catch {
      // One entry that does not read costs that folder one more read of its files.
    }
  }
  return entries;
}

/** Replaces the cache at `path` with `entries` in one rename. */
export async function writeFolderCache(
  disk: MapDisk,
  path: string,
  entries: Iterable<CachedFolder>,
): Promise<void> {
  const maps = [...entries].map(({ folder, named, record, files }) => ({
    folder,
    named,
    record,
    files: [...files].map(([suffix, fact]) => [suffix, fact.size, fact.mtimeMs, fact.sha256]),
  }));
  const staged = `${path}.${randomBytes(STAGE_ID_BYTES).toString('hex')}.part`;
  try {
    await disk.create(staged, JSON.stringify({ version: CACHE_VERSION, maps }));
    await disk.rename(staged, path);
  } catch (error) {
    await disk.remove(staged).catch(() => undefined);
    throw error;
  }
}
