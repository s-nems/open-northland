import type { EditorReturn } from '@open-northland/client-shell/address/editor-address';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { localizedMapText } from '@open-northland/content/map/strings';
import type { SubMapId } from '@open-northland/data';
import type { ProblemRow } from '@open-northland/editor/check';
import type { CopyStamp } from '@open-northland/editor/io';
import type { MapModel, StageId } from '@open-northland/editor/model';
import { currentLocale, mapTextLanguage, messages } from '@open-northland/i18n';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import { playedInPlace } from '../../address.js';
import { openCampaigns } from '../../campaigns/view.js';
import type { MapProblems } from '../../check/problems.js';
import { keyboardBackToOpener } from '../../controls/keyboard-back.js';
import type { Popover } from '../../controls/popover.js';
import type { ToastActions } from '../../controls/toast.js';
import type { NewMapRequest } from '../../first-screen/request.js';
import type { StartDialogs } from '../../first-screen/start.js';
import type { EditorMessages } from '../../i18n/index.js';
import { createLibrary, type LibraryDeps } from '../../library/view.js';
import { createOpenMapExport } from '../../map-file/export.js';
import { windowClock } from '../../save/autosave.js';
import { copyTitle } from '../../save/copy-name.js';
import type { CopyOf } from '../../save/open.js';
import type { MapSaver } from '../../save/saver.js';
import type { OpenMapVersions } from '../../versions/open-map.js';
import { createVersionsPanel } from '../../versions/panel.js';
import type { RestoredVersion } from '../../versions/stored-map.js';
import { commitTyping } from '../field-edit.js';
import type { EditorHold } from '../hold.js';
import { mapNameOf, shownMapText } from '../map-text.js';
import type { TopBar } from './bar.js';
import type { TopMenus } from './menus.js';
import { createPlay } from './play.js';
import { createSaveState } from './save-state.js';
import { followVersionsButton } from './versions-button.js';

/** The open map as it is kept, and the ways out of it to another map, to its match and to the menu. */
export interface MapKeepingHost {
  readonly words: EditorMessages;
  /** The map's documents open for editing. */
  readonly model: MapModel;
  /** The map's problems, which the Check stage lists. */
  readonly problems: MapProblems;
  /** The saves of the open map. */
  readonly saver: MapSaver;
  /** What the open map is a copy of, for the copy notice. */
  readonly copyOf: CopyOf;
  /** A new identity for the map saved as a new one; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** The versions of the open map, which its versions panel lists and makes. */
  readonly versions: OpenMapVersions;
  /** What „Moje mapy” reads and writes through. */
  readonly library: Pick<
    LibraryDeps,
    'store' | 'gameMapName' | 'worker' | 'kept' | 'mapsFolder' | 'revision' | 'now' | 'takenTitles'
  >;
  /** „Nowa mapa” and „Otwórz kopię mapy z gry”, which „Moje mapy” offers. */
  readonly dialogs: StartDialogs;
  /** Opens map `mapId` in the editor in place of this one; with `play`, asking at once about its match
   *  start. */
  readonly onOpen: (mapId: string, play?: boolean) => void;
  /** Opens map `mapId`, into which a restore just wrote a version or a map file was read (null), in
   *  place of this one. */
  readonly onRestored: (mapId: string, restored: RestoredVersion | null) => void;
  /** Opens the new map `request` asks for in place of this one. */
  readonly onNew: (request: NewMapRequest) => void;
  readonly onLeave: () => void;
  /** Hands the page to the game's match start on the stored map, leading back by `back`. */
  readonly onPlay: (back: EditorReturn) => void;
}

/** What of the shell the map's keeping shows in and asks. */
export interface MapKeepingShell {
  readonly top: TopBar;
  readonly frame: HTMLElement;
  /** The interface scale, for a dialog's own plane. */
  readonly scale: () => number;
  readonly toast: (text: string) => void;
  readonly hold: EditorHold;
  /** Whether a pointer is pressed, as a stroke or a drag holds it. */
  readonly pointerHeld: () => boolean;
  /** The shell's popovers, made after this one's own. */
  readonly menus: () => Pick<TopMenus, 'toggle' | 'closePopovers'>;
  /** The stage open now. */
  readonly stage: () => StageId;
  readonly shownSubMap: SubMapId | null;
  /** Sprawdzenie, which „Zagraj” opens on what refuses the map. */
  readonly check: {
    readonly sentence: (row: ProblemRow) => string;
    readonly open: (row: ProblemRow, finding: number) => void;
    readonly show: () => void;
  };
}

/** The open map's save state, versions, file, „Zagraj” and „Moje mapy”. */
export interface MapKeeping {
  /** The save state's popover. */
  readonly savePopover: Popover;
  readonly libraryShown: boolean;
  /** Ctrl+S: saves, or first shows what the save will do where that is not a plain save. */
  save(): void;
  /** „Zapisz do pliku” of the map as the library holds it, once it is told how that ended. */
  saveFile(): Promise<void>;
  play(): void;
  /** The way out to the game's menu, which asks first while the map holds changes no save stored. */
  leave(): void;
  /** What says what a restore did, and its actions. */
  restoredNotice(
    restored: RestoredVersion,
  ): Promise<{ readonly text: string; readonly actions: ToastActions }>;
  dispose(): void;
}

