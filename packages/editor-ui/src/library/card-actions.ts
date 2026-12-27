import { localizedMapText } from '@open-northland/content/map/strings';
import {
  InstalledMapChangedError,
  type InstalledMapRecord,
  MapNotTrashedError,
} from '@open-northland/content/map-source/installed';
import type { InstalledMapStore } from '@open-northland/content/map-source/store';
import type { MapTextLanguage } from '@open-northland/data';
import { countText, formatMessage, messages } from '@open-northland/i18n';
import { type DialogAction, openEditorDialog } from '../controls/dialog.js';
import { noteLine } from '../controls/note.js';
import type { ToastAction } from '../controls/toast.js';
import { joinSentences } from '../i18n/index.js';
import { deliverMapFile, mapFileName } from '../map-file/deliver.js';
import { storedMapText } from '../map-file/own-map.js';
import { missingFileText } from '../map-file/refusal.js';
import { copyTitle } from '../save/copy-name.js';
import { unpackedForEditing } from '../save/open.js';
import { shownMapText } from '../shell/map-text.js';
import { mibText } from '../shell/top/save-view.js';
import { type LibraryWrite, moveToBin, removeForGood, restoreFromBin } from './bin.js';
import { BIN_KEEPS_DAYS, type BinCard, type MapCard, type UnreadableCard } from './cards.js';
import type { ImportedMap } from './protocol.js';
import { showStoredMapVersions } from './versions.js';
import type { LibraryDeps } from './view.js';

/** A question's width in design px. */
const QUESTION_WIDTH = 520;

export interface CardActionsDeps
  extends Pick<
    LibraryDeps,
    | 'words'
    | 'scale'
    | 'store'
    | 'worker'
    | 'copyStamp'
    | 'takenTitles'
    | 'exportOpenMap'
    | 'revision'
    | 'now'
    | 'open'
    | 'play'
    | 'playInPlace'
    | 'mapsFolder'
    | 'openMapVersions'
  > {
  readonly tag: string;
  /** The language a map's title shows in. */
  readonly language: MapTextLanguage;
  /** A passing note in the library's window. */
  readonly toast: (text: string, action?: ToastAction) => void;
  readonly refresh: () => Promise<void>;
  /** Draws the cards again, as a copy or a file begins or ends. */
  readonly render: () => void;
  readonly focusCard: (mapId: string) => void;
  /** The maps in the bin, as the library last read them. */
  readonly binned: () => readonly BinCard[];
  readonly close: () => void;
}

/** What the library's buttons do with the maps it holds, each write made against the map as the list
 *  showed it, and what each says when it ends. */
export interface CardActions {
  /** The maps being copied and written to a file now, whose cards say so. */
  readonly copying: ReadonlySet<string>;
  readonly exporting: ReadonlySet<string>;
  openCard(card: MapCard): void;
  /** Unpacks a map played from a zip into a folder of its own, then opens it. */
  editZip(card: MapCard): Promise<void>;
  playCard(card: MapCard): void;
  duplicate(card: MapCard): Promise<void>;
  /** Writes a card's map to a file as the library holds it; the open map saves first what is unsaved. */
  exportFile(card: MapCard): Promise<void>;
  /** Writes the stored files of a map whose record this build does not read to a file, as they are. */
  exportKept(card: UnreadableCard): Promise<void>;
  /** The versions panel of a card's map: the editor's own for the map open there. */
  versions(card: MapCard): void;
  /** Removes a map kept unread for good, after a question that offers to save its files first. */
  removeKept(card: UnreadableCard): void;
  remove(card: MapCard): Promise<void>;
  restore(record: InstalledMapRecord, name: string | null): Promise<void>;
  emptyBin(): void;
  /** A map read from a file: the library shows it, its card holding the keyboard. */
  loaded(map: ImportedMap): Promise<void>;
  /** The one map read from a map in the original format: the library shows it, then it opens in the
   *  editor in place of the open map, after asking where that is not saved. */
  converted(mapId: string): Promise<void>;
}

