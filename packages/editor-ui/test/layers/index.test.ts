import { HALF_CELLS_PER_CELL, NEUTRAL_TINT } from '@open-northland/data';
import { NO_ROUGHNESS_EXCEPTION } from '@open-northland/editor/model';
import type { ElevationField, SceneTerrain, WorldRenderer } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { AMOUNTS_FROM_ZOOM } from '../../src/layers/catalogue.js';
import { createViewLayers, flatColoursOf } from '../../src/layers/index.js';
import type { NodeRange } from '../../src/layers/range.js';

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
