import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LoweredMapScript } from '@open-northland/data';
import {
  type LoweringRows,
  listedForMultiplayer,
  lowerScript,
  MAP_DOCUMENT_SUFFIXES,
  MetaDocument,
  ScriptDocument,
  TextsDocument,
} from '@open-northland/map-format';
import { TABLES } from '../../../../packages/map-import/test/support/maps.js';
import { MAPS_DIR } from '../../src/stages/content-tree.js';

/** The script a map stage wrote for map `id` under `outDir`, as the world build reads it over the
 *  content rows `rows`. */
export async function servedScript(
  outDir: string,
  id: string,
  rows: LoweringRows = TABLES.lowering,
): Promise<LoweredMapScript> {
  const read = async (suffix: string): Promise<unknown> =>
    JSON.parse(await readFile(join(outDir, MAPS_DIR, `${id}${suffix}`), 'utf8'));
  const { texts } = TextsDocument.parse(await read(MAP_DOCUMENT_SUFFIXES.texts));
  const document = ScriptDocument.parse(await read(MAP_DOCUMENT_SUFFIXES.script));
  const { subMaps, listing } = MetaDocument.parse(await read(MAP_DOCUMENT_SUFFIXES.meta));
  return lowerScript(document, rows, {
    texts,
    subMaps: subMaps.map((subMap) => subMap.id),
    multiplayer: listedForMultiplayer(listing.types),
  }).script;
}
