import { mountMenuBackdrop } from '@open-northland/client-shell/boot/menu-backdrop';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { minimapUrl } from '@open-northland/content/map-source/files';
import { NO_MAPS_FOLDER } from '@open-northland/content/map-source/maps-folder';
import { RUNNING_CONTENT } from '@open-northland/content/map-source/sources';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage, messages } from '@open-northland/i18n';
import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { mountHudDomRoot } from '@open-northland/ui/root';
import { openCampaigns } from '../campaigns/view.js';
import { keyboardBackToOpener } from '../controls/keyboard-back.js';
import { menuButton } from '../controls/menu-button.js';
import type { EditorMessages } from '../i18n/index.js';
import { libraryShelf } from '../library/cards.js';
import { createLibrary, type Library, type LibraryDeps } from '../library/view.js';
import { createMapFileLoad } from '../map-file/load.js';
import { blankMapPicture } from './pictures.js';
import type { NewMapRequest } from './request.js';
import type { StartDialogs } from './start.js';
import './first-screen.css';

/** What the first screen opens and leaves through. */
export interface FirstScreenDeps {
  readonly words: EditorMessages;
  readonly ir: ContentIr;
  readonly dialogs: (scale: () => number) => StartDialogs;
  /** What „Moje mapy” reads and writes through, but the ways the first screen gives it. */
  readonly library: Omit<
    LibraryDeps,
    | 'words'
    | 'scale'
    | 'openMapId'
    | 'open'
    | 'play'
    | 'playInPlace'
    | 'exportOpenMap'
    | 'saveOpenMap'
    | 'reopen'
    | 'start'
    | 'leave'
    | 'closeLabel'
    | 'openMapVersions'
    | 'closed'
  >;
  /** Opens map `mapId` in the editor; with `play`, asking at once about its match start. */
  readonly open: (mapId: string, play?: boolean) => void;
  /** Hands the page to the game's match start on map `mapId` as its zip lies (`playInPlace`). */
  readonly playInPlace: (mapId: string) => void;
  readonly create: (request: NewMapRequest) => void;
  readonly leave: () => void;
}

/** The first screen, until a map opens or the author leaves. */
export interface FirstScreen {
  dispose(): void;
}

/**
 * The editor without a map: „Pusta mapa”, which opens
 * „Nowa mapa” and says a new map needs players and starts before it is played, and „Kopia mapy z gry”
 * with every game map behind „Wszystkie mapy z gry”; under them „Moje mapy” once the author has maps,
 * „Kampanie”, „Wczytaj z pliku” and „Wczytaj folder”, which open the map they read, or „Kampanie” for a
 * campaign, and the way back to the menu; a file or folder dropped on it reads the same. An author with
 * maps finds „Moje mapy” open over it. Esc never leaves the editor.
 */
