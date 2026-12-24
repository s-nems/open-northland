import { EDITOR_PARAM } from '@open-northland/client-shell/address/editor-address';
import { type BootProgress, dismissBootProgress } from '@open-northland/client-shell/boot/progress';
import { holdOpeningMap } from '@open-northland/client-shell/page/editor-agent';
import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import type { SwapEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { loadBobAtlasSet } from '@open-northland/content/bob-atlases';
import { loadIr } from '@open-northland/content/ir/load';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { mapGroundRows } from '@open-northland/content/map/ground';
import { loadMapSources } from '@open-northland/content/map-source/index';
import { warmWorldSheet } from '@open-northland/content/sprite-sheet/index';
import { currentLocale, formatMessage, mapTextLanguage } from '@open-northland/i18n';
import { loweringRowsOf, MAX_MAP_DOCUMENT_BYTES } from '@open-northland/map-format';
import { webglAvailable } from '@open-northland/platform/browser-support';
import { desktopMapsPort } from '@open-northland/platform/desktop-bridge';
import { diag } from '@open-northland/platform/log';
import { carriedParams, formatSearch } from '@open-northland/platform/url-params';
import type { PresentationPackOf } from '@open-northland/world-view/presentation-pack';
import { haltOnMissingContent, haltOnMissingGraphics } from '@open-northland/world-view/runtime/world/halt';
import { addressedSubMap, editsMap, opensRestored, withSubMap } from '../address.js';
import type { NewMapRequest } from '../first-screen/request.js';
import type { EditorMessages } from '../i18n/index.js';
import { createLibraryClient, workerLibraryLink } from '../library/client.js';
import { showEditorNotice } from '../notice.js';
import { mapChoices } from '../reading/map-choices.js';
import {
  copyStamp,
  editorOpening,
  type OpenedMap,
  openBlankMap,
  openMapForEditing,
  servedMap,
  type Unopened,
} from '../save/open.js';
import { mibText } from '../shell/top/save-view.js';
import { keptScopes } from './kept-scopes.js';
import { type DrawnScope, type ListedMaps, showMapView } from './map-view.js';
import { groundRulesOf } from './scene.js';
import { openEditorSession } from './session.js';
import { dropEditorWorldPrestart, prestartEditorWorld } from './world/index.js';

/** The most missing files the notice names; a hostile meta can list 256 sub-maps of four files. */
const MISSING_FILES_SHOWN = 4;

/** The missing files as the notice names them: the first few, then how many more. */
function missingFilesText(missing: readonly string[], words: EditorMessages): string {
  const shown = missing.slice(0, MISSING_FILES_SHOWN).join(words.shell.listJoiner);
  const more = missing.length - MISSING_FILES_SHOWN;
  const files = more > 0 ? `${shown} ${formatMessage(words.shell.mapFilesMore, { count: more })}` : shown;
  return formatMessage(words.shell.mapFilesMissing, { files });
}

/** Why `opened` did not open, as the notice under its title says it. */
function unopenedReason(opened: Unopened, words: EditorMessages): string {
  switch (opened.why) {
    case 'unstamped':
      return words.shell.save.noDataPack;
    case 'language':
      return formatMessage(words.mapFile.refusal.language, { language: opened.language });
    case 'tooLarge':
      return formatMessage(words.shell.mapTooLarge, {
        size: mibText(opened.bytes),
        max: mibText(MAX_MAP_DOCUMENT_BYTES),
      });
    case 'missing':
      return opened.missing.length === 0
        ? words.shell.mapUnavailableReason
        : missingFilesText(opened.missing, words);
  }
}

/** What the view opens: a map the game or the library holds, by its id, or a new map. */
export type MapViewTarget = { readonly mapId: string } | { readonly request: NewMapRequest };

/** What the view takes from the app that hosts the editor. */
export interface MapViewHost {
  readonly swap: SwapEntry;
  readonly presentationPack: PresentationPackOf;
}

/**
 * Open `target` in the editor's view: drawn as a match draws it, its authored units and weather
 * included, panned and zoomed by the editor's mouse and keys, with the cursor's position in
 * the script's units. The loading card's tip says how to move the map, and its steps show a large new
 * map's progress. A map the editor cannot open shows a notice with the way back to the menu.
 */
export async function openMapView(
  canvas: HTMLCanvasElement,
  params: URLSearchParams,
  target: MapViewTarget,
  words: EditorMessages,
  boot: BootProgress,
  host: MapViewHost,
): Promise<void> {
  // Before the first wait: a map switch keeps the shell's AI server up, and a call meanwhile waits.
  const opening = holdOpeningMap();
  try {
    await openHeldMapView(canvas, params, target, words, boot, host);
  } finally {
    opening();
  }
}

async function openHeldMapView(
  canvas: HTMLCanvasElement,
  params: URLSearchParams,
  target: MapViewTarget,
  words: EditorMessages,
  boot: BootProgress,
  host: MapViewHost,
): Promise<void> {
  await boot.begin('map');
  // Every way into the editor, a reload's too, comes here: a zip-held map opens once unpacked, and
  // only to edit it; an address that plays it or comes back from its match opens the library.
  const held = 'mapId' in target ? await editorOpening(target.mapId, editsMap(params)) : 'ready';
  if (held === 'library') {
    dismissBootProgress();
    const firstScreen = carriedParams();
    firstScreen.set(EDITOR_PARAM, '');
    replaceEntryUrl(formatSearch(firstScreen));
    const { openFirstScreen } = await import('../first-screen/open.js');
    await openFirstScreen(canvas, words, host.swap);
    return;
  }
  if (held !== 'ready' && 'mapId' in target) {
    dismissBootProgress();
    showEditorNotice(canvas, words, host.swap, [
      { kind: 'note', text: formatMessage(words.shell.mapUnavailable, { map: target.mapId }) },
      {
        kind: 'note',
        text: held === 'full' ? words.library.toast.unpackFull : words.library.toast.unpackFailed,
      },
    ]);
    return;
  }
  prestartEditorWorld();
  // Until a shown view's world takes it, the worker started ahead ends with a map that does not open.
  let shown = false;
  try {
    shown = await openPrestartedMapView(canvas, params, target, words, boot, host);
  } finally {
    if (!shown) dropEditorWorldPrestart();
  }
}

/** The rest of {@link openHeldMapView} once the world's worker has started; true once the map shows. */
async function openPrestartedMapView(
  canvas: HTMLCanvasElement,
  params: URLSearchParams,
  target: MapViewTarget,
  words: EditorMessages,
  boot: BootProgress,
  host: MapViewHost,
): Promise<boolean> {
  const maps = loadMapSources();
  // The art decodes off this thread, so it starts as soon as it is known: what every map draws now, what
  // this one does once its scene is built.
  void loadBobAtlasSet();
  const ir = await loadIr();
  const names = ir === null ? null : mapContentNamesOf(ir);
  if (ir === null || names === null) {
    haltOnMissingContent(new Error('the editor needs content/ir.json with its ground rows'));
    return false;
  }
  if (host.presentationPack(params) === null) warmWorldSheet(ir);
  const loweringRows = loweringRowsOf(ir);
  const revision = (): string => crypto.randomUUID();
  // Started with the map, which a map of the library opens through; it makes the library's copies after.
  const library = createLibraryClient({
    connect: workerLibraryLink,
    content: loweringRows,
    names,
    desktopPort: desktopMapsPort,
    revision,
  });
  // A worker that fails leaves the map to the page's own thread, so the author's map always opens.
  const opened =
    'request' in target
      ? newMap(target.request, ir, words)
      : await openMapForEditing(target.mapId, names, copyStamp, (id) =>
          library.load(id).catch((error: unknown) => {
            diag.warn('content', `map ${id} opens on the page's thread: the library worker failed`, {
              error: String(error),
            });
            return servedMap(id, names);
          }),
        );
  if (opened.model === null) {
    library.dispose();
    dismissBootProgress();
    const reason = unopenedReason(opened, words);
    const map = 'request' in target ? words.shell.blankMap : target.mapId;
    showEditorNotice(canvas, words, host.swap, [
      { kind: 'note', text: formatMessage(words.shell.mapUnavailable, { map }) },
      { kind: 'note', text: reason },
    ]);
    return false;
  }
  const mapId = opened.model.meta.header.map;
  await boot.begin('graphics');
  if (!webglAvailable()) {
    haltOnMissingGraphics();
    return false;
  }
  const listed = maps.then((sources): ListedMaps => {
    const known = sources.map((source) => source.entry);
    const gameNames = new Map(known.map((entry) => [entry.id, entry.name]));
    return {
      ruleMaps: mapChoices(known, mapTextLanguage(currentLocale())),
      gameMapName: (id) => gameNames.get(id),
    };
  });
  const session = openEditorSession(opensRestored(params) ? { ...opened, restored: true } : opened, {
    loweringRows,
    names,
    ground: mapGroundRows(ir),
    library,
    revision,
  });
  const addressed = new URLSearchParams(window.location.search);
  const { subMap, missing } = addressedSubMap(addressed, opened.model.subMaps.keys());
  if (missing) replaceEntryUrl(withSubMap(window.location.href, null));
  const notice = missing ? { text: words.subMaps.missing, undo: false } : null;
  const scopes = keptScopes<DrawnScope>(opened.model);
  let shown = false;
  try {
    const setup = { params, mapId, words, ir, session, listed, scopes, ...host };
    const showing = showMapView(setup, canvas, boot, { subMap, camera: null, notice, landing: null }, true);
    session.waitFor(showing.then(() => undefined));
    shown = await showing;
  } finally {
    if (!shown) {
      scopes.dispose();
      session.dispose();
    }
  }
  return shown;
}

/** A seed of its own for each new map, so each picture's map rises differently. */
const reliefSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;

/** The new map `request` asks for, titled in the editor's language with the name it gives or the
 *  default one, or why it does not open: a build that stamps no map, or a ground the content lacks. */
function newMap(request: NewMapRequest, ir: ContentIr, words: EditorMessages): OpenedMap | Unopened {
  const language = mapTextLanguage(currentLocale());
  const title = { [language]: request.name === '' ? words.shell.blankMap : request.name };
  try {
    return (
      openBlankMap({ ...request, title }, groundRulesOf(ir), language, reliefSeed()) ?? {
        model: null,
        why: 'unstamped',
      }
    );
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { model: null, why: 'missing', missing: [] };
  }
}
