import {
  InstalledMapChangedError,
  type InstalledMapRecord,
} from '@open-northland/content/map-source/installed';
import type { InstalledMapStore } from '@open-northland/content/map-source/store';

/** How a write of the library ended: done, refused because another window changed the map since the
 *  list showed it, or failed otherwise. Either refusal leaves the library as it was. */
export type LibraryWrite = 'done' | 'changed' | 'failed';

/** `record` written again at store revision `revision` with `binnedAt`, its files as they are. Only a
 *  map still at the revision the list showed is written, so two windows never undo each other. */
async function rebin(
  store: InstalledMapStore,
  record: InstalledMapRecord,
  binnedAt: number | null,
  revision: string,
): Promise<LibraryWrite> {
  if (record.editor === undefined) return 'failed';
  try {
    await store.update(
      { ...record, revision, editor: { ...record.editor, binnedAt } },
      new Map(),
      record.revision,
    );
    return 'done';
  } catch (error) {
    return error instanceof InstalledMapChangedError ? 'changed' : 'failed';
  }
}

/** Moves a map of the editor into the bin at `now`. */
export const moveToBin = (
  store: InstalledMapStore,
  record: InstalledMapRecord,
  revision: string,
  now: number,
): Promise<LibraryWrite> => rebin(store, record, now, revision);

/** Takes a map out of the bin, back where it stood in the library. */
export const restoreFromBin = (
  store: InstalledMapStore,
  record: InstalledMapRecord,
  revision: string,
): Promise<LibraryWrite> => rebin(store, record, null, revision);

/** Removes maps for good, each only while it is at the revision the list showed: a map another window
 *  restored or saved since stays. Answers how each removal ended. */
export async function removeForGood(
  store: InstalledMapStore,
  records: readonly InstalledMapRecord[],
): Promise<readonly LibraryWrite[]> {
  const ended: LibraryWrite[] = [];
  for (const record of records) {
    try {
      await store.remove(record.entryId, record.revision);
      ended.push('done');
    } catch (error) {
      ended.push(error instanceof InstalledMapChangedError ? 'changed' : 'failed');
    }
  }
  return ended;
}
