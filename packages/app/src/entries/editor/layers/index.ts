import {
  type ElevationField,
  flatTileColour,
  type SceneTerrain,
  type Viewport,
  type WorldRenderer,
} from '@open-northland/render';
import { Container, Graphics } from 'pixi.js';
import { type CellGrid, type CellRange, cellsOfNodes } from './cells.js';
import { createFlatLayer, type FlatColours } from './flat.js';
import { drawGrid } from './grid.js';
import { createHeightsLayer } from './heights.js';
import { grownRange, type NodeGrid, type NodeRange, rangeCovers, visibleNodes } from './range.js';

/** The view bar's layers that draw from the map alone (UI.md "View layers"), in the bar's order. */
export const VIEW_LAYERS = ['grid', 'heights', 'flat'] as const;
export type ViewLayerId = (typeof VIEW_LAYERS)[number];

/** „Siatka” draws no outline below this zoom: a hex is then under 12 px wide (34 px × 35 %). An editor
 *  design value. */
export const GRID_FROM_ZOOM = 0.35;
/** „Wysokości” numbers its cells from this zoom. An editor design value. */
export const HEIGHT_NUMBERS_FROM_ZOOM = 1.5;
/** A drawn layer reaches this share of the view past each side, so a pan redraws it only now and then. */
const DRAWN_MARGIN = 0.25;
/** A ground pattern whose page could not be read. An editor design value: a mid grey. */
const UNREAD_GROUND = 0x808080;
const NODES_PER_CELL = 2;

/** What a layer draws, each kept over its own part of the map. */
type LayerPart = 'flat' | 'wash' | 'numbers' | 'grid';
const PARTS_OF: Readonly<Record<ViewLayerId, readonly LayerPart[]>> = {
  grid: ['grid'],
  heights: ['wash', 'numbers'],
  flat: ['flat'],
};

/**
 * Each ground triangle's flat colour: its pattern's mean colour where the map's ground lanes and pages
 * give one, else the placeholder colour of its cell's typeId, as the ground draws without textures.
 */
export function flatColoursOf(
  terrain: SceneTerrain,
  patternColours: readonly (number | undefined)[] | null,
): FlatColours {
  const palette: number[] = [];
  const indexOf = new Map<number, number>();
  const slot = (colour: number): number => {
    const known = indexOf.get(colour);
    if (known !== undefined) return known;
    indexOf.set(colour, palette.length);
    palette.push(colour);
    return palette.length - 1;
  };
  const { ground, width } = terrain;
  if (ground !== undefined && patternColours !== null) {
    const ofPattern = ground.patterns.map((_name, pattern) => slot(patternColours[pattern] ?? UNREAD_GROUND));
    return {
      palette,
      colourOf: (col, row, half) =>
        ofPattern[(half === 'a' ? ground.a : ground.b)[row * width + col] ?? -1] ?? 0,
    };
  }
  const ofType = new Map<number, number>();
  for (const typeId of new Set(terrain.typeIds)) ofType.set(typeId, slot(flatTileColour(typeId)));
  return { palette, colourOf: (col, row) => ofType.get(terrain.typeIds[row * width + col] ?? -1) ?? 0 };
}

export interface ViewLayersDeps {
  readonly renderer: WorldRenderer;
  readonly terrain: SceneTerrain;
  readonly elevation: ElevationField;
  readonly flatColours: FlatColours;
}

/**
 * The layers of the view bar that need no world: drawn in world px over the ground and under every
 * sprite, each only over the part of the map the view shows plus a margin, and drawn again when the
 * view leaves that part. Nothing is drawn for a layer that is off.
 */
export interface ViewLayers {
  set(layer: ViewLayerId, on: boolean): void;
  /** After the view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  dispose(): void;
}

export function createViewLayers({ renderer, terrain, elevation, flatColours }: ViewLayersDeps): ViewLayers {
  const nodes: NodeGrid = { width: terrain.width * NODES_PER_CELL, height: terrain.height * NODES_PER_CELL };
  const cells: CellGrid = {
    width: terrain.width,
    height: terrain.height,
    liftAt: (col, row) => elevation.liftAt(col, row),
  };
  const root = new Container();
  const flat = createFlatLayer(cells, flatColours);
  const heights = createHeightsLayer(cells, terrain.elevation ?? []);
  const grid = new Graphics();
  root.addChild(flat.container, heights.wash, grid, heights.numbers);
  renderer.addViewOverlay(root);

  const on = new Set<ViewLayerId>();
  /** The nodes each part was last drawn over; absent until it is drawn again. */
  const drawn = new Map<LayerPart, NodeRange>();
  let last: { readonly view: Viewport; readonly scale: number } | null = null;

  /** Draw `part` over the nodes around `visible` unless they are drawn already. */
  const keep = (part: LayerPart, visible: NodeRange | null, draw: (nodes: NodeRange) => void): void => {
    const before = drawn.get(part);
    if (visible === null || (before !== undefined && rangeCovers(before, visible))) return;
    const around = grownRange(visible, DRAWN_MARGIN, nodes);
    draw(around);
    drawn.set(part, around);
  };
  const cellsOf = (range: NodeRange): CellRange => cellsOfNodes(range, cells);

  const redraw = (view: Viewport, scale: number): void => {
    const visible = visibleNodes(view, elevation.maxLift, nodes);
    flat.container.visible = on.has('flat');
    if (on.has('flat')) keep('flat', visible, (range) => flat.draw(cellsOf(range)));
    heights.wash.visible = on.has('heights');
    if (on.has('heights')) keep('wash', visible, (range) => heights.drawWash(cellsOf(range)));
    const numbered = on.has('heights') && scale >= HEIGHT_NUMBERS_FROM_ZOOM;
    heights.numbers.visible = numbered;
    if (numbered) keep('numbers', visible, (range) => heights.drawNumbers(cellsOf(range)));
    const outlined = on.has('grid') && scale >= GRID_FROM_ZOOM;
    grid.visible = outlined;
    if (outlined) keep('grid', visible, (range) => drawGrid(grid, range, elevation, nodes));
  };

  return {
    set(layer, next) {
      if (next) on.add(layer);
      else on.delete(layer);
      // A layer switched on draws afresh: the view may have moved while it was off.
      if (next) for (const part of PARTS_OF[layer]) drawn.delete(part);
      if (last !== null) redraw(last.view, last.scale);
    },
    frame(view, scale) {
      last = { view, scale };
      redraw(view, scale);
    },
    dispose() {
      flat.dispose();
      heights.dispose();
      grid.destroy();
      root.destroy();
    },
  };
}
