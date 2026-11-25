import { describe, expect, it } from 'vitest';
import { mapConversionView } from '../../src/map-format/conversion-view.js';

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
    const view = mapConversionView({ gfxPatterns: [border, unnamed], gfxPatternPointTypes: [meadow] });
    expect(JSON.parse(JSON.stringify(view))).toEqual({
      patterns: [
        { editName: 'border', editGroups: ['misc'], logicType: 0 },
        { editGroups: ['meadow green'], logicType: 2 },
      ],
      pointTypes: [{ name: 'meadow', patternGroup: 'meadow green' }],
    });
  });
});
