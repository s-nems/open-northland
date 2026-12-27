import type { LocalMapInput } from '@open-northland/content/local-import/input';
import { pickedBytes } from '@open-northland/content/local-import/picked-bytes';
import { refusalText } from '@open-northland/content/map/refusal-text';
import { localizedMapText } from '@open-northland/content/map/strings';
import type { MapTextLanguage } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import { formatMessage } from '@open-northland/i18n';
import type { MetaDocument } from '@open-northland/map-format';
import { mapFormatFileOf, mapsAmong } from '@open-northland/map-import/input';
import {
  detectArchiveFormat,
  MAX_MAP_ZIP_BYTES,
  type MapZipRefusal,
  pickedFolderZip,
} from '@open-northland/map-import/map-zip';
import { type EditorMessages, joinSentences } from '../i18n/index.js';
import type { LibraryClient } from '../library/client.js';
import type { HeldMap, ImportedMap, ImportWay } from '../library/protocol.js';
import { shownMapText } from '../shell/map-text.js';
import { askAboutHeld } from './held-dialog.js';
import { openMapRar } from './rar/open.js';
import { importFailureText } from './refusal.js';

/** How reading a map in the map format from a picked file or folder ended. */
export type OwnMapLoad =
  | { readonly kind: 'stored'; readonly map: ImportedMap }
  /** The file replaced the map open in the editor. */
  | { readonly kind: 'replacedOpen'; readonly mapId: string }
  /** The library holds the same map; the author goes to it. */
  | { readonly kind: 'openHeld'; readonly held: HeldMap }
  | { readonly kind: 'cancelled' }
  /** The input holds no map in the map format. */
  | { readonly kind: 'noMap' }
  | { readonly kind: 'refused'; readonly reason: string };

export interface OwnMapDeps {
  readonly words: EditorMessages;
  readonly worker: Pick<LibraryClient, 'importZip'>;
  /** The titles a copy keeps clear of. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  readonly tag: string;
  readonly language: MapTextLanguage;
  /** The interface scale the question about a held map opens at. */
  readonly scale: () => number;
  /** The id of the map open in the editor; null where none is. */
  readonly openMapId: () => string | null;
  /** Saves what the open map holds unsaved, before a file replaces it; false when that save failed. */
  readonly saveOpenMap: () => Promise<boolean>;
  /** Told once the library starts to take the map, after which nothing is cancelled. */
  readonly saving: () => void;
}

/** The zip the library reads a picked map in the map format as, or why there is none. */
export type OwnMapZip = Blob | 'severalInFolder' | MapZipRefusal;

/** As many of a file's first bytes as tell a zip and a RAR apart from any other file. */
const ARCHIVE_HEAD_BYTES = 8;

async function archiveZip(file: Blob, signal: AbortSignal): Promise<OwnMapZip> {
  if (file.size > MAX_MAP_ZIP_BYTES) return 'noMap';
  const format = detectArchiveFormat(await pickedBytes(file.slice(0, ARCHIVE_HEAD_BYTES)));
  if (format === 'zip') return file;
  if (format !== 'rar') return 'noMap';
  const read = await openMapRar(file, signal);
  return read.ok ? new Blob([read.zip]) : read.refusal;
}

/** The zip `input` is read as: a zip itself, or the map of a RAR or a folder. A folder is judged by its
 *  names and sizes before a file of it is read, as an author may pick the folder of all their maps. */
export async function ownMapZip(input: LocalMapInput, signal: AbortSignal): Promise<OwnMapZip> {
  if (input.kind === 'archive') return archiveZip(input.file, signal);
  const own = input.files.flatMap((item) => {
    const named = mapFormatFileOf(item.path);
    return named === null ? [] : [{ ...item, ...named }];
  });
  const [map, ...others] = mapsAmong(own);
  if (map === undefined) return 'noMap';
  if (others.length > 0) return 'severalInFolder';
  const ofMap = own.filter((item) => item.mapId === map.mapId && item.folder === map.folder);
  if (ofMap.reduce((sum, { file }) => sum + file.size, 0) > MAX_MAP_ZIP_BYTES) return 'tooLarge';
  const files = new Map<string, Uint8Array>();
  for (const { path, file } of ofMap) files.set(path, await pickedBytes(file));
  return new Blob([pickedFolderZip(files)]);
}

/**
 * Reads the map of `zip` (`ownMapZip`) into the library in its worker. It keeps the map's id, and a map the library holds under that id is asked about first
 * (`askAboutHeld`); `copy` is its identity when it goes in as a copy. `signal` stops it until the
 * library takes the map; `ended` tells that its owner is gone.
 */
export async function loadOwnMap(
  zip: OwnMapZip,
  copy: CopyStamp,
  deps: OwnMapDeps,
  signal: AbortSignal,
  ended: () => boolean,
): Promise<OwnMapLoad> {
  const { words } = deps;
  const own = words.mapFile;
  const refused = (reason: string): OwnMapLoad => ({ kind: 'refused', reason });
  if (zip === 'noMap') return { kind: 'noMap' };
  if (zip === 'severalInFolder') return refused(own.refusal.severalInFolder);
  if (typeof zip === 'string') return refused(importFailureText({ kind: 'zip', refusal: zip }, own));
  const taken = await deps.takenTitles();
  signal.throwIfAborted();
  deps.saving();
  const read = (way: ImportWay) => deps.worker.importZip(zip, way, copy, taken);
  const keepingId: ImportWay = { kind: 'own', open: deps.openMapId() };
  let outcome = await read(keepingId);
  if (outcome.kind === 'held' && outcome.held.mapId === deps.openMapId()) {
    // The question compares the file with the open map as the author sees it, saved.
    if (!(await deps.saveOpenMap())) return refused(own.refusal.openNotSaved);
    outcome = await read(keepingId);
  }
  if (outcome.kind === 'held') {
    if (ended()) return { kind: 'cancelled' };
    const { held } = outcome;
    const open = held.mapId === deps.openMapId();
    const choice = await askAboutHeld({
      words,
      scale: deps.scale(),
      held,
      open,
      tag: deps.tag,
      language: deps.language,
    });
    if (ended()) return { kind: 'cancelled' };
    switch (choice) {
      case 'cancel':
        return { kind: 'cancelled' };
      case 'open':
        return { kind: 'openHeld', held };
      case 'keepBoth':
        outcome = await read({ kind: 'copy' });
        break;
      case 'replace':
        outcome = await read({ kind: 'replace', over: held.revision });
        if (outcome.kind === 'imported' && open) return { kind: 'replacedOpen', mapId: held.mapId };
    }
  }
  if (outcome.kind === 'imported') return { kind: 'stored', map: outcome.map };
  if (outcome.kind === 'held') return refused(own.refusal.changed);
  if (outcome.failure.kind === 'zip' && outcome.failure.refusal === 'noMap') return { kind: 'noMap' };
  return refused(importFailureText(outcome.failure, own));
}

/** What the library took, in the author's words: the map's name, whether it replaced a map or took a
 *  copy's name, and why it is a draft. */
export function storedMapText(map: ImportedMap, words: EditorMessages, language: MapTextLanguage): string {
  const own = words.mapFile;
  const title = localizedMapText(map.title, language);
  const name = title === undefined ? words.library.unnamed : shownMapText(title);
  const said = map.replaced ? own.replaced : map.renamed ? own.loadedRenamed : own.loaded;
  return joinSentences(words.shell, [
    formatMessage(said, { name }),
    ...(map.refused === null ? [] : [formatMessage(own.draft, { reason: refusalText(map.refused) })]),
  ]);
}
