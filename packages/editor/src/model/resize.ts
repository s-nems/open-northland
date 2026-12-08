import { HALF_CELLS_PER_CELL, mapHoldsNode, NEUTRAL_TINT, type NodeBox } from '@open-northland/data';
import {
  type EditorTerrain,
  type FishShoal,
  IN_SET,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  NO_ROAD_KIND,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
  OUT_OF_SET,
  type TerrainLanes,
} from './terrain.js';

/** The side of a map „Zmień rozmiar mapy” and a new map take, in cells: editor design values within the
 * format's 1 to 1500. */
export const MAP_SIDE = { least: 60, most: 1500 } as const;

/** The side the map keeps when it grows or shrinks, as the nine-way picker shows it: a corner, an edge's
 *  middle, or the centre, where it changes on all four sides. */
export const RESIZE_ANCHORS = ['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se'] as const;
export type ResizeAnchor = (typeof RESIZE_ANCHORS)[number];

/** The new size in cells and the side the map keeps. */
export interface ResizeRequest {
  readonly width: number;
  readonly height: number;
  readonly anchor: ResizeAnchor;
}

/** Why a side of a size is refused. */
export type SideRefusal = 'notWhole' | 'tooSmall' | 'tooLarge';

/** Where a resize puts the map: its new size, and the columns and rows it gains on the west and the north,
 *  negative where it loses them there. */
export interface ResizeFrame {
  readonly width: number;
  readonly height: number;
  readonly west: number;
  /** Always even: an odd row sits half a cell east, so only a shift by whole pairs of rows keeps every
   *  cell beside the cells it had. */
  readonly north: number;
}

/** A map's size in cells. */
export interface CellSize {
  readonly width: number;
  readonly height: number;
}

/** Rows move in pairs (see {@link ResizeFrame.north}). */
const ROW_PAIR = 2;

/** Why `side` cannot be a side of a resized or new map, or null when it can. */
export function sideRefusal(side: number): SideRefusal | null {
  if (!Number.isInteger(side)) return 'notWhole';
  if (side < MAP_SIDE.least) return 'tooSmall';
  if (side > MAP_SIDE.most) return 'tooLarge';
  return null;
}

const WHOLE = /^\s*-?\d+\s*$/;

/** A side as typed: its number in cells, or why a map cannot have it. */
export type ReadSide = { readonly side: number } | { readonly refused: SideRefusal };

/** The side `typed` names: a whole number the editor takes as a map's side, or why not. */
export function readSide(typed: string): ReadSide {
  const side = WHOLE.test(typed) ? Number(typed) : Number.NaN;
  const refused = sideRefusal(side);
  return refused === null ? { side } : { refused };
}

/** `value` toward zero to a whole number of row pairs, never -0. */
const inRowPairs = (value: number): number => ROW_PAIR * Math.trunc(value / ROW_PAIR) + 0;

/**
 * Where `request` puts a map of `size`: the side it keeps stays where it is, the opposite side takes the
 * whole change, and a middle takes half of it, the odd cell on the east or the south. The north takes its
 * rows in pairs, rounded toward none, so a change of an odd number of rows there puts one row on the
 * other side. Growing therefore never cuts and cutting never grows. Throws a RangeError for a side
 * {@link sideRefusal} refuses.
 */
export function resizeFrame(size: CellSize, request: ResizeRequest): ResizeFrame {
  for (const side of [request.width, request.height]) {
    const refused = sideRefusal(side);
    if (refused !== null) throw new RangeError(`resize: a side of ${side} cells is refused (${refused})`);
  }
  const grownX = request.width - size.width;
  const grownY = request.height - size.height;
  const { anchor } = request;
  const west = anchor.includes('w') ? 0 : anchor.includes('e') ? grownX : Math.trunc(grownX / 2) + 0;
  const north = anchor.includes('n') ? 0 : inRowPairs(anchor.includes('s') ? grownY : grownY / 2);
  return { width: request.width, height: request.height, west, north };
}

/** A node's place once the map moves by `frame`: two nodes for each column and row it gains on the west
 *  and the north. Whether the place lies on the new map is `mapHoldsNode(frame, ...)`. */
export type NodeShift = (hx: number, hy: number) => { readonly hx: number; readonly hy: number };

export function nodeShift(frame: ResizeFrame): NodeShift {
  const dx = frame.west * HALF_CELLS_PER_CELL;
  const dy = frame.north * HALF_CELLS_PER_CELL;
  return (hx, hy) => ({ hx: hx + dx, hy: hy + dy });
}

