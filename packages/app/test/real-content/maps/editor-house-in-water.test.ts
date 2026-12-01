import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { groundLatticeOf } from '@open-northland/data/map-format';
import { groundFindings, mapGround } from '@open-northland/editor/check';
import { openMapModel } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf, mapGroundTable } from '../../../src/content/map/loader.js';
import { loadMapDocuments } from '../../../src/entries/editor/save/documents.js';
import { playerChoices } from '../../../src/entries/editor/stages/players/choices.js';
import { hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest } from '../helpers.js';

/** The shipped maps with a house the game leaves out at load for standing in water. */
const MAPS = ['wielka_inwazja', 'niezwykla_wyprawa'];

/** A served file of the content, as the editor's library reads one. */
async function servedFile(path: string): Promise<Response> {
  const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
  return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('the editor’s check of a house in water', () => {
  it('names each shipped house the game leaves out at load, its anchor and door in water', async () => {
    const ir = rawIrUnderTest() as ContentIr;
    const names = mapContentNamesOf(ir);
    if (names === null) throw new Error('the content has no names to check maps against');
    const ground = mapGroundTable(ir);
    const { real } = await loadContentUnderTest();
    const choices = playerChoices(real, { content: (_kind, id) => id, stance: (stance) => stance });
    const found: string[] = [];
    for (const id of MAPS) {
      const served = await loadMapDocuments(id, names, servedFile, false);
      if (served.map === null) throw new Error(`map ${id} does not open`);
      const model = openMapModel(served.map, served.assets);
      const { width, height, names: terrainNames, lanes } = model.main.terrain;
      const groundLanes = { names: terrainNames.patterns, a: lanes.groundA, b: lanes.groundB };
      const lattice = groundLatticeOf(width, height, groundLanes, ground);
      for (const finding of groundFindings(model, mapGround(lattice, width, height), choices)) {
        if (finding.check !== 'objects.houseInWater') continue;
        const { thing } = finding.subject;
        const unit = model.main.script.units.find((each) => thing.kind === 'id' && each.id === thing.id);
        found.push(`${id} ${unit?.kind === 'building' ? unit.house : '?'}`);
      }
    }
    expect(found).toEqual(['wielka_inwazja saracen well', 'niezwykla_wyprawa viking brewery']);
  });
});
