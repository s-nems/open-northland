import type { DesktopMapVersions } from '@open-northland/platform/desktop-bridge';
import { type MapVersionStore, newestFirst } from './store.js';

/** The desktop build's versions: zips the shell keeps on disk, reached through `window.desktop.maps`
 *  on the page and over the shell's port in a worker (`desktopMapStoreOver`). */
export function desktopMapVersionStore(shell: DesktopMapVersions): MapVersionStore {
  return {
    list: async (mapId) => [...(await shell.listVersions(mapId))].sort(newestFirst),
    async put(mapId, kind, zip, madeAt) {
      let answer: Awaited<ReturnType<DesktopMapVersions['putVersion']>>;
      try {
        answer = await shell.putVersion(mapId, kind, zip, madeAt);
      } catch (error) {
        // A rejection over IPC keeps its message alone.
        return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
      }
      return answer === 'full' ? { kind: 'full' } : { kind: 'made', version: answer };
    },
    read: (mapId, name) => shell.readVersion(mapId, name),
    remove: (mapId, name) => shell.removeVersion(mapId, name).catch(() => 'failed' as const),
  };
}
