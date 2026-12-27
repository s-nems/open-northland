import {
  type CellBox,
  type ElevationField,
  flatTileColour,
  type SceneTerrain,
  type Viewport,
  type WorldRenderer,
} from '@open-northland/render';
import type { NodeFactsAnswer, WorldSnapshot } from '@open-northland/sim';
import type { SnapshotEntity } from '@open-northland/world/game/snapshot/index';
import { nodeBounds, type Tile } from '@open-northland/world-view/picking';
import { Container, Graphics } from 'pixi.js';
import { type AmountSource, createAmountsLayer } from './amounts.js';
import {
  AMOUNTS_FROM_ZOOM,
  GRID_FROM_ZOOM,
  HEIGHT_NUMBERS_FROM_ZOOM,
  HEX_LAYERS,
  HEX_MARKS_FROM_ZOOM,
  LABELS_FROM_ZOOM,
  OWNER_NUMBERS_FROM_ZOOM,
  TINT_MARKS_FROM_ZOOM,
  type ViewLayerId,
} from './catalogue.js';
import { type CellGrid, type CellRange, cellsOfNodes } from './cells.js';
import { createFlatLayer, type FlatColours } from './flat.js';
import { drawGrid, GRID_THICK_FROM_ZOOM, nodeCentre } from './grid.js';
import { createHeightsLayer } from './heights.js';
import { createHoverOutline } from './hover.js';
import type { ThingLabel } from './label-layout.js';
import { createLabelsLayer } from './labels.js';
import type { HeightRange } from './land-heights.js';
import { createOccupiedLayer } from './occupied.js';
import { createOwnersLayer } from './owners.js';
import { createPicksLayer, type HandFixedLanes } from './picks.js';
import {
  DRAWN_MARGIN,
  grownRange,
  NODE_STEP_X,
  NODE_STEP_Y,
  type NodeGrid,
  type NodeRange,
  rangeCovers,
  visibleNodes,
  worldBoxOf,
} from './range.js';
import { createSurroundingsLayer, type WorldStart } from './surroundings.js';
import { createTiledPart, type TiledPart } from './tiles.js';
import { createTintsLayer } from './tints.js';
import { createWalkLayer } from './walk.js';

/** The parts that draw the ground's lanes or lie on its heights, and the ones that draw the editor
 *  world. */
const GROUND_PARTS: readonly LayerPart[] = ['flat', 'picks', 'wash', 'numbers', 'grid', 'amounts'];
const WORLD_PARTS: readonly LayerPart[] = ['walk', 'marks', 'occupied', 'owners', 'starts', 'labels'];
const TINT_PARTS: readonly LayerPart[] = ['tints'];
const PICKS_PARTS: readonly LayerPart[] = ['picks'];
const ROUGHNESS_PARTS: readonly LayerPart[] = ['marks'];

/** The parts that draw each thing a change can be told of. */
const PARTS_CHANGED = {
  ground: GROUND_PARTS,
  world: WORLD_PARTS,
  tints: TINT_PARTS,
  picks: PICKS_PARTS,
  roughness: ROUGHNESS_PARTS,
} as const satisfies Readonly<Record<string, readonly LayerPart[]>>;
type LayerChange = keyof typeof PARTS_CHANGED;

/** A ground pattern whose page could not be read. An editor design value: a mid grey. */
const UNREAD_GROUND = 0x808080;

/** What a layer draws, each kept over its own part of the map. */
type LayerPart =
  | 'flat'
  | 'picks'
  | 'wash'
  | 'numbers'
  | 'grid'
  | 'tints'
  | 'amounts'
  | 'walk'
  | 'marks'
  | 'occupied'
  | 'owners'
  | 'starts'
  | 'labels';
const PARTS_OF: Readonly<Record<ViewLayerId, readonly LayerPart[]>> = {
  grid: ['grid'],
  heights: ['wash', 'numbers'],
  tints: ['tints'],
  amounts: ['amounts'],
  walk: ['walk', 'marks'],
  occupied: ['occupied'],
  owners: ['owners'],
  starts: ['starts'],
  labels: ['labels'],
  flat: ['flat', 'picks'],
  // The world's renderer fades its own sprites; the layers draw nothing for it.
  seeThrough: [],
  // The game's own overlay draws the networks (`view/signposts.ts`).
  signposts: [],
};

