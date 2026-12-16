import { MAX_INSTALLED_MAP_BYTES } from '@open-northland/content/map-source/installed';
import {
  browserInstalledMapStorage,
  desktopInstalledMapStorage,
} from '@open-northland/content/map-source/storage';
import {
  createInstalledMapStore,
  type InstalledMapStoreOptions,
} from '@open-northland/content/map-source/store';
import { desktopMapStoreOver } from '@open-northland/platform/desktop-bridge';
import { browserMapVersionStore } from '../versions/browser.js';
import { desktopMapVersionStore } from '../versions/desktop.js';
import { makeVersion } from '../versions/make.js';
import type { MapVersionStore } from '../versions/store.js';
import type { SaveStore } from './serve.js';

/** A store's way to keep a map in its older format as an automatic version before a write migrates
 *  it, made at `now`. */
const keptBeforeMigration =
  (
    versions: MapVersionStore,
    now: () => number,
  ): NonNullable<InstalledMapStoreOptions['keepBeforeMigration']> =>
  async (mapId, files) =>
    (await makeVersion(versions, mapId, files, { kind: 'auto', reason: 'beforeMigration' }, now())).kind ===
    'made';

/** The map store a worker of the page writes into, with the versions kept beside it. The page's own
 *  store factory reads `window`, which a worker lacks: the page says which platform it runs on by the
 *  port it hands over, the shell's map store on desktop and none in a browser. */
export function workerMapStore(desktop: MessagePort | null, now: () => number): SaveStore {
  if (desktop === null) {
    const versions = browserMapVersionStore();
    return {
      store: createInstalledMapStore(browserInstalledMapStorage(), {
        budget: MAX_INSTALLED_MAP_BYTES,
        keepBeforeMigration: keptBeforeMigration(versions, now),
      }),
      fullOf: 'browser',
      versions,
    };
  }
  const shell = desktopMapStoreOver(desktop);
  const versions = desktopMapVersionStore(shell);
  return {
    store: createInstalledMapStore(desktopInstalledMapStorage(shell), {
      budget: null,
      keepBeforeMigration: keptBeforeMigration(versions, now),
    }),
    fullOf: 'disk',
    versions,
  };
}
