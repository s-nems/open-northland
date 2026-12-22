import { nextVersionLabel, sameVersionLabel, type VersionName, versionName } from '@open-northland/editor/io';
import {
  MAX_VERSION_DESCRIPTION_CHARS,
  MAX_VERSION_LABEL_CHARS,
  mapVersion,
} from '@open-northland/map-format';
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import type { MapSaver } from '../save/saver.js';
import { browserMapVersionStore } from './browser.js';
import { desktopMapVersionStore } from './desktop.js';
import type { MapVersionStore } from './store.js';
import {
  createStoredMapVersions,
  type MapVersions,
  type NameOutcome,
  type RestoreResult,
  type StoredMapVersionsDeps,
  type WorkingCopy,
} from './stored-map.js';

/** The versions of the page's platform: the shell's zips on desktop, IndexedDB in a browser. */
export function pageMapVersionStore(): MapVersionStore {
  const desktop = desktopMaps();
  return desktop === null ? browserMapVersionStore() : desktopMapVersionStore(desktop);
}

export interface OpenMapVersionsDeps extends Omit<StoredMapVersionsDeps, 'mapId' | 'current'> {
  readonly saver: Pick<
    MapSaver,
    'mapId' | 'unsaved' | 'savedAt' | 'storedIdentity' | 'save' | 'settled' | 'nameVersion' | 'listen'
  >;
}

/** The versions of the map open in the editor: those the library holds, with saving, and a restore
 *  that saves what no save stored first. */
export interface OpenMapVersions extends MapVersions {
  readonly naming: NonNullable<MapVersions['naming']>;
  /** The working copy as the editor holds it now, edits no save stored counted as changes. */
  working(): WorkingCopy;
  dispose(): void;
}

export function createOpenMapVersions(deps: OpenMapVersionsDeps): OpenMapVersions {
  const { saver } = deps;
  const working = (): WorkingCopy => {
    const identity = saver.storedIdentity;
    const stored = identity === null ? undefined : mapVersion({ identity });
    return {
      version:
        stored === undefined ? null : { label: stored.label, changed: stored.changed || saver.unsaved },
      unsaved: saver.unsaved,
    };
  };
  const stored = createStoredMapVersions({
    ...deps,
    mapId: saver.mapId,
    current: async () => working(),
  });
  // A save that wrote may have kept the session's version, and any edit changes the working copy.
  let shown = { savedAt: saver.savedAt, unsaved: saver.unsaved };
  const stopSaver = saver.listen(() => {
    if (saver.savedAt === shown.savedAt && saver.unsaved === shown.unsaved) return;
    shown = { savedAt: saver.savedAt, unsaved: saver.unsaved };
    stored.tell();
  });
  const told = async <T>(run: Promise<T>): Promise<T> => {
    try {
      return await run;
    } finally {
      stored.tell();
    }
  };
  const sameLabel = async (label: string): Promise<readonly MapVersionEntry[]> =>
    (await stored.list()).filter(
      (version) => version.kind === 'manual' && sameVersionLabel(version.label, label),
    );
  const replaced = async (name: VersionName): Promise<readonly MapVersionEntry[]> => {
    const held = await sameLabel(name.label);
    const revision = saver.storedIdentity?.revision;
    const description = name.description ?? null;
    // The save would write nothing and answer with that version, as the save worker does.
    const unchanged =
      !saver.unsaved &&
      held.some((version) => version.revision === revision && version.description === description);
    return unchanged ? [] : held;
  };
  const named = async (given: VersionName, replace: boolean): Promise<NameOutcome> => {
    const name = versionName(given.label, given.description ?? '');
    const { label, description = '' } = name;
    if (
      label.length === 0 ||
      label.length > MAX_VERSION_LABEL_CHARS ||
      description.length > MAX_VERSION_DESCRIPTION_CHARS
    )
      return { kind: 'badName' };
    const outcome = await saver.nameVersion(name);
    if (!outcome.saved) return { kind: 'notSaved', failure: outcome.failure };
    const put = outcome.named ?? { kind: 'failed', message: 'the save kept no version' };
    if (put.kind !== 'made') return { kind: 'notKept', put };
    const { version } = put;
    if (!replace) return { kind: 'named', version };
    // Only now that the new version is kept do the old ones go, so a failure never leaves neither.
    let removed = true;
    try {
      for (const old of await sameLabel(label)) {
        if (old.name !== version.name && (await deps.versions.remove(saver.mapId, old.name)) === 'failed')
          removed = false;
      }
    } catch {
      removed = false;
    }
    return { kind: removed ? 'replaced' : 'oldKept', version };
  };
  const restored = async (name: string): Promise<RestoreResult> => {
    if (saver.unsaved) {
      const outcome = await saver.save();
      if (!outcome.saved) return { kind: 'notSaved', failure: outcome.failure };
    }
    // A preview still on its way into the store would move the map under the restore, which refuses that.
    await saver.settled();
    return stored.restore(name);
  };
  return {
    ...stored,
    working,
    naming: {
      async suggestNextLabel() {
        const newest = (await stored.list()).find(
          (version) => version.kind === 'manual' && version.label !== null,
        );
        return nextVersionLabel(newest?.label ?? null);
      },
      replaced,
      name: (name, replace) => told(named(name, replace)),
    },
    restore: restored,
    dispose() {
      stopSaver();
    },
  };
}
