import { describe, expect, it } from 'vitest';
import { MapConversionView, mapConversionView } from '../../src/map-format/conversion-view.js';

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
    const view = mapConversionView({
      gfxPatterns: [border, unnamed],
      gfxPatternPointTypes: [meadow],
      trianglePatternTypes: [land],
    });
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
    });
  });
});
