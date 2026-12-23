import { type MapsFolderListing, NO_MAPS_FOLDER } from '@open-northland/content/map-source/maps-folder';
import { RUNNING_CONTENT } from '@open-northland/content/map-source/sources';
import type { InstalledMapStore } from '@open-northland/content/map-source/store';
import type { MapText } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage } from '@open-northland/i18n';
import type { DesktopZipUnpack } from '@open-northland/platform/desktop-bridge';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { type EditorDialog, openEditorDialog } from '../controls/dialog.js';
import { menuButton } from '../controls/menu-button.js';
import { noteLine } from '../controls/note.js';
import { createSearchField } from '../controls/search-field.js';
import { createToasts, type Toasts } from '../controls/toast.js';
import type { EditorMessages } from '../i18n/index.js';
import { createMapFileLoad } from '../map-file/load.js';
import { removeForGood } from './bin.js';
import { createCardActions } from './card-actions.js';
import { createCardPictures } from './card-pictures.js';
import {
  binCardElement,
  type CardWords,
  folderProblemCardElement,
  mapCardElement,
  unreadableCardElement,
} from './card-view.js';
import {
  BIN_KEEPS_DAYS,
  type BinCard,
  type LibraryOrder,
  type LibraryShelf,
  libraryShelf,
  type MapCard,
  shownCards,
} from './cards.js';
import type { LibraryClient } from './client.js';
import './library.css';

/** The window's width in design px; it fills the window up to it. An editor design value. */
const LIBRARY_WIDTH = 1240;
const ORDERS: readonly LibraryOrder[] = ['recent', 'name'];

export interface LibraryDeps {
  readonly words: EditorMessages;
  /** The interface scale, which the library's own plane takes. */
  readonly scale: () => number;
  readonly store: () => InstalledMapStore | null;
  /** The id of the map open in the editor. */
  readonly openMapId: () => string;
  /** The name of a map the game knows, which a card names as the map a copy was made of. */
  readonly gameMapName: (mapId: string) => MapText | undefined;
  readonly worker: LibraryClient;
  /** A new identity for a copy; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** The titles a copy keeps clear of, as a save names a copy: every map the game lists and every map
   *  in the bin. */
  readonly takenTitles: () => Promise<readonly MapText[]>;
  /** Writes the open map to a file as the library holds it, saving first what is unsaved; the toast
   *  says how it ended. */
  readonly exportOpenMap: (toast: (text: string) => void) => Promise<void>;
  /** Saves what the open map holds unsaved, before a file replaces it; false when that save failed. */
  readonly saveOpenMap: () => Promise<boolean>;
  /** Opens map `mapId` again after a file replaced it, the open map's unsaved state already saved. */
  readonly reopen: (mapId: string) => void;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
  readonly now: () => number;
  /** Whether the browser promised to keep the library: false when it may evict it, null where nobody
   *  asks it. */
  readonly kept: () => Promise<boolean | null>;
  /** The desktop's folder of the author's maps, which the system's file manager shows, read again
   *  whenever the library lists, and the zips there unpacked into folders of their own; a map removed
   *  goes to the system's trash in place of the library's bin. Null in a browser. */
  readonly mapsFolder: {
    readonly show: () => Promise<void>;
    readonly scan: () => Promise<MapsFolderListing>;
    readonly unpack: (mapId: string) => Promise<DesktopZipUnpack>;
  } | null;
  /** Opens map `mapId` in place of the open one, after asking where the open one is not saved. */
  readonly open: (mapId: string) => void;
  /** The versions panel of the map open in the editor, in place of the library; null without one. */
  readonly openMapVersions: (() => void) | null;
  /** „Zagraj” on map `mapId`: on the open map at once, on another once it opened in its place. */
  readonly play: (mapId: string) => void;
  /** „Zagraj” on map `mapId`, which a zip in the maps folder holds: the game's match start on it as the
   *  zip lies, without the editor, after asking where the open map is not saved. */
  readonly playInPlace: (mapId: string) => void;
  /** „Nowa mapa” and „Otwórz kopię mapy z gry”, each a dialog over the library. */
  readonly start: LibraryStart;
  /** Leaves for the game's menu, after asking likewise. */
  readonly leave: () => void;
  /** What the close medallion says it goes back to. */
  readonly closeLabel: string;
  /** Told once the library closed, to give the keyboard back. */
  readonly closed: () => void;
}

/** The ways to a map the library does not hold yet. */
export interface LibraryStart {
  newMap(): void;
  copyGameMap(): void;
}

