import {
  BriefingDocument,
  type DocumentTexts,
  encodeTerrain,
  MAX_REVISION,
  type MapDocumentKind,
  MetaDocument,
  ScriptDocument,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  TerrainDocument,
  TextsDocument,
  writeMapDocument,
} from '@open-northland/data/map-format';
import {
  type DocumentRef,
  decodedTerrainOf,
  type MapContent,
  scopeOf,
  writeEditorDocument,
} from '../model/index.js';

type Identity = MetaDocument['identity'];

/** The revision a save writes over `identity`: one more, held at the format's highest. */
const nextRevision = (identity: Identity): number => Math.min(identity.revision + 1, MAX_REVISION);

/** A map's documents as its store serves them, in the shapes `MapFiles` carries them; a document the
 *  store lacks is absent. Its meta document holds the map's identity. */
export interface StoredMap {
  readonly documents: DocumentTexts<MapDocumentKind>;
  readonly subMaps: ReadonlyMap<string, DocumentTexts<SubMapDocumentKind>>;
  /** The editor's document of the map, where the store holds one. */
  readonly editor?: string | undefined;
  /** Set while the store holds the documents in an older map format and serves them lifted: a save
   *  over them writes every document, so the stored map is never in two formats. */
  readonly lifted?: true;
}

/** A save's time and the game release that made it. */
export type SaveStamp = NonNullable<Identity['saved']>;

/** One document a save writes, in canonical form. */
export type DocumentWrite = DocumentRef & { readonly text: string };

export interface DocumentsSave {
  /** Empty when the save writes nothing. */
  readonly writes: readonly DocumentWrite[];
  /** The map as its store holds it once the writes are done. */
  readonly stored: StoredMap;
}

/**
 * What saving `map` over `stored` writes. The `edited` documents are the candidates; of them, each
 * whose canonical text differs from the stored one is written, and then, where a document of the map
 * was, the meta document with the next revision and `stamp` as its saved time: the editor's document
 * alone changes no revision. A save whose candidates all equal the stored documents writes nothing
 * and keeps the revision, so an edit undone before the save costs no write. Only the
 * candidates are written out, a terrain through a pass over its lanes; over a `lifted` map a save
 * that writes anything writes every document. The identity is the stored meta document's: the
 * model's lends every other field.
 */
export function saveDocuments(
  map: MapContent,
  edited: Iterable<DocumentRef>,
  stored: StoredMap,
  stamp: SaveStamp,
): DocumentsSave {
  const writes: DocumentWrite[] = [];
  let metaEdited = false;
  let editor: DocumentWrite | null = null;
  for (const ref of edited) {
    if (ref.document === 'meta') {
      metaEdited = true;
      continue;
    }
    if (ref.document === 'editor') {
      const text = writeEditorDocument(map.editor);
      if (text !== stored.editor) editor = { subMap: null, document: 'editor', text };
      continue;
    }
    const text = scopeDocumentText(map, ref);
    if (text !== storedText(stored, ref)) writes.push({ ...ref, text });
  }
  const withEditor = (list: DocumentWrite[]): DocumentWrite[] => (editor === null ? list : [...list, editor]);
  const unchanged =
    writes.length === 0 && (!metaEdited || metaText(map, storedIdentity(stored)) === stored.documents.meta);
  if (unchanged) {
    const only = withEditor([]);
    return only.length === 0
      ? { writes: only, stored }
      : { writes: only, stored: storedAfter(stored, only, map) };
  }
  if (stored.lifted === true) return rewrittenDocuments(map, stored, stamp);
  const identity = storedIdentity(stored);
  const next = { ...identity, revision: nextRevision(identity), saved: stamp };
  writes.push({ subMap: null, document: 'meta', text: metaText(map, next) });
  const all = withEditor(writes);
  return { writes: all, stored: storedAfter(stored, all, map) };
}

/**
 * What the first save of `map` writes, into a store that holds nothing of it: every document, the
 * meta document with the map's own identity and `stamp` as its saved time.
 */
export function newMapDocuments(map: MapContent, stamp: SaveStamp): DocumentsSave {
  return everyDocument(map, { ...map.meta.identity, saved: stamp });
}

/** What a save writes that writes every document of `map` over `stored`: the meta document with the
 *  stored identity at its next revision and `stamp` as its saved time. */
export function rewrittenDocuments(map: MapContent, stored: StoredMap, stamp: SaveStamp): DocumentsSave {
  const identity = storedIdentity(stored);
  return everyDocument(map, { ...identity, revision: nextRevision(identity), saved: stamp });
}

/** Every document of `map` written out, the meta document under `identity`, and the editor's. */
function everyDocument(map: MapContent, identity: Identity): DocumentsSave {
  const writes: DocumentWrite[] = [];
  for (const { subMap } of [map.main, ...map.subMaps.values()]) {
    for (const document of SUB_MAP_DOCUMENTS) {
      writes.push({ subMap, document, text: scopeDocumentText(map, { subMap, document }) });
    }
  }
  writes.push({ subMap: null, document: 'meta', text: metaText(map, identity) });
  writes.push({ subMap: null, document: 'editor', text: writeEditorDocument(map.editor) });
  return { writes, stored: storedAfter({ documents: {}, subMaps: new Map() }, writes, map) };
}

type ScopeRef = Extract<DocumentRef, { readonly document: SubMapDocumentKind }>;

function scopeDocumentText(map: MapContent, { subMap, document }: ScopeRef): string {
  const scope = scopeOf(map, subMap);
  switch (document) {
    case 'terrain':
      return writeMapDocument(TerrainDocument, encodeTerrain(decodedTerrainOf(scope.terrain)));
    case 'script':
      return writeMapDocument(ScriptDocument, scope.script);
    case 'texts':
      return writeMapDocument(TextsDocument, scope.texts);
    case 'briefing':
      return writeMapDocument(BriefingDocument, scope.briefing);
  }
}

function metaText(map: MapContent, identity: Identity): string {
  return writeMapDocument(MetaDocument, { ...map.meta, identity });
}

function storedIdentity(stored: StoredMap): Identity {
  const text = stored.documents.meta;
  if (text === undefined) throw new Error('save: the store holds no meta document');
  return MetaDocument.parse(JSON.parse(text)).identity;
}

function storedText(stored: StoredMap, { subMap, document }: ScopeRef): string | undefined {
  return subMap === null ? stored.documents[document] : stored.subMaps.get(subMap)?.[document];
}

/** `stored` with `writes` in place and without the sub-maps `map` no longer holds. */
function storedAfter(stored: StoredMap, writes: readonly DocumentWrite[], map: MapContent): StoredMap {
  const documents: { [Kind in MapDocumentKind]?: string | undefined } = { ...stored.documents };
  const held: ReadonlySet<string> = new Set(map.subMaps.keys());
  const subMaps = new Map([...stored.subMaps].filter(([id]) => held.has(id)));
  let { editor } = stored;
  for (const write of writes) {
    if (write.document === 'editor') editor = write.text;
    else if (write.subMap === null) documents[write.document] = write.text;
    else subMaps.set(write.subMap, { ...subMaps.get(write.subMap), [write.document]: write.text });
  }
  return { documents, subMaps, ...(editor === undefined ? {} : { editor }) };
}
