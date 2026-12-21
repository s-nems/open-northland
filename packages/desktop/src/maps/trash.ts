import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { foldedFileName } from '@open-northland/map-import/file-name';
import { type MapDisk, nodeMapDisk, presentEntry } from './disk.js';
import { storageFolder } from './manifest.js';

/** Whether this process runs in a Flatpak sandbox, where the trash portal takes no map folders. */
export function isFlatpak(
  env: Readonly<Record<string, string | undefined>> = process.env,
  flatpakInfo: () => boolean = () => existsSync('/.flatpak-info'),
): boolean {
  const id = env.FLATPAK_ID;
  return (id !== undefined && id !== '') || flatpakInfo();
}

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

/** Moves `path` into the trash folder at `root` under a free name, and answers where it went. */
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
  await disk.flushFolder(root).catch(() => undefined);
  return target;
}

/** How a removed path leaves the app. */
export interface RemovalTrash {
  /** Tries the system's trash for a map removed from the list; refuses in a Flatpak so the page keeps
   *  the map in the app's bin instead. */
  readonly fromList: (path: string) => Promise<void>;
  /** Moves a path that leaves the app, a map out of the bin or a version, to the system's trash, or to
   *  the profile's own trash where the system refuses it or the app runs in a Flatpak. */
  readonly systemOrOwn: (path: string) => Promise<void>;
}

/** The shell's trash for removed maps and versions. `ownRoot` is the profile's own trash folder. */
export function createRemovalTrash(
  ownRoot: string,
  systemTrash: (path: string) => Promise<void>,
  flatpak = false,
  disk: MapDisk = nodeMapDisk,
): RemovalTrash {
  const own = async (path: string): Promise<void> => {
    await moveToOwnTrash(ownRoot, path, disk);
  };
  const systemOrOwn = async (path: string): Promise<void> => {
    if (flatpak) return own(path);
    try {
      await systemTrash(path);
    } catch {
      await own(path);
    }
  };
  return {
    fromList: async (path) => {
      if (flatpak) throw new Error('The Flatpak trash portal takes no map folders');
      await systemTrash(path);
    },
    systemOrOwn,
  };
}
