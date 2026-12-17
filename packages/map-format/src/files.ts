import { ASSET_ID_HEX_DIGITS, type AssetId, MAX_SUB_MAPS, SubMapId } from '@open-northland/data';
import { ASSET_EXTENSIONS, type Asset, MAX_MAP_ASSETS } from './assets.js';
import { MAP_DOCUMENTS, type MapDocumentKind } from './header.js';
import type { MetaDocument } from './meta.js';
import type { ScriptDocument } from './script/document.js';
import type { DecodedTerrain } from './terrain/decoded.js';
import type { BriefingDocument } from './texts/briefing.js';
import type { TextsDocument } from './texts/document.js';

/** The most bytes the documents of a map and its sub-maps hold together, as UTF-8; it also bounds
 *  each document. More than a relay transfers: a map too large to send still plays locally. */
export const MAX_MAP_DOCUMENT_BYTES = 128 * 1024 * 1024;

/** The suffix of the editor's own document of a map after the map id, and of a sub-map's after its
 *  `.sub-<id>` stem. The game never reads it: no fingerprint, room or check but its size covers it. */
export const EDITOR_DOCUMENT_SUFFIX = '.editor.json';
/** The most bytes the editor's document of a map holds, as UTF-8. */
export const MAX_EDITOR_DOCUMENT_BYTES = 1024 * 1024;

/** The suffix the editor's document of the main map (`subMap` null) or of a sub-map is stored under. */
export function editorDocumentSuffix(subMap: SubMapId | null): MapFileSuffix {
  return subMap === null ? EDITOR_DOCUMENT_SUFFIX : `.sub-${subMap}${EDITOR_DOCUMENT_SUFFIX}`;
}

/** The documents a sub-map has of its own; the meta document is map-wide. */
export type SubMapDocumentKind = Exclude<MapDocumentKind, 'meta'>;
export const SUB_MAP_DOCUMENTS: readonly SubMapDocumentKind[] = MAP_DOCUMENTS.filter(
  (kind): kind is SubMapDocumentKind => kind !== 'meta',
);

/** The most files one map is stored as: its documents, each sub-map's and its assets. */
export const MAX_MAP_FILES = MAP_DOCUMENTS.length + MAX_SUB_MAPS * SUB_MAP_DOCUMENTS.length + MAX_MAP_ASSETS;

/** The JSON text of each document of one map or sub-map; a document its store lacks is absent. */
export type DocumentTexts<Kind extends MapDocumentKind> = { readonly [K in Kind]?: string | undefined };

/** One stored asset file: the type its file name gives it, and its bytes. */
export interface MapAssetFile {
  readonly type: Asset['type'];
  readonly bytes: Uint8Array;
}

interface CopyFiles {
  readonly documents: DocumentTexts<MapDocumentKind>;
  /** The text of the editor's document of the main map, where the copy holds one; the game checks its
   *  size alone. */
  readonly editor?: string | undefined;
  /** The asset files by asset id. Null when this read does not check them: they are checked when a
   *  map is installed and when a room delivers them, and a room copy too large to send has none. */
  readonly assets: ReadonlyMap<string, MapAssetFile> | null;
}

/**
 * The files of a map before any of them is trusted. A `whole` copy is what a store or a zip holds:
 * the documents of the map and of every sub-map it lists. A `room` copy is what a room sends a
 * joining player: the main map alone, since a network game starts no sub-map.
 */
export type MapFiles =
  | (CopyFiles & {
      readonly copy: 'whole';
      /** The documents of each sub-map, by sub-map id. */
      readonly subMaps: ReadonlyMap<string, DocumentTexts<SubMapDocumentKind>>;
    })
  | (CopyFiles & { readonly copy: 'room' });

/** The documents of the main map or of one sub-map, the terrain with its lanes decoded. */
export interface MapScope {
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument;
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
}

/** A map's documents as their schemas parse them. */
export interface MapDocuments {
  readonly meta: MetaDocument;
  readonly main: MapScope;
  /** In `meta.subMaps` order; empty for a room copy. */
  readonly subMaps: ReadonlyMap<SubMapId, MapScope>;
}

/** The suffix each document of a map is stored and served under, after the map id. */
export const MAP_DOCUMENT_SUFFIXES = {
  terrain: '.terrain.json',
  script: '.script.json',
  meta: '.meta.json',
  texts: '.texts.json',
  briefing: '.briefing.json',
} as const satisfies Record<MapDocumentKind, string>;
export type MapDocumentSuffix = (typeof MAP_DOCUMENT_SUFFIXES)[MapDocumentKind];

/** The name a sub-map's documents are stored and served under before their suffixes, the stem of
 *  `subMapDocumentSuffix`: `<mapId>.sub-<subMapId>`. A map id holds no dot, so it names no map. */
export function subMapStem(mapId: string, subMap: string): string {
  return `${mapId}.sub-${subMap}`;
}

/** The map a served stem belongs to: itself for a map's, the map first in a sub-map's `subMapStem`. */
export function mapIdOfStem(stem: string): string {
  const dot = stem.indexOf('.');
  return dot < 0 ? stem : stem.slice(0, dot);
}

const ASSET_TYPES = Object.keys(ASSET_EXTENSIONS) as Asset['type'][];
const ASSET_SUFFIX = new RegExp(`^\\.asset-([0-9a-f]{${ASSET_ID_HEX_DIGITS}})(\\.[a-z]+)$`);

