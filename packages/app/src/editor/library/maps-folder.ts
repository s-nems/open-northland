import { scannedMapsFolder } from '@open-northland/content/map-source/maps-folder';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import type { LibraryDeps } from './view.js';

/** The desktop's folder of the author's maps as the library reaches it; null in a browser. */
export function shownMapsFolder(): LibraryDeps['mapsFolder'] {
  const maps = desktopMaps();
  return maps === null
    ? null
    : { show: () => maps.showFolder(), scan: scannedMapsFolder, unpack: (mapId) => maps.unpack(mapId) };
}
