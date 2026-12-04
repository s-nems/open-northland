import type { MapTextLanguage } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import type { MetaDocument } from '@open-northland/map-format';
import { MapImportError } from '@open-northland/map-import/input';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import {
  convertLocalMap,
  LocalImportError,
  type LocalImportOptions,
} from '../../content/local-import/client.js';
import type { LocalImportProgress } from '../../content/local-import/convert.js';
import { pickDesktopMap } from '../../content/local-import/desktop.js';
import { watchFileDrops } from '../../content/local-import/drop.js';
import type { LocalMapInput } from '../../content/local-import/input.js';
import { localImportMessage } from '../../content/local-import/message.js';
import { localFilePicker } from '../../content/local-import/picker.js';
import type { LocalWorkerFailure } from '../../content/local-import/protocol.js';
import { loadMapConversionView } from '../../content/local-import/view.js';
import {
  button,
  element,
  isDisabled,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage, messages } from '../../i18n/index.js';
import { desktopMaps } from '../../view/platform/desktop-bridge.js';
import type { LibraryClient } from '../library/client.js';
import type { ImportedMap, ImportWay } from '../library/protocol.js';
import { chooseConvertedMaps } from './choose-dialog.js';
import { keepConvertedNote } from './converted-note.js';
import { askAboutHeld } from './held-dialog.js';
import {
  type LoadedMap,
  loadOriginal,
  type OriginalInput,
  type OriginalLoadDeps,
  originalInput,
} from './original.js';
import { importFailureText } from './refusal.js';
import { showSeveralLoaded } from './several-dialog.js';
import './map-file.css';

/** The file types the browser's picker offers: the game's archives and a lone `map.dat`. */
const PICKED_FILES = '.zip,.rar,.c2m,.exe,.dat';

export interface MapFileLoadDeps {
  readonly words: EditorMessages;
  /** Reads a file's map into the library, in the library's worker. */
  readonly worker: Pick<LibraryClient, 'importZip' | 'importConverted'>;
  /** A new identity for a copy; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** The titles a copy keeps clear of. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  /** The reader's language tag, which sizes are written in. */
  readonly tag: string;
  /** The language a map's name is shown in. */
  readonly language: MapTextLanguage;
  /** The interface scale the choice and the summary of several maps open at. */
  readonly scale: () => number;
  /** Told the map the library took from an editor's zip, also one that replaced a held map. */
  readonly loaded: (map: ImportedMap) => void;
  /** The id of the map open in the editor; null where none is. */
  readonly openMapId: () => string | null;
  /** Saves what the open map holds unsaved, before a file replaces it; false when that save failed. */
  readonly saveOpenMap: () => Promise<boolean>;
  /** Opens the open map again once a file replaced it. */
  readonly reopen: (mapId: string) => void;
  /** Opens a map the library already holds as the file holds it. */
  readonly openHeld: (mapId: string) => void;
  /** Told the one map the library took from a map in the original format; the editor says what its
   *  conversion carried over once it opens it. */
  readonly converted: (map: ImportedMap) => void;
  /** Shows the maps the library took of several, the keyboard on them, before their summary opens
   *  over them. */
  readonly convertedSeveral: (mapIds: readonly string[]) => Promise<void>;
  /** The game's local import of an original-format map; its own worker unless a test gives one. */
  readonly convert?: OriginalLoadDeps['convert'];
}

/** „Wczytaj z pliku”, „Wczytaj folder” and the line beside them, which says what they read, how far
 *  they are with „Anuluj”, and why they took no map; with the browser's hidden pickers. */
export interface MapFileLoad {
  readonly fileButton: HTMLButtonElement;
  readonly folderButton: HTMLButtonElement;
  readonly status: HTMLElement;
  /** Takes a file or folder dropped on `target` as the buttons take a picked one, marking `shown`
   *  while files are held over it. */
  watchDrops(target: HTMLElement, shown?: HTMLElement): void;
  dispose(): void;
}

