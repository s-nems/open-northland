import { describe, expect, it } from 'vitest';
import { CONTENT_NAME_ALIASES } from '../../src/content/aliases.js';
import { mapContentNames } from '../../src/content/names.js';

const rows = {
  tribes: [
    { id: 'viking', kind: 'civilization', typeId: 1 },
    { id: 'bears', kind: 'animal', typeId: 8 },
    { id: 'butterflies', kind: 'animal', typeId: 35 },
  ],
  animals: [{ tribeType: 8 }, { tribeType: 35 }],
  jobs: [
    { id: 'vehicle_cart', typeId: 50 },
    { id: 'carrier', typeId: 3 },
    { id: 'vehicle_cart', typeId: 50 },
    { id: 'soldier_unarmed', typeId: 31 },
    { id: 'soldier_sword', typeId: 33, baseJob: 31 },
  ],
  goods: [
    { id: 'wood', typeId: 1 },
    { id: 'sword_short', typeId: 20 },
  ],
  vehicles: [{ id: 'handcart', jobId: 50 }],
  weapons: [{ tribeType: 1, goodType: 20, jobType: 33 }],
  buildings: [
    { id: 'headquarters', typeId: 1 },
    { id: 'home', typeId: 2 },
  ],
  buildingSets: [{ id: 'viking', nation: 1 }, { id: 'walls' }],
  buildingLooks: [
    {
      set: 'viking',
      typeId: 1,
      variant: 'ship',
      record: { tribeId: 1, editName: 'Viking HQ' },
      stageLevels: [0, 1],
    },
    { set: 'viking', typeId: 2, record: { tribeId: 1, editName: 'Viking home' }, stageLevels: [0] },
    // A look of a house type the content lacks names nothing a map can.
    { set: 'viking', typeId: 9, record: { tribeId: 1, editName: 'Viking mill' }, stageLevels: [0] },
  ],
  jobExperience: [{ id: 'smith_general' }],
  humanPalettes: { recipes: [{ name: 'vik_man_base' }] },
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
      monsters: [],
      jobs: ['vehicle_cart', 'carrier', 'soldier_unarmed', 'soldier_sword'],
      // A vehicle's crew is no person, and a soldier's class is named by its weapon.
      people: {
        jobs: [
          { job: 'carrier', profession: 'carrier' },
          { job: 'soldier_unarmed', profession: 'soldier' },
          { job: 'soldier_sword', profession: 'soldier', armed: true },
        ],
        classes: [{ tribe: 'viking', weapon: 'sword_short', job: 'soldier_sword' }],
        peoples: [{ tribe: 'viking', offers: ['carrier', 'soldier_unarmed', 'soldier_sword'] }],
        monsters: [],
        animals: ['bears', 'butterflies'],
      },
      goods: ['wood', 'sword_short'],
      vehicles: ['handcart'],
      buildings: ['headquarters', 'home'],
      buildingTypes: { 1: 'headquarters', 2: 'home' },
      experienceTracks: ['smith_general'],
      palettes: ['vik_man_base'],
      buildingSets: ['viking', 'walls'],
      buildingLooks: [
        { set: 'viking', houseType: 'headquarters', variant: 'ship', stages: 2 },
        { set: 'viking', houseType: 'home', stages: 1 },
      ],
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
