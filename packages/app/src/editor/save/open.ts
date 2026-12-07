import type { Language } from '@open-northland/data';
import {
  type CopyStamp,
  copyAsEditorMap,
  copyLeavesOutSiege,
  type SaveStamp,
} from '@open-northland/editor/io';
import {
  type CellSize,
  type EditorDocumentDrop,
  type MapModel,
  openMapModel,
} from '@open-northland/editor/model';
import type { MapKind } from '@open-northland/editor/players';
import { blankMap, type GroundPlan, type GroundRules, pictureMap } from '@open-northland/editor/terrain';
import type { MapContentNames, MetaDocument } from '@open-northland/map-format';
import { DATA_PACK, GAME_VERSION } from '../../build-version.js';
import { findMapSource, servedMap as servedMapFiles } from '../../content/map-source/index.js';
import { shownMapsFolder } from '../library/maps-folder.js';
import type { LibraryDeps } from '../library/view.js';
import { loadMapDocuments, type MapLoad } from './documents.js';

const MILLISECONDS = /\.\d{3}Z$/;

/** The release of this build and the instant `now`, as a map's meta document stamps a save. */
export function saveStamp(now: number = Date.now()): SaveStamp {
  return { release: GAME_VERSION, at: new Date(now).toISOString().replace(MILLISECONDS, 'Z') };
}

/** A new identity for a copy made now, or null in a build that does not know its data pack, which
 *  every editor map names. */
export function copyStamp(): CopyStamp | null {
  return DATA_PACK === null ? null : { id: crypto.randomUUID(), made: saveStamp(), pack: DATA_PACK };
}

/** Map `mapId` read and checked on the page's thread, through the fetch its map source serves. */
export async function servedMap(mapId: string, content: MapContentNames): Promise<MapLoad> {
  const { fetch, editorDocument } = await servedMapFiles(mapId);
  return loadMapDocuments(mapId, content, fetch, editorDocument);
}

/** What the open map was made of, as its notice tells: a copy of a campaign mission, with sub-maps or
 *  without, or of any other map; `map` for a map the library holds too; `new` for a new map, made of
 *  nothing. */
export type CopyOf = 'map' | 'mission' | 'missionWithSubMaps' | 'new';

/** A map open in the editor, and whether the library holds it. */
export interface OpenedMap {
  readonly model: MapModel;
  /** False for a copy the editor made of another map, which no store holds until its first save. */
  readonly stored: boolean;
  readonly copyOf: CopyOf;
  /** A copy of a map with a siege, which the copy left out. */
  readonly siegeLeftOut?: true;
  /** The editor's document the store holds, which this build does not read, by why it was left out. */
  readonly editorDropped?: EditorDocumentDrop;
  /** A stored map without a picture of its own whose row names no terrain preview, as a restore leaves
   *  it: the editor stores one once its view shows the map. */
  readonly previewMissing?: true;
  /** A stored map a restore just wrote: the version it came from and the one kept before it already
   *  hold it, so its session keeps no version of its own. */
  readonly restored?: true;
  /** The store revision a stored map opened at: a store holding another the page did not write was
   *  changed by somebody else, unless it holds the documents of `storeKey`. */
  readonly storeRevision?: string;
  /** The `documentsKey` of the stored map's documents as it opened. */
  readonly storeKey?: string;
}

/** Why a map did not open: its documents are missing or are not a map's, with the files the store
 *  lacks by name, its texts must carry a language this build does not know, its documents take `bytes`,
 *  past what the game loads, or the build can stamp no copy of it. */
export type Unopened =
  | { readonly model: null; readonly why: 'missing'; readonly missing: readonly string[] }
  | { readonly model: null; readonly why: 'language'; readonly language: string }
  | { readonly model: null; readonly why: 'tooLarge'; readonly bytes: number }
  | { readonly model: null; readonly why: 'unstamped' };

/**
 * Opens map `mapId` for editing, its sub-maps with it. A map the editor saved opens as it is stored,
 * read by `loadSaved`, and a save writes over it. Any other map, one the game ships, the catalogue installed or the
 * player converted, is never written: it opens as a copy under the new id `newCopy` gives.
 */