/** The game's local import in its own worker, lifted with the content rows of the running build. */
async function convertWithGame(input: LocalMapInput, options: LocalImportOptions) {
  const view = await loadMapConversionView();
  return convertLocalMap({ input, installedAt: Date.now(), view }, options);
}

const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';

/** The import failure `error` names, for a failure the game's local import raises. */
function importFailureOf(error: unknown): LocalWorkerFailure | null {
  if (error instanceof LocalImportError) return error.failure;
  return error instanceof MapImportError ? error.kind : null;
}

/**
 * „Wczytaj z pliku” and „Wczytaj folder” in „Moje mapy” and on the first screen: the system's own
 * picker, the game's local import's in a browser and the shell's open dialog on desktop, or a drop.
 * Nothing asks the format: a file or folder holding a map in the original game's format converts in
 * the game's local import worker and goes into the library as a new map; a file whose content is no
 * such map is read as an editor's zip in the library's worker, keeping its map's id, and a map the
 * library holds under that id is asked about first (`askAboutHeld`). Every refusal is one sentence on
 * the line beside the buttons, which keep the keyboard.
 */
export function createMapFileLoad(deps: MapFileLoadDeps): MapFileLoad {
  const { words, tag } = deps;
  const own = words.mapFile;
  const game = messages().mapCatalogue.localImport;
  const fileButton = button('on-button editor-library__load');
  write(fileButton, game.file);
  setTip(fileButton, own.loadTip);
  const folderButton = button('on-button editor-library__folder');
  write(folderButton, game.folder);
  setTip(folderButton, own.folderTip);
  const status = element('div', 'editor-library__file');
  const line = element('p', 'editor-note');
  line.setAttribute('role', 'status');
  const progress = element('progress', 'editor-library__progress');
  const cancel = button('on-button editor-library__cancel');
  write(cancel, own.cancel);
  let running: AbortController | null = null;
  const scope = new AbortController();

  const say = (text: string, refused: boolean): void => {
    write(line, text);
    line.classList.toggle('is-refused', refused);
  };
  const idle = (): void => say(game.hint, false);
  const paint = (): void => {
    const busy = running !== null;
    setDisabled(fileButton, busy);
    setDisabled(folderButton, busy);
    setHidden(progress, !busy);
    setHidden(cancel, !busy);
  };
  const refuse = (input: LocalMapInput, reason: string): void =>
    say(
      formatMessage(input.kind === 'folder' ? own.refusedFolder : own.refused, { file: input.name, reason }),
      true,
    );
  const onProgress =
    (input: LocalMapInput) =>
    (update: LocalImportProgress): void => {
      const step =
        update.phase === 'converting'
          ? formatMessage(game.converting, {
              done: update.conversion.index + 1,
              total: update.conversion.total,
            })
          : update.phase === 'reading'
            ? game.reading
            : game.unpacking;
      if (update.phase === 'converting') {
        progress.max = update.conversion.total;
        progress.value = update.conversion.index;
      } else progress.removeAttribute('value');
      say(formatMessage(own.progress, { file: input.name, step }), false);
    };

  /** Holds „Anuluj” once the library starts to take what `input` gave: a cancel then would leave
   *  some of it in and some out. */
  const saving = (input: LocalMapInput): void => {
    setDisabled(cancel, true);
    progress.removeAttribute('value');
    say(formatMessage(own.progress, { file: input.name, step: game.saving }), false);
  };

  /** A file with no original-format map in it: an editor's zip, or no map at all. */
  async function loadZip(
    input: Extract<LocalMapInput, { kind: 'archive' }>,
    copy: CopyStamp,
    signal: AbortSignal,
  ): Promise<void> {
    if (input.file.size > MAX_MAP_ZIP_BYTES) {
      refuse(input, own.refusal.noOriginalMap);
      return;
    }
    const taken = await deps.takenTitles();
    signal.throwIfAborted();
    saving(input);
    const read = (way: ImportWay) => deps.worker.importZip(input.file, way, copy, taken);
    const keepingId: ImportWay = { kind: 'own', open: deps.openMapId() };
    let outcome = await read(keepingId);
    if (outcome.kind === 'held' && outcome.held.mapId === deps.openMapId()) {
      // The question compares the file with the open map as the author sees it, saved.
      if (!(await deps.saveOpenMap())) {
        refuse(input, own.refusal.openNotSaved);
        return;
      }
      outcome = await read(keepingId);
    }
    if (scope.signal.aborted) return;
    if (outcome.kind === 'held') {
      const { held } = outcome;
      const open = held.mapId === deps.openMapId();
      const choice = await askAboutHeld({
        words,
        scale: deps.scale(),
        held,
        open,
        tag,
        language: deps.language,
      });
      if (scope.signal.aborted) return;
      switch (choice) {
        case 'cancel':
          say(formatMessage(own.cancelled, { file: input.name }), false);
          return;
        case 'open':
          idle();
          deps.openHeld(held.mapId);
          return;
        case 'keepBoth':
          outcome = await read({ kind: 'copy' });
          break;
        case 'replace':
          outcome = await read({ kind: 'replace', over: held.revision });
          if (outcome.kind === 'imported' && open) {
            idle();
            deps.reopen(held.mapId);
            return;
          }
      }
      if (scope.signal.aborted) return;
    }
    if (outcome.kind === 'imported') {
      idle();
      deps.loaded(outcome.map);
    } else if (outcome.kind === 'held') refuse(input, own.refusal.changed);
    else if (outcome.failure.kind === 'zip' && outcome.failure.refusal === 'noMap')
      refuse(input, own.refusal.noOriginalMap);
    else refuse(input, importFailureText(outcome.failure, own));
  }

  /** Several maps of one file or folder: the owner shows those the library took, and their summary
   *  opens over them. */
  async function showSeveral(input: LocalMapInput, lone: boolean, maps: readonly LoadedMap[]): Promise<void> {
    const stored = maps.flatMap((map) => (map.kind === 'stored' ? [map] : []));
    for (const map of stored) keepConvertedNote({ map: map.map, notes: map.notes, lone });
    idle();
    await deps.convertedSeveral(stored.map((map) => map.map.mapId));
    if (scope.signal.aborted) return;
    const back = document.activeElement;
    showSeveralLoaded({
      words,
      scale: deps.scale(),
      name: input.name,
      maps,
      tag,
      language: deps.language,
      closed: () => keyboardBack(back instanceof HTMLElement && back.isConnected ? back : fileButton),
    });
  }

  /** Converts `original` and stores its maps, or reads `picked` as an editor's zip when it holds no
   *  original-format map. */
  async function load(
    picked: LocalMapInput,
    { input, lone }: OriginalInput,
    copy: CopyStamp,
    signal: AbortSignal,
  ): Promise<void> {
    // Each map after the first takes a stamp of its own; a build that stamped one stamps every one.
    let next: CopyStamp | null = copy;
    const stamp = (): CopyStamp => {
      const made = next ?? deps.copyStamp();
      next = null;
      if (made === null) throw new Error('the build stamped one copy and not the next');
      return made;
    };
    let result: Awaited<ReturnType<typeof loadOriginal>>;
    try {
      result = await loadOriginal(
        input,
        {
          convert: deps.convert ?? convertWithGame,
          choose: (prepared) =>
            chooseConvertedMaps({
              words,
              scale: deps.scale(),
              name: picked.name,
              prepared,
              tag,
              language: deps.language,
            }),
          store: (converted, made, taken) => deps.worker.importConverted(converted, made, taken),
          copyStamp: stamp,
          takenTitles: deps.takenTitles,
          saving: () => saving(picked),
        },
        { signal, onProgress: onProgress(picked) },
      );
    } catch (error) {
      if (importFailureOf(error) === 'no-map' && picked.kind === 'archive' && !lone) {
        await loadZip(picked, copy, signal);
        return;
      }
      throw error;
    }
    if (scope.signal.aborted) return;
    switch (result.kind) {
      case 'one':
        keepConvertedNote({ map: result.map, notes: result.notes, lone });
        idle();
        deps.converted(result.map);
        return;
      case 'several':
        await showSeveral(picked, lone, result.maps);
        return;
      case 'none':
        say(formatMessage(own.cancelled, { file: picked.name }), false);
        return;
      case 'notStored':
        refuse(picked, importFailureText(result.failure, own));
    }
  }

  /** Why nothing of `input` went into the library, for a failure of its reading or conversion. */
  function failed(error: unknown, input: LocalMapInput | null, lone: boolean): void {
    const kind = importFailureOf(error);
    const reason =
      kind === 'no-map'
        ? input?.kind === 'folder' && !lone
          ? own.refusal.noMapDat
          : own.refusal.noOriginalMap
        : kind === 'decode-failed' && lone
          ? own.refusal.brokenMapDat
          : localImportMessage(error).text;
    if (input === null) say(reason, true);
    else refuse(input, reason);
  }

  /** Reads what `source` gives: a picked input, or one the shell's dialog or a drop reads, which a
   *  drop must start within its event. */
  const run = async (source: LocalMapInput | ((signal: AbortSignal) => Promise<LocalMapInput>)) => {
    if (running !== null) return;
    const controller = new AbortController();
    running = controller;
    setDisabled(cancel, false);
    progress.removeAttribute('value');
    paint();
    let picked: LocalMapInput | null = null;
    let original: OriginalInput | null = null;
    try {
      picked = await (typeof source === 'function' ? source(controller.signal) : source);
      const copy = deps.copyStamp();
      if (copy === null) {
        refuse(picked, own.refusal.noDataPack);
        return;
      }
      say(formatMessage(own.loading, { file: picked.name }), false);
      original = await originalInput(picked);
      await load(picked, original, copy, controller.signal);
    } catch (error) {
      if (scope.signal.aborted) return;
      if (controller.signal.aborted || isAbort(error)) {
        if (picked === null) idle();
        else say(formatMessage(own.cancelled, { file: picked.name }), false);
      } else failed(error, picked, original?.lone ?? false);
    } finally {
      running = null;
      if (!scope.signal.aborted) {
        paint();
        keyboardBack(fileButton);
      }
    }
  };

  const filePicker = localFilePicker(
    false,
    (input) => void run(input),
    (error) => failed(error, null, false),
  );
  filePicker.accept = PICKED_FILES;
  const folderPicker = localFilePicker(
    true,
    (input) => void run(input),
    (error) => failed(error, null, false),
    () => say(own.refusal.emptyFolder, true),
  );
  status.append(line, progress, cancel, filePicker, folderPicker);
  idle();
  paint();
  const pick = (kind: 'archive' | 'folder', picker: HTMLInputElement): void => {
    if (running !== null) return;
    // The browser opens its picker only within the click.
    if (desktopMaps() === null) picker.click();
    else void run((signal) => pickDesktopMap(kind, signal));
  };
  fileButton.addEventListener('click', () => pick('archive', filePicker));
  folderButton.addEventListener('click', () => pick('folder', folderPicker));
  cancel.addEventListener('click', () => {
    if (isDisabled(cancel)) return;
    running?.abort();
    // The line says it stopped; the keyboard stays beside it.
    fileButton.focus();
  });
  return {
    fileButton,
    folderButton,
    status,
    watchDrops(target, shown = target) {
      watchFileDrops(target, {
        enabled: () => true,
        busy: () => running !== null,
        hovering: (over) => shown.classList.toggle('is-file-drop', over),
        receive: (read) => void run(read),
        signal: scope.signal,
      });
    },
    dispose() {
      scope.abort();
      running?.abort();
    },
  };
}

/** The keyboard back on `control` when a closed dialog left it on the page. */
function keyboardBack(control: HTMLElement): void {
  const at = document.activeElement;
  if (at === null || at === document.body) control.focus();
}
