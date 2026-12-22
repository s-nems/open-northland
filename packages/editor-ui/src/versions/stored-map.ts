import type { MapListedVersion } from '@open-northland/data';
import type { CopyStamp, SaveStamp, VersionName } from '@open-northland/editor/io';
import type { MetaDocument } from '@open-northland/map-format';
import { type MapVersionEntry, versionFileName } from '@open-northland/map-import/map-versions';
import type { LibraryClient } from '../library/client.js';
import type { ImportedMap, ImportFailure } from '../library/protocol.js';
import type { Delivered } from '../map-file/deliver.js';
import type { SaveFailure } from '../save/protocol.js';
import type { RestoreFailure } from './restore.js';
import type { MapVersionStore, VersionPut, VersionRemoval } from './store.js';

/** How saving a version ended: kept, kept in place of the named versions of its label (`replaced`),
 *  kept while some of those could not be removed (`oldKept`), refused for a label or description no
 *  map holds, or the save or the keeping of its zip failed. A save that went through holds the name
 *  even when its zip was not kept: saving the same name again keeps it without another save. */
export type NameOutcome =
  | { readonly kind: 'named'; readonly version: MapVersionEntry }
  | { readonly kind: 'replaced'; readonly version: MapVersionEntry }
  | { readonly kind: 'oldKept'; readonly version: MapVersionEntry }
  | { readonly kind: 'badName' }
  | { readonly kind: 'notSaved'; readonly failure: SaveFailure }
  | { readonly kind: 'notKept'; readonly put: Exclude<VersionPut, { readonly kind: 'made' }> };

/** What a restore did, by the names of two versions of the map: the one put back, and the automatic one
 *  that keeps the map as it was before. */
export interface RestoredVersion {
  readonly version: string;
  readonly before: string;
}

/** How a restore ended: restored, the map as it was before kept as version `before`, or refused by the
 *  save of unsaved changes that goes first or by the restore itself. A map open in the editor is to be
 *  opened again, its undo history left behind. */
export type RestoreResult =
  | { readonly kind: 'restored'; readonly mapId: string; readonly before: string }
  | { readonly kind: 'notSaved'; readonly failure: SaveFailure }
  | { readonly kind: 'refused'; readonly failure: RestoreFailure };

/** How opening a version as a map of its own ended: stored as a new map under a new id, or not. */
export type VersionAsMap =
  | { readonly kind: 'stored'; readonly map: ImportedMap }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unstamped' }
  | { readonly kind: 'refused'; readonly failure: ImportFailure };

/** What the working copy of a map is now. */
export interface WorkingCopy {
  /** The named version it equals or descends from, `changed` once it moved on; null for a map no
   *  version was named of. */
  readonly version: MapListedVersion | null;
  /** Whether it holds changes no save stored, which a restore saves first. */
  readonly unsaved: boolean;
}

/** Saving a named version, which saves the map: only where the map is open in the editor. */
export interface VersionNaming {
  /** The label after the newest named version's, the first label without one (`nextVersionLabel`);
   *  empty where that label ends without a number. */
  suggestNextLabel(): Promise<string>;
  /** The named versions a save under `name` would replace, the newest first: every one of its label
   *  (`sameVersionLabel`), none where one of them already holds the stored map unchanged under that
   *  description. */
  replaced(name: VersionName): Promise<readonly MapVersionEntry[]>;
  /** Saves the map with `name` (`versionName`) as its version, and keeps that save as a named version;
   *  with `replace`, then removes the other named versions of its label, only once the new one is kept. */
  name(name: VersionName, replace: boolean): Promise<NameOutcome>;
}

/** The versions of one map as the versions panel works with them, from the editor or „Moje mapy”. */
export interface MapVersions {
  /** The newest made first. */
  list(): Promise<readonly MapVersionEntry[]>;
  current(): Promise<WorkingCopy>;
  /** Null where the map is not open in the editor. */
  readonly naming: VersionNaming | null;
  /** Makes version `name` the map's working copy, after keeping the stored map as an automatic
   *  version, and in the editor after saving what no save stored. */
  restore(name: string): Promise<RestoreResult>;
  /** Stores version `name` as a new map under a new id, without its label. */
  openAsMap(name: string): Promise<VersionAsMap>;
  /** Hands version `name`'s zip, as stored, to the author as a file. */
  exportFile(name: string): Promise<Delivered | { readonly kind: 'missing' }>;
  remove(name: string): Promise<VersionRemoval>;
  /** Calls `listener` whenever the versions or the working copy may have changed. */
  listen(listener: () => void): () => void;
}

export interface StoredMapVersionsDeps {
  readonly mapId: string;
  readonly versions: MapVersionStore;
  readonly library: Pick<LibraryClient, 'restoreVersion' | 'importZip'>;
  /** The map's title in its own language, which a version's file name starts with. */
  readonly title: () => string | null;
  /** The working copy as the library holds it. */
  readonly current: () => Promise<WorkingCopy>;
  /** What a restore stamps the map with, as a save would. */
  readonly stamp: () => SaveStamp;
  /** A new identity for a version opened as a map of its own; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** The titles such a map keeps clear of. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  /** Hands a version's zip to the author as a file. */
  readonly deliver: (zip: Uint8Array<ArrayBuffer>, name: string) => Promise<Delivered>;
}

/** The versions of a map as the library holds it, with nothing unsaved and no naming; `tell` calls
 *  the listeners, which every action that may change the versions does when it ends. */
export function createStoredMapVersions(
  deps: StoredMapVersionsDeps,
): MapVersions & { readonly naming: null; tell(): void } {
  const { mapId, versions } = deps;
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  const told = async <T>(run: Promise<T>): Promise<T> => {
    try {
      return await run;
    } finally {
      tell();
    }
  };
  const list = (): Promise<readonly MapVersionEntry[]> => versions.list(mapId);
  const restored = async (name: string): Promise<RestoreResult> => {
    const outcome = await deps.library.restoreVersion(mapId, name, deps.stamp());
    return outcome.restored
      ? { kind: 'restored', mapId, before: outcome.before }
      : { kind: 'refused', failure: outcome.failure };
  };
  return {
    list,
    current: deps.current,
    naming: null,
    restore: (name) => told(restored(name)),
    async openAsMap(name) {
      const zip = await versions.read(mapId, name);
      if (zip === null) return { kind: 'missing' };
      const stamp = deps.copyStamp();
      if (stamp === null) return { kind: 'unstamped' };
      const outcome = await deps.library.importZip(
        new Blob([new Uint8Array(zip)]),
        { kind: 'copy' },
        stamp,
        await deps.takenTitles(),
      );
      if (outcome.kind === 'imported') return { kind: 'stored', map: outcome.map };
      if (outcome.kind === 'refused') return { kind: 'refused', failure: outcome.failure };
      throw new Error('a version opened as a map of its own asked about the map it came from');
    },
    async exportFile(name) {
      const [zip, version] = await Promise.all([
        versions.read(mapId, name),
        list().then((all) => all.find((each) => each.name === name)),
      ]);
      if (zip === null || version === undefined) return { kind: 'missing' };
      return deps.deliver(new Uint8Array(zip), versionFileName(deps.title(), version));
    },
    remove: (name) => told(versions.remove(mapId, name)),
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tell,
  };
}
