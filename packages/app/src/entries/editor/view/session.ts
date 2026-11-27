import type { LoweringRows, MapContentNames, MetaDocument } from '@open-northland/data/map-format';
import { createHistory, type History } from '@open-northland/editor/history';
import { inBin, installedMapStore, loadMapSources } from '../../../content/map-source/index.js';
import { holdEditorPlace } from '../../../update/watcher.js';
import { EDITOR_PARAM } from '../../../view/editor-address.js';
import { desktopMapsPort } from '../../../view/platform/desktop-bridge.js';
import { holdDocument, replaceEntryUrl } from '../../../view/platform/navigation-guard.js';
import type { LibraryClient } from '../library/client.js';
import { copyTitle } from '../save/copy-name.js';
import { type OpenedMap, saveStamp } from '../save/open.js';
import { keepLibrary } from '../save/persist.js';
import { createMapSaver, type MapSaver, workerSaveLink } from '../save/saver.js';
import { settlingHistory } from './bridge.js';
import { installEditorDebugHandle } from './debug-handle.js';

/** What a view of the map answers the session: each edit's end, and when all it was told is drawn. */
export interface SessionView {
  settle(): void;
  idle(): Promise<void>;
}

/**
 * What lasts while a map is open in the editor, through every view of it: a resize puts a terrain of
 * another size in place, and the view is then built anew over the same model, history and saves.
 */
export interface EditorSession {
  readonly opened: OpenedMap;
  /** The one history of the map; each edit's end settles the view showing the map then. */
  readonly history: History;
  readonly saver: MapSaver;
  /** The library's worker, which opened a map of the library and makes its copies. */
  readonly library: LibraryClient;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
  /** The titles a copy keeps clear of: every map the game lists and every map in the editor's bin. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  /** `view` shows the map from now on; null while a new one is built. The first view to show the map
   *  puts the editor's debug handle on the window. */
  show(view: SessionView | null): void;
  /** `shown` resolves once a view being built shows the map, which the probe's `idle` waits for. */
  waitFor(shown: Promise<void>): void;
  dispose(): void;
}

/** What a session saves through beside the map. */
export interface SessionStores {
  /** The content rows the game lowers a script through. */
  readonly loweringRows: LoweringRows;
  /** The content's names, which a save checks the map against. */
  readonly names: MapContentNames;
  /** The library's worker; the session disposes it. */
  readonly library: LibraryClient;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
}

/** The session of `opened`, which saves through `stores`. */
export function openEditorSession(
  opened: OpenedMap,
  { loweringRows, names, library, revision }: SessionStores,
): EditorSession {
  const { model, stored } = opened;
  let view: SessionView | null = null;
  let building: Promise<void> = Promise.resolve();
  const history = settlingHistory(createHistory(), () => view?.settle());
  // A copy keeps clear of every name the game lists and of the maps in the editor's bin, which may
  // come back; lists the page cannot read name none.
  const takenTitles = async (): Promise<readonly MetaDocument['title'][]> => {
    const [listed, records] = await Promise.all([
      loadMapSources().catch(() => []),
      installedMapStore()
        ?.list()
        .catch(() => []) ?? [],
    ]);
    const binned = records.filter(inBin).flatMap((record) => record.index.name ?? []);
    return [...listed.flatMap((source) => source.entry.name ?? []), ...binned];
  };
  const copyTitleOf = async (title: MetaDocument['title']): Promise<MetaDocument['title'] | null> =>
    copyTitle(title, await takenTitles());
  const saver = createMapSaver({
    model,
    stored,
    content: loweringRows,
    names,
    connect: workerSaveLink,
    desktopPort: desktopMapsPort,
    stamp: saveStamp,
    revision,
    history,
    copyTitle: copyTitleOf,
  });
  // A copy takes its own address once the library holds it, so a reload opens the copy.
  let addressed = stored;
  const followSaves = (): void => {
    holdDocument(saver.unsaved);
    // The browser is asked to keep the library once it holds the open map.
    if (saver.stored) void keepLibrary();
    if (addressed || !saver.stored) return;
    addressed = true;
    const url = new URL(window.location.href);
    url.searchParams.set(EDITOR_PARAM, saver.mapId);
    replaceEntryUrl(url);
  };
  const stopFollowingSaves = saver.listen(followSaves);
  followSaves();
  const releaseUpdatePlace = holdEditorPlace(() => saver.unsaved);
  /** The probe's seam, from the first view that shows the map on. */
  let debug: { remove(): void } | null = null;
  const debugHandle = () =>
    installEditorDebugHandle({
      model,
      history,
      saver,
      idle: async () => {
        // A view built anew may itself be replaced before it shows the map.
        for (let waited: Promise<void> | null = null; waited !== building; ) {
          waited = building;
          await waited;
        }
        await view?.idle();
      },
    });
  return {
    opened,
    history,
    saver,
    library,
    revision,
    takenTitles,
    show(next) {
      view = next;
      if (next !== null) debug ??= debugHandle();
    },
    waitFor(shown) {
      building = shown;
    },
    dispose() {
      debug?.remove();
      stopFollowingSaves();
      releaseUpdatePlace();
      saver.dispose();
      library.dispose();
    },
  };
}
