import type { Stats } from 'node:fs';
import { constants } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, rename, rm, rmdir, unlink } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

/** What Windows answers a rename over a file another process holds open for a moment, such as an
 *  antivirus scan or the search indexer; elsewhere these codes do not pass on a retry. */
const BUSY_RENAME_CODES: ReadonlySet<string> = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** How often a busy rename is tried, and the wait before each retry: a design value, under half a
 *  second in all before the commit fails. */
const RENAME_ATTEMPTS = 5;
const RENAME_RETRY_MS = 100;

/** `rename` tried again while the target is busy, at most `RENAME_ATTEMPTS` times. */
export function retryingRename(
  rename: (from: string, to: string) => Promise<void>,
  wait: (ms: number) => Promise<unknown> = sleep,
): (from: string, to: string) => Promise<void> {
  return async (from, to) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await rename(from, to);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (attempt === RENAME_ATTEMPTS || code === undefined || !BUSY_RENAME_CODES.has(code)) throw error;
        await wait(RENAME_RETRY_MS);
      }
    }
  };
}

/** The error codes of a disk, or a user's disk quota, with no room left. */
const FULL_DISK_CODES: ReadonlySet<string> = new Set(['ENOSPC', 'EDQUOT']);

/** Whether a write failed for want of room on the disk. */
export function isFullDisk(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code !== undefined && FULL_DISK_CODES.has(code);
}

/** What `lstat` answers where nothing is: the entry, or a folder on its path, is missing. */
const ABSENT_CODES: ReadonlySet<string> = new Set(['ENOENT', 'ENOTDIR']);

/** The entry at `path` as `lstat` sees it, or null where nothing is. Any other failure (a refused
 *  permission, an I/O error) throws, so a read that cannot tell fails and is tried again, never taken
 *  for a loss. */
export async function presentEntry(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code !== undefined && ABSENT_CODES.has(code)) return null;
    throw error;
  }
}

/** What a file system answers a folder flush it cannot make: some shared-folder mounts refuse a
 *  directory fsync. A full disk, an I/O error or a read-only volume still fail. */
const UNFLUSHABLE_FOLDER_CODES: ReadonlySet<string> = new Set(['EINVAL', 'ENOTSUP']);

/** `sync` of an opened folder, passing over a file system that cannot flush one. */
export async function syncFolder(sync: () => Promise<void>): Promise<void> {
  try {
    await sync();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === undefined || !UNFLUSHABLE_FOLDER_CODES.has(code)) throw error;
  }
}

/**
 * The changes the installed-map store makes on disk, one call per step, so a test can fail any one of
 * them. A file `create` or `copy` makes is flushed to the device before its promise resolves.
 */
export interface MapDisk {
  /** Makes the folder and any missing parent. */
  mkdir(path: string): Promise<void>;
  /** Makes one new folder, refusing one that exists with `EEXIST`. */
  makeFolder(path: string): Promise<void>;
  /** Makes a new file, refusing one that exists. */
  create(path: string, data: Uint8Array | string): Promise<void>;
  /** Gives the file at `existing` a second name. */
  link(existing: string, path: string): Promise<void>;
  /** Copies the file at `existing` to a new file. */
  copy(existing: string, path: string): Promise<void>;
  /** Moves a file over another, replacing it; a target another process holds for a moment is waited for. */
  rename(from: string, to: string): Promise<void>;
  /** Flushes the names a folder holds to the device, so a new entry or a rename in it is kept, where
   *  the file system can. */
  flushFolder(path: string): Promise<void>;
  /** Deletes a file or a folder with its contents; a missing one is not an error. */
  remove(path: string): Promise<void>;
  /** Deletes the entry at `path` only while `lstat` sees a regular file there; a missing one or any
   *  other kind is left without an error. */
  removeFile(path: string): Promise<void>;
  /** Deletes an empty folder; one that holds anything stays and rejects. */
  removeFolder(path: string): Promise<void>;
}

export const nodeMapDisk: MapDisk = {
  async mkdir(path) {
    await mkdir(path, { recursive: true });
  },
  async makeFolder(path) {
    await mkdir(path);
  },
  async create(path, data) {
    const file = await open(path, 'wx');
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
  },
  link: (existing, path) => link(existing, path),
  async copy(existing, path) {
    await copyFile(existing, path, constants.COPYFILE_EXCL);
    // Windows flushes only a file opened for writing.
    const file = await open(path, 'r+');
    try {
      await file.sync();
    } finally {
      await file.close();
    }
  },
  rename: retryingRename(rename),
  async flushFolder(path) {
    // Windows opens no folder for flushing; NTFS journals the names itself.
    if (process.platform === 'win32') return;
    const folder = await open(path, 'r');
    try {
      await syncFolder(() => folder.sync());
    } finally {
      await folder.close();
    }
  },
  remove: (path) => rm(path, { recursive: true, force: true }),
  async removeFile(path) {
    if ((await presentEntry(path))?.isFile() !== true) return;
    await unlink(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  },
  removeFolder: (path) => rmdir(path),
};
