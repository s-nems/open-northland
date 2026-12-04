import { desktopMaps } from '../../view/platform/desktop-bridge.js';
import type { LibraryDeps } from './view.js';

/** The desktop's folder of the author's maps as the library shows it; null in a browser. */
export function shownMapsFolder(): LibraryDeps['mapsFolder'] {
  const maps = desktopMaps();
  return maps === null ? null : { show: () => maps.showFolder() };
}
