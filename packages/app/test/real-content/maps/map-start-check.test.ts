import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateMap } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf } from '../../../src/content/map/content-names.js';
import { readMapFiles } from '../../../src/content/map/documents.js';
import { parseMapsIndex } from '../../../src/content/map/maps-index.js';
import { MAPS_PATH } from '../../../src/content/map-source/files.js';
import { contentDir, hasRealIr, mapIds, mapsDir, rawIrUnderTest } from '../helpers.js';

/** The page's `/maps/` paths served off the content under test; any other path is a 404. */
const servedMaps: typeof fetch = async (input) => {
  const path = String(input);
  const file = path.startsWith(MAPS_PATH) ? resolve(mapsDir(), path.slice(MAPS_PATH.length)) : null;
  return file !== null && existsSync(file)
    ? new Response(readFileSync(file, 'utf8'))
    : new Response(null, { status: 404 });
};

describe.runIf(hasRealIr() && existsSync(mapsDir()))('the start check over the shipped maps', () => {
  it('reads every listed map whole, its sub-maps with it, and refuses none', async () => {
    const index = parseMapsIndex(JSON.parse(readFileSync(resolve(contentDir(), 'maps-index.json'), 'utf8')));
    const names = mapContentNamesOf(rawIrUnderTest() as ContentIr);
    if (names === null) throw new Error('the IR under test has no ground rows');
    const refused: string[] = [];
    let subMaps = 0;
    for (const { id } of index) {
      const { files, absent } = await readMapFiles(id, servedMaps, false);
      const checked = validateMap(files, names);
      if (checked.ok) subMaps += checked.map.subMaps.size;
      else refused.push(`${id}: ${checked.stage} ${checked.refusals[0]?.reason} ${absent.join(' ')}`);
    }
    expect(refused).toEqual([]);
    expect(index.length).toBeGreaterThan(0);
    // Every sub-map the content serves was read as a part of the map that lists it.
    expect(subMaps).toBe(mapIds().filter((stem) => stem.includes('.sub-')).length);
  });
});
