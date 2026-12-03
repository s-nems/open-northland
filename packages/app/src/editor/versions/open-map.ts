import { type CopyStamp, nextVersionLabel, type SaveStamp } from '@open-northland/editor/io';
import { MAX_VERSION_LABEL_CHARS, type MetaDocument } from '@open-northland/map-format';
import { type MapVersionEntry, versionFileName } from '@open-northland/map-import/map-versions';
import { desktopMaps } from '../../view/platform/desktop-bridge.js';
import type { LibraryClient } from '../library/client.js';
import type { ImportedMap, ImportFailure } from '../library/protocol.js';
import type { Delivered } from '../map-file/deliver.js';
import type { SaveFailure } from '../save/protocol.js';
import type { MapSaver } from '../save/saver.js';
import { browserMapVersionStore } from './browser.js';
import { desktopMapVersionStore } from './desktop.js';
import type { RestoreFailure } from './restore.js';
import type { MapVersionStore, VersionPut, VersionRemoval } from './store.js';

/** The versions of the page's platform: the shell's zips on desktop, IndexedDB in a browser. */
export function pageMapVersionStore(): MapVersionStore {
  const desktop = desktopMaps();
  return desktop === null ? browserMapVersionStore() : desktopMapVersionStore(desktop);
}

/** How naming a version ended: named and kept, refused for a label no map holds, or the save or the
 *  keeping of its zip failed. A save that went through holds the label even when its zip was not
 *  kept: naming the same label again keeps it without another save. */
export type NameOutcome =
  | { readonly kind: 'named'; readonly version: MapVersionEntry }
  | { readonly kind: 'badLabel' }
  | { readonly kind: 'notSaved'; readonly failure: SaveFailure }
  | { readonly kind: 'notKept'; readonly put: Exclude<VersionPut, { readonly kind: 'made' }> };

/** How a restore ended: restored, or refused by the save of unsaved changes that goes first or by the
 *  restore itself. A restored map is to be opened again, its undo history left behind. */
export type RestoreResult =
  | { readonly kind: 'restored'; readonly mapId: string }
  | { readonly kind: 'notSaved'; readonly failure: SaveFailure }
  | { readonly kind: 'refused'; readonly failure: RestoreFailure };

/** How opening a version as a map of its own ended: stored as a new map under a new id, or not. */
export type VersionAsMap =
  | { readonly kind: 'stored'; readonly map: ImportedMap }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unstamped' }
  | { readonly kind: 'refused'; readonly failure: ImportFailure };

export interface OpenMapVersionsDeps {
  readonly saver: Pick<MapSaver, 'mapId' | 'unsaved' | 'savedAt' | 'save' | 'nameVersion' | 'listen'>;
  readonly versions: MapVersionStore;
  readonly library: Pick<LibraryClient, 'restoreVersion' | 'importZip'>;
  /** The open map's title in its own language, which a version's file name starts with. */
  readonly title: () => string | null;
  /** What a restore stamps the map with, as a save would. */
  readonly stamp: () => SaveStamp;
  /** A new identity for a version opened as a map of its own; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** The titles such a map keeps clear of. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  /** Hands a version's zip to the author as a file. */
  readonly deliver: (zip: Uint8Array<ArrayBuffer>, name: string) => Promise<Delivered>;
}

/** The versions of the map open in the editor, as its versions panel works with them. */
export interface OpenMapVersions {
  /** The newest made first. */
  list(): Promise<readonly MapVersionEntry[]>;
  /** The label after the newest named version's, the first label without one (`nextVersionLabel`);
   *  empty where that label ends without a number. */
  suggestNextLabel(): Promise<string>;
  /** Saves the map with `label`, trimmed, as its version, and keeps that save as a named version. */
  name(label: string): Promise<NameOutcome>;
  /** Makes version `name` the map's working copy, after saving what no save stored; the stored map is
   *  kept as an automatic version first. */
  restore(name: string): Promise<RestoreResult>;
  /** Stores version `name` as a new map under a new id, without its label. */
  openAsMap(name: string): Promise<VersionAsMap>;
  /** Hands version `name`'s zip, as stored, to the author as a file. */
  exportFile(name: string): Promise<Delivered | { readonly kind: 'missing' }>;
  remove(name: string): Promise<VersionRemoval>;
  /** Calls `listener` whenever the versions may have changed: after an action here, and after a save
   *  that wrote, which may have kept the session's version. */
  listen(listener: () => void): () => void;
  dispose(): void;
}

export function createOpenMapVersions(deps: OpenMapVersionsDeps): OpenMapVersions {
  const { saver, versions } = deps;
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  let savedAt = saver.savedAt;
  const stopSaver = saver.listen(() => {
    if (saver.savedAt === savedAt) return;
    savedAt = saver.savedAt;
    tell();
  });
  const told = async <T>(run: Promise<T>): Promise<T> => {
    try {
      return await run;
    } finally {
      tell();
    }
  };
  const list = (): Promise<readonly MapVersionEntry[]> => versions.list(saver.mapId);
  const named = async (label: string): Promise<NameOutcome> => {
    const trimmed = label.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_VERSION_LABEL_CHARS) return { kind: 'badLabel' };
    const outcome = await saver.nameVersion(trimmed);
    if (!outcome.saved) return { kind: 'notSaved', failure: outcome.failure };
    const put = outcome.named ?? { kind: 'failed', message: 'the save kept no version' };
    return put.kind === 'made' ? { kind: 'named', version: put.version } : { kind: 'notKept', put };
  };
  const restored = async (name: string): Promise<RestoreResult> => {
    if (saver.unsaved) {
      const outcome = await saver.save();
      if (!outcome.saved) return { kind: 'notSaved', failure: outcome.failure };
    }
    const outcome = await deps.library.restoreVersion(saver.mapId, name, deps.stamp());
    return outcome.restored
      ? { kind: 'restored', mapId: saver.mapId }
      : { kind: 'refused', failure: outcome.failure };
  };
  return {
    list,
    async suggestNextLabel() {
      const newest = (await list()).find((version) => version.kind === 'manual' && version.label !== null);
      return nextVersionLabel(newest?.label ?? null);
    },
    name: (label) => told(named(label)),
    restore: (name) => told(restored(name)),
    async openAsMap(name) {
      const zip = await versions.read(saver.mapId, name);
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
        versions.read(saver.mapId, name),
        list().then((all) => all.find((each) => each.name === name)),
      ]);
      if (zip === null || version === undefined) return { kind: 'missing' };
      return deps.deliver(new Uint8Array(zip), versionFileName(deps.title(), version));
    },
    remove: (name) => told(versions.remove(saver.mapId, name)),
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      stopSaver();
      listeners.clear();
    },
  };
}
