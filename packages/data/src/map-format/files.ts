import type { Asset } from './assets.js';
import type { BriefingDocument } from './briefing.js';
import type { MapDocumentKind } from './header.js';
import type { SubMapId } from './ids.js';
import type { MetaDocument } from './meta.js';
import type { ScriptDocument } from './script.js';
import type { StringsDocument } from './strings.js';
import type { DecodedTerrain } from './terrain-lanes.js';

/** The most bytes the documents of a map and its sub-maps hold together, as UTF-8; it also bounds
 *  each document. */
export const MAX_MAP_DOCUMENT_BYTES = 64 * 1024 * 1024;

/** The documents a sub-map has of its own; the meta document is map-wide. */
export type SubMapDocumentKind = Exclude<MapDocumentKind, 'meta'>;

/** The JSON text of each document of one map or sub-map; a document its store lacks is absent. */
export type DocumentTexts<Kind extends MapDocumentKind> = { readonly [K in Kind]?: string | undefined };

/** One stored asset file: the type its file name gives it, and its bytes. */
export interface MapAssetFile {
  readonly type: Asset['type'];
  readonly bytes: Uint8Array;
}

/** The files of a map as a store, a zip or a room holds them, before any of them is trusted. */
export interface MapFiles {
  readonly documents: DocumentTexts<MapDocumentKind>;
  /** The documents of each sub-map, by sub-map id. */
  readonly subMaps: ReadonlyMap<string, DocumentTexts<SubMapDocumentKind>>;
  /** The asset files by asset id; null for a copy a room sent without its assets. */
  readonly assets: ReadonlyMap<string, MapAssetFile> | null;
}

/** The documents of the main map or of one sub-map, the terrain with its lanes decoded. */
export interface MapScope {
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument;
  readonly strings: StringsDocument;
  readonly briefing: BriefingDocument;
}

/** A map's documents as their schemas parse them. */
export interface MapDocuments {
  readonly meta: MetaDocument;
  readonly main: MapScope;
  /** In `meta.subMaps` order. */
  readonly subMaps: ReadonlyMap<SubMapId, MapScope>;
}
