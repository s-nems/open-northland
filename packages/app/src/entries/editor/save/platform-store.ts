import { MAX_INSTALLED_MAP_BYTES } from '../../../content/map-source/installed.js';
import {
  browserInstalledMapStorage,
  desktopInstalledMapStorage,
} from '../../../content/map-source/storage.js';
import { createInstalledMapStore } from '../../../content/map-source/store.js';
import { desktopMapStoreOver } from '../../../view/platform/desktop-bridge.js';
import type { SaveStore } from './serve.js';

/** The map store a worker of the page writes into. The page's own store factory reads `window`, which a
 *  worker lacks: the page says which platform it runs on by the port it hands over, the shell's map
 *  store on desktop and none in a browser. */
export function workerMapStore(desktop: MessagePort | null): SaveStore {
  return desktop === null
    ? {
        store: createInstalledMapStore(browserInstalledMapStorage(), { budget: MAX_INSTALLED_MAP_BYTES }),
        fullOf: 'browser',
      }
    : {
        store: createInstalledMapStore(desktopInstalledMapStorage(desktopMapStoreOver(desktop)), {
          budget: null,
        }),
        fullOf: 'disk',
      };
}
