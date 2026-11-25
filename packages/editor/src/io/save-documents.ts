import {
  BriefingDocument,
  type DocumentTexts,
  encodeTerrain,
  type MapDocumentKind,
  type MapDocuments,
  MetaDocument,
  ScriptDocument,
  StringsDocument,
  type SubMapDocumentKind,
  TerrainDocument,
  writeMapDocument,
} from '@open-northland/data/map-format';
import type { DocumentRef } from '../model/index.js';

type Identity = MetaDocument['identity'];

/** A map as its store holds it: each document's text, in the shapes `MapFiles` carries them, and the
 *  identity its meta document holds. A document the store lacks is absent. */
export interface StoredMap {
  readonly documents: DocumentTexts<MapDocumentKind>;
  readonly subMaps: ReadonlyMap<string, DocumentTexts<SubMapDocumentKind>>;
  readonly identity: Identity;
}

/** A save's time and the game release that made it. */
export type SaveStamp = Identity['saved'];

/** One document a save writes, in canonical form. */
export type DocumentWrite = DocumentRef & { readonly text: string };

export interface DocumentsSave {
  /** Empty when the save writes nothing. */
  readonly writes: readonly DocumentWrite[];
  /** The map as its store holds it once the writes are done. */
  readonly stored: StoredMap;
}

/**
 * What saving `map` over `stored` writes: each `edited` document whose canonical text differs from
 * the stored one, and then the meta document with the next revision and `stamp` as its saved time.
 * A save whose documents all equal the stored ones writes nothing and keeps the revision, so an edit
 * undone before the save costs no write. The identity is the store's: the model's meta document lends
 * every other field.
 */
export function saveDocuments(
  map: MapDocuments,
  edited: Iterable<DocumentRef>,
  stored: StoredMap,
  stamp: SaveStamp,
): DocumentsSave {
  const writes: DocumentWrite[] = [];
  let metaEdited = false;
  for (const ref of edited) {
    if (ref.document === 'meta') {
      metaEdited = true;
      continue;
    }
    const text = scopeDocumentText(map, ref);
    if (text !== storedText(stored, ref)) writes.push({ ...ref, text });
  }
  const metaChanged = metaEdited && metaText(map, stored.identity) !== stored.documents.meta;
  if (writes.length === 0 && !metaChanged) return { writes, stored };
  const identity = { ...stored.identity, revision: stored.identity.revision + 1, saved: stamp };
  writes.push({ subMap: null, document: 'meta', text: metaText(map, identity) });
  return { writes, stored: storedAfter(stored, writes, identity) };
}

type ScopeRef = Extract<DocumentRef, { readonly document: SubMapDocumentKind }>;

function scopeDocumentText(map: MapDocuments, { subMap, document }: ScopeRef): string {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  if (scope === undefined) throw new Error(`save: the map has no sub-map ${subMap}`);
  switch (document) {
    case 'terrain':
      return writeMapDocument(TerrainDocument, encodeTerrain(scope.terrain));
    case 'script':
      return writeMapDocument(ScriptDocument, scope.script);
    case 'strings':
      return writeMapDocument(StringsDocument, scope.strings);
    case 'briefing':
      return writeMapDocument(BriefingDocument, scope.briefing);
  }
}

function metaText(map: MapDocuments, identity: Identity): string {
  return writeMapDocument(MetaDocument, { ...map.meta, identity });
}

function storedText(stored: StoredMap, { subMap, document }: ScopeRef): string | undefined {
  return subMap === null ? stored.documents[document] : stored.subMaps.get(subMap)?.[document];
}

function storedAfter(stored: StoredMap, writes: readonly DocumentWrite[], identity: Identity): StoredMap {
  const documents: { [Kind in MapDocumentKind]?: string | undefined } = { ...stored.documents };
  const subMaps = new Map(stored.subMaps);
  for (const { subMap, document, text } of writes) {
    if (subMap === null) documents[document] = text;
    else subMaps.set(subMap, { ...subMaps.get(subMap), [document]: text });
  }
  return { documents, subMaps, identity };
}
