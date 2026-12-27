import { loadIr } from '@open-northland/content/ir/load';
import type { LocalMapInput } from '@open-northland/content/local-import/input';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { bcp47Tag, currentLocale, mapTextLanguage } from '@open-northland/i18n';
import { loweringRowsOf } from '@open-northland/map-format';
import { desktopMapsPort } from '@open-northland/platform/desktop-bridge';
import { loadEditorMessages } from '../i18n/index.js';
import { createLibraryClient, workerLibraryLink } from '../library/client.js';
import { listedTitles } from '../save/copy-name.js';
import { copyStamp } from '../save/open.js';
import { verdictText } from './held-dialog.js';
import { loadOwnMap, ownMapArchive, storedMapText } from './own-map.js';
import '../editor.css';
import './map-file.css';

/** How the menu's import of a map in the map format ended. */
export type MenuOwnMap =
  /** The library holds the map, taken now or before, as `text` says. */
  | { readonly kind: 'held'; readonly mapId: string; readonly text: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'noMap' }
  | { readonly kind: 'refused'; readonly reason: string };

export interface MenuImportDeps {
  readonly scale: () => number;
  readonly signal: AbortSignal;
  readonly saving: () => void;
  /** Whether the screen that asked is gone. */
  readonly ended: () => boolean;
}

/**
 * Reads a map in the map format into the library from a menu screen, with the editor's own rules: the
 * map keeps its id, and one the library holds under it is asked about first. The menu loads this module
 * once a picked file or folder holds no original-format map, so its first download carries no editor.
 */
export async function loadOwnMapFromMenu(input: LocalMapInput, deps: MenuImportDeps): Promise<MenuOwnMap> {
  // Most files without an original map hold none of ours either: they cost no words and no content.
  const archive = await ownMapArchive(input);
  if (archive === 'noMap') return { kind: 'noMap' };
  const [words, ir] = await Promise.all([loadEditorMessages(currentLocale()), loadIr()]);
  deps.signal.throwIfAborted();
  const own = words.mapFile;
  const copy = copyStamp();
  if (copy === null) return { kind: 'refused', reason: own.refusal.noDataPack };
  const names = ir === null ? null : mapContentNamesOf(ir);
  if (ir === null || names === null) return { kind: 'refused', reason: own.refusal.failed };
  const worker = createLibraryClient({
    connect: workerLibraryLink,
    content: loweringRowsOf(ir),
    names,
    desktopPort: desktopMapsPort,
    revision: () => crypto.randomUUID(),
  });
  const language = mapTextLanguage(currentLocale());
  try {
    const result = await loadOwnMap(
      archive,
      copy,
      {
        words,
        worker,
        takenTitles: listedTitles,
        tag: bcp47Tag(),
        language,
        scale: deps.scale,
        // No map is open in the menu.
        openMapId: () => null,
        saveOpenMap: async () => true,
        saving: deps.saving,
      },
      deps.signal,
      deps.ended,
    );
    switch (result.kind) {
      case 'stored':
        return { kind: 'held', mapId: result.map.mapId, text: storedMapText(result.map, words, language) };
      case 'openHeld':
        return {
          kind: 'held',
          mapId: result.held.mapId,
          text: verdictText(result.held, words, language),
        };
      case 'replacedOpen':
        throw new Error('the menu has no map open');
      default:
        return result;
    }
  } finally {
    worker.dispose();
  }
}
