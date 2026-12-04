import { rename as fsRename } from 'node:fs/promises';
import { join } from 'node:path';
import { installedMapsRoot, olderInstalledMapsRoot } from '../paths.js';
import { presentEntry } from './disk.js';
import { MANIFEST } from './manifest.js';

export type StoreMove = 'moved' | 'none' | 'failed';

/**
 * Moves an older build's installed store from `<userData>/maps` to `<userData>/installed-maps` with
 * one rename, before any store reads either folder. Only a real folder holding a regular
 * `installed.json` moves, and only while `installed-maps` is absent; a failure is logged and leaves
 * every file where it was.
 */
export async function moveOlderInstalledStore(
  userData: string,
  rename: (from: string, to: string) => Promise<void> = fsRename,
  log: (message: string) => void = (message) => console.warn(message),
): Promise<StoreMove> {
  const from = olderInstalledMapsRoot(userData);
  const to = installedMapsRoot(userData);
  try {
    const folder = await presentEntry(from);
    if (folder === null || !folder.isDirectory()) return 'none';
    const manifest = await presentEntry(join(from, MANIFEST));
    if (manifest === null || !manifest.isFile()) return 'none';
    if ((await presentEntry(to)) !== null) return 'none';
    await rename(from, to);
    return 'moved';
  } catch (error) {
    log(`Could not move the installed maps from ${from} to ${to}: ${String(error)}`);
    return 'failed';
  }
}
