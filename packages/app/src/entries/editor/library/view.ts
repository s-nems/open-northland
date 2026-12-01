import type { MapText } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import { refusalText } from '../../../content/map/refusal-text.js';
import { InstalledMapChangedError, type InstalledMapRecord } from '../../../content/map-source/installed.js';
import { RUNNING_CONTENT } from '../../../content/map-source/sources.js';
import type { InstalledMapStore } from '../../../content/map-source/store.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { button, element, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import { type EditorMessages, joinSentences } from '../../../i18n/editor/index.js';
import {
  bcp47Tag,
  currentLocale,
  formatMessage,
  mapTextLanguage,
  messages,
  pluralForm,
} from '../../../i18n/index.js';
import { deliverMapFile, mapFileName } from '../map-file/deliver.js';
import { createMapFileLoad } from '../map-file/load.js';
import { missingFileText } from '../map-file/refusal.js';
import { copyTitle } from '../save/copy-name.js';
import { type DialogAction, type EditorDialog, openEditorDialog } from '../shell/dialog.js';
import { shownMapText } from '../shell/map-text.js';
import { menuButton } from '../shell/menu-button.js';
import { mibText } from '../shell/save-view.js';
import { createSearchField } from '../shell/search-field.js';
import { createToasts, type Toasts } from '../shell/toast.js';
import { type LibraryWrite, moveToBin, removeForGood, restoreFromBin } from './bin.js';
import { binCardElement, type CardWords, mapCardElement, unreadableCardElement } from './card-view.js';
import {
  BIN_KEEPS_DAYS,
  type BinCard,
  type LibraryOrder,
  type LibraryShelf,
  libraryShelf,
  type MapCard,
  shownCards,
  type UnreadableCard,
} from './cards.js';
import type { LibraryClient } from './client.js';
import type { ImportedMap } from './protocol.js';
import './library.css';

