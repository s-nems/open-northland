import type { MetaDocument } from '@open-northland/data/map-format';
import type { CopyStamp } from '@open-northland/editor/io';
import { MapImportError } from '@open-northland/map-import/input';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { pickDesktopMap } from '../../../content/local-import/desktop.js';
import type { LocalMapInput } from '../../../content/local-import/input.js';
import { LocalPickError, localFilePicker } from '../../../content/local-import/picker.js';
import { button, element, setDisabled, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { desktopMaps } from '../../../view/platform/desktop-bridge.js';
import type { ImportOutcome } from '../library/client.js';
import type { ImportedMap } from '../library/protocol.js';
import { mibText } from '../shell/save-view.js';
import { importFailureText } from './refusal.js';

export interface MapFileLoadDeps {
  readonly words: EditorMessages['mapFile'];
  /** Reads a file's map into the library, in the library's worker. */
  readonly importZip: (
    file: Blob,
    copy: CopyStamp,
    taken: readonly MetaDocument['title'][],
  ) => Promise<ImportOutcome>;
  /** A new identity for a copy; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** The titles a copy keeps clear of. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  /** The reader's language tag, which sizes are written in. */
  readonly tag: string;
  /** Told the map the library took. */
  readonly loaded: (map: ImportedMap) => void;
}

/** „Wczytaj z pliku” and the line beside it, which says what it reads and why it took no map, with
 *  the browser's hidden picker. */
export interface MapFileLoad {
  readonly button: HTMLButtonElement;
  readonly status: HTMLElement;
  dispose(): void;
}

/**
 * „Wczytaj z pliku” in „Moje mapy”: the system's own picker of one file, the game's local import's
 * in a browser and the shell's open dialog on desktop, whose file is read in the library's worker.
 * A file larger than a map's zip is refused before anything reads it. Every refusal is one sentence
 * on the line beside the button, which keeps the keyboard.
 */
export function createMapFileLoad(deps: MapFileLoadDeps): MapFileLoad {
  const { words, tag } = deps;
  const press = button('on-button editor-library__load');
  write(press, messages().mapCatalogue.localImport.file);
  setTip(press, words.loadTip);
  const status = element('div', 'editor-library__file');
  const line = element('p', 'editor-note');
  line.setAttribute('role', 'status');
  let busy = false;
  const scope = new AbortController();
  const say = (text: string, refused: boolean): void => {
    write(line, text);
    line.classList.toggle('is-refused', refused);
  };
  const refuse = (file: string, reason: string): void =>
    say(formatMessage(words.refused, { file, reason }), true);
  const failed = (error: unknown): void => {
    const reason =
      error instanceof MapImportError && error.kind === 'too-large'
        ? formatMessage(words.refusal.tooLarge, { size: mibText(MAX_MAP_ZIP_BYTES, tag) })
        : error instanceof LocalPickError
          ? words.refusal.oneFile
          : words.refusal.failed;
    say(reason, true);
  };
  const load = async (input: LocalMapInput): Promise<void> => {
    if (input.kind !== 'archive') {
      say(words.refusal.oneFile, true);
      return;
    }
    if (input.file.size > MAX_MAP_ZIP_BYTES) {
      refuse(input.name, formatMessage(words.refusal.tooLarge, { size: mibText(MAX_MAP_ZIP_BYTES, tag) }));
      return;
    }
    const copy = deps.copyStamp();
    if (copy === null) {
      refuse(input.name, words.refusal.noDataPack);
      return;
    }
    busy = true;
    setDisabled(press, true);
    say(formatMessage(words.loading, { file: input.name }), false);
    try {
      const outcome = await deps.importZip(input.file, copy, await deps.takenTitles());
      if (scope.signal.aborted) return;
      if (outcome.imported) {
        say('', false);
        deps.loaded(outcome.map);
      } else refuse(input.name, importFailureText(outcome.failure, words, tag));
    } finally {
      busy = false;
      setDisabled(press, false);
    }
  };
  const picker = localFilePicker(false, (input) => void load(input), failed);
  status.append(line, picker);
  press.addEventListener('click', () => {
    if (busy) return;
    if (desktopMaps() === null) {
      // The browser opens its picker only within the click.
      picker.click();
      return;
    }
    // The shell refuses a file larger than a map's zip before it reads it.
    void pickDesktopMap('archive', scope.signal, MAX_MAP_ZIP_BYTES).then(load, (error: unknown) => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) failed(error);
    });
  });
  return {
    button: press,
    status,
    dispose: () => scope.abort(),
  };
}
