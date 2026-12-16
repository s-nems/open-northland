import { loadIr } from '@open-northland/content/ir/load';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { installedMapStore, loadMapSources } from '@open-northland/content/map-source/index';
import { loweringRowsOf } from '@open-northland/map-format';
import { desktopMapsPort } from '@open-northland/platform/desktop-bridge';
import { carriedParams, menuSearch } from '@open-northland/platform/url-params';
import { matchStartEntry } from '@open-northland/world-view/address/editor-address';
import { createEntryExit, type SwapEntry } from '@open-northland/world-view/runtime/entry-exit';
import { haltOnMissingContent } from '@open-northland/world-view/runtime/world/halt';
import { targetSearch } from '@open-northland/world-view/target-search';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { newMapSearch, openingSearch, playedInPlace } from '../address.js';
import { createLibraryClient, workerLibraryLink } from '../library/client.js';
import { shownMapsFolder } from '../library/maps-folder.js';
import { listedTitles } from '../save/copy-name.js';
import { copyStamp } from '../save/open.js';
import { libraryKept } from '../save/persist.js';
import { createStartDialogs } from './start.js';
import { showFirstScreen } from './view.js';

/** The first screen over the content it draws its pictures and dialogs from, with „Moje mapy”; each way
 *  to a map hands the page over to the editor on it. */
export async function openFirstScreen(
  canvas: HTMLCanvasElement,
  words: EditorMessages,
  swap: SwapEntry,
): Promise<void> {
  const ir = await loadIr();
  const names = ir === null ? null : mapContentNamesOf(ir);
  if (ir === null || names === null) {
    haltOnMissingContent(new Error('the editor needs content/ir.json with its ground rows'));
    return;
  }
  const revision = (): string => crypto.randomUUID();
  const worker = createLibraryClient({
    connect: workerLibraryLink,
    content: loweringRowsOf(ir),
    names,
    desktopPort: desktopMapsPort,
    revision,
  });
  const listed = loadMapSources().catch(() => []);
  const gameNames = new Map((await listed).map((source) => [source.entry.id, source.entry.name]));
  // The editor keeps no replay, so nothing waits before the handover.
  const leave = createEntryExit({ teardown: () => screen.dispose(), before: () => Promise.resolve(), swap });
  const screen = showFirstScreen(canvas, {
    words,
    ir,
    dialogs: (scale) => createStartDialogs({ words, ir, scale }),
    library: {
      store: installedMapStore,
      gameMapName: (id) => gameNames.get(id),
      worker,
      copyStamp,
      takenTitles: listedTitles,
      revision,
      now: () => Date.now(),
      kept: () => libraryKept(),
      mapsFolder: shownMapsFolder(),
    },
    open: (id, play = false) => leave(openingSearch(id, play, carriedParams())),
    playInPlace: (id) => leave(targetSearch(matchStartEntry(playedInPlace(id)))),
    create: (request) => leave(newMapSearch(request, carriedParams())),
    leave: () => leave(menuSearch()),
  });
}
