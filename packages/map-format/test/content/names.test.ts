import { describe, expect, it } from 'vitest';
import { CONTENT_NAME_ALIASES } from '../../src/content/aliases.js';
import { mapContentNames } from '../../src/content/names.js';

const rows = {
  tribes: [
    { id: 'viking', typeId: 1 },
    { id: 'bears', typeId: 8 },
    { id: 'butterflies', typeId: 35 },
  ],
  animals: [{ tribeType: 8 }, { tribeType: 35 }],
  jobs: [{ id: 'vehicle_cart' }, { id: 'carrier' }, { id: 'vehicle_cart' }],
  goods: [{ id: 'wood' }],
  vehicles: [{ id: 'handcart' }],
  buildings: [{ id: 'headquarters' }],
  jobExperience: [{ id: 'smith_general' }],
  humanPalettes: { recipes: [{ name: 'vik_man_base' }] },
  buildingBobs: [
    { editName: 'Viking HQ', level: 1 },
    { editName: 'Viking HQ', level: 0 },
    { editName: 'Viking HQ', level: 1 },
    { level: 3 },
  ],
  landscape: [{ typeId: 86, id: 'chest_magical' }],
  landscapeGfx: [
    { editName: 'tree 01', logicType: 1 },
    { logicType: 1 },
    { editName: 'chest magical', logicType: 86 },
  ],
  gfxPatternTransitions: [{ editName: 'meadow 1' }],
  gfxPatterns: [
    { editName: 'border', editGroups: ['misc'], logicType: 0 },
    { editName: 'meadow 01', editGroups: ['meadow all', 'meadow green'], logicType: 1 },
    { editName: 'meadow 02', editGroups: ['meadow all'], logicType: 1 },
  ],
  gfxPatternPointTypes: [{ name: 'meadow', patternGroup: 'meadow all' }],
  trianglePatternTypes: [],
};

const equipment = {
  goods: [{ good: 'shoes', slot: 'boots' as const }],
  holders: [{ job: 'carrier', goods: ['shoes'] }],
};

describe('content names', () => {
  it('lists each name of the content once, by slug or EditName', () => {
    expect(mapContentNames(rows, { equipment, bodies: ['carrier'] })).toEqual({
      tribes: ['viking', 'bears', 'butterflies'],
      species: ['bears', 'butterflies'],
      jobs: ['vehicle_cart', 'carrier'],
      goods: ['wood'],
      vehicles: ['handcart'],
      buildings: ['headquarters'],
      experienceTracks: ['smith_general'],
      palettes: ['vik_man_base'],
      houses: [{ name: 'Viking HQ', levels: [0, 1] }],
      landscape: ['tree 01', 'chest magical'],
      chests: ['chest magical'],
      patterns: ['border', 'meadow 01', 'meadow 02'],
      transitions: ['meadow 1'],
      materials: ['meadow green', 'meadow all', 'misc'],
      equipment,
      bodies: ['carrier'],
      aliases: CONTENT_NAME_ALIASES,
    });
  });
});