/** The suffix an asset's file takes after the map id: `.asset-<id>`, then its type's extension. */
export function assetSuffix(asset: Pick<Asset, 'id' | 'type'>): string {
  return `.asset-${asset.id}${ASSET_EXTENSIONS[asset.type]}`;
}

/** The asset a file suffix names and the type its extension gives it, or null for any other suffix. */
export function assetOfSuffix(suffix: string): { readonly id: AssetId; readonly type: Asset['type'] } | null {
  const [, id, extension] = ASSET_SUFFIX.exec(suffix) ?? [];
  const type = ASSET_TYPES.find((candidate) => ASSET_EXTENSIONS[candidate] === extension);
  return id === undefined || type === undefined ? null : { id, type };
}

/** The suffix one document of a sub-map takes after the map id: `.sub-<subMapId>`, then the
 *  document's own suffix. */
export function subMapDocumentSuffix(subMap: SubMapId, kind: SubMapDocumentKind): `.sub-${string}` {
  return `.sub-${subMap}${MAP_DOCUMENT_SUFFIXES[kind]}`;
}
const SUB_MAP_SUFFIX = /^\.sub-([^.]+)(\..+)$/;

/** The sub-map and its document a file suffix names, or null for any other suffix. */
export function subMapDocumentOfSuffix(
  suffix: string,
): { readonly subMap: SubMapId; readonly document: SubMapDocumentKind } | null {
  const [, subMap, rest] = SUB_MAP_SUFFIX.exec(suffix) ?? [];
  const id = SubMapId.safeParse(subMap);
  const document = SUB_MAP_DOCUMENTS.find((kind) => MAP_DOCUMENT_SUFFIXES[kind] === rest);
  return id.success && document !== undefined ? { subMap: id.data, document } : null;
}

/**
 * What follows the map id in the name of one file a store holds of a map. The syntax is the same in
 * every format version, so a store keeps and hands back the files of a map of any version, whatever
 * documents and asset types that version has:
 * - a document, `.json` or `.<name>.json`, of the map, or after `.sub-<id>` of a sub-map;
 * - an asset, `.asset-<16 hex digits>.<extension>`.
 * A name is a lower-case letter and up to 31 more letters, digits or hyphens, a sub-map id up to 32
 * letters, digits or hyphens, an extension up to 8 letters or digits.
 */
export type MapFileSuffix = `.${string}`;
const STORED_NAME = '[a-z][a-z0-9-]{0,31}';
const STORED_DOCUMENT = new RegExp(`^(?:\\.sub-[a-z0-9-]{1,32})?(?:\\.${STORED_NAME})?\\.json$`);
const STORED_ASSET = new RegExp(`^\\.asset-[0-9a-f]{${ASSET_ID_HEX_DIGITS}}\\.[a-z0-9]{1,8}$`);

/** The syntax of what follows the map id in a stored file's name, by the kind of file it names. */
export const MAP_FILE_PATTERNS = {
  document: STORED_DOCUMENT,
  asset: STORED_ASSET,
} as const satisfies Readonly<Record<string, RegExp>>;

/** The most files a store keeps of one map of any format version: several times what this version
 *  holds at its caps (`MAX_MAP_FILES`). */
export const MAX_STORED_MAP_FILES = 8192;

/** Whether `value` names a file a store holds of a map, by the syntax every format version keeps;
 *  which document or asset of this version it is, if any, `documentOfSuffix` and `assetOfSuffix` say. */
export function isMapFileSuffix(value: unknown): value is MapFileSuffix {
  return typeof value === 'string' && storedFileKind(value) !== null;
}

/** Whether `suffix` names a document or an asset by the syntax every format version keeps, or null
 *  for neither. */
export function storedFileKind(suffix: string): keyof typeof MAP_FILE_PATTERNS | null {
  if (STORED_DOCUMENT.test(suffix)) return 'document';
  return STORED_ASSET.test(suffix) ? 'asset' : null;
}

/** Which of a map's stored files a read takes: all, or the documents without the assets. */
export type MapPart = 'whole' | 'documents';

export const mapPartHolds = (part: MapPart, suffix: string): boolean =>
  part === 'whole' || storedFileKind(suffix) === 'document';

/** The document of the main map (`subMap` null) or of a sub-map that `suffix` is stored under, or
 *  null for any other suffix. */
export function documentOfSuffix(
  suffix: string,
): { readonly subMap: SubMapId | null; readonly document: MapDocumentKind } | null {
  const document = MAP_DOCUMENTS.find((kind) => MAP_DOCUMENT_SUFFIXES[kind] === suffix);
  return document === undefined ? subMapDocumentOfSuffix(suffix) : { subMap: null, document };
}

/** The document texts of a whole map, its sub-maps' and the editor's among them, before any of them
 *  is trusted. */
export type StoredDocuments = Omit<Extract<MapFiles, { readonly copy: 'whole' }>, 'copy' | 'assets'>;

/** The documents of a stored map from their texts by suffix, as a store serves them or a map's zip
 *  holds them; a suffix that names no document is passed over. */
export function storedMapOf(texts: ReadonlyMap<MapFileSuffix, string>): StoredDocuments {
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
