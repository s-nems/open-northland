import { randomBytes } from 'node:crypto';
import { readdir, readFile, utimes } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { MapId } from '@open-northland/map-format';
import { isDeviceName } from '@open-northland/map-import/file-name';
import {
  AUTO_VERSION_REASONS,
  AUTO_VERSIONS_FOLDER,
  autoReasonOfName,
  autoVersionName,
  freeVersionName,
  type MapVersionEntry,
  type MapZipVersion,
  manualVersionName,
  mapZipVersion,
  VERSION_EXTENSION,
  VERSION_NAME_SEPARATOR,
  type VersionKind,
} from '@open-northland/map-import/map-versions';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { isFullDisk, type MapDisk, nodeMapDisk, presentEntry } from './disk.js';
import { object, storageFolder } from './manifest.js';

/** What a map's folder takes after a Windows device's name (`con`, `aux`, ...), which a map id may
 *  be: no map id holds it, so no two maps share a folder. */
const DEVICE_FOLDER_MARK = '~';
/** The last instant a `Date` holds, ms since the epoch: ±100,000,000 days. */
const LAST_DATE_MS = 8.64e15;
const MS_PER_SECOND = 1000;
/** The longest file name the common file systems take, in UTF-8 bytes. */
const MAX_FILE_NAME_BYTES = 255;
/** The random part of a staged file's name, and its extension: a crash leaves it hidden, unlisted. */
const STAGE_ID_BYTES = 6;
const STAGED_EXTENSION = '.part';
/** What no version's file name holds: what Windows refuses, the separators and control characters. */
const NOT_IN_VERSION_NAMES = /[<>:"/\\|?*\p{Cc}]/u;

/** Where a version lies in its map's folder: named at its root, automatic in `Auto/`. */
type VersionFolder = 'manual' | 'auto';

/** A version's file as the store reads it, without the folder it lies in. */
const isVersionFile = (file: string): boolean =>
  file.endsWith(VERSION_EXTENSION) &&
  file.length > VERSION_EXTENSION.length &&
  !file.startsWith('.') &&
  !NOT_IN_VERSION_NAMES.test(file) &&
  Buffer.byteLength(file) <= MAX_FILE_NAME_BYTES;

function parseMapId(value: unknown): string {
  const parsed = MapId.safeParse(value);
  if (!parsed.success) throw new Error('Invalid map id');
  return parsed.data;
}

function parseKind(value: unknown): VersionKind {
  const raw = object(value);
  if (raw.kind === 'manual') return { kind: 'manual' };
  const reason = AUTO_VERSION_REASONS.find((each) => each === raw.reason);
  if (raw.kind !== 'auto' || reason === undefined) throw new Error('Invalid version kind');
  return { kind: 'auto', reason };
}

function parseZip(value: unknown): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength === 0) throw new Error('Invalid version bytes');
  if (value.byteLength > MAX_MAP_ZIP_BYTES) throw new Error('Version exceeds the size limit');
  return value;
}

function parseMadeAt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > LAST_DATE_MS)
    throw new Error('Invalid version time');
  return value;
}

/** The folder and file a version's name places it at; only a name the store makes passes. */
function parseName(value: unknown): { readonly folder: VersionFolder; readonly file: string } {
  const parts = typeof value === 'string' ? value.split(VERSION_NAME_SEPARATOR) : [];
  const [first, second, ...rest] = parts;
  const placed =
    first !== undefined && second === undefined
      ? { folder: 'manual' as const, file: first }
      : first === AUTO_VERSIONS_FOLDER && second !== undefined && rest.length === 0
        ? { folder: 'auto' as const, file: second }
        : null;
  if (placed === null || !isVersionFile(placed.file)) throw new Error('Invalid version name');
  return placed;
}

const mapFolderName = (mapId: string): string =>
  isDeviceName(mapId) ? `${mapId}${DEVICE_FOLDER_MARK}` : mapId;

type ReadFacts = MapZipVersion | null;

/**
 * The versions of the author's maps as zip files under `root`, one folder per map id: named ones at
 * its root as `<title> <label>.zip`, automatic ones in `Auto/` as `<local time> <reason>.zip`. The
 * disk is the truth: a list reads the folders and each zip's meta document, cached by size and time.
 * A file is written under a hidden name, flushed and renamed, never over another; its time is the
 * version's.
 * A removal goes through `trash`, the system's trash; one it refuses stays where it lay. Every call
 * shares one queue, and none follows a symbolic link.
 */