export function createCardActions(deps: CardActionsDeps): CardActions {
  const own = deps.words.library;
  const fileWords = deps.words.mapFile;
  const { tag, language, toast, refresh, render, focusCard } = deps;
  const copying = new Set<string>();
  const exporting = new Set<string>();
  const nameOf = (name: string | null): string => (name === null ? own.unnamed : shownMapText(name));
  const told = (ended: LibraryWrite): void => {
    if (ended === 'changed') toast(own.toast.changed);
    else if (ended === 'failed') toast(own.toast.failed);
  };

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
  async function restore(record: InstalledMapRecord, name: string | null): Promise<void> {
    const store = deps.store();
    if (store === null) return;
    const ended = await restoreFromBin(store, record, deps.revision());
    if (ended === 'done') toast(formatMessage(own.toast.restored, { name: nameOf(name) }));
    else told(ended);
    await refresh();
  }
  /** Asks before a step that removes a map, opening on „Anuluj”; `choices` stand between „Anuluj” and
   *  the step, which `confirm` names. */
  function ask(
    title: string,
    body: string,
    run: () => Promise<void>,
    choices: readonly DialogAction[] = [],
    confirm: string = own.bin.confirm,
  ): void {
    const question = openEditorDialog({
      title,
      width: QUESTION_WIDTH,
      scale: deps.scale(),
      closed: () => undefined,
      actions: {
        cancel: own.bin.cancel,
        choices,
        primary: { label: confirm, run: () => void run() },
        startOn: 'cancel',
        danger: true,
      },
    });
    const text = noteLine(body);
    question.body.append(text);
  }

  /** Says why the store kept a map it was to remove. */
  const notRemoved = (error: unknown): void => {
    if (error instanceof MapNotTrashedError) toast(own.toast.notTrashed);
    else told(error instanceof InstalledMapChangedError ? 'changed' : 'failed');
  };
  const removedForGood = (count: number): string => countText(own.toast.removedForGood, count, tag);

  /** Moves map `card` into the library's bin and offers its return in the toast. */
  async function binCard(store: InstalledMapStore, card: MapCard): Promise<void> {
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

  async function removeToTrash(store: InstalledMapStore, card: MapCard): Promise<void> {
    try {
      await store.remove(card.record.entryId, card.record.revision);
      toast(formatMessage(own.toast.trashed, { name: nameOf(card.name) }));
    } catch (error) {
      if (error instanceof MapNotTrashedError) {
        // The system's trash refused the map, as some desktop environments do with folders: the app's
        // bin keeps it instead.
        await binCard(store, card);
        return;
      }
      notRemoved(error);
    }
    await refresh();
  }

  return {
    copying,
    exporting,
    openCard(card) {
      if (card.open) deps.close();
      else deps.open(card.record.mapId);
    },
    async editZip(card) {
      const ended = await unpackedForEditing(card.record.mapId, deps.mapsFolder);
      if (ended === 'ready') {
        if (card.open) deps.close();
        else deps.open(card.record.mapId);
        return;
      }
      toast(
        ended === 'changed'
          ? own.toast.changed
          : ended === 'full'
            ? own.toast.unpackFull
            : own.toast.unpackFailed,
      );
      await refresh();
    },
    playCard(card) {
      // A zip-held map plays where it lies: only „Edytuj” unpacks it.
      if (card.zip !== null) {
        deps.playInPlace(card.record.mapId);
        return;
      }
      // The open map plays from under the library, which the dialog of „Zagraj” takes the place of.
      if (card.open) deps.close();
      deps.play(card.record.mapId);
    },
    async duplicate(card) {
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
        toast(
          formatMessage(own.toast.duplicated, { name: nameOf(localizedMapText(title, language) ?? null) }),
        );
      else if (outcome.failure.kind === 'changed' || outcome.failure.kind === 'removed')
        toast(own.toast.changed);
      else if (outcome.failure.kind === 'full')
        toast(formatMessage(own.copyFailed.full, { needs: mibText(outcome.failure.needs) }));
      else toast(outcome.failure.kind === 'unreadable' ? own.copyFailed.unreadable : own.copyFailed.failed);
      await refresh();
      if (outcome.copied) focusCard(outcome.mapId);
    },
    async exportFile(card) {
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
    },
    exportKept,
    versions(card) {
      if (card.open && deps.openMapVersions !== null) {
        deps.openMapVersions();
        return;
      }
      showStoredMapVersions(card, { ...deps, trash: deps.mapsFolder !== null });
    },
    removeKept(card) {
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
            toast(removedForGood(1));
          } catch (error) {
            notRemoved(error);
          }
          await refresh();
        },
        [saveFirst],
      );
    },
    async remove(card) {
      const store = deps.store();
      if (store === null) return;
      // On the desktop a map leaves through the system's trash, its folder and versions with it.
      if (deps.mapsFolder !== null) {
        const words = own.removeToTrash;
        const title = formatMessage(words.title, { name: nameOf(card.name) });
        ask(title, words.body, () => removeToTrash(store, card), [], words.confirm);
        return;
      }
      // A map whose files are gone cannot be kept whole in the bin: it leaves for good, after a question.
      if (card.missing !== null && card.missing.length > 0) {
        ask(
          formatMessage(own.removeMissing.title, { name: nameOf(card.name) }),
          own.removeMissing.body,
          async () => {
            const [ended] = await removeForGood(store, [card.record]);
            if (ended === 'done') toast(removedForGood(1));
            else if (ended !== undefined) told(ended);
            await refresh();
          },
        );
        return;
      }
      await binCard(store, card);
    },
    restore,
    emptyBin() {
      const store = deps.store();
      const binned = deps.binned();
      if (store === null || binned.length === 0) return;
      const body = countText(own.bin.emptyBody, binned.length, tag);
      ask(own.bin.emptyTitle, body, async () => {
        const ended = await removeForGood(
          store,
          binned.map((card) => card.record),
        );
        const done = ended.filter((each) => each === 'done').length;
        toast(
          joinSentences(deps.words.shell, [
            removedForGood(done),
            ...(ended.some((each) => each !== 'done') ? [own.toast.keptChanged] : []),
          ]),
        );
        await refresh();
      });
    },
    async loaded(map) {
      toast(storedMapText(map, deps.words, language));
      await refresh();
      focusCard(map.mapId);
    },
    async converted(mapId) {
      await refresh();
      focusCard(mapId);
      deps.open(mapId);
    },
  };
}
