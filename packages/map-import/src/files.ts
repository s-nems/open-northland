import {
  assetSuffix,
  BriefingDocument,
  MetaDocument,
  StringsDocument,
  TerrainDocument,
  writeMapDocument,
} from '@open-northland/data/map-format';
import type { ConvertedMap } from './convert.js';

/** The file name suffixes of one map's documents under `maps/`, each after the map id. */
export const MAP_FILE_SUFFIXES = {
  terrain: '.json',
  meta: '.meta.json',
  strings: '.strings.json',
  script: '.script.json',
  briefing: '.briefing.json',
  minimap: '.map.png',
} as const;

/** Every fixed file name a map with this id can own under `maps/`; its assets' names vary. */
export function mapFileNames(id: string): string[] {
  return Object.values(MAP_FILE_SUFFIXES).map((suffix) => `${id}${suffix}`);
}

/** One JSON document as the content tree stores it: compact, newline-terminated. Compact because a
 *  terrain's lanes are hundreds of thousands of numbers, and one per line costs about 8x the size. */
function jsonFile(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

/** The files one map owns under `maps/`, by file name, exactly as the content tree serves them: the
 *  format's documents in their canonical form. */
export function mapFiles(map: ConvertedMap): Map<string, string | Uint8Array> {
  const files = new Map<string, string | Uint8Array>();
  const { meta, strings, briefing } = map.documents;
  files.set(`${map.id}${MAP_FILE_SUFFIXES.terrain}`, writeMapDocument(TerrainDocument, map.terrainDocument));
  files.set(`${map.id}${MAP_FILE_SUFFIXES.strings}`, writeMapDocument(StringsDocument, strings));
  files.set(`${map.id}${MAP_FILE_SUFFIXES.meta}`, writeMapDocument(MetaDocument, meta));
  if (map.script !== undefined) files.set(`${map.id}${MAP_FILE_SUFFIXES.script}`, jsonFile(map.script));
  files.set(`${map.id}${MAP_FILE_SUFFIXES.briefing}`, writeMapDocument(BriefingDocument, briefing));
  if (map.minimap !== undefined) files.set(`${map.id}${MAP_FILE_SUFFIXES.minimap}`, map.minimap);
  for (const [id, { type, bytes }] of map.assets) files.set(`${map.id}${assetSuffix({ id, type })}`, bytes);
  return files;
}
