import { existsSync } from 'node:fs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { mapGroundTable } from '@open-northland/content/map/ground';
import { groundFindings, mapGround } from '@open-northland/editor/check';
import { openMapModel } from '@open-northland/editor/model';
import { houseText } from '@open-northland/editor/objects';
import { groundLatticeOf } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';
import { playerChoices } from '../../../../editor-ui/src/units/choices.js';
import { hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest, servedContentFile } from '../helpers.js';

/** The shipped maps with a house the game leaves out at load for standing in water. */
const MAPS = ['wielka_inwazja', 'niezwykla_wyprawa'];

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
      const served = await loadMapDocuments(id, names, servedContentFile, false);
      if (served.map === null) throw new Error(`map ${id} does not open`);
      const model = openMapModel(served.map, served.assets);
      const { width, height, names: terrainNames, lanes } = model.main.terrain;
      const groundLanes = { names: terrainNames.patterns, a: lanes.groundA, b: lanes.groundB };
      const lattice = groundLatticeOf(width, height, groundLanes, ground);
      for (const finding of groundFindings(model, mapGround(lattice, width, height), choices)) {
        if (finding.check !== 'objects.houseInWater') continue;
        const { thing } = finding.subject;
        const unit = model.main.script.units.find((each) => thing.kind === 'id' && each.id === thing.id);
        found.push(`${id} ${unit?.kind === 'building' ? houseText(unit) : '?'}`);
      }
    }
    expect(found).toEqual(['wielka_inwazja saracen/work_well_00', 'niezwykla_wyprawa viking/work_brewery']);
  });
});
