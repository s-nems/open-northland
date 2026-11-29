import type { Language, MapsIndexEntry } from '@open-northland/data';
import {
  type AssetId,
  assetIdOf,
  assetOfSuffix,
  assetSuffix,
  isMapFileSuffix,
  type LoweringRows,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  type MapAssetFile,
  type MapDocumentKind,
  type MapFileSuffix,
  MetaDocument,
  mapRulesFingerprint,
  ScriptNotLowered,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  SubMapId,
  subMapDocumentOfSuffix,
  subMapDocumentSuffix,
  textLanguages,
} from '@open-northland/data/map-format';
import {
  draftMapsIndexRow,
  type MapsIndexRowSource,
  mapsIndexRow,
} from '@open-northland/map-import/index-entry';
import {
  type DocumentRef,
  decodedTerrainOf,
  type MapContent,
  type MapScopeModel,
  scopeOf,
} from '../model/index.js';
import { newMapDocuments, type SaveStamp, type StoredMap, saveDocuments } from './save-documents.js';

/** A map as its store holds it between two saves. */
export interface SavedMap {
  readonly stored: StoredMap;
  /** The suffixes of the asset files the store holds. */
  readonly assets: ReadonlySet<MapFileSuffix>;
  /** The rules fingerprint of the stored terrains and scripts, the sub-maps' with the main map's. */
  readonly fingerprint: string;
  /** The suffix of the stored terrain preview; absent without one. */
  readonly preview?: MapFileSuffix;
}

/** One save of a map, as a store takes it. */
export interface MapSave {
  /** The documents the save writes, in canonical form, by the suffix each is stored under. */
  readonly documents: ReadonlyMap<MapFileSuffix, string>;
  /** The assets it writes: those the meta document lists and the store lacks. */
  readonly assets: ReadonlyMap<MapFileSuffix, Uint8Array>;
  /** Every file the map has once the save is written; the store drops any other. */
  readonly suffixes: readonly MapFileSuffix[];
  /** The map once the save is written. */
  readonly saved: SavedMap;
  /** The map's row in the game's lists. */
  readonly index: MapsIndexEntry;
  /** The languages the map has texts in. */
  readonly languages: readonly Language[];
}

export interface MapSaveDeps {
  readonly stamp: SaveStamp;
  /** The bytes of an asset the map lists, or undefined when nobody holds them. */
  readonly assetFile: (id: AssetId) => MapAssetFile | undefined;
  /** The content rows the game lowers the script through, which name the row's seats. */
  readonly content: LoweringRows;
  /** A picture of the main map's terrain, which the game's lists show for a map without a picture of
   *  its own; absent to keep the stored one. */
  readonly preview?: MapAssetFile;
}

/**
 * What saving `map` over `last` writes, or null when it changes nothing in the store. A map the
 * store holds nothing of (`last` null) writes every document; any other writes the `edited`
 * documents that differ from the stored ones (`saveDocuments`). An asset is written once, when the
 * meta document lists it and the store lacks it, and leaves the store when the meta document lists
 * it no more; a listed asset nobody holds the bytes of is left out, and the map opens without it.
 * The rules fingerprint, the main map's and every sub-map's together, is read again only when a
 * terrain or a script of any of them is written, since it costs a pass over each terrain. A script the content cannot lower still saves, listed without seats.
 * A map without a picture of its own keeps a terrain preview, a picture file the meta document does
 * not list, which its row names as its picture; the map loses it once the author gives it one.
 */
export function saveMap(
  map: MapContent,
  edited: Iterable<DocumentRef>,
  last: SavedMap | null,
  deps: MapSaveDeps,
): MapSave | null {
  const { writes, stored } =
    last === null ? newMapDocuments(map, deps.stamp) : saveDocuments(map, edited, last.stored, deps.stamp);
  const kept = new Set<MapFileSuffix>();
  const assets = new Map<MapFileSuffix, Uint8Array>();
  for (const asset of map.meta.assets) {
    const suffix = assetSuffix(asset);
    if (!isMapFileSuffix(suffix)) throw new Error(`save: ${suffix} names no asset file`);
    if (last?.assets.has(suffix) === true) kept.add(suffix);
    else {
      const bytes = deps.assetFile(asset.id)?.bytes;
      if (bytes !== undefined) assets.set(suffix, bytes);
    }
  }
  const dropped = last !== null && [...last.assets].some((suffix) => !kept.has(suffix));
  const listed = new Set([...kept, ...assets.keys()]);
  const preview = previewOf(map, last, deps.preview);
  const previewMoved = preview?.suffix !== last?.preview;
  if (preview?.bytes !== undefined && previewMoved && !listed.has(preview.suffix))
    assets.set(preview.suffix, preview.bytes);
  if (writes.length === 0 && assets.size === 0 && !dropped && !previewMoved) return null;
  const rules = writes.some(({ document }) => document === 'terrain' || document === 'script');
  const fingerprint =
    last === null || rules || relisted(map, last.stored) ? rulesFingerprint(map) : last.fingerprint;
  const stays = new Set([...listed, ...(preview === null ? [] : [preview.suffix])]);
  return {
    documents: new Map(writes.map((write) => [documentSuffix(write), write.text])),
    assets,
    suffixes: [...storedTexts(stored).keys(), ...stays],
    saved: { stored, assets: listed, fingerprint, ...(preview === null ? {} : { preview: preview.suffix }) },
    index: listingRow(map, fingerprint, deps.content, preview?.suffix ?? null),
    languages: textLanguages(map.main.strings),
  };
}

