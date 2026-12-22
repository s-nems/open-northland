import { IR_VERSION } from '@open-northland/data/ir-version';
import { mapConversionViewPath } from '@open-northland/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMapConversionView } from '../../src/local-import/view.js';

const VIEW = {
  patterns: [{ editName: 'meadow 01', editGroups: ['meadow'], logicType: 0 }],
  pointTypes: [{ name: 'meadow', patternGroup: 'meadow' }],
  triangleTypes: [{ type: 0, isWater: false, humanCanWalkOn: true, moveResistance: 0 }],
  chests: ['chest wooden'],
  joins: {
    buildingBobs: [{ editName: 'viking home', level: 0, typeId: 2, tribeId: 1 }],
    buildingSets: [{ id: 'viking', nation: 1 }],
    buildingLooks: [
      { set: 'viking', typeId: 2, record: { tribeId: 1, editName: 'viking home' }, stageLevels: [0] },
    ],
    buildings: [{ typeId: 2, id: 'home_level_00', kind: 'home' }],
    jobs: [{ typeId: 8, id: 'collector' }],
    tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }],
    goods: [{ typeId: 1, id: 'wood' }],
    vehicles: [{ typeId: 1, id: 'handcart' }],
    heroes: [],
    species: [],
    weapons: [],
    landscapeGfx: [{ index: 0, editName: 'tree pine' }],
    animals: [{ tribeType: 10, hitpointsAdult: 100 }],
    jobExperience: [{ typeId: 3, id: 'collector_wood' }],
  },
  // An empty table: a map's tints convert to none.
  vertexPalette: [],
};
const UNAVAILABLE = { name: 'LocalImportError', failure: 'worker-failed' };

/** A content server holding `files` by path; any other path answers 404. */
function serve(files: Readonly<Record<string, unknown>>): void {
  vi.stubGlobal('fetch', (url: string) => {
    const path = Object.keys(files).find((served) => url.endsWith(served));
    return Promise.resolve(
      path === undefined ? new Response(null, { status: 404 }) : new Response(JSON.stringify(files[path])),
    );
  });
}

describe('map conversion view', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the view the content build wrote for the running IR version', async () => {
    serve({ [`/${mapConversionViewPath(IR_VERSION)}`]: VIEW });
    expect(await loadMapConversionView()).toEqual(VIEW);
  });

  it("refuses the import without the file, with only another version's or with another shape", async () => {
    serve({});
    await expect(loadMapConversionView()).rejects.toMatchObject(UNAVAILABLE);
    serve({ [`/${mapConversionViewPath(IR_VERSION - 1)}`]: VIEW });
    await expect(loadMapConversionView()).rejects.toMatchObject(UNAVAILABLE);
    serve({ [`/${mapConversionViewPath(IR_VERSION)}`]: { ...VIEW, typeIds: [] } });
    await expect(loadMapConversionView()).rejects.toMatchObject(UNAVAILABLE);
  });
});