/** The window's width in design px; it fills the window up to it. An editor design value. */
const LIBRARY_WIDTH = 1240;
/** A question's width in design px. */
const QUESTION_WIDTH = 520;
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
  /** A new store revision, a UUID. */
  readonly revision: () => string;
  readonly now: () => number;
  /** Whether the browser promised to keep the library: false when it may evict it, null where nobody
   *  asks it. */
  readonly kept: () => Promise<boolean | null>;
  /** Opens map `mapId` in place of the open one, after asking where the open one is not saved. */
  readonly open: (mapId: string) => void;
  /** „Zagraj” on map `mapId`: on the open map at once, on another once it opened in its place. */
  readonly play: (mapId: string) => void;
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
 * `BIN_KEEPS_DAYS` days and gives it back with „Przywróć”. It reads the records alone, so hundreds of
 * maps open at once. Every write is made against the map as the list showed it, so a map another
 * window changed since is left alone and the list shows it again as it is.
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
  const copying = new Set<string>();
  const exporting = new Set<string>();
  const fileWords = deps.words.mapFile;
  let dialog: EditorDialog | null = null;
  let toasts: Toasts | null = null;
  let parts: ReturnType<typeof buildParts> | null = null;

  const toast = (text: string, action?: { readonly label: string; readonly run: () => void }): void => {
    toasts?.show(text, action);
  };
  const nameOf = (name: string | null): string => (name === null ? own.unnamed : shownMapText(name));
  const told = (ended: LibraryWrite): void => {
    if (ended === 'changed') toast(own.toast.changed);
    else if (ended === 'failed') toast(own.toast.failed);
  };

  /** Reads the store again and draws what it holds; a map whose time in the bin ran out leaves first. */
  async function refresh(): Promise<void> {
    const store = deps.store();
    try {
      if (store === null) throw new Error('no map store');
      let read = libraryShelf(await store.inventory(), shelfDeps());
      if (read.expired.length > 0) {
        await removeForGood(store, read.expired);
        read = libraryShelf(await store.inventory(), shelfDeps());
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
    tag,
    now: new Date(deps.now()),
  });

  const openCard = (card: MapCard): void => {
    if (card.open) close();
    else deps.open(card.record.mapId);
  };
  const playCard = (card: MapCard): void => {
    // The open map plays from under the library, which the dialog of „Zagraj” takes the place of.
    if (card.open) close();
    deps.play(card.record.mapId);
  };
  async function duplicate(card: MapCard): Promise<void> {
    const store = deps.store();
    const stamp = deps.copyStamp();
    if (store === null || stamp === null) {
      toast(own.copyFailed.noDataPack);
      return;
    }
    const name = card.record.index.name ?? {};
    copying.add(card.record.mapId);
    render();
    // The game lists the map copied, so it always takes a copy name.
    const title = copyTitle(name, await deps.takenTitles()) ?? name;
    const outcome = await deps.worker.copy(card.record.mapId, card.record.revision, { ...stamp, title });
    copying.delete(card.record.mapId);
    if (outcome.copied)
      toast(formatMessage(own.toast.duplicated, { name: nameOf(localizedMapText(title, language) ?? null) }));
    else if (outcome.failure.kind === 'changed' || outcome.failure.kind === 'removed')
      toast(own.toast.changed);
    else if (outcome.failure.kind === 'full')
      toast(formatMessage(own.copyFailed.full, { needs: mibText(outcome.failure.needs) }));
    else toast(outcome.failure.kind === 'unreadable' ? own.copyFailed.unreadable : own.copyFailed.failed);
    await refresh();
    if (outcome.copied) focusCard(outcome.mapId);
  }
  /** Writes a card's map to a file as the library holds it; the open map saves first what is unsaved. */
  async function exportFile(card: MapCard): Promise<void> {
    if (card.open) {
      await deps.exportOpenMap(toast);
      return;
    }
    const { record } = card;
    exporting.add(record.mapId);
    render();
    try {
      const written = await deps.worker.exportZip(record.mapId);
      if (written.kind !== 'zip') {
        toast(
          written.kind === 'missing'
            ? missingFileText(written.file, deps.words, messages().mainMenu.settings.languageNames)
            : fileWords.saveFailed,
        );
        return;
      }
      const draft = (record.editor?.check.refused.length ?? 0) > 0;
      const delivered = await deliverMapFile(written.zip, mapFileName(card.name, draft, fileWords));
      if (delivered.kind === 'saved') toast(formatMessage(fileWords.saved, { file: delivered.name }));
      else if (delivered.kind === 'failed') toast(fileWords.saveFailed);
    } finally {
      exporting.delete(record.mapId);
      render();
    }
  }
  /** Writes the stored files of a map whose record this build does not read to a file, as they are. */
  async function exportKept(card: UnreadableCard): Promise<void> {
    exporting.add(card.mapId);
    render();
    try {
      const written = await deps.worker.exportKeptZip(card.mapId);
      const delivered =
        written.kind === 'zip'
          ? await deliverMapFile(written.zip, mapFileName(card.name, false, fileWords))
          : ({ kind: 'failed' } as const);
      if (delivered.kind === 'saved') toast(formatMessage(fileWords.saved, { file: delivered.name }));
      else if (delivered.kind === 'failed') toast(fileWords.saveFailed);
    } finally {
      exporting.delete(card.mapId);
      render();
    }
  }
  /** Removes a map kept unread for good, after a question that offers to save its files first. */
  function removeKept(card: UnreadableCard): void {
    const store = deps.store();
    if (store === null) return;
    const title = formatMessage(own.removeKept.title, { name: nameOf(card.name) });
    const saveFirst = { label: own.action.exportFile, run: () => void exportKept(card) };
    ask(
      title,
      own.removeKept.body,
      async () => {
        try {
          await store.removeKept(card.mapId);
          toast(formatMessage(pluralForm(1, own.toast.removedForGood, tag), { count: 1 }));
        } catch (error) {
          told(error instanceof InstalledMapChangedError ? 'changed' : 'failed');
        }
        await refresh();
      },
      [saveFirst],
    );
  }
  /** A map read from a file: the library shows it, its card holding the keyboard. */
  async function loaded(map: ImportedMap): Promise<void> {
    const name = nameOf(localizedMapText(map.title, language) ?? null);
    const said = formatMessage(map.renamed ? fileWords.loadedRenamed : fileWords.loaded, { name });
    toast(
      joinSentences(deps.words.shell, [
        said,
        ...(map.siegeLeftOut ? [deps.words.rules.addons.siege.leftOut] : []),
        ...(map.refused === null
          ? []
          : [formatMessage(fileWords.draft, { reason: refusalText(map.refused) })]),
      ]),
    );
    await refresh();
    focusCard(map.mapId);
  }
  /** The one map read from a map in the original format: the library shows it, then it opens in the
   *  editor in place of the open map, after asking where that is not saved. */
  async function converted(mapId: string): Promise<void> {
    await refresh();
    focusCard(mapId);
    deps.open(mapId);
  }
  /** The maps read of several: the library shows them, the keyboard on the first. */
  async function showMaps(mapIds: readonly string[]): Promise<void> {
    if (dialog === null) show();
    await refresh();
    const [first] = mapIds;
    if (first !== undefined) focusCard(first);
  }
  async function remove(card: MapCard): Promise<void> {
    const store = deps.store();
    if (store === null) return;
    // A map whose files are gone cannot be kept whole in the bin: it leaves for good, after a question.
    if (card.missing !== null && card.missing.length > 0) {
      ask(
        formatMessage(own.removeMissing.title, { name: nameOf(card.name) }),
        own.removeMissing.body,
        async () => {
          const [ended] = await removeForGood(store, [card.record]);
          if (ended !== undefined) told(ended);
          await refresh();
        },
      );
      return;
    }
    const revision = deps.revision();
    const binnedAt = deps.now();
    const ended = await moveToBin(store, card.record, revision, binnedAt);
    told(ended);
    await refresh();
    if (ended !== 'done' || card.record.editor === undefined) return;
    const binned: InstalledMapRecord = {
      ...card.record,
      revision,
      editor: { ...card.record.editor, binnedAt },
    };
    toast(formatMessage(own.toast.binned, { name: nameOf(card.name), days: BIN_KEEPS_DAYS }), {
      label: own.action.restore,
      // The toast's button leaves with the toast: the keyboard goes to the map brought back.
      run: () => void restore(binned, card.name).then(() => focusCard(binned.mapId)),
    });
  }
  async function restore(record: InstalledMapRecord, name: string | null): Promise<void> {
    const store = deps.store();
    if (store === null) return;
    const ended = await restoreFromBin(store, record, deps.revision());
    if (ended === 'done') toast(formatMessage(own.toast.restored, { name: nameOf(name) }));
    else told(ended);
    await refresh();
  }
  function emptyBin(): void {
    const store = deps.store();
    const binned = shelf?.bin ?? [];
    if (store === null || binned.length === 0) return;
    const body = formatMessage(pluralForm(binned.length, own.bin.emptyBody, tag), { count: binned.length });
    ask(own.bin.emptyTitle, body, async () => {
      const ended = await removeForGood(
        store,
        binned.map((card) => card.record),
      );
      const done = ended.filter((each) => each === 'done').length;
      toast(
        joinSentences(deps.words.shell, [
          formatMessage(pluralForm(done, own.toast.removedForGood, tag), { count: done }),
          ...(ended.some((each) => each !== 'done') ? [own.toast.keptChanged] : []),
        ]),
      );
      await refresh();
    });
  }
  /** A question before a step that cannot be undone, which opens on its cancel button. */
  /** Asks before a step that removes for good; `choices` stand between „Anuluj” and the step. */
  function ask(
    title: string,
    body: string,
    run: () => Promise<void>,
    choices: readonly DialogAction[] = [],
  ): void {
    const question = openEditorDialog({
      title,
      width: QUESTION_WIDTH,
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      closed: () => undefined,
      actions: {
        cancel: own.bin.cancel,
        choices,
        primary: { label: own.bin.confirm, run: () => void run() },
        startOn: 'cancel',
        danger: true,
      },
    });
    const text = element('p', 'editor-note');
    write(text, body);
    question.body.append(text);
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
      loaded: (map) => void loaded(map),
      converted: (map) => void converted(map.mapId),
      convertedSeveral: showMaps,
    });
    action(first.newMap.title, true, () => deps.start.newMap());
    action(first.gameMaps.title, false, () => deps.start.copyGameMap());
    actions.append(load.fileButton, load.folderButton);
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
    const binNote = element('p', 'editor-note');
    write(binNote, formatMessage(own.bin.note, { days: BIN_KEEPS_DAYS }));
    const empty = button('on-button');
    write(empty, own.bin.emptyAction);
    empty.addEventListener('click', emptyBin);
    binHead.append(binNote, empty);
    const grid = element('div', 'editor-library__grid');
    host.body.append(actions, load.status, bar, note, binHead, grid);
    return { search, orderButtons, binToggle, note, binHead, empty, grid, load };
  }

  function render(): void {
    if (parts === null) return;
    const { orderButtons, binToggle, binHead, empty, grid } = parts;
    for (const { each, press } of orderButtons) press.setAttribute('aria-pressed', String(each === order));
    const binned = shelf?.bin ?? [];
    write(binToggle, formatMessage(own.binToggle, { count: binned.length }));
    binToggle.setAttribute('aria-pressed', String(binShown));
    setHidden(binHead, !binShown);
    setHidden(empty, binned.length === 0);
    const held = keyboardPlace(grid);
    const text = cardWords();
    const cards: HTMLElement[] = [];
    if (unreadable || shelf === null) cards.push(emptyLine(unreadable ? own.unavailable : ''));
    else if (binShown) {
      const shown = shownCards(binned, query, order, collator, (card: BinCard) => card.binnedAt);
      cards.push(
        ...shown.map((card) =>
          drawn(card, () => binCardElement(card, text, (chosen) => void restore(chosen.record, chosen.name))),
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
              { copying: copying.has(card.record.mapId), exporting: exporting.has(card.record.mapId) },
              {
                open: openCard,
                play: playCard,
                duplicate: (chosen) => void duplicate(chosen),
                exportFile: (chosen) => void exportFile(chosen),
                remove: (chosen) => void remove(chosen),
              },
              fileWords,
            ),
          ),
        ),
        ...shelf.unreadable.map((card) =>
          unreadableCardElement(card, own, {
            exportFile: (chosen) => void exportKept(chosen),
            remove: removeKept,
            exporting: exporting.has(card.mapId) ? fileWords.saving : null,
          }),
        ),
      );
      // Without a map open, as on the first screen, the way to a first map is to start one. A library
      // holding only maps kept unread is not empty: their cards stand alone.
      const none = deps.openMapId() === '' ? own.noneWithoutMap : own.none;
      const empty = shelf.maps.length > 0 ? own.noMatch : shelf.unreadable.length === 0 ? none : null;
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
      subtitle: own.subtitle,
      width: LIBRARY_WIDTH,
      scale: deps.scale(),
      closeLabel: deps.closeLabel,
      closed: () => {
        parts?.load.dispose();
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
