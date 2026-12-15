import {
  BriefingDocument,
  type DecodedTerrain,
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
} from '@open-northland/map-format';
import {
  type DocumentRef,
  decodedTerrainOf,
  type EditorTerrain,
  type MapContent,
  type ScopeDocuments,
  scopeOf,
  writeEditorDocument,
} from '../model/index.js';
import { namesUnchanged, type VersionName } from './versions.js';

type Identity = MetaDocument['identity'];

/** The revision a save writes over `identity`: one more, or one past `taken` where that is higher,
 *  held at the format's highest. */
const nextRevision = (identity: Identity, taken = 0): number =>
  Math.min(Math.max(identity.revision, taken) + 1, MAX_REVISION);

/** The identity a save writes over `identity`: the next revision past `taken`, saved at `stamp`, and
 *  with `named` the version named at that revision; without one the version `identity` names stays. */
function identityAfter(
  identity: Identity,
  stamp: SaveStamp,
  named: VersionName | undefined,
  taken: number | undefined,
): Identity {
  const revision = nextRevision(identity, taken);
  return {
    ...identity,
    revision,
    saved: stamp,
    ...(named === undefined ? {} : { version: { ...named, revision } }),
  };
}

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

/** A terrain as `encodeTerrain` writes it, encoded once per terrain object. A model's lanes change in
 *  place, so over a model one holds for a single save; over a copy that gives a scope a new terrain
 *  object on every change of it (`changed`), one holds across saves. */
export type TerrainEncodings = (terrain: EditorTerrain) => TerrainDocument;

export function terrainEncodings(): TerrainEncodings {
  const encoded = new WeakMap<EditorTerrain, TerrainDocument>();
  return (terrain) => {
    const known = encoded.get(terrain);
    if (known !== undefined) return known;
    const document = encodeTerrain(decodedTerrainOf(terrain));
    encoded.set(terrain, document);
    return document;
  };
}

/** A save's time and the game release that made it. */
export type SaveStamp = NonNullable<Identity['saved']>;

/** One document a save writes, in canonical form. */
type DocumentWrite = DocumentRef & { readonly text: string };

interface DocumentsSave {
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
 * model's lends every other field. A `named` version is given at the revision the save writes, which
 * writes the meta document unless the stored identity names it, description too, with no change since. A
 * `taken` revision is one other documents already went out at: the save writes past it.
 */
export function saveDocuments(
  map: MapContent,
  edited: Iterable<DocumentRef>,
  stored: StoredMap,
  stamp: SaveStamp,
  named?: VersionName,
  taken?: number,
  encoded: TerrainEncodings = terrainEncodings(),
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
    const text = scopeDocumentText(map, ref, encoded);
    if (text !== storedText(stored, ref)) writes.push({ ...ref, text });
  }
  const withEditor = (list: DocumentWrite[]): DocumentWrite[] => (editor === null ? list : [...list, editor]);
  const naming = named !== undefined && !namesUnchanged(storedIdentity(stored), named);
  const unchanged =
    !naming &&
    writes.length === 0 &&
    (!metaEdited || metaText(map, storedIdentity(stored)) === stored.documents.meta);
  if (unchanged) {
    const only = withEditor([]);
    return only.length === 0
      ? { writes: only, stored }
      : { writes: only, stored: storedAfter(stored, only, map) };
  }
  if (stored.lifted === true) return rewrittenDocuments(map, stored, stamp, named, taken, encoded);
  writes.push({
    subMap: null,
    document: 'meta',
    text: metaText(map, identityAfter(storedIdentity(stored), stamp, named, taken)),
  });
  const all = withEditor(writes);
  return { writes: all, stored: storedAfter(stored, all, map) };
}

/**
 * What the first save of `map` writes, into a store that holds nothing of it: every document, the
 * meta document with the map's own identity, past a `taken` revision, `stamp` as its saved time and
 * `named` as a version named at its revision.
 */
export function newMapDocuments(
  map: MapContent,
  stamp: SaveStamp,
  named?: VersionName,
  taken?: number,
  encoded: TerrainEncodings = terrainEncodings(),
): DocumentsSave {
  const { identity } = map.meta;
  const revision =
    taken === undefined ? identity.revision : Math.min(Math.max(identity.revision, taken + 1), MAX_REVISION);
  const version = named === undefined ? {} : { version: { ...named, revision } };
  return everyDocument(map, { ...identity, revision, saved: stamp, ...version }, encoded);
}

/** What a save writes that writes every document of `map` over `stored`: the meta document with the
 *  stored identity at its next revision (`identityAfter`). */
export function rewrittenDocuments(
  map: MapContent,
  stored: StoredMap,
  stamp: SaveStamp,
  named?: VersionName,
  taken?: number,
  encoded: TerrainEncodings = terrainEncodings(),
): DocumentsSave {
  return everyDocument(map, identityAfter(storedIdentity(stored), stamp, named, taken), encoded);
}

/** Every document of `map` written out, the meta document under `identity`, and the editor's. */
function everyDocument(map: MapContent, identity: Identity, encoded: TerrainEncodings): DocumentsSave {
  const writes: DocumentWrite[] = [];
  for (const { subMap } of [map.main, ...map.subMaps.values()]) {
    for (const document of SUB_MAP_DOCUMENTS) {
      writes.push({ subMap, document, text: scopeDocumentText(map, { subMap, document }, encoded) });
    }
  }
  writes.push({ subMap: null, document: 'meta', text: metaText(map, identity) });
  writes.push({ subMap: null, document: 'editor', text: writeEditorDocument(map.editor) });
  return { writes, stored: storedAfter({ documents: {}, subMaps: new Map() }, writes, map) };
}

export type ScopeRef = Extract<DocumentRef, { readonly document: SubMapDocumentKind }>;

/** The documents of a scope an edit replaces whole. */
export type ValueDocumentKind = Exclude<SubMapDocumentKind, 'terrain'>;

function scopeDocumentText(
  map: MapContent,
  { subMap, document }: ScopeRef,
  encoded: TerrainEncodings,
): string {
  const scope = scopeOf(map, subMap);
  return document === 'terrain'
    ? writeMapDocument(TerrainDocument, encoded(scope.terrain))
    : valueDocumentText(scope, document);
}

/** A terrain as a save writes it. */
export const terrainText = (terrain: DecodedTerrain): string =>
  writeMapDocument(TerrainDocument, encodeTerrain(terrain));

/** The document `document` of the scope `documents` as a save writes it. */
export function valueDocumentText(documents: ScopeDocuments, document: ValueDocumentKind): string {
  switch (document) {
    case 'script':
      return writeMapDocument(ScriptDocument, documents.script);
    case 'texts':
      return writeMapDocument(TextsDocument, documents.texts);
    case 'briefing':
      return writeMapDocument(BriefingDocument, documents.briefing);
  }
}

/** A meta document as a save writes it. */
export const metaDocumentText = (meta: MetaDocument): string => writeMapDocument(MetaDocument, meta);

function metaText(map: MapContent, identity: Identity): string {
  return metaDocumentText({ ...map.meta, identity });
}

/** The identity of the map `stored` holds. */
export function storedIdentity(stored: StoredMap): Identity {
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
