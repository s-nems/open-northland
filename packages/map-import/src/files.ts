import {
  assetSuffix,
  BriefingDocument,
  MAP_DOCUMENT_SUFFIXES,
  MetaDocument,
  ScriptDocument,
  type SubMapDocumentKind,
  subMapDocumentSuffix,
  TerrainDocument,
  TextsDocument,
  writeMapDocument,
} from '@open-northland/map-format';
import type { ConvertedMap } from './convert.js';

/** The file name suffixes of one map's fixed files under `maps/`, each after the map id: its
 *  documents and the pipeline's minimap. */
export const MAP_FILE_SUFFIXES = { ...MAP_DOCUMENT_SUFFIXES, minimap: '.map.png' } as const;

/** Every fixed file name a map with this id can own under `maps/`; its assets' names vary. */
export function mapFileNames(id: string): string[] {
  return Object.values(MAP_FILE_SUFFIXES).map((suffix) => `${id}${suffix}`);
}

/** What a map serves under `maps/`: a converted map's documents and files, or those of a map made in
 *  the format. */
export type ServedMapParts = Pick<
  ConvertedMap,
  'id' | 'terrainDocument' | 'scriptDocument' | 'documents' | 'subMaps' | 'assets' | 'minimap'
>;

/** The files one map owns under `maps/`, by file name, exactly as the content tree serves them: the
 *  format's documents in their canonical form, its sub-maps' among them. */
export function mapFiles(map: ServedMapParts): Map<string, string | Uint8Array> {
  const files = new Map<string, string | Uint8Array>();
  const { meta, texts, briefing } = map.documents;
  files.set(`${map.id}${MAP_FILE_SUFFIXES.terrain}`, writeMapDocument(TerrainDocument, map.terrainDocument));
  files.set(`${map.id}${MAP_FILE_SUFFIXES.texts}`, writeMapDocument(TextsDocument, texts));
  files.set(`${map.id}${MAP_FILE_SUFFIXES.meta}`, writeMapDocument(MetaDocument, meta));
  files.set(`${map.id}${MAP_FILE_SUFFIXES.script}`, writeMapDocument(ScriptDocument, map.scriptDocument));
  files.set(`${map.id}${MAP_FILE_SUFFIXES.briefing}`, writeMapDocument(BriefingDocument, briefing));
  for (const [subMap, documents] of map.subMaps) {
    const name = (kind: SubMapDocumentKind) => `${map.id}${subMapDocumentSuffix(subMap, kind)}`;
    files.set(name('terrain'), writeMapDocument(TerrainDocument, documents.terrainDocument));
    files.set(name('texts'), writeMapDocument(TextsDocument, documents.texts));
    files.set(name('script'), writeMapDocument(ScriptDocument, documents.scriptDocument));
    files.set(name('briefing'), writeMapDocument(BriefingDocument, documents.briefing));
  }
  if (map.minimap !== undefined) files.set(`${map.id}${MAP_FILE_SUFFIXES.minimap}`, map.minimap);
  for (const [id, { type, bytes }] of map.assets) files.set(`${map.id}${assetSuffix({ id, type })}`, bytes);
  return files;
}
