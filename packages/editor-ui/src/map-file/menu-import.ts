import { campaignStore } from '@open-northland/content/campaign/store';
import { loadIr } from '@open-northland/content/ir/load';
import type { LocalMapInput } from '@open-northland/content/local-import/input';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import type { CopyStamp } from '@open-northland/editor/io';
import { bcp47Tag, currentLocale, mapTextLanguage } from '@open-northland/i18n';
import { loweringRowsOf } from '@open-northland/map-format';
import { desktopMapsPort } from '@open-northland/platform/desktop-bridge';
import { type CampaignLoad, loadCampaignFile } from '../campaigns/load-file.js';
import { type EditorMessages, loadEditorMessages } from '../i18n/index.js';
import { createLibraryClient, type LibraryClient, workerLibraryLink } from '../library/client.js';
import { listedTitles } from '../save/copy-name.js';
import { copyStamp } from '../save/open.js';
import { verdictText } from './held-dialog.js';
import { loadOwnMap, ownMapZip, storedMapText } from './own-map.js';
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

/** What a menu screen reads into the library with, let go with `worker`. */
interface MenuLibrary {
  readonly words: EditorMessages;
  readonly copy: CopyStamp;
  readonly worker: LibraryClient;
}

/** The library for one file of the menu, or why this build has none. */
async function menuLibrary(signal: AbortSignal): Promise<MenuLibrary | string> {
  const [words, ir] = await Promise.all([loadEditorMessages(currentLocale()), loadIr()]);
  signal.throwIfAborted();
  const { refusal } = words.mapFile;
  const copy = copyStamp();
  if (copy === null) return refusal.noDataPack;
  const names = ir === null ? null : mapContentNamesOf(ir);
  if (ir === null || names === null) return refusal.failed;
  const worker = createLibraryClient({
    connect: workerLibraryLink,
    content: loweringRowsOf(ir),
    names,
    desktopPort: desktopMapsPort,
    revision: () => crypto.randomUUID(),
  });
  return { words, copy, worker };
}

/** Reads the campaign of `file` and its maps from a menu screen, with the editor's own questions. */
export async function loadCampaignFromMenu(
  file: Blob,
  deps: Pick<MenuImportDeps, 'scale' | 'signal' | 'saving'>,
): Promise<CampaignLoad> {
  const library = await menuLibrary(deps.signal);
  if (typeof library === 'string') return { kind: 'refused', reason: library };
  const { words, worker } = library;
  deps.saving();
  try {
    return await loadCampaignFile(file, {
      words,
      language: mapTextLanguage(currentLocale()),
      scale: deps.scale,
      store: campaignStore(),
      worker,
      copyStamp,
      // No map is open in the menu.
      openMapId: () => null,
      loaded: words.campaigns.loadedInMenu,
    });
  } finally {
    worker.dispose();
  }
}

/**
 * Reads a map in the map format into the library from a menu screen, with the editor's own rules: the
 * map keeps its id, and one the library holds under it is asked about first. The menu loads this module
 * once a picked file or folder holds no original-format map, so its first download carries no editor.
 */
export async function loadOwnMapFromMenu(input: LocalMapInput, deps: MenuImportDeps): Promise<MenuOwnMap> {
  // Most files without an original map hold none of ours either: they cost no words and no content.
  const zip = await ownMapZip(input, deps.signal);
  if (zip === 'noMap') return { kind: 'noMap' };
  const library = await menuLibrary(deps.signal);
  if (typeof library === 'string') return { kind: 'refused', reason: library };
  const { words, copy, worker } = library;
  const language = mapTextLanguage(currentLocale());
  try {
    const result = await loadOwnMap(
      zip,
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
