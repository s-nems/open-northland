import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LoweredMapScript } from '@open-northland/data';
import {
  lowerScript,
  MAP_DOCUMENT_SUFFIXES,
  MetaDocument,
  ScriptDocument,
  StringsDocument,
} from '@open-northland/data/map-format';
import { TABLES } from '../../../../packages/map-import/test/support/maps.js';
import { MAPS_DIR } from '../../src/stages/content-tree.js';

/** The script a map stage wrote for map `id` under `outDir`, as the world build reads it. */
export async function servedScript(outDir: string, id: string): Promise<LoweredMapScript> {
  const read = async (suffix: string): Promise<unknown> =>
    JSON.parse(await readFile(join(outDir, MAPS_DIR, `${id}${suffix}`), 'utf8'));
  const { texts } = StringsDocument.parse(await read(MAP_DOCUMENT_SUFFIXES.strings));
  const document = ScriptDocument.parse(await read(MAP_DOCUMENT_SUFFIXES.script));
  const { subMaps } = MetaDocument.parse(await read(MAP_DOCUMENT_SUFFIXES.meta));
  return lowerScript(document, TABLES.lowering, { texts, subMaps: subMaps.map((subMap) => subMap.id) })
    .script;
}
