import { flatTileColour } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { flatColoursOf } from '../../../../src/entries/editor/layers/index.js';

const MID_GREY = 0x808080;

describe('flatColoursOf', () => {
  it("colours each ground triangle by its pattern's mean colour, grey where a page was not read", () => {
    const terrain = {
      width: 2,
      height: 1,
      ground: { patterns: ['meadow', 'sand', 'lost'], a: [0, 2], b: [1, 0] },
    };
    const colours = flatColoursOf(terrain, [0x6f9a48, 0xd6c184, undefined]);
    const colourOf = (col: number, half: 'a' | 'b'): number | undefined =>
      colours.palette[colours.colourOf(col, 0, half)];
    expect([colourOf(0, 'a'), colourOf(0, 'b'), colourOf(1, 'a'), colourOf(1, 'b')]).toEqual([
      0x6f9a48,
      0xd6c184,
      MID_GREY,
      0x6f9a48,
    ]);
  });

  it('colours every pattern grey when no page was read', () => {
    const terrain = { width: 1, height: 1, ground: { patterns: ['meadow', 'sand'], a: [0], b: [1] } };
    const colours = flatColoursOf(terrain, null);
    expect([
      colours.palette[colours.colourOf(0, 0, 'a')],
      colours.palette[colours.colourOf(0, 0, 'b')],
    ]).toEqual([MID_GREY, MID_GREY]);
  });

  it("takes each cell's typeId placeholder colour on a grid without ground lanes", () => {
    const colours = flatColoursOf({ width: 2, height: 1, typeIds: [3, 5] }, null);
    expect(colours.palette[colours.colourOf(1, 0, 'b')]).toBe(flatTileColour(5));
  });
});
