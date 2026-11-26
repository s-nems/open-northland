import { constants } from 'node:fs';
import { copyFile, link, mkdir, open, rename, rm } from 'node:fs/promises';

/**
 * The changes the installed-map store makes on disk, one call per step, so a test can fail any one of
 * them. A file `create` or `copy` makes is flushed to the device before its promise resolves.
 */
export interface MapDisk {
  /** Makes the folder and any missing parent. */
  mkdir(path: string): Promise<void>;
  /** Makes a new file, refusing one that exists. */
  create(path: string, data: Uint8Array | string): Promise<void>;
  /** Gives the file at `existing` a second name. */
  link(existing: string, path: string): Promise<void>;
  /** Copies the file at `existing` to a new file. */
  copy(existing: string, path: string): Promise<void>;
  /** Moves a file over another, replacing it. */
  rename(from: string, to: string): Promise<void>;
  /** Flushes the names a folder holds to the device, so a new entry or a rename in it is kept. */
  flushFolder(path: string): Promise<void>;
  /** Deletes a file or a folder with its contents; a missing one is not an error. */
  remove(path: string): Promise<void>;
}

async function flush(path: string, flags: string): Promise<void> {
  const file = await open(path, flags);
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

export const nodeMapDisk: MapDisk = {
  async mkdir(path) {
    await mkdir(path, { recursive: true });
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
    await flush(path, 'r+');
  },
  rename: (from, to) => rename(from, to),
  async flushFolder(path) {
    // Windows opens no folder for flushing; NTFS journals the names itself.
    if (process.platform === 'win32') return;
    await flush(path, 'r');
  },
  remove: (path) => rm(path, { recursive: true, force: true }),
};