export function showFirstScreen(canvas: HTMLCanvasElement, deps: FirstScreenDeps): FirstScreen {
  const { words } = deps;
  const own = words.first;
  const root = mountHudDomRoot(
    uiScaleFor(displayViewOf(window.innerWidth, window.innerHeight), readStoredSettings().uiScaleFactor),
  );
  root.element.classList.add('editor');
  // The menu's backdrop, which the first screen's panel stands over as the menu's screens do.
  const backdrop = new AbortController();
  mountMenuBackdrop(root.element, backdrop.signal);
  canvas.hidden = true;
  const scale = (): number => root.currentScale();
  const chip = createTooltip();
  const tips = attachTipLayer(root.element, chip);
  const dialogs = deps.dialogs(scale);

  const screen = element('section', 'on-panel editor-first');
  screen.setAttribute('aria-labelledby', 'editor-first-title');
  const head = element('header', 'editor-first__head');
  const title = element('h1', 'on-window__title');
  title.id = 'editor-first-title';
  write(title, words.shell.title);
  const subtitle = element('p', 'on-window__subtitle');
  write(subtitle, own.subtitle.none);
  head.append(title, subtitle);

  const card = (heading: string, text: string): { root: HTMLElement; picture: HTMLElement } => {
    const root = element('article', 'editor-first__card');
    const picture = element('div', 'editor-first__picture');
    picture.setAttribute('aria-hidden', 'true');
    const name = element('h2', 'editor-first__cardtitle');
    write(name, heading);
    const line = element('p', 'editor-first__text');
    write(line, text);
    root.append(picture, name, line);
    return { root, picture };
  };
  const blank = card(own.blank.title, own.blank.text);
  const players = element('p', 'editor-note editor-first__players');
  write(players, own.blank.players);
  const startBlank = button('on-button on-button--primary editor-first__go');
  write(startBlank, own.blank.start);
  startBlank.addEventListener('click', () => dialogs.newMap(deps.create));
  blank.root.append(players, startBlank);
  void blankMapPicture(deps.ir).then((url) => {
    if (url === null) return;
    const image = element('img', '');
    image.alt = '';
    image.src = url;
    blank.picture.append(image);
  });

  const copy = card(own.copy.title, own.copy.text);
  const allMaps = button('on-button editor-first__go');
  write(allMaps, own.copy.all);
  allMaps.addEventListener('click', () => dialogs.gameMaps((mapId) => deps.open(mapId)));
  copy.root.append(allMaps);
  // The card shows the minimap of the first map outside any campaign the copy dialog lists.
  void dialogs.rows().then((rows) => {
    const shown = rows?.find((row) => row.group === 'free');
    if (shown === undefined) return;
    const image = element('img', '');
    image.alt = '';
    image.src = minimapUrl(shown.id);
    copy.picture.replaceChildren(image);
  });

  const choices = element('div', 'editor-first__choices');
  choices.append(blank.root, copy.root);

  /** „Kampanie”; a campaign's file may bring maps, so „Moje mapy” counts and lists again after it. */
  function showCampaigns(said?: string): void {
    const back = keyboardBackToOpener();
    openCampaigns({
      words,
      scale,
      worker: deps.library.worker,
      copyStamp: deps.library.copyStamp,
      openMapId: () => null,
      ...(said === undefined ? {} : { said }),
      closed: () => {
        back();
        if (library.shown) void library.showMaps([]);
        void heldMaps(deps.library).then(showHeld);
      },
    });
  }
  const foot = element('footer', 'editor-first__foot');
  const toLibrary = button('on-button');
  setTip(toLibrary, own.libraryTip);
  setHidden(toLibrary, true);
  // „Moje mapy” reads a file or folder the same way; one map read in opens in the editor, several open
  // „Moje mapy” with their summary.
  const load = createMapFileLoad({
    words,
    worker: deps.library.worker,
    copyStamp: deps.library.copyStamp,
    takenTitles: deps.library.takenTitles,
    tag: bcp47Tag(),
    language: mapTextLanguage(currentLocale()),
    scale,
    loaded: (map) => deps.open(map.mapId),
    // No map is open on the first screen: a replaced map opens as a loaded one does.
    openMapId: () => null,
    saveOpenMap: async () => true,
    reopen: (mapId) => deps.open(mapId),
    openHeld: (mapId) => deps.open(mapId),
    converted: (map) => deps.open(map.mapId),
    convertedSeveral: (mapIds) => library.showMaps(mapIds),
    campaignLoaded: showCampaigns,
  });
  const toCampaigns = button('on-button');
  write(toCampaigns, words.campaigns.title);
  toCampaigns.addEventListener('click', () => showCampaigns());
  foot.append(toLibrary, toCampaigns, load.fileButton, load.folderButton, menuButton(deps.leave));
  screen.append(head, choices, foot, load.status);
  load.watchDrops(screen);
  root.element.append(screen);

  const library: Library = createLibrary({
    ...deps.library,
    words,
    scale,
    openMapId: () => '',
    open: (mapId) => deps.open(mapId),
    openMapVersions: null,
    play: (mapId) => deps.open(mapId, true),
    playInPlace: deps.playInPlace,
    // No map is open on the first screen, so no card writes the open map to a file or saves it.
    exportOpenMap: async () => undefined,
    saveOpenMap: async () => true,
    reopen: (mapId) => deps.open(mapId),
    start: {
      newMap: () => dialogs.newMap(deps.create),
      copyGameMap: () => dialogs.gameMaps((mapId) => deps.open(mapId)),
      campaigns: showCampaigns,
    },
    leave: deps.leave,
    closeLabel: messages().hud.shell.close,
    closed: () => {
      // A map loaded or binned inside the library changes the count its button shows.
      void heldMaps(deps.library).then(showHeld);
      if (!toLibrary.hidden) toLibrary.focus();
      else startBlank.focus();
    },
  });
  toLibrary.addEventListener('click', () => library.show());
  /** The subtitle for the maps shown and „Moje mapy (N)”, hidden only while the bin is empty too, since
   *  a map comes back from the bin there alone; the keyboard on the hidden button goes to „Pusta mapa”. */
  function showHeld({ shown, binned }: HeldMaps): void {
    write(subtitle, shown === 0 ? own.subtitle.none : own.subtitle.some);
    write(toLibrary, formatMessage(own.library, { count: shown }));
    const none = shown + binned === 0;
    const held = document.activeElement === toLibrary;
    setHidden(toLibrary, none);
    if (held && none) startBlank.focus();
  }
  // The author's maps first: an author with maps finds „Moje mapy” open, one without the two cards.
  // Read late, it opens over nothing the author started meanwhile, a dialog or the map in place of this.
  void heldMaps(deps.library).then((held) => {
    showHeld(held);
    if (held.shown > 0 && screen.isConnected && document.querySelector('dialog') === null) library.show();
  });
  startBlank.focus();

  return {
    dispose() {
      backdrop.abort();
      load.dispose();
      library.dispose();
      tips.dispose();
      chip.destroy();
      root.dispose();
      canvas.hidden = false;
    },
  };
}

/** How many cards „Moje mapy” shows, and how many more lie in its bin. */
interface HeldMaps {
  readonly shown: number;
  readonly binned: number;
}
const NO_MAPS: HeldMaps = { shown: 0, binned: 0 };

/** The maps „Moje mapy” shows, those it keeps unread included: their card saves their files; on the
 *  desktop also the maps folder's entries the game cannot use, which only „Moje mapy” names. None where
 *  the store cannot be read. */
async function heldMaps(library: FirstScreenDeps['library']): Promise<HeldMaps> {
  const store = library.store();
  if (store === null) return NO_MAPS;
  try {
    const folder = (await library.mapsFolder?.scan()) ?? NO_MAPS_FOLDER;
    const shelf = libraryShelf(await store.inventory(), {
      folder,
      now: library.now(),
      running: RUNNING_CONTENT,
      openMapId: '',
      language: mapTextLanguage(currentLocale()),
      gameMapName: library.gameMapName,
    });
    return {
      shown: shelf.maps.length + shelf.unreadable.length + shelf.folder.length,
      binned: shelf.bin.length,
    };
  } catch {
    return NO_MAPS;
  }
}