/** The cell index `cell` of a map `from` cells wide takes under `frame`, or null where the frame cuts the
 *  cell off. */
export function movedCell(cell: number, from: CellSize, frame: ResizeFrame): number | null {
  const column = (cell % from.width) + frame.west;
  const row = Math.floor(cell / from.width) + frame.north;
  return column < 0 || row < 0 || column >= frame.width || row >= frame.height
    ? null
    : row * frame.width + column;
}

/** What a terrain loses to a resize that cuts. */
export interface TerrainLosses {
  /** The landscape objects cut off, by the name of their kind. */
  readonly objects: ReadonlyMap<string, number>;
  /** Of them, those with an owner: walls and gates. */
  readonly owned: number;
  readonly shoals: number;
  /** The road's nodes cut off. */
  readonly roads: number;
  readonly tinted: number;
  /** The cells an author fixed by hand cut off: picked transitions and shade exceptions. */
  readonly handFixed: number;
}

/** The cells of the old map a frame keeps, in the new map's columns and rows. */
interface Overlap {
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}

/** The new map's cells that hold an old one: the old map moved by the frame and cut to it. */
export function overlapOf(size: CellSize, frame: ResizeFrame): Overlap {
  return {
    minCol: Math.max(0, frame.west),
    maxCol: Math.min(frame.width, size.width + frame.west) - 1,
    minRow: Math.max(0, frame.north),
    maxRow: Math.min(frame.height, size.height + frame.north) - 1,
  };
}

type Lane = TerrainLanes[keyof TerrainLanes];

/** A new lane of `length` like `lane`, filled with `empty`. */
function laneLike<Array extends Lane>(lane: Array, length: number, empty: number): Array {
  const made = new (lane.constructor as new (length: number) => Array)(length);
  if (empty !== 0) made.fill(empty);
  return made;
}

/** The cell lanes a new cell takes from the old cell nearest it, so the map goes on as its edge was: its
 *  ground and the patterns it is baked from, its height and its tint. */
const EXTENDED: ReadonlySet<keyof TerrainLanes> = new Set([
  'materials',
  'groundA',
  'groundB',
  'elevation',
  'tints',
]);

/** What a new cell or node holds in every other lane. */
const EMPTY: { readonly [Lane in keyof TerrainLanes]: number } = {
  materials: 0,
  groundA: 0,
  groundB: 0,
  transitionsA1: 0,
  transitionsB1: 0,
  transitionsA2: 0,
  transitionsB2: 0,
  elevation: 0,
  tints: NEUTRAL_TINT,
  shade: NO_SHADE_EXCEPTION,
  picks: OUT_OF_SET,
  roughness: NO_ROUGHNESS_EXCEPTION,
  roads: OUT_OF_SET,
  roadKind: NO_ROAD_KIND,
  objectType: NO_OBJECT,
  objectLevel: 0,
  objectOwner: NO_OWNER,
  objectChest: NO_CHEST,
  objectTint: NEUTRAL_TINT,
  objectInfinite: OUT_OF_SET,
};

/**
 * `terrain` in `frame`, in lanes of its own: every cell and node the frame keeps at its moved place,
 * and every new cell with the ground, the height and the tint of the old cell nearest it and nothing
 * else, its patterns waiting to be baked by the ground rules. The shoals keep their order. The terrain
 * is left as it was. It costs a pass over the new lanes.
 */
