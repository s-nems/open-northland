import type { Language } from '@open-northland/data';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { mayRetry } from '../save/protocol.js';
import type { MapSaver } from '../save/saver.js';
import { type Delivered, deliverMapFile, mapFileName } from './deliver.js';
import { missingFileText } from './refusal.js';

export interface OpenMapExportDeps {
  readonly editorWords: EditorMessages;
  /** Each language's name in the author's language. */
  readonly languageNames: Readonly<Record<Language, string>>;
  readonly saver: Pick<MapSaver, 'stored' | 'unsaved' | 'failure' | 'save' | 'exportZip'>;
  /** The open map's name in the author's language; null without one. */
  readonly name: () => string | null;
  /** Whether the game refuses the open map as it stands, which makes its file a draft. */
  readonly draft: () => Promise<boolean>;
  readonly deliver?: (zip: Uint8Array<ArrayBuffer>, name: string) => Promise<Delivered>;
}

/** „Zapisz do pliku” of the map open in the editor. Each tells how it ended with `toast`; a second
 *  one asked for while one runs is the same one. */
export interface OpenMapExport {
  /** Writes the map as the library holds it: what is unsaved saves first, through the saver's queue,
   *  so the file and „Moje mapy” agree. A copy the library holds nothing of, or a map whose save the
   *  store refused, is written as it is open, and the toast says so. */
  saved(toast: (text: string) => void): Promise<void>;
  /** Writes the map as it is open now, whatever the library holds: the way out of a refused save. */
  asOpen(toast: (text: string) => void): Promise<void>;
  readonly running: boolean;
}

export function createOpenMapExport(deps: OpenMapExportDeps): OpenMapExport {
  const { saver } = deps;
  const words = deps.editorWords.mapFile;
  const deliver = deps.deliver ?? deliverMapFile;
  let running: Promise<void> | null = null;
  const write = async (toast: (text: string) => void): Promise<void> => {
    // What the library holds of the map at the moment the zip is asked for.
    const asStored = saver.stored && !saver.unsaved;
    const written = await saver.exportZip();
    if (written.kind === 'missing') {
      toast(missingFileText(written.file, deps.editorWords, deps.languageNames));
      return;
    }
    const delivered: Delivered =
      written.kind === 'failed'
        ? { kind: 'failed' }
        : await deliver(written.zip, mapFileName(deps.name(), await deps.draft(), words));
    if (delivered.kind === 'failed') toast(words.saveFailed);
    else if (delivered.kind === 'saved') {
      const said = asStored ? words.saved : saver.stored ? words.savedAsOpen : words.savedCopy;
      toast(formatMessage(said, { file: delivered.name }));
    }
  };
  const once = (run: () => Promise<void>): Promise<void> => {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };
  return {
    saved: (toast) =>
      once(async () => {
        if (saver.stored && saver.unsaved && mayRetry(saver.failure)) await saver.save();
        await write(toast);
      }),
    asOpen: (toast) => once(() => write(toast)),
    get running() {
      return running !== null;
    },
  };
}