/** „Moje mapy” over the open map. */
export interface Library {
  show(): void;
  /** Shows the library with maps `mapIds` among its cards, the keyboard on the first. */
  showMaps(mapIds: readonly string[]): Promise<void>;
  readonly shown: boolean;
  close(): void;
  dispose(): void;
}

/**
 * „Moje mapy”: a card for each of the author's maps, with
 * search and two orders, „Otwórz”, „Powiel” and „Usuń” into the bin, which keeps a map
 * `BIN_KEEPS_DAYS` days and gives it back with „Przywróć”; on the desktop „Usuń” sends it to the
 * system's trash, and into the bin where the trash refuses it. It reads the records alone, so
 * hundreds of maps open at once. Every write is made against the map as the list showed it, so a map
 * another window changed since is left alone and the list shows it again as it is.
 */
export function createLibrary(deps: LibraryDeps): Library {
  const own = deps.words.library;
  const tag = bcp47Tag();
  const language = mapTextLanguage(currentLocale());
  const collator = new Intl.Collator(tag, { sensitivity: 'base', numeric: true });
  // The search, the order and the filters stay for the session.
  let query = '';
  let order: LibraryOrder = 'recent';
  let binShown = false;
  let shelf: LibraryShelf | null = null;
  let unreadable = false;
  const fileWords = deps.words.mapFile;
  let dialog: EditorDialog | null = null;
  let toasts: Toasts | null = null;
  let parts: ReturnType<typeof buildParts> | null = null;

  const toast = (text: string, action?: { readonly label: string; readonly run: () => void }): void => {
    toasts?.show(text, action);
  };
  const showFolder = (): void => void deps.mapsFolder?.show().catch(() => toast(own.toast.failed));
  const cardActions = createCardActions({
    ...deps,
    tag,
    language,
    toast,
    refresh,
    render,
    focusCard,
    binned: () => shelf?.bin ?? [],
    close,
  });

  /** Reads the store again and draws what it holds; a map whose time in the bin ran out leaves first. */
  /** Reads the shelf again and draws it; once the records it found due are made again behind it, a
   *  `followed` refresh draws them as made. */
  async function refresh(followed = true): Promise<void> {
    const store = deps.store();
    try {
      if (store === null) throw new Error('no map store');
      const folder = (await deps.mapsFolder?.scan()) ?? NO_MAPS_FOLDER;
      let read = libraryShelf(await store.inventory(), { ...shelfDeps(), folder });
      if (read.expired.length > 0) {
        await removeForGood(store, read.expired);
        read = libraryShelf(await store.inventory(), { ...shelfDeps(), folder });
      }
      shelf = read;
      unreadable = false;
    } catch {
      shelf = null;
      unreadable = true;
    }
    render();
    // A step that took away the control holding the keyboard, a card or a closed question's button,
    // leaves it in the library.
    keyboardHome();
    if (followed && store !== null) void store.relisted().then((due) => (due ? refresh(false) : undefined));
  }
  const shelfDeps = () => ({
    now: deps.now(),
    openMapId: deps.openMapId(),
    language,
    gameMapName: deps.gameMapName,
    running: RUNNING_CONTENT,
  });

  const cardWords = (): CardWords => ({
    words: own,
    versionChanged: deps.words.versions.changed,
    tag,
    now: new Date(deps.now()),
  });

  /** The maps read of several: the library shows them, the keyboard on the first. */
  async function showMaps(mapIds: readonly string[]): Promise<void> {
    if (dialog === null) show();
    await refresh();
    const [first] = mapIds;
    if (first !== undefined) focusCard(first);
  }
  function buildParts(host: EditorDialog) {
    const first = deps.words.first;
    const actions = element('div', 'editor-library__actions');
    const action = (text: string, primary: boolean, run: () => void): void => {
      const press = button(primary ? 'on-button on-button--primary' : 'on-button');
      write(press, text);
      press.addEventListener('click', run);
      actions.append(press);
    };
    const load = createMapFileLoad({
      words: deps.words,
      worker: deps.worker,
      copyStamp: deps.copyStamp,
      takenTitles: deps.takenTitles,
      tag,
      language,
      scale: deps.scale,
      loaded: (map) => void cardActions.loaded(map),
      openMapId: deps.openMapId,
      saveOpenMap: deps.saveOpenMap,
      reopen: deps.reopen,
      openHeld: (mapId) => (mapId === deps.openMapId() ? close() : deps.open(mapId)),
      converted: (map) => void cardActions.converted(map.mapId),
      convertedSeveral: showMaps,
    });
    action(first.newMap.title, true, () => deps.start.newMap());
    action(first.gameMaps.title, false, () => deps.start.copyGameMap());
    actions.append(load.fileButton, load.folderButton);
    if (deps.mapsFolder !== null) action(own.action.showFolder, false, showFolder);
    // A file dropped beside the window is taken too, so the browser never opens it in the editor's place.
    load.watchDrops(host.element, host.window);
    const bar = element('div', 'editor-library__bar');
    const search = createSearchField(own.search, 'editor-library__search', () => {
      query = search.input.value;
      render();
    });
    search.input.value = query;
    const orders = element('div', 'on-segmented editor-library__order');
    orders.setAttribute('role', 'group');
    orders.setAttribute('aria-label', own.order.label);
    const orderButtons = ORDERS.map((each) => {
      const press = button('');
      write(press, own.order[each]);
      press.addEventListener('click', () => {
        order = each;
        render();
      });
      orders.append(press);
      return { each, press };
    });
    const binToggle = button('on-button editor-library__bin');
    setTip(binToggle, formatMessage(own.binTip, { days: BIN_KEEPS_DAYS }));
    binToggle.addEventListener('click', () => {
      binShown = !binShown;
      render();
      binToggle.focus();
    });
    bar.append(search.element, orders, binToggle, menuButton(deps.leave));
    const note = element('p', 'editor-note editor-library__note');
    setHidden(note, true);
    const binHead = element('div', 'editor-library__binhead');
    const binNote = noteLine(formatMessage(own.bin.note, { days: BIN_KEEPS_DAYS }));
    const empty = button('on-button');
    write(empty, own.bin.emptyAction);
    empty.addEventListener('click', cardActions.emptyBin);
    binHead.append(binNote, empty);
    const grid = element('div', 'editor-library__grid');
    host.body.append(actions, load.status, bar, note, binHead, grid);
    const pictures = createCardPictures(
      grid,
      (record) => deps.store()?.pictureUrl(record) ?? Promise.resolve(null),
    );
    return { search, orderButtons, binToggle, note, binHead, empty, grid, load, pictures };
  }

  function render(): void {
    if (parts === null) return;
    const { orderButtons, binToggle, binHead, empty, grid, pictures } = parts;
    for (const { each, press } of orderButtons) press.setAttribute('aria-pressed', String(each === order));
    const binned = shelf?.bin ?? [];
    write(binToggle, formatMessage(own.binToggle, { count: binned.length }));
    // A desktop without maps in the app's bin keeps its bin hidden while the system's trash takes them.
    setHidden(binToggle, deps.mapsFolder !== null && binned.length === 0 && !binShown);
    binToggle.setAttribute('aria-pressed', String(binShown));
    setHidden(binHead, !binShown);
    setHidden(empty, binned.length === 0);
    const held = keyboardPlace(grid);
    const text = cardWords();
    pictures.clear();
    const cards: HTMLElement[] = [];
    if (unreadable || shelf === null) cards.push(emptyLine(unreadable ? own.unavailable : ''));
    else if (binShown) {
      const shown = shownCards(binned, query, order, collator, (card: BinCard) => card.binnedAt);
      cards.push(
        ...shown.map((card) =>
          drawn(card, () =>
            binCardElement(card, text, (chosen) => void cardActions.restore(chosen.record, chosen.name)),
          ),
        ),
      );
      if (shown.length === 0) cards.push(emptyLine(binned.length === 0 ? own.bin.empty : own.noMatch));
    } else {
      const shown = shownCards(shelf.maps, query, order, collator, (card: MapCard) => card.savedAt);
      cards.push(
        ...shown.map((card) =>
          drawn(card, () =>
            mapCardElement(
              card,
              text,
              {
                copying: cardActions.copying.has(card.record.mapId),
                exporting: cardActions.exporting.has(card.record.mapId),
              },
              {
                open: cardActions.openCard,
                edit: (chosen) => void cardActions.editZip(chosen),
                play: cardActions.playCard,
                duplicate: (chosen) => void cardActions.duplicate(chosen),
                exportFile: (chosen) => void cardActions.exportFile(chosen),
                versions: cardActions.versions,
                remove: (chosen) => void cardActions.remove(chosen),
              },
              fileWords,
              (frame) => pictures.watch(frame, card.record),
            ),
          ),
        ),
        ...shelf.unreadable.map((card) =>
          unreadableCardElement(card, own, {
            exportFile: (chosen) => void cardActions.exportKept(chosen),
            remove: cardActions.removeKept,
            exporting: cardActions.exporting.has(card.mapId) ? fileWords.saving : null,
          }),
        ),
        ...shelf.folder.map((problem) => folderProblemCardElement(problem, deps.words, showFolder)),
      );
      // Without a map open, as on the first screen, the way to a first map is to start one. A library
      // holding only maps kept unread is not empty: their cards stand alone.
      const none = deps.openMapId() === '' ? own.noneWithoutMap : own.none;
      const kept = shelf.unreadable.length + shelf.folder.length;
      const empty = shelf.maps.length > 0 ? own.noMatch : kept === 0 ? none : null;
      if (shown.length === 0 && empty !== null) cards.push(emptyLine(empty));
    }
    grid.replaceChildren(...cards);
    giveBack(grid, held);
  }
  /** A card as `draw` makes it; one it cannot draw says its map does not read, and the list stands. */
  const drawn = (card: MapCard | BinCard, draw: () => HTMLElement): HTMLElement => {
    try {
      return draw();
    } catch {
      return unreadableCardElement({ mapId: card.record.mapId, name: card.name, why: 'broken' }, own);
    }
  };
  const emptyLine = (text: string): HTMLElement => {
    const line = element('p', 'editor-note editor-library__empty');
    write(line, text);
    return line;
  };

  /** Where the keyboard is among the cards: the card and the place of its button. */
  function keyboardPlace(
    grid: HTMLElement,
  ): { readonly mapId: string; readonly at: number; readonly card: number } | null {
    const active = document.activeElement;
    const card = active instanceof HTMLElement ? active.closest<HTMLElement>('.editor-card') : null;
    if (card === null || !grid.contains(card)) return null;
    const at =
      active instanceof HTMLButtonElement ? [...card.querySelectorAll('button')].indexOf(active) : -1;
    return { mapId: card.dataset.mapId ?? '', at, card: [...grid.children].indexOf(card) };
  }
  /** The keyboard back on the same button of the same card, or on the card now in its place, or on the
   *  search field: never on the page. */
  function giveBack(grid: HTMLElement, held: ReturnType<typeof keyboardPlace>): void {
    if (held === null || parts === null) return;
    const cards = [...grid.querySelectorAll<HTMLElement>('.editor-card')];
    const card =
      cards.find((each) => each.dataset.mapId === held.mapId) ?? cards[Math.min(held.card, cards.length - 1)];
    const buttons = card === undefined ? [] : [...card.querySelectorAll('button')];
    (buttons[held.at] ?? buttons[0] ?? parts.search.input).focus({ preventScroll: false });
  }
  /** The keyboard on card `mapId`'s first button, else back in the library. */
  function focusCard(mapId: string): void {
    const card = parts?.grid.querySelector<HTMLElement>(`.editor-card[data-map-id="${CSS.escape(mapId)}"]`);
    const first = card?.querySelector('button');
    if (first === null || first === undefined) keyboardHome();
    else first.focus();
  }
  /** The keyboard on the search field when a step took away the control that held it. */
  function keyboardHome(): void {
    const at = document.activeElement;
    if (dialog === null || (at instanceof Node && at !== document.body && dialog.element.contains(at)))
      return;
    parts?.search.input.focus();
  }

  function close(): void {
    dialog?.close();
  }

  function show(): void {
    if (dialog !== null) return;
    const opened = openEditorDialog({
      title: own.title,
      // In a browser the maps live in its storage alone: a file is the way to keep one elsewhere.
      subtitle: deps.mapsFolder === null ? own.subtitleBrowser : own.subtitle,
      width: LIBRARY_WIDTH,
      scale: deps.scale(),
      closeLabel: deps.closeLabel,
      closed: () => {
        parts?.load.dispose();
        parts?.pictures.clear();
        toasts?.dispose();
        toasts = null;
        dialog = null;
        parts = null;
        deps.closed();
      },
    });
    opened.element.classList.add('editor-library');
    dialog = opened;
    // The library opens on the maps; the bin is a view the author steps into each time.
    binShown = false;
    parts = buildParts(opened);
    toasts = createToasts(opened.window);
    render();
    void refresh();
    void deps.kept().then((kept) => {
      if (parts === null) return;
      write(parts.note, own.mayEvict);
      setHidden(parts.note, kept !== false);
    });
  }

  return {
    show,
    showMaps,
    get shown() {
      return dialog !== null;
    },
    close,
    dispose() {
      close();
      deps.worker.dispose();
    },
  };
}
