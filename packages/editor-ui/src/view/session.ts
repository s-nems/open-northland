import { desktopEditorAgent } from '@open-northland/client-shell/page/editor-agent';
import { holdDocument, replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import { holdEditorPlace } from '@open-northland/client-shell/update/watcher';
import { workerEnvelopes } from '@open-northland/content/transfer/index';
import {
  type CheckContent,
  type ConversionNotes,
  conversionCheck,
  filmsInRoom,
  type GroundContent,
  headquartersKeys,
  housesInWater,
  mapChecks,
} from '@open-northland/editor/check';
import { createHistory, type History } from '@open-northland/editor/history';
import { createRegionClipboard, type RegionClipboard } from '@open-northland/editor/terrain';
import type { RgbaImage } from '@open-northland/formats/image';
import type { groundTable, LoweringRows, MapContentNames, MetaDocument } from '@open-northland/map-format';
import { desktopMaps, desktopMapsPort } from '@open-northland/platform/desktop-bridge';
import { savedAddress } from '../address.js';
import { serveSessionAgent } from '../agent/serve.js';
import type { AgentViewSource } from '../agent/view.js';
import { createMapProblems, type MapProblems } from '../check/problems.js';
import { createGameStageCheck, workerCheckLink } from '../check/worker/link.js';
import { browserFragmentStore, type SavedFragments } from '../fragments/store.js';
import type { LibraryClient } from '../library/client.js';
import { deliverMapFile } from '../map-file/deliver.js';
import { copyTitle, listedTitles } from '../save/copy-name.js';
import { copyStamp, type OpenedMap, saveStamp } from '../save/open.js';
import { keepLibrary } from '../save/persist.js';
import { createMapSaver, type MapSaver, workerSaveLink } from '../save/saver.js';
import { createObjectClipboard, type ObjectClipboard } from '../stages/objects/select/clipboard.js';
import { createRoomSize, type RoomSize } from '../stages/texts/files/room-size.js';
import { createFilmConverter } from '../uploads/film/converter.js';
import { createFilmJobs, type FilmJobs } from '../uploads/film/jobs.js';
import { createOpenMapVersions, type OpenMapVersions, pageMapVersionStore } from '../versions/open-map.js';
import { settlingHistory } from './bridge.js';
import { installEditorDebugHandle, type UnitsDrawnAt } from './debug-handle.js';
import { settleTimings } from './settle-timings.js';
import { dropParkedWorld } from './world/start.js';

/** What a view of the map answers the session: each edit's end, when all it was told is drawn, and
 *  what it draws for the probe's seam. */
export interface SessionView {
  settle(): void;
  idle(): Promise<void>;
  drawn(): Promise<void>;
  unitsAt(hx: number, hy: number): UnitsDrawnAt;
  clientAt(hx: number, hy: number): { readonly x: number; readonly y: number };
  /** The main map's terrain as the game's lists show a map without a picture of its own, once what
   *  the view was told is drawn; null for a view of a sub-map and for one torn down meanwhile. */
  preview(): Promise<RgbaImage | null>;
  /** What an AI agent's tools read of the view. */
  readonly agent: AgentViewSource;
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
  /** The map's problems, which the Check stage lists, checked as the map changes against `content`:
   *  made by the first view that asks, which every later view shares. For a map converted from the
   *  original format and opened for the first time, `conversion` adds what its conversion lost. */
  problems(content: GroundContent & CheckContent, conversion: ConversionNotes | null): MapProblems;
  /** The library's worker, which opened a map of the library and makes its copies. */
  readonly library: LibraryClient;
  /** The versions of the map, which its versions panel lists and makes. */
  readonly versions: OpenMapVersions;
  /** The region „Zaznacz” copied, the tab's, which outlasts the session. */
  readonly regionClipboard: RegionClipboard;
  /** The author's saved fragments, and the content names one is read against. */
  readonly fragments: SavedFragments;
  /** The objects „Zaznacz” of Obiekty copied, the tab's, which outlasts the session. */
  readonly objectClipboard: ObjectClipboard;
  /** The films that convert, which outlast a view and end with the session. */
  readonly films: FilmJobs;
  /** What a room sends a joining player, which „Pliki” shows and the check reads. */
  readonly room: RoomSize;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
  /** The titles a copy keeps clear of: every map the game lists and every map in the editor's bin. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  /** `view` shows the map from now on; null while a new one is built. The first view to show the map
   *  puts the editor's debug handle on the window. In a desktop shell an AI agent's tools on the map
   *  (`agent/host.ts`) are attached from the session's start and answer from the first view on, until
   *  the session ends; only there are the agent's modules loaded. */
  show(view: SessionView | null): void;
  /** `shown` resolves once a view being built shows the map, which the probe's `idle` waits for. */
  waitFor(shown: Promise<void>): void;
  dispose(): void;
}

/** What a session saves through beside the map. */
export interface SessionStores {
  /** The content rows the game lowers a script through. */
  readonly loweringRows: LoweringRows;
  /** The content's names, which a save and the check read the map against. */
  readonly names: MapContentNames;
  /** The content's rows of the ground table the checks of the ground read. */
  readonly ground: Parameters<typeof groundTable>[0];
  /** The library's worker; the session disposes it. */
  readonly library: LibraryClient;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
}

/** The region „Zaznacz” copied: one for the tab, so every map the editor opens in it, after the menu or
 *  a match too, pastes it. A reload lets it go. */
const tabClipboard = createRegionClipboard();
/** The objects „Zaznacz” of Obiekty copied, also one for the tab. */
const tabObjectClipboard = createObjectClipboard();

/** The session of `opened`, which saves through `stores`. */
export function openEditorSession(
  opened: OpenedMap,
  { loweringRows, names, ground, library, revision }: SessionStores,
): EditorSession {
  const { model, stored } = opened;
  let view: SessionView | null = null;
  let building: Promise<void> = Promise.resolve();
  const history = settlingHistory(createHistory(), () => view?.settle());
  const copyTitleOf = async (title: MetaDocument['title']): Promise<MetaDocument['title'] | null> =>
    copyTitle(title, await listedTitles());
  /** Made by the first view, with the content it loaded. */
  let problems: MapProblems | null = null;
  const films = createFilmJobs(createFilmConverter());
  const room = createRoomSize(model, workerEnvelopes());
  const saver = createMapSaver({
    model,
    stored,
    restored: opened.restored === true,
    storeRevision: opened.storeRevision ?? null,
    storeKey: opened.storeKey ?? null,
    content: loweringRows,
    names,
    connect: workerSaveLink,
    desktopPort: desktopMapsPort,
    stamp: saveStamp,
    revision,
    history,
    copyTitle: copyTitleOf,
    keptMarks: (intended) => (problems === null ? intended : [...problems.keptMarks(intended)]),
    // A hidden page may be closed at any moment: its save writes no preview.
    preview: async () => (document.visibilityState === 'hidden' ? null : ((await view?.preview()) ?? null)),
  });
  // A copy or a new map takes its own address once the library holds it, so a reload opens it.
  let addressed = stored;
  const followSaves = (): void => {
    holdDocument(saver.unsaved);
    // The browser is asked to keep the library once it holds the open map.
    if (saver.stored) void keepLibrary();
    if (addressed || !saver.stored) return;
    addressed = true;
    replaceEntryUrl(savedAddress(window.location.href, saver.mapId));
  };
  const versions = createOpenMapVersions({
    saver,
    versions: pageMapVersionStore(),
    library,
    title: () => model.meta.title[model.meta.language] ?? null,
    stamp: saveStamp,
    copyStamp,
    takenTitles: listedTitles,
    deliver: deliverMapFile,
  });
  /** Tells the desktop's shell the map closed, which renames its folder after the map's title. */
  const closed = (): void => {
    if (saver.stored)
      void desktopMaps()
        ?.closed(saver.mapId)
        .catch(() => undefined);
  };
  window.addEventListener('pagehide', closed);
  const stopFollowingSaves = saver.listen(followSaves);
  followSaves();
  const releaseUpdatePlace = holdEditorPlace(() => saver.unsaved);
  /** Whether the first view still owes the library the terrain preview the stored map lacks. */
  let previewDue = opened.previewMissing === true;
  /** The probe's seam, from the first view that shows the map on. */
  let debug: { remove(): void } | null = null;
  /** Resolves once no view being built is left to show the map; a view built anew may itself be
   *  replaced before it shows the map. */
  const built = async (): Promise<void> => {
    for (let waited: Promise<void> | null = null; waited !== building; ) {
      waited = building;
      await waited;
    }
  };
  /** Resolves once the view shown now is replaced. */
  let viewEnd = (): void => undefined;
  let viewEnded = new Promise<void>((resolve) => {
    viewEnd = resolve;
  });
  // In a desktop shell, the agent's host is attached from the session's start.
  const agent =
    desktopEditorAgent() === null
      ? null
      : serveSessionAgent({
          model,
          history,
          saver,
          names,
          ground,
          view: () => view?.agent ?? null,
          settled: async () => {
            const ended = viewEnded;
            await Promise.race([built().then(() => view?.idle()), ended]);
          },
        });
  const debugHandle = () =>
    installEditorDebugHandle({
      model,
      history,
      saver,
      idle: async () => {
        await built();
        await view?.idle();
        await problems?.settled();
      },
      drawn: async () => {
        await built();
        await view?.drawn();
      },
      unitsAt: (hx, hy) => view?.unitsAt(hx, hy) ?? { entities: 0, held: 0 },
      clientAt: (hx, hy) => view?.clientAt(hx, hy) ?? null,
      settleTimings,
    });
  return {
    opened,
    history,
    saver,
    problems(content, conversion) {
      problems ??= createMapProblems({
        model,
        history,
        checks: [
          ...mapChecks(model, content),
          filmsInRoom(() => room.leftBehind()),
          ...(conversion === null ? [] : [conversionCheck(conversion)]),
        ],
        measures: room,
        game: createGameStageCheck(
          model,
          {
            names,
            ground,
            headquarters: headquartersKeys(names, content.isHeadquarters),
            houses: housesInWater(names, content.houseWater),
          },
          workerCheckLink,
        ),
      });
      return problems;
    },
    library,
    versions,
    regionClipboard: tabClipboard,
    fragments: { store: browserFragmentStore(), names },
    objectClipboard: tabObjectClipboard,
    films,
    room,
    revision,
    takenTitles: listedTitles,
    show(next) {
      view = next;
      viewEnd();
      viewEnded = new Promise((resolve) => {
        viewEnd = resolve;
      });
      if (next === null) return;
      debug ??= debugHandle();
      if (problems !== null) agent?.shown(next.agent.scope, problems);
      if (previewDue) {
        previewDue = false;
        void saver.storePreview();
      }
    },
    waitFor(shown) {
      building = shown;
    },
    dispose() {
      agent?.stop();
      debug?.remove();
      stopFollowingSaves();
      releaseUpdatePlace();
      problems?.dispose();
      films.dispose();
      room.dispose();
      versions.dispose();
      saver.dispose();
      library.dispose();
      // A world's worker a view parked waits for no view of an ended session.
      dropParkedWorld();
      window.removeEventListener('pagehide', closed);
      closed();
    },
  };
}