export function createDesktopVersionStore(
  root: string,
  trash: (path: string) => Promise<void>,
  disk: MapDisk = nodeMapDisk,
) {
  let pending: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const result = pending.then(run);
    pending = result.catch(() => undefined);
    return result;
  };
  const known = new Map<
    string,
    { readonly size: number; readonly mtimeMs: number; readonly facts: ReadFacts }
  >();
  const mapFolder = (mapId: string): string => join(root, mapFolderName(mapId));
  const folderOf = (mapId: string, folder: VersionFolder): string =>
    folder === 'manual' ? mapFolder(mapId) : join(mapFolder(mapId), AUTO_VERSIONS_FOLDER);
  /** Whether the folders down to `folder` of `mapId` are there; a symbolic link among them refuses. */
  const holds = async (mapId: string, folder: VersionFolder): Promise<boolean> =>
    (await storageFolder(root)) &&
    (await storageFolder(mapFolder(mapId))) &&
    (folder === 'manual' || (await storageFolder(folderOf(mapId, folder))));
  const factsOf = async (path: string, size: number, mtimeMs: number): Promise<ReadFacts> => {
    const cached = known.get(path);
    if (cached !== undefined && cached.size === size && cached.mtimeMs === mtimeMs) return cached.facts;
    const facts = size > MAX_MAP_ZIP_BYTES ? null : await mapZipVersion(new Uint8Array(await readFile(path)));
    known.set(path, { size, mtimeMs, facts });
    return facts;
  };
  const listFolder = async (mapId: string, folder: VersionFolder): Promise<MapVersionEntry[]> => {
    if (!(await holds(mapId, folder))) return [];
    const path = folderOf(mapId, folder);
    const listed: MapVersionEntry[] = [];
    for (const file of await readdir(path)) {
      if (!isVersionFile(file)) continue;
      const entry = await presentEntry(join(path, file));
      if (entry === null || !entry.isFile()) continue;
      const facts = await factsOf(join(path, file), entry.size, entry.mtimeMs);
      // A file that is no zip of this map is no version of it; it stays where it lies.
      if (facts === null || facts.mapId !== mapId) continue;
      const { mapId: _, title: _title, ...described } = facts;
      const reason = folder === 'auto' ? autoReasonOfName(file) : null;
      // A file in `Auto/` the editor did not name is never pruned: it lists as a named version.
      const kind: VersionKind = reason === null ? { kind: 'manual' } : { kind: 'auto', reason };
      const name = folder === 'manual' ? file : `${AUTO_VERSIONS_FOLDER}${VERSION_NAME_SEPARATOR}${file}`;
      listed.push({ ...kind, ...described, name, madeAt: Math.round(entry.mtimeMs), size: entry.size });
    }
    return listed;
  };
  return {
    listVersions: (rawId: unknown): Promise<MapVersionEntry[]> => {
      const mapId = parseMapId(rawId);
      return serial(async () => [
        ...(await listFolder(mapId, 'manual')),
        ...(await listFolder(mapId, 'auto')),
      ]);
    },
    putVersion: (
      rawId: unknown,
      rawKind: unknown,
      rawZip: unknown,
      rawMadeAt: unknown,
    ): Promise<MapVersionEntry | 'full'> => {
      const mapId = parseMapId(rawId);
      const kind = parseKind(rawKind);
      const zip = parseZip(rawZip).slice();
      const madeAt = parseMadeAt(rawMadeAt);
      const folder: VersionFolder = kind.kind === 'manual' ? 'manual' : 'auto';
      return serial(async () => {
        const read = await mapZipVersion(zip);
        if (read === null || read.mapId !== mapId) throw new Error('Invalid version zip');
        const { mapId: _, title, ...described } = read;
        const wanted =
          kind.kind === 'manual'
            ? manualVersionName(title, described.label, described.revision)
            : autoVersionName(new Date(madeAt), kind.reason);
        const path = folderOf(mapId, folder);
        let staged: string | undefined;
        try {
          for (const each of [root, mapFolder(mapId), path])
            if (!(await storageFolder(each))) await disk.mkdir(each);
          const file = freeVersionName(
            wanted.split(VERSION_NAME_SEPARATOR).at(-1) ?? wanted,
            await readdir(path),
          );
          staged = join(path, `.${randomBytes(STAGE_ID_BYTES).toString('hex')}${STAGED_EXTENSION}`);
          await disk.create(staged, zip);
          const target = join(path, file);
          await disk.rename(staged, target);
          staged = undefined;
          await utimes(target, madeAt / MS_PER_SECOND, madeAt / MS_PER_SECOND);
          // The version is whole under its name: a failed flush of the rename leaves it to the file
          // system to keep, as the installed store's publication does.
          await disk.flushFolder(path).catch(() => undefined);
          const name = folder === 'manual' ? file : `${AUTO_VERSIONS_FOLDER}${VERSION_NAME_SEPARATOR}${file}`;
          return { ...kind, ...described, name, madeAt, size: zip.byteLength };
        } catch (error) {
          if (staged !== undefined) await disk.remove(staged).catch(() => undefined);
          if (isFullDisk(error)) return 'full';
          throw error;
        }
      });
    },
    readVersion: (rawId: unknown, rawName: unknown): Promise<Uint8Array | null> => {
      const mapId = parseMapId(rawId);
      const { folder, file } = parseName(rawName);
      return serial(async () => {
        if (!(await holds(mapId, folder))) return null;
        const path = join(folderOf(mapId, folder), file);
        const entry = await presentEntry(path);
        if (entry === null) return null;
        if (!entry.isFile() || entry.size > MAX_MAP_ZIP_BYTES) throw new Error('Not a version file');
        return new Uint8Array(await readFile(path));
      });
    },
    removeVersion: (rawId: unknown, rawName: unknown): Promise<'removed' | 'failed'> => {
      const mapId = parseMapId(rawId);
      const { folder, file } = parseName(rawName);
      return serial(async () => {
        if (!(await holds(mapId, folder))) return 'removed';
        const path = join(folderOf(mapId, folder), file);
        const entry = await presentEntry(path);
        if (entry === null) return 'removed';
        if (!entry.isFile()) throw new Error('Not a version file');
        try {
          await trash(path);
        } catch {
          return 'failed';
        }
        known.delete(path);
        return 'removed';
      });
    },
    /** Moves the versions of maps that left the installed store into the trash; a folder the trash
     *  refuses stays. Called by the shell alone, after the store published the change. */
    removeMapVersions: (mapIds: readonly string[]): Promise<void> =>
      serial(async () => {
        for (const mapId of mapIds) {
          const path = mapFolder(mapId);
          if (!MapId.safeParse(mapId).success || !(await storageFolder(root)) || !(await storageFolder(path)))
            continue;
          await trash(path).catch(() => undefined);
          for (const file of known.keys()) if (file.startsWith(`${path}${sep}`)) known.delete(file);
        }
      }),
  };
}

export type DesktopVersionStore = ReturnType<typeof createDesktopVersionStore>;
