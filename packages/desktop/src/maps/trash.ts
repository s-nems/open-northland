import { readdir, utimes } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { foldedFileName } from '@open-northland/map-import/file-name';
import { type MapDisk, nodeMapDisk, presentEntry } from './disk.js';
import { storageFolder } from './manifest.js';

/** How long the profile's own trash keeps an entry before a cleanup removes it, in days. */
export const OWN_TRASH_KEEPS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const OWN_TRASH_KEEPS_MS = OWN_TRASH_KEEPS_DAYS * DAY_MS;

/** `name` free in `root` under the file system's folding, its ending kept for a file. */
async function freeTrashName(root: string, name: string, directory: boolean): Promise<string> {
  const taken = new Set((await readdir(root)).map(foldedFileName));
  const extension = directory ? '' : extname(name);
  const stem = directory ? name : name.slice(0, name.length - extension.length);
  for (let copy = 1; ; copy++) {
    const candidate = copy === 1 ? name : `${stem} (${copy})${extension}`;
    if (!taken.has(foldedFileName(candidate))) return candidate;
  }
}

/** Moves `path` into the trash folder at `root` under a free name, and answers where it went. Its
 *  time is the moment it entered the trash, which the cleanup reads. */
export async function moveToOwnTrash(
  root: string,
  path: string,
  disk: MapDisk = nodeMapDisk,
): Promise<string> {
  const stat = await presentEntry(path);
  if (stat === null) return path;
  if (!(await storageFolder(root))) await disk.mkdir(root);
  await disk.flushFolder(root).catch(() => undefined);
  const name = await freeTrashName(root, basename(path), stat.isDirectory());
  const target = join(root, name);
  await disk.rename(path, target);
  const when = new Date();
  await utimes(target, when, when).catch(() => undefined);
  await disk.flushFolder(root).catch(() => undefined);
  return target;
}

/** Deletes entries in the profile's own trash that entered it more than `OWN_TRASH_KEEPS_DAYS` days
 *  ago. A missing trash folder, or an entry that cannot be read or removed, leaves the rest alone. */
export async function cleanOwnTrash(
  root: string,
  now: number = Date.now(),
  disk: MapDisk = nodeMapDisk,
): Promise<void> {
  const rootStat = await presentEntry(root).catch(() => null);
  if (rootStat?.isDirectory() !== true) return;
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return;
  }
  let removed = false;
  for (const name of names) {
    const path = join(root, name);
    const stat = await presentEntry(path).catch(() => null);
    if (stat === null || (!stat.isDirectory() && !stat.isFile())) continue;
    if (now - stat.mtimeMs < OWN_TRASH_KEEPS_MS) continue;
    await disk.remove(path).catch(() => undefined);
    removed = true;
  }
  if (removed) await disk.flushFolder(root).catch(() => undefined);
}

/** How a removed path leaves the app. */
export interface RemovalTrash {
  /** Tries the system's trash for a map removed from the list; a refusal rejects so the page keeps
   *  the map in the app's bin instead. */
  readonly fromList: (path: string) => Promise<void>;
  /** Moves a path that leaves the app, a map out of the bin or a version, to the system's trash, or to
   *  the profile's own trash where the system refuses it. */
  readonly systemOrOwn: (path: string) => Promise<void>;
}

/** The shell's trash for removed maps and versions. `ownRoot` is the profile's own trash folder. */
export function createRemovalTrash(
  ownRoot: string,
  systemTrash: (path: string) => Promise<void>,
  disk: MapDisk = nodeMapDisk,
): RemovalTrash {
  const own = async (path: string): Promise<void> => {
    await moveToOwnTrash(ownRoot, path, disk);
  };
  const systemOrOwn = async (path: string): Promise<void> => {
    try {
      await systemTrash(path);
    } catch {
      await own(path);
    }
  };
  return {
    fromList: async (path) => {
      await systemTrash(path);
    },
    systemOrOwn,
  };
}
