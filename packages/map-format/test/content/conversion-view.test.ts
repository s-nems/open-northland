import { NEUTRAL_TINT, VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { MapConversionView, mapConversionView } from '../../src/content/conversion-view.js';

/** A tint colour, the shipped maps' evening dusk. */
const DUSK = 0x675e57;

describe('map conversion view', () => {
  it('keeps of the content rows only the fields the lift reads', () => {
    const source = { file: 'pattern.cif', block: 'GfxPattern', layer: 'base' };
    const border = {
      editName: 'border',
      editGroups: ['misc'],
      logicType: 0,
      texture: 'text_000.pcx',
      source,
    };
    const unnamed = { editGroups: ['meadow green'], logicType: 2 };
    const meadow = { name: 'meadow', patternGroup: 'meadow green', source };
    const land = {
      type: 2,
      debugName: 'land',
      isWater: false,
      humanCanWalkOn: true,
      houseCanBeBuildOn: true,
      moveResistance: 2,
      source,
    };
    // The vertex colour table, its entries all neutral but one dusk.
    const palette = Array.from({ length: VERTEX_PALETTE_ENTRIES }, (_, entry) =>
      entry === 1 ? DUSK : NEUTRAL_TINT,
    );
    const content = {
      gfxPatterns: [border, unnamed],
      gfxPatternPointTypes: [meadow],
      trianglePatternTypes: [land],
      buildingBobs: [
        { editName: 'viking home', level: 1, typeId: 3, tribeId: 1, bmd: 'home.bmd', bobId: 4, source },
        { level: 0, typeId: 9, tribeId: 1 },
      ],
      buildings: [{ typeId: 3, id: 'home_level_01', kind: 'home', homeSize: 2 }, { typeId: 4 }],
      buildingSets: [{ id: 'viking', nation: 1, source }, { id: 'walls' }],
      buildingLooks: [
        {
          set: 'viking',
          typeId: 3,
          variant: 'thatched',
          record: { tribeId: 1, editName: 'viking home' },
          stageLevels: [1],
          mapOnly: true,
          source,
        },
        { set: 'walls', typeId: 4, record: { tribeId: 1, editName: 'gate' }, stageLevels: [0, 1] },
      ],
      jobs: [
        { typeId: 8, id: 'collector', name: 'collector', source },
        { typeId: 33, id: 'soldier_sword', baseJob: 31, hitpoints: 600 },
      ],
      tribes: [
        { typeId: 18, id: 'evil_hares', kind: 'animal' as const, name: 'evil hares' },
        {
          typeId: 1,
          id: 'viking',
          kind: 'civilization' as const,
          permissions: { job: [8], house: [3], good: [1] },
        },
      ],
      goods: [{ typeId: 1, id: 'wood', name: 'wood', weight: 2 }],
      vehicles: [{ typeId: 1, id: 'handcart', name: 'handcart', hitpoints: 1000, jobId: 50 }],
      heroes: [{ typeId: 3, id: 'bjarni', playedJob: 42 }, { playedJob: 43 }],
      species: [{ typeId: 8, id: 'dragon', tribe: 42, playedJob: 31, fights: true }, { id: 'no id' }],
      weapons: [{ tribeType: 1, goodType: 20, jobType: 33, damage: 9 }, { tribeType: 1 }],
      landscape: [
        { typeId: 1, id: 'tree' },
        { typeId: 85, id: 'chest_wooden' },
      ],
      landscapeGfx: [
        { index: 0, editName: 'tree pine', logicType: 1 },
        { index: 1, logicType: 1 },
        { index: 2, editName: 'chest wooden', logicType: 85 },
        { index: 3, editName: 'chest wooden', logicType: 1 },
        { index: 4, editName: 'chest wooden open', logicType: 1 },
      ],
      animals: [{ tribeType: 18, hitpointsAdult: 0, moveSpeed: 8 }, { id: 'animal_x' }],
      jobExperience: [{ typeId: 3, id: 'collector_wood', name: 'collector wood', jobType: 8 }],
      vertexPalette: palette,
    };
    const view = mapConversionView(content);
    const served = JSON.parse(JSON.stringify(view));
    expect(MapConversionView.parse(served)).toEqual(served);
    expect(MapConversionView.safeParse({ ...served, extra: [] }).success).toBe(false);
    expect(served).toEqual({
      patterns: [
        { editName: 'border', editGroups: ['misc'], logicType: 0 },
        { editGroups: ['meadow green'], logicType: 2 },
      ],
      pointTypes: [{ name: 'meadow', patternGroup: 'meadow green' }],
      triangleTypes: [{ type: 2, isWater: false, humanCanWalkOn: true, moveResistance: 2 }],
      // A name is a chest by its first graphic, as the game joins it.
      chests: ['chest wooden'],
      // A row without a name or an id is left out, and so is a display name equal to the slug.
      joins: {
        buildingBobs: [{ editName: 'viking home', level: 1, typeId: 3, tribeId: 1 }],
        buildings: [{ typeId: 3, id: 'home_level_01', kind: 'home' }],
        buildingSets: [{ id: 'viking', nation: 1 }, { id: 'walls' }],
        buildingLooks: [
          {
            set: 'viking',
            typeId: 3,
            variant: 'thatched',
            record: { tribeId: 1, editName: 'viking home' },
            stageLevels: [1],
          },
          { set: 'walls', typeId: 4, record: { tribeId: 1, editName: 'gate' }, stageLevels: [0, 1] },
        ],
        jobs: [
          { typeId: 8, id: 'collector' },
          { typeId: 33, id: 'soldier_sword', baseJob: 31 },
        ],
        tribes: [
          { typeId: 18, id: 'evil_hares', kind: 'animal' as const, name: 'evil hares' },
          { typeId: 1, id: 'viking', kind: 'civilization', permissions: { job: [8], house: [3] } },
        ],
        goods: [{ typeId: 1, id: 'wood' }],
        vehicles: [{ typeId: 1, id: 'handcart', jobId: 50 }],
        heroes: [{ typeId: 3, id: 'bjarni' }],
        species: [{ typeId: 8, id: 'dragon' }],
        landscapeGfx: [
          { index: 0, editName: 'tree pine' },
          { index: 2, editName: 'chest wooden' },
          { index: 3, editName: 'chest wooden' },
          { index: 4, editName: 'chest wooden open' },
        ],
        animals: [{ tribeType: 18, hitpointsAdult: 0 }],
        weapons: [{ tribeType: 1, goodType: 20, jobType: 33 }],
        jobExperience: [{ typeId: 3, id: 'collector_wood' }],
      },
      vertexPalette: palette,
    });
  });
});