/** The terrain preview a save leaves the map: the one the save brings, else the stored one; none for
 *  a map with a picture of its own. Only a preview the save brings has its bytes. */
function previewOf(
  map: MapContent,
  last: SavedMap | null,
  brought: MapAssetFile | undefined,
): { readonly suffix: MapFileSuffix; readonly bytes?: Uint8Array } | null {
  if (map.meta.picture !== undefined) return null;
  if (brought === undefined) return last?.preview === undefined ? null : { suffix: last.preview };
  const suffix = assetSuffix({ id: assetIdOf(brought.bytes), type: brought.type });
  if (!isMapFileSuffix(suffix)) throw new Error(`save: ${suffix} names no asset file`);
  return { suffix, bytes: brought.bytes };
}

/** The documents of a stored map from their texts by suffix, as a store serves them; a suffix that
 *  names no document is passed over. */
export function storedMapOf(texts: ReadonlyMap<MapFileSuffix, string>): StoredMap {
  const documents: { [Kind in MapDocumentKind]?: string } = {};
  const subMaps = new Map<string, { [Kind in SubMapDocumentKind]?: string }>();
  for (const [suffix, text] of texts) {
    const place = DOCUMENT_OF_SUFFIX.get(suffix) ?? subMapDocumentOfSuffix(suffix);
    if (place === null) continue;
    if (place.subMap === null) documents[place.document] = text;
    else subMaps.set(place.subMap, { ...subMaps.get(place.subMap), [place.document]: text });
  }
  return { documents, subMaps };
}

/** The suffix one document of a map is stored under. */
function documentSuffix({ subMap, document }: DocumentRef): MapFileSuffix {
  return subMap === null ? MAP_DOCUMENT_SUFFIXES[document] : subMapDocumentSuffix(subMap, document);
}

/** The texts of a stored map's documents by the suffix each is stored under, the main map's first:
 *  what `storedMapOf` reads back. */
export function storedTexts(stored: StoredMap): Map<MapFileSuffix, string> {
  const texts = new Map<MapFileSuffix, string>();
  for (const kind of MAP_DOCUMENTS) {
    const text = stored.documents[kind];
    if (text !== undefined) texts.set(MAP_DOCUMENT_SUFFIXES[kind], text);
  }
  for (const [subMap, documents] of stored.subMaps) {
    for (const kind of SUB_MAP_DOCUMENTS) {
      const text = documents[kind];
      if (text !== undefined) texts.set(subMapDocumentSuffix(SubMapId.parse(subMap), kind), text);
    }
  }
  return texts;
}

const DOCUMENT_OF_SUFFIX: ReadonlyMap<string, DocumentRef> = new Map(
  MAP_DOCUMENTS.map((document) => [MAP_DOCUMENT_SUFFIXES[document], { subMap: null, document }]),
);

/** Whether `map` lists other sub-maps, or in another order, than the meta document `stored` holds:
 *  the order numbers them in the rules fingerprint. */
function relisted(map: MapContent, stored: StoredMap): boolean {
  const text = stored.documents.meta;
  if (text === undefined) return true;
  const listed = MetaDocument.parse(JSON.parse(text)).subMaps;
  return (
    listed.length !== map.meta.subMaps.length || listed.some(({ id }, at) => map.meta.subMaps[at]?.id !== id)
  );
}

/** The rules fingerprint of the map as the model holds it, its sub-maps in the meta document's
 *  order, which numbers them: a pass over every terrain. */
function rulesFingerprint(map: MapContent): string {
  const rules = ({ terrain, script }: MapScopeModel) => ({ terrain: decodedTerrainOf(terrain), script });
  return mapRulesFingerprint(
    rules(map.main),
    map.meta.subMaps.map(({ id }) => ({ id, ...rules(scopeOf(map, id)) })),
  );
}

/** The map's row as the game lists a player's own map; a draft's when the content cannot lower its
 *  script. It is one map with its own sub-maps, not a joined one; a map without a picture of its own
 *  names its terrain `preview` as its picture, in place of the minimap a shipped map has. */
function listingRow(
  map: MapContent,
  fingerprint: string,
  content: LoweringRows,
  preview: MapFileSuffix | null,
): MapsIndexEntry {
  const source: MapsIndexRowSource = {
    provenance: { kind: 'user', folder: map.meta.identity.id },
    script: map.main.script,
    documents: { meta: map.meta, strings: map.main.strings, briefing: map.main.briefing },
    content,
    minimap: false,
  };
  const row = (): MapsIndexEntry => {
    try {
      return mapsIndexRow(source, fingerprint);
    } catch (error) {
      if (!(error instanceof ScriptNotLowered)) throw error;
      return draftMapsIndexRow(source, fingerprint);
    }
  };
  const picture = preview === null ? undefined : assetOfSuffix(preview)?.id;
  return picture === undefined ? row() : { ...row(), picture };
}
