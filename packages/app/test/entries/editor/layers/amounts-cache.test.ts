import type { ElevationField, SceneTerrain, WorldRenderer } from '@open-northland/render';
import { describe, expect, it, vi } from 'vitest';
import { AMOUNTS_FROM_ZOOM } from '../../../../src/entries/editor/layers/catalogue.js';
import { createViewLayers } from '../../../../src/entries/editor/layers/index.js';

/** The amounts layer, watched; every other layer a stand-in that draws nothing. */
const amounts = vi.hoisted(() => ({
  container: { visible: false },
  draw: vi.fn(),
  redraw: vi.fn(),
  rescale: vi.fn(),
  dispose: vi.fn(),
}));
const standIn = vi.hoisted(
  () => () =>
    new Proxy(
      { container: { visible: false }, wash: { visible: false }, numbers: { visible: false }, marks: {} },
      { get: (target, key) => (key in target ? target[key as keyof typeof target] : () => {}) },
    ),
);
vi.mock('pixi.js', async (original) => ({
  ...(await original<object>()),
  Container: class {
    visible = true;
    addChild(): void {}
    addChildAt(): void {}
    destroy(): void {}
  },
  Graphics: class {
    visible = true;
    destroy(): void {}
  },
}));
vi.mock('../../../../src/entries/editor/layers/amounts.js', () => ({ createAmountsLayer: () => amounts }));
vi.mock('../../../../src/entries/editor/layers/flat.js', () => ({ createFlatLayer: standIn }));
vi.mock('../../../../src/entries/editor/layers/walk.js', () => ({ createWalkLayer: standIn }));
vi.mock('../../../../src/entries/editor/layers/occupied.js', () => ({ createOccupiedLayer: standIn }));
vi.mock('../../../../src/entries/editor/layers/owners.js', () => ({ createOwnersLayer: standIn }));
vi.mock('../../../../src/entries/editor/layers/hover.js', () => ({ createHoverOutline: standIn }));
vi.mock('../../../../src/entries/editor/layers/heights.js', async (original) => ({
  ...(await original<object>()),
  createHeightsLayer: standIn,
}));

const CELLS = 8;
const VIEW = { minX: 0, maxX: 200, minY: 0, maxY: 120 };
const FAR = AMOUNTS_FROM_ZOOM / 2;

function layers() {
  const elevation = { liftAt: () => 0, liftAtNode: () => 0, maxLift: 0 } as unknown as ElevationField;
  const terrain = { width: CELLS, height: CELLS } as unknown as SceneTerrain;
  const renderer = { addViewOverlay: () => {}, addViewMarks: () => {} } as unknown as WorldRenderer;
  return createViewLayers({
    renderer,
    terrain,
    elevation,
    flatColours: () => ({}) as never,
    hexes: () => ({}) as never,
    world: () => ({}) as never,
    ownerColour: () => 0,
    amounts: () => {},
  });
}

describe('„Zasoby złóż” of the view layers', () => {
  it('draws the numbers again after the heights changed, and follows an edit made while they hide', () => {
    const view = layers();
    view.frame(VIEW, 1);
    view.set('amounts', true);
    expect(amounts.draw).toHaveBeenCalledTimes(1);
    view.changed('ground');
    expect(amounts.draw).toHaveBeenCalledTimes(2);
    // Below the zoom of the numbers the layer hides, and an edit still reaches the numbers drawn.
    view.frame(VIEW, FAR);
    const box = { x0: 1, x1: 1, y0: 2, y1: 2 };
    view.objectsChanged(box);
    expect(amounts.redraw).toHaveBeenCalledWith(box);
  });
});