export async function openMapForEditing(
  mapId: string,
  content: MapContentNames,
  newCopy: () => CopyStamp | null = copyStamp,
  loadSaved: (mapId: string) => Promise<MapLoad> = (id) => servedMap(id, content),
): Promise<OpenedMap | Unopened> {
  const source = await findMapSource(mapId);
  const loaded = source?.editor === true ? await loadSaved(mapId) : await servedMap(mapId, content);
  if (loaded.map === null) {
    const { language, missing, tooLarge } = loaded;
    if (tooLarge !== undefined) return { model: null, why: 'tooLarge', bytes: tooLarge };
    return language === undefined
      ? { model: null, why: 'missing', missing }
      : { model: null, why: 'language', language };
  }
  const { editor } = loaded;
  const map = { ...loaded.map, ...(editor?.kind === 'read' ? { editor: editor.document } : {}) };
  const dropped = editor?.kind === 'dropped' ? { editorDropped: editor.reason } : {};
  if (source?.editor === true) {
    const missing = map.meta.picture === undefined && source.entry.picture === undefined;
    const opened = source.local ?? source.catalog;
    return {
      model: openMapModel(map, loaded.assets),
      stored: true,
      copyOf: 'map',
      ...(opened === undefined ? {} : { storeRevision: opened.revision, storeKey: loaded.key }),
      ...dropped,
      ...(missing ? { previewMissing: true as const } : {}),
    };
  }
  const copy = newCopy();
  if (copy === null) return { model: null, why: 'unstamped' };
  const { meta } = map;
  const copyOf: CopyOf =
    meta.listing.campaignMission === undefined
      ? 'map'
      : meta.subMaps.length > 0
        ? 'missionWithSubMaps'
        : 'mission';
  const model = openMapModel(copyAsEditorMap(map, copy), loaded.assets);
  const siege = copyLeavesOutSiege(map) ? { siegeLeftOut: true as const } : {};
  return { model, stored: false, copyOf, ...siege, ...dropped };
}

/** How a map stands for the editor's open: `ready` where no zip in the desktop's maps folder holds it
 *  or one was unpacked into a folder of its own, else why the zip stayed where it lay. */
export type ZipOpening = 'ready' | 'changed' | 'full' | 'failed';

type ZipFolder = Pick<NonNullable<LibraryDeps['mapsFolder']>, 'scan' | 'unpack'>;

const heldInZip = async (mapId: string, folder: ZipFolder): Promise<boolean> =>
  (await folder.scan()).zips.has(mapId);

async function unpacked(mapId: string, folder: ZipFolder): Promise<ZipOpening> {
  const ended = await folder.unpack(mapId).catch(() => 'failed' as const);
  return ended === 'unpacked' ? 'ready' : ended;
}

/**
 * Unpacks map `mapId` into a folder of its own where the desktop's maps folder serves it from a zip,
 * as „Edytuj” does: the editor never opens a zip-held map, whose every save would answer `changed`.
 */
export async function unpackedForEditing(
  mapId: string,
  folder: ZipFolder | null = shownMapsFolder(),
): Promise<ZipOpening> {
  if (folder === null || !(await heldInZip(mapId, folder))) return 'ready';
  return unpacked(mapId, folder);
}

/** How an editor's address opens map `mapId`: as `unpackedForEditing` where it edits the map, and
 *  where it does not, `library` for a zip-held map, which plays in place and is never unpacked unasked. */
export async function editorOpening(
  mapId: string,
  editing: boolean,
  folder: ZipFolder | null = shownMapsFolder(),
): Promise<ZipOpening | 'library'> {
  if (folder === null || !(await heldInZip(mapId, folder))) return 'ready';
  return editing ? unpacked(mapId, folder) : 'library';
}

/** A new map's kind, size in cells, one material and title, or the ground of a picture in place of
 *  the one material. */
export interface BlankMapRequest {
  readonly kind: MapKind;
  readonly size: CellSize;
  readonly ground: string;
  readonly title: MetaDocument['title'];
  readonly picture?: GroundPlan;
}

/** The blank map `request` asks for, its texts in `language`, as a new map no store holds until its
 *  first save; null in a build that can stamp no map. A picture's map rises into the relief of
 *  `reliefSeed`. Throws a RangeError for a size, a ground or a picture's plan `plannedMap` refuses. */
export function openBlankMap(
  request: BlankMapRequest,
  rules: GroundRules,
  language: Language,
  reliefSeed: number,
  newMap: () => CopyStamp | null = copyStamp,
): OpenedMap | null {
  const stamp = newMap();
  if (stamp === null) return null;
  const { kind, size, ground, title, picture } = request;
  const maker = { stamp: { ...stamp, title }, language, kind };
  const map =
    picture === undefined
      ? blankMap(size, ground, rules, maker)
      : pictureMap(picture, rules, maker, reliefSeed);
  return { model: openMapModel(map), stored: false, copyOf: 'new' };
}