/**
 * Each ground triangle's flat colour: its pattern's mean colour where the pages give one, grey where
 * they do not; a synthetic grid without ground lanes takes its cells' typeId placeholder colours.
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
  if (ground !== undefined) {
    const ofPattern = ground.patterns.map((_name, pattern) =>
      slot(patternColours?.[pattern] ?? UNREAD_GROUND),
    );
    return {
      palette,
      colourOf: (col, row, half) =>
        ofPattern[(half === 'a' ? ground.a : ground.b)[row * width + col] ?? -1] ?? 0,
    };
  }
  const typeIds = terrain.typeIds ?? [];
  const ofType = new Map<number, number>();
  for (const typeId of new Set(typeIds)) ofType.set(typeId, slot(flatTileColour(typeId)));
  return { palette, colourOf: (col, row) => ofType.get(typeIds[row * width + col] ?? -1) ?? 0 };
}

export interface ViewLayersDeps {
  readonly renderer: WorldRenderer;
  readonly terrain: SceneTerrain;
  readonly elevation: ElevationField;
  /** The ground's flat colours; another object once the pattern dictionary gained a name. */
  readonly flatColours: () => FlatColours;
  /** The editor world's facts of every node as it now stands, which the hex layers draw. */
  readonly hexes: () => NodeFactsAnswer;
  /** The editor world as it now stands, whose owned things carry the pennants. */
  readonly world: () => WorldSnapshot;
  /** What „Podpisy” writes at a thing of that world; null leaves it unlabelled. */
  readonly labelOf: (thing: SnapshotEntity) => ThingLabel | null;
  /** The words of a label that stands for several things. */
  readonly counted: () => string;
  /** An owner's pennant colour. */
  readonly ownerColour: (player: number) => number;
  /** The deposits' and shoals' amounts, which „Zasoby złóż” writes beside them. */
  readonly amounts: AmountSource;
  /** The map's tint colours, the lane the model edits. */
  readonly tints: Uint32Array;
  /** The starts of the world as it now stands. */
  readonly starts: () => readonly WorldStart[];
  /** The lanes the model edits that say which cells were fixed by hand. */
  readonly handFixed: HandFixedLanes;
  /** The roughness exceptions, the lane the model edits, which „Chodzenie i budowa” rings. */
  readonly roughness: Uint8Array;
}

/**
 * The layers of the view bar: drawn in world px, the hex layers, the pennants and the cursor's hex over
 * every sprite and the others over the ground and under them, each only over the part of the map the
 * view shows plus a margin, and drawn again when the view leaves that part. Nothing is drawn for a layer
 * that is off.
 */
export interface ViewLayers {
  /** The ends of the „Wysokości” wash, the land counted the first time they are read. */
  readonly heights: HeightRange;
  set(layer: ViewLayerId, on: boolean): void;
  /** Whether „Okolice startów” numbers the starts: not where the Gracze stage marks them itself. */
  numberStarts(on: boolean): void;
  /** How far „Okolice startów” reaches round a start, in hexes. */
  startsReach(hexes: number): void;
  /** After the view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  /** The hex under the cursor, outlined while a hex layer is on; null over no hex. */
  hover(hex: Tile | null): void;
  /** The ground, the world, the tints, the cells fixed by hand or the roughness exceptions changed, in
   *  `box` or anywhere: the layers that draw it are drawn again there where the view shows them. The
   *  ground's layers take their flat colours anew. */
  changed(what: LayerChange, box?: CellBox): void;
  /** An edit of the ground in `box` ended: the world's layers, which lie on its heights, are drawn again
   *  there, as an edit of the heights alone builds no new world. Whether the ends of the „Wysokości” wash
   *  moved, which draws its wash again. */
  groundSettled(box: CellBox): boolean;
  /** The map's objects changed inside `box`: what the layers draw of them there is drawn again. */
  objectsChanged(box: NodeRange): void;
  dispose(): void;
}