export function createMapKeeping(host: MapKeepingHost, shell: MapKeepingShell): MapKeeping {
  const { words, model, saver } = host;
  const { top, frame, scale, toast, hold } = shell;
  const holdEditor = (held: boolean): void => hold.set(held);
  // „Zapisz do pliku” of the open map, a draft while the game refuses it.
  const file = createOpenMapExport({
    editorWords: words,
    languageNames: messages().mainMenu.settings.languageNames,
    saver,
    name: () => mapNameOf(model.meta) ?? null,
    draft: async () => (await host.problems.blocking()).length > 0,
  });
  const save = createSaveState({
    words: words.shell.save,
    control: top.save,
    frame,
    saver,
    copyOf: host.copyOf,
    toast,
    scale,
    toggle: (popover) => shell.menus().toggle(popover),
    copyStamp: host.copyStamp,
    onOpen: host.onOpen,
    hold: holdEditor,
    openLibrary: () => showLibrary(),
    exportFile: () => void file.asOpen(toast),
    changes: (listener) => model.listen(listener),
    handling: () => shell.pointerHeld() || hold.held,
    clock: windowClock,
    autosaveOn: readStoredSettings().editorAutosave,
    keepAutosave: (on) => void patchStoredSettings({ editorAutosave: on }),
  });
  /** Opens another map, once a map with unsaved work asked its question. */
  const openMap = (mapId: string, play?: boolean): void =>
    save.leaveAfterAsking(() => host.onOpen(mapId, play));
  const versions = createVersionsPanel({
    words,
    versions: host.versions,
    mapName: null,
    scale,
    trash: desktopMaps() !== null,
    hold: holdEditor,
    reopen: (restored) => host.onRestored(saver.mapId, restored),
    openMap: (mapId) => openMap(mapId),
    say: toast,
    closed: () => top.versions.focus({ preventScroll: true }),
  });
  top.versions.addEventListener('click', () => {
    shell.menus().closePopovers();
    versions.show();
  });
  const stopVersionsButton = followVersionsButton(
    top.versions,
    top.versionsLabel,
    words.versions,
    host.versions,
    saver,
  );
  const leave = (): void => save.leaveAfterAsking(host.onLeave);
  const play = createPlay({
    words,
    model,
    saved: () => ({ stored: saver.stored, failure: saver.failure }),
    save,
    blocking: () => host.problems.blocking(),
    sentence: shell.check.sentence,
    open: shell.check.open,
    openCheck: shell.check.show,
    stage: shell.stage,
    subMap: shell.shownSubMap,
    scale,
    commitTyping,
    held: () => hold.held,
    async copyName() {
      const { title } = model.meta;
      // The rule a save names a copy by, among the titles the game and the bin hold.
      const named = copyTitle(title, await host.library.takenTitles()) ?? title;
      return shownMapText(localizedMapText(named, mapTextLanguage(currentLocale())) ?? saver.mapId);
    },
    play: host.onPlay,
  });
  top.play.addEventListener('click', () => play.start());
  /** The keyboard back where it was, and the library read again: a campaign's file may bring maps. */
  const backFromCampaigns = (): (() => void) => {
    const back = keyboardBackToOpener();
    return () => {
      back();
      if (library.shown) void library.showMaps([]);
    };
  };
  const library = createLibrary({
    ...host.library,
    words,
    scale,
    openMapId: () => saver.mapId,
    copyStamp: host.copyStamp,
    open: (mapId) => openMap(mapId),
    openMapVersions: () => {
      library.close();
      versions.show();
    },
    exportOpenMap: (tell) => file.saved(tell),
    async saveOpenMap() {
      const saved = !saver.unsaved || (await saver.save()).saved;
      // The file is asked about at a revision, which a preview still being written would move on.
      await saver.settled();
      return saved;
    },
    // An author who closed the library while the file was written may have gone on editing.
    reopen: (mapId) => save.leaveAfterAsking(() => host.onRestored(mapId, null)),
    play: (mapId) => (mapId === saver.mapId ? play.start() : openMap(mapId, true)),
    playInPlace: (mapId) => save.leaveAfterAsking(() => host.onPlay(playedInPlace(mapId))),
    // Another map takes this one's place only after the question a map with unsaved work asks.
    start: {
      newMap: () => host.dialogs.newMap((request) => save.leaveAfterAsking(() => host.onNew(request))),
      copyGameMap: () => host.dialogs.gameMaps((mapId) => openMap(mapId)),
      campaigns: (said) =>
        openCampaigns({
          words,
          scale,
          worker: host.library.worker,
          copyStamp: host.copyStamp,
          openMapId: () => saver.mapId,
          ...(said === undefined ? {} : { said }),
          closed: backFromCampaigns(),
        }),
    },
    leave,
    closeLabel: words.library.close,
    closed: () => top.library.focus({ preventScroll: true }),
  });
  /** „Moje mapy” over the map, which stays open and keeps its history under it. */
  const showLibrary = (): void => {
    shell.menus().closePopovers();
    library.show();
  };
  top.library.addEventListener('click', showLibrary);
  return {
    savePopover: save.popover,
    get libraryShown() {
      return library.shown;
    },
    save: () => save.shortcut(),
    saveFile: () => file.saved(toast),
    play: () => play.start(),
    leave,
    restoredNotice: (restored) => versions.restoredNotice(restored),
    dispose() {
      play.dispose();
      versions.close();
      stopVersionsButton();
      save.dispose();
      library.dispose();
    },
  };
}
