import type { InstalledMapStore } from '@open-northland/content/map-source/store';
import { deliverMapFile } from '../map-file/deliver.js';
import { saveStamp } from '../save/open.js';
import { shownMapText } from '../shell/map-text.js';
import { pageMapVersionStore } from '../versions/open-map.js';
import { createVersionsPanel } from '../versions/panel.js';
import { createStoredMapVersions } from '../versions/stored-map.js';
import type { MapCard } from './cards.js';
import type { LibraryDeps } from './view.js';

export interface LibraryVersionsDeps
  extends Pick<LibraryDeps, 'words' | 'scale' | 'store' | 'worker' | 'copyStamp' | 'takenTitles' | 'open'> {
  /** Whether a deleted version goes to the system's trash. */
  readonly trash: boolean;
  /** Says what an action ended in, in the library's window. */
  readonly toast: (text: string) => void;
  /** Reads the library again, after a restore changed a map's version. */
  readonly refresh: () => Promise<void>;
  readonly focusCard: (mapId: string) => void;
}

/** The working copy of map `mapId` as the store's record holds it: never with unsaved changes. */
async function storedWorkingCopy(store: InstalledMapStore | null, mapId: string) {
  const record = (await store?.list())?.find((each) => each.mapId === mapId && each.source === 'editor');
  return { version: record?.index.version ?? null, unsaved: false };
}

/** The versions panel of a map „Moje mapy” holds and the editor does not have open: no naming, and a
 *  restore that leaves the panel open over the library listed anew. */
export function showStoredMapVersions(card: MapCard, deps: LibraryVersionsDeps): void {
  const { mapId } = card.record;
  const versions = createStoredMapVersions({
    mapId,
    versions: pageMapVersionStore(),
    library: deps.worker,
    title: () => card.name,
    current: () => storedWorkingCopy(deps.store(), mapId),
    stamp: () => saveStamp(),
    copyStamp: deps.copyStamp,
    takenTitles: deps.takenTitles,
    deliver: deliverMapFile,
  });
  const stop = versions.listen(() => void deps.refresh());
  createVersionsPanel({
    words: deps.words,
    versions,
    mapName: card.name === null ? deps.words.library.unnamed : shownMapText(card.name),
    scale: deps.scale,
    trash: deps.trash,
    hold: () => undefined,
    reopen: null,
    openMap: deps.open,
    say: deps.toast,
    closed: () => {
      stop();
      deps.focusCard(mapId);
    },
  }).show();
}