export function createViewLayers({
  renderer,
  terrain,
  elevation,
  flatColours,
  hexes,
  world,
  labelOf,
  counted,
  ownerColour,
  amounts,
  tints,
  starts,
  handFixed,
  roughness,
}: ViewLayersDeps): ViewLayers {
  const nodes: NodeGrid = nodeBounds(terrain);
  const cells: CellGrid = {
    width: terrain.width,
    height: terrain.height,
    liftAt: (col, row) => elevation.liftAt(col, row),
  };
  const root = new Container();
  let flatFrom = flatColours();
  let flat = createFlatLayer(cells, flatFrom);
  const flatTiles = createTiledPart(cells, (range) => flat.tile(range));
  const heights = createHeightsLayer(cells, elevation, terrain);
  const washTiles = createTiledPart(cells, heights.washTile);
  const grid = new Graphics();
  const walk = createWalkLayer(cells, elevation, hexes, roughness);
  const walkTiles = createTiledPart(cells, walk.washTile);
  /** The parts drawn in tiles, which an edit draws again only where it changed them. */
  const tiled = new Map<LayerPart, TiledPart>([
    ['flat', flatTiles],
    ['wash', washTiles],
    ['walk', walkTiles],
  ]);
  const occupied = createOccupiedLayer(cells, hexes);
  const hovered = createHoverOutline(cells);
  const surroundings = createSurroundingsLayer((hx, hy) => nodeCentre(hx, hy, cells), {
    minX: 0,
    maxX: (nodes.width - 1) * NODE_STEP_X,
    minY: 0,
    maxY: (nodes.height - 1) * NODE_STEP_Y,
  });
  root.addChild(flatTiles.container, washTiles.container, surroundings.wash, grid, heights.numbers);
  renderer.addViewOverlay(root);
  // Over the sprites, translucent: a forest or a building no longer hides the states it causes, a
  // pennant marks a thing, and the cursor's hex shows under a tree or a roof.
  const owners = createOwnersLayer(world, elevation, ownerColour);
  const amountNumbers = createAmountsLayer(amounts, elevation);
  const labels = createLabelsLayer({ world, labelOf, ownerColour, counted, elevation });
  const tinted = createTintsLayer(cells, tints);
  const picked = createPicksLayer(cells, handFixed);
  const overSprites = new Container();
  overSprites.addChild(
    tinted.container,
    picked.container,
    walkTiles.container,
    walk.marks,
    occupied.container,
    owners.container,
    amountNumbers.container,
    labels.container,
    surroundings.marks,
    hovered.container,
  );
  renderer.addViewMarks(overSprites);

  const on = new Set<ViewLayerId>();
  /** The nodes each part was last drawn over; absent until it is drawn again. */
  const drawn = new Map<LayerPart, NodeRange>();
  let last: { readonly view: Viewport; readonly scale: number } | null = null;
  /** Whether the grid was last drawn with its thick line. */
  let thickGrid = false;
  let hex: Tile | null = null;
  /** The zoom the pennants and the cursor's outline were last sized for. */
  let sizedFor: number | null = null;

  /** Draw `part` over the nodes around `visible` unless they are drawn already. */
  const keep = (part: LayerPart, visible: NodeRange | null, draw: (nodes: NodeRange) => void): void => {
    const before = drawn.get(part);
    if (visible === null || (before !== undefined && rangeCovers(before, visible))) return;
    const around = grownRange(visible, DRAWN_MARGIN, nodes);
    draw(around);
    drawn.set(part, around);
  };
  const cellsOf = (range: NodeRange): CellRange => cellsOfNodes(range, cells);
  /** Draw the tiles of `part` over `visible` and keep those within the margin round it. */
  const cover = (part: TiledPart, visible: NodeRange | null): void => {
    if (visible !== null) part.cover(cellsOf(visible), cellsOf(grownRange(visible, DRAWN_MARGIN, nodes)));
  };
  /** The cells whose layers an edit of `box` moved: a lattice vertex is shared with the cells round it. */
  const touchedBy = (box: CellBox): CellRange => ({
    c0: Math.max(0, box.minCol - 1),
    c1: Math.min(cells.width - 1, box.maxCol + 1),
    r0: Math.max(0, box.minRow - 1),
    r1: Math.min(cells.height - 1, box.maxRow + 1),
  });

  const redraw = (view: Viewport, scale: number): void => {
    const visible = visibleNodes(view, elevation.maxLift, nodes);
    flatTiles.container.visible = on.has('flat');
    picked.container.visible = on.has('flat');
    if (on.has('flat')) {
      cover(flatTiles, visible);
      // The dots keep their size on screen, so the zoom draws them anew.
      if (scale !== sizedFor) drawn.delete('picks');
      keep('picks', visible, (range) => picked.draw(cellsOf(range), scale));
    }
    washTiles.container.visible = on.has('heights');
    if (on.has('heights')) cover(washTiles, visible);
    const numbered = on.has('heights') && scale >= HEIGHT_NUMBERS_FROM_ZOOM;
    heights.numbers.visible = numbered;
    if (numbered) keep('numbers', visible, (range) => heights.drawNumbers(cellsOf(range)));
    const outlined = on.has('grid') && scale >= GRID_FROM_ZOOM;
    grid.visible = outlined;
    const thick = scale >= GRID_THICK_FROM_ZOOM;
    if (thick !== thickGrid) drawn.delete('grid');
    thickGrid = thick;
    if (outlined) keep('grid', visible, (range) => drawGrid(grid, range, cells, thick));
    const tintMarked = on.has('tints') && scale >= TINT_MARKS_FROM_ZOOM;
    tinted.container.visible = tintMarked;
    if (tintMarked) keep('tints', visible, (range) => tinted.draw(cellsOf(range)));
    const amounted = on.has('amounts') && scale >= AMOUNTS_FROM_ZOOM;
    amountNumbers.container.visible = amounted;
    if (amounted) keep('amounts', visible, (range) => amountNumbers.draw(range));
    walkTiles.container.visible = on.has('walk');
    if (on.has('walk')) cover(walkTiles, visible);
    const marked = on.has('walk') && scale >= HEX_MARKS_FROM_ZOOM;
    walk.marks.visible = marked;
    if (marked) keep('marks', visible, (range) => walk.drawMarks(range));
    const taken = on.has('occupied') && scale >= GRID_FROM_ZOOM;
    occupied.container.visible = taken;
    occupied.setZoom(scale);
    if (taken) keep('occupied', visible, (range) => occupied.draw(range));
    owners.container.visible = on.has('owners');
    if (on.has('owners')) keep('owners', visible, (range) => owners.draw(range));
    const labelled = on.has('labels') && scale >= LABELS_FROM_ZOOM;
    labels.container.visible = labelled;
    if (labelled) {
      // A label keeps its size on screen, so the zoom merges and places them anew.
      if (scale !== sizedFor) drawn.delete('labels');
      keep('labels', visible, (range) => labels.draw(range, scale));
    }
    surroundings.wash.visible = on.has('starts');
    surroundings.marks.visible = on.has('starts');
    if (on.has('starts')) {
      // The zoom sizes the lines anew.
      if (scale !== sizedFor) drawn.delete('starts');
      keep('starts', visible, (range) => surroundings.draw(starts(), scale, worldBoxOf(range)));
    }
    if (scale !== sizedFor) {
      sizedFor = scale;
      owners.rescale(scale, scale >= OWNER_NUMBERS_FROM_ZOOM);
      amountNumbers.rescale(scale);
      outline();
    }
  };
  /** The cursor's hex, while a hex layer is on. */
  const outline = (): void => {
    const shown = [...HEX_LAYERS].some((layer) => on.has(layer)) ? hex : null;
    hovered.draw(shown, last?.scale ?? 1);
  };

  const changed = (what: LayerChange, box?: CellBox): void => {
    const colours = flatColours();
    if (what === 'ground' && colours !== flatFrom) {
      // Another palette: the dictionary gained a pattern.
      flatTiles.invalidate(null);
      flat.dispose();
      flatFrom = colours;
      flat = createFlatLayer(cells, colours);
    }
    const touched = box === undefined ? null : touchedBy(box);
    for (const part of PARTS_CHANGED[what]) {
      const tiles = tiled.get(part);
      if (tiles !== undefined) tiles.invalidate(touched);
      else drawn.delete(part);
      if (part === 'numbers') heights.forgetNumbers(touched);
    }
    if (last !== null) redraw(last.view, last.scale);
  };

  return {
    get heights() {
      return heights.range;
    },
    numberStarts: (on) => surroundings.numbered(on),
    startsReach(hexes) {
      if (!surroundings.reach(hexes)) return;
      drawn.delete('starts');
      if (last !== null) redraw(last.view, last.scale);
    },
    set(layer, next) {
      if (next) on.add(layer);
      else on.delete(layer);
      // A layer switched on draws afresh: the view may have moved while it was off. One switched off lets
      // go of its tiles.
      for (const part of PARTS_OF[layer]) {
        if (next) drawn.delete(part);
        else tiled.get(part)?.invalidate(null);
      }
      if (last !== null) redraw(last.view, last.scale);
      outline();
    },
    frame(view, scale) {
      last = { view, scale };
      redraw(view, scale);
    },
    hover(next) {
      if (next?.col === hex?.col && next?.row === hex?.row) return;
      hex = next;
      outline();
    },
    changed,
    groundSettled(box) {
      changed('world', box);
      if (!heights.settled(box)) return false;
      washTiles.invalidate(null);
      if (last !== null) redraw(last.view, last.scale);
      return true;
    },
    // Hidden or not, the numbers drawn so far follow, so zooming in shows no old number.
    objectsChanged: (box) => amountNumbers.redraw(box),
    dispose() {
      for (const tiles of tiled.values()) tiles.dispose();
      flat.dispose();
      heights.dispose();
      walk.dispose();
      occupied.dispose();
      owners.dispose();
      amountNumbers.dispose();
      labels.dispose();
      tinted.dispose();
      picked.dispose();
      surroundings.dispose();
      hovered.dispose();
      overSprites.destroy();
      grid.destroy();
      root.destroy();
    },
  };
}
