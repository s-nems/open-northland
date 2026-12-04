import type { Language, MapsIndexEntry } from '@open-northland/data';
import { type AssetId, SubMapId } from '@open-northland/data';
import {
  assetIdOf,
  assetOfSuffix,
  assetSuffix,
  documentOfSuffix,
  editorDocumentSuffix,
  isMapFileSuffix,
  type LoweringRows,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  type MapAssetFile,
  type MapDocumentKind,
  type MapFileSuffix,
  MetaDocument,
  mapRulesFingerprint,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  subMapDocumentSuffix,
  textLanguages,
} from '@open-northland/map-format';
import { ownMapsIndexRow } from '@open-northland/map-import/index-entry';
import {
  type DocumentRef,
  decodedTerrainOf,
  type MapContent,
  type MapScopeModel,
  scopeOf,
} from '../model/index.js';
import {
  newMapDocuments,
  rewrittenDocuments,
  type SaveStamp,
  type StoredMap,
  saveDocuments,
  storedIdentity,
} from './save-documents.js';
import type { VersionName } from './versions.js';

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
  /** The version this save names (`identity.version`), given at the revision it writes. */
  readonly named?: VersionName;
  /** A revision other documents of the map already went out at, in a file the store never held: the
   *  save writes past it, so two contents never share a revision. */
  readonly taken?: number;
}

/**
 * What saving `map` over `last` writes, or null when it changes nothing in the store. A map the store
 * holds nothing of (`last` null) writes every document; any other writes the `edited` documents that
 * differ from the stored ones (`saveDocuments`), and over a map stored in an older format
 * (`StoredMap.lifted`) every document as soon as it writes anything. An asset is written once, when the
 * meta document lists it and the store lacks it, and leaves the store when the meta document lists it
 * no more; a listed asset nobody holds the bytes of is left out, and the map opens without it. The
 * rules fingerprint of all the map's scopes is read again only when a terrain or a script is written,
 * since it costs a pass over each terrain. A script the content cannot lower still saves, listed
 * without seats. A map without a picture of its own keeps a terrain preview, a picture file the meta
 * document does not list, which its row names as its picture until the author gives it one.
 */
export function saveMap(
  map: MapContent,
  edited: Iterable<DocumentRef>,
  last: SavedMap | null,
  deps: MapSaveDeps,
): MapSave | null {
  const documents =
    last === null
      ? newMapDocuments(map, deps.stamp, deps.named, deps.taken)
      : saveDocuments(map, edited, last.stored, deps.stamp, deps.named, deps.taken);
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
  if (documents.writes.length === 0 && assets.size === 0 && !dropped && !previewMoved) return null;
  // A save that writes only files still leaves no map in two formats.
  const { writes, stored } =
    documents.writes.length === 0 && last?.stored.lifted === true
      ? rewrittenDocuments(map, last.stored, deps.stamp, deps.named, deps.taken)
      : documents;
  const rules = writes.some(({ document }) => document === 'terrain' || document === 'script');
  const fingerprint =
    last === null || rules || relisted(map, last.stored) ? rulesFingerprint(map) : last.fingerprint;
  const stays = new Set([...listed, ...(preview === null ? [] : [preview.suffix])]);
  return {
    documents: new Map(writes.map((write) => [documentSuffix(write), write.text])),
    assets,
    suffixes: [...storedTexts(stored).keys(), ...stays],
    saved: { stored, assets: listed, fingerprint, ...(preview === null ? {} : { preview: preview.suffix }) },
    // The row names the version the stored identity holds, which a save writes and the model never.
    index: listingRow(
      map,
      { ...map.meta, identity: storedIdentity(stored) },
      fingerprint,
      deps.content,
      preview?.suffix ?? null,
    ),
    languages: textLanguages(map.main.texts),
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
    const place = documentOfSuffix(suffix);
    if (place === null) continue;
    if (place.subMap === null) documents[place.document] = text;
    else subMaps.set(place.subMap, { ...subMaps.get(place.subMap), [place.document]: text });
  }
  const editor = texts.get(editorDocumentSuffix(null));
  return { documents, subMaps, ...(editor === undefined ? {} : { editor }) };
}

/** The suffix one document of a map is stored under. */
function documentSuffix(ref: DocumentRef): MapFileSuffix {
  if (ref.document === 'editor') return editorDocumentSuffix(null);
  return ref.subMap === null
    ? MAP_DOCUMENT_SUFFIXES[ref.document]
    : subMapDocumentSuffix(ref.subMap, ref.document);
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
  if (stored.editor !== undefined) texts.set(editorDocumentSuffix(null), stored.editor);
  return texts;
}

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

/** The map's row as the game lists a player's own map, its terrain `preview` named as its picture
 *  where it has none of its own. */
function listingRow(
  map: MapContent,
  meta: MetaDocument,
  fingerprint: string,
  content: LoweringRows,
  preview: MapFileSuffix | null,
): MapsIndexEntry {
  return ownMapsIndexRow(
    {
      script: map.main.script,
      documents: { meta, texts: map.main.texts, briefing: map.main.briefing },
      content,
    },
    fingerprint,
    preview === null ? undefined : assetOfSuffix(preview)?.id,
  );
}