export function movedTerrain(terrain: EditorTerrain, frame: ResizeFrame): EditorTerrain {
  const { width, height, lanes } = terrain;
  const moved = {} as { -readonly [Lane in keyof TerrainLanes]: TerrainLanes[Lane] };
  for (const name of Object.keys(lanes) as (keyof TerrainLanes)[]) {
    const from: Lane = lanes[name];
    const cells = from.length === width * height;
    const scale = cells ? 1 : HALF_CELLS_PER_CELL;
    const [oldWidth, newWidth, newHeight] = [width * scale, frame.width * scale, frame.height * scale];
    const oldHeight = from.length / oldWidth;
    const [dx, dy] = [frame.west * scale, frame.north * scale];
    const to = laneLike(from, newWidth * newHeight, EMPTY[name]);
    const extended = cells && EXTENDED.has(name);
    const firstColumn = Math.max(0, dx);
    const lastColumn = Math.min(newWidth, oldWidth + dx);
    for (let row = 0; row < newHeight; row++) {
      const oldRow = row - dy;
      const at = row * newWidth;
      if (oldRow >= 0 && oldRow < oldHeight) {
        to.set(
          from.subarray(oldRow * oldWidth + firstColumn - dx, oldRow * oldWidth + lastColumn - dx),
          at + firstColumn,
        );
      }
      if (!extended) continue;
      // A new cell takes the nearest cell of the old map, so a new row repeats the edge row.
      const source = Math.min(Math.max(oldRow, 0), oldHeight - 1) * oldWidth;
      const inside = oldRow >= 0 && oldRow < oldHeight;
      for (let column = 0; column < newWidth; column++) {
        if (inside && column >= firstColumn && column < lastColumn) continue;
        to[at + column] = from[source + Math.min(Math.max(column - dx, 0), oldWidth - 1)] ?? 0;
      }
    }
    Object.assign(moved, { [name]: to });
  }
  const shift = nodeShift(frame);
  const fish: FishShoal[] = [];
  for (const shoal of terrain.fish) {
    const at = shift(shoal.hx, shoal.hy);
    if (mapHoldsNode(frame, at.hx, at.hy)) fish.push({ ...at, count: shoal.count });
  }
  return {
    header: terrain.header,
    width: frame.width,
    height: frame.height,
    names: {
      materials: [...terrain.names.materials],
      patterns: [...terrain.names.patterns],
      transitions: [...terrain.names.transitions],
      objects: [...terrain.names.objects],
      roadKinds: [...terrain.names.roadKinds],
    },
    lanes: moved,
    fish,
  };
}

/** What `terrain` loses to a resize to `frame`: what it holds on the cells and nodes the frame cuts off.
 *  It costs a pass over those alone. */
export function terrainLosses(terrain: EditorTerrain, frame: ResizeFrame): TerrainLosses {
  const { width, height, lanes, names } = terrain;
  const kept = keptBox(overlapOf(terrain, frame), frame);
  let [tinted, handFixed] = [0, 0];
  forEachCut(width, height, kept.cells, (cell) => {
    if ((lanes.tints[cell] ?? NEUTRAL_TINT) !== NEUTRAL_TINT) tinted++;
    if (lanes.picks[cell] === IN_SET || lanes.shade[cell] !== NO_SHADE_EXCEPTION) handFixed++;
  });
  const objects = new Map<string, number>();
  let [owned, roads] = [0, 0];
  forEachCut(width * HALF_CELLS_PER_CELL, height * HALF_CELLS_PER_CELL, kept.nodes, (node) => {
    if (lanes.roads[node] === IN_SET) roads++;
    const type = lanes.objectType[node] ?? NO_OBJECT;
    if (type === NO_OBJECT) return;
    const name = names.objects[type] ?? '';
    objects.set(name, (objects.get(name) ?? 0) + 1);
    if (lanes.objectOwner[node] !== NO_OWNER) owned++;
  });
  const shift = nodeShift(frame);
  const shoals = terrain.fish.filter((shoal) => {
    const at = shift(shoal.hx, shoal.hy);
    return !mapHoldsNode(frame, at.hx, at.hy);
  }).length;
  return { objects, owned, shoals, roads, tinted, handFixed };
}

/** Calls `cut` with the index of each place of a `width x height` grid outside the box `kept`. */
function forEachCut(width: number, height: number, kept: NodeBox, cut: (index: number) => void): void {
  for (let y = 0; y < height; y++) {
    const keptRow = y >= kept.minHy && y <= kept.maxHy;
    const row = y * width;
    if (!keptRow) {
      for (let x = 0; x < width; x++) cut(row + x);
      continue;
    }
    for (let x = 0; x < kept.minHx; x++) cut(row + x);
    for (let x = kept.maxHx + 1; x < width; x++) cut(row + x);
  }
}

/** The old map's cells and nodes `overlap` keeps, in the old map's own columns and rows. */
function keptBox(overlap: Overlap, frame: ResizeFrame): { readonly cells: NodeBox; readonly nodes: NodeBox } {
  const cells = {
    minHx: overlap.minCol - frame.west,
    maxHx: overlap.maxCol - frame.west,
    minHy: overlap.minRow - frame.north,
    maxHy: overlap.maxRow - frame.north,
  };
  const nodes = {
    minHx: cells.minHx * HALF_CELLS_PER_CELL,
    maxHx: (cells.maxHx + 1) * HALF_CELLS_PER_CELL - 1,
    minHy: cells.minHy * HALF_CELLS_PER_CELL,
    maxHy: (cells.maxHy + 1) * HALF_CELLS_PER_CELL - 1,
  };
  return { cells, nodes };
}
