import { HALF_CELLS_PER_CELL, NEUTRAL_TINT } from '@open-northland/data';
import { NO_ROUGHNESS_EXCEPTION } from '@open-northland/editor/model';
import {
  type ElevationField,
  flatTileColour,
  type SceneTerrain,
  type WorldRenderer,
} from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { AMOUNTS_FROM_ZOOM } from '../../../src/editor/layers/catalogue.js';
import { createViewLayers, flatColoursOf } from '../../../src/editor/layers/index.js';
import type { NodeRange } from '../../../src/editor/layers/range.js';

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

const CELLS = 8;
const VIEW = { minX: 0, maxX: 200, minY: 0, maxY: 120 };
const FAR = AMOUNTS_FROM_ZOOM / 2;

/** The view's layers over a small flat map, with an amount source that records each range it is asked
 *  for and holds no amounts. */
function layers() {
  const asked: NodeRange[] = [];
  const elevation = { liftAt: () => 0, liftAtNode: () => 0, maxLift: 0 } as unknown as ElevationField;
  const terrain = { width: CELLS, height: CELLS, typeIds: new Array<number>(CELLS * CELLS).fill(0) };
  const renderer = { addViewOverlay: () => {}, addViewMarks: () => {} } as unknown as WorldRenderer;
  const view = createViewLayers({
    renderer,
    terrain: terrain as unknown as SceneTerrain,
    elevation,
    flatColours: () => flatColoursOf(terrain as unknown as SceneTerrain, null),
    hexes: () => ({ width: 0, height: 0, facts: new Uint8Array(0) }) as never,
    world: () => ({ tick: 0, entities: [], events: [] }) as never,
    labelOf: () => null,
    counted: () => '{count} × {name}',
    ownerColour: () => 0,
    amounts: (range) => asked.push(range),
    tints: new Uint32Array(CELLS * CELLS).fill(NEUTRAL_TINT),
    starts: () => [],
    handFixed: { picks: new Uint8Array(CELLS * CELLS), shade: new Uint16Array(CELLS * CELLS).fill(0xffff) },
    roughness: new Uint8Array((CELLS * HALF_CELLS_PER_CELL) ** 2).fill(NO_ROUGHNESS_EXCEPTION),
  });
  return { view, asked };
}

describe('„Zasoby złóż” of the view layers', () => {
  it('draws the numbers again after the heights changed, and follows an edit made while they hide', () => {
    const { view, asked } = layers();
    view.frame(VIEW, 1);
    view.set('amounts', true);
    expect(asked).toHaveLength(1);
    view.changed('ground');
    expect(asked).toHaveLength(2);
    // Below the zoom of the numbers the layer hides, and an edit still reaches the numbers drawn.
    view.frame(VIEW, FAR);
    view.objectsChanged({ x0: 1, x1: 1, y0: 2, y1: 2 });
    expect(asked.at(-1)).toEqual({ x0: 1, x1: 1, y0: 2, y1: 2 });
    view.dispose();
  });
});
