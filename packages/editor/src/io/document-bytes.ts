import type { SubMapId } from '@open-northland/data';
import {
  MAX_MAP_DOCUMENT_BYTES,
  type MapScope,
  type MetaDocument,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
} from '@open-northland/map-format';
import {
  type DocumentRef,
  decodedTerrainOf,
  type MapModel,
  type MapScopeModel,
  utf8Bytes,
} from '../model/index.js';
import { metaDocumentText, terrainText, valueDocumentText } from './save-documents.js';

/** The size of a map's documents as a save writes them, in UTF-8 bytes. */
export interface MapBytes {
  /** All of them, which the game's loader holds to `MAX_MAP_DOCUMENT_BYTES`. */
  readonly total: number;
  readonly meta: number;
  /** The four documents of the main map (null) or of a sub-map. */
  scope(subMap: SubMapId | null): number;
}

/** What the last measure of a model found: each document's size by `keyOf`, as of its `generation`. */
interface Measured {
  readonly generation: number;
  readonly bytes: ReadonlyMap<string, number>;
}

const measures = new WeakMap<MapModel, Measured>();

const keyOf = ({ subMap, document }: DocumentRef): string => `${subMap ?? ''}/${document}`;

const META: DocumentRef = { subMap: null, document: 'meta' };

function scopeText(scope: MapScopeModel | MapScope, document: SubMapDocumentKind): string {
  if (document !== 'terrain') return valueDocumentText(scope, document);
  return terrainText('subMap' in scope ? decodedTerrainOf(scope.terrain) : scope.terrain);
}

/**
 * The size of `model`'s documents as a save writes them, the editor's own left out as the loader
 * leaves it out. A measure writes only the documents edited since the model's last, so the first
 * costs a whole save's writing and a later one the documents changed since.
 */
export function mapBytes(model: MapModel): MapBytes {
  const last = measures.get(model);
  const edited = new Set(last === undefined ? [] : model.edited(last.generation).map(keyOf));
  const bytes = new Map<string, number>();
  const count = (ref: DocumentRef, text: () => string): void => {
    const key = keyOf(ref);
    const known = edited.has(key) ? undefined : last?.bytes.get(key);
    bytes.set(key, known ?? utf8Bytes(text()));
  };
  count(META, () => metaDocumentText(model.meta));
  for (const scope of [model.main, ...model.subMaps.values()]) {
    for (const document of SUB_MAP_DOCUMENTS)
      count({ subMap: scope.subMap, document }, () => scopeText(scope, document));
  }
  measures.set(model, { generation: model.generation, bytes });
  const of = (ref: DocumentRef): number => bytes.get(keyOf(ref)) ?? 0;
  let total = 0;
  for (const size of bytes.values()) total += size;
  return {
    total,
    meta: of(META),
    scope: (subMap) => SUB_MAP_DOCUMENTS.reduce((sum, document) => sum + of({ subMap, document }), 0),
  };
}

/** The size of a scope's four documents, its terrain as the format decodes it, as a save writes them. */
export const scopeBytes = (scope: MapScope): number =>
  SUB_MAP_DOCUMENTS.reduce((total, document) => total + utf8Bytes(scopeText(scope, document)), 0);

/** The size of a meta document as a save writes it. */
export const metaBytes = (meta: MetaDocument): number => utf8Bytes(metaDocumentText(meta));

/** Whether a change that takes a map's documents from `before` bytes to `after` leaves a map the
 *  game's loader refuses: one past its cap that grew. A map past it already may still shrink. */
export const growsPastCap = (before: number, after: number): boolean =>
  after > MAX_MAP_DOCUMENT_BYTES && after > before;
