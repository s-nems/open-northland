import { HALF_CELLS_PER_CELL, NEUTRAL_TINT } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import type { CellSize } from './resize.js';
import { NO_OWNER } from './terrain.js';

type Unit = ScriptDocument['units'][number];
type Family = ScriptDocument['families'][number];

/**
 * A region of the map's cells, copied with what stands on it, measured in half-node steps: `u = 2 hx +
 * (hy & 1)` across, so a node of an odd row, which sits half a node east, lies on a whole step, and
 * `v = hy` down. The vertex of row `k` and column `j` lies at `u = 4j + 2 s`, `v = 2k`, where `s` is 1 for
 * a row that sits half a cell east: `(k + shift)` odd. Its east, south-east and south-west neighbours lie
 * `(4, 0)`, `(2, 2)` and `(-2, 2)` away, and a node is a vertex or the middle of an edge between two.
 * Mirrors and the half turn map these steps onto themselves, so they are exact.
 */
export interface RegionShape {
  readonly columns: number;
  readonly rows: number;
  readonly shift: 0 | 1;
}

/** Steps between neighbouring vertices of a row, between rows, and the shift of a row half a cell east;
 *  a node is two steps across. */
export const COLUMN_STEP = 4;
export const ROW_STEP = 2;
export const ROW_SHIFT = 2;
const NODE_STEPS = 2;
/** The middle of a slanted edge lies half a row shift across and half a row down from its upper end. */
const HALF_SHIFT = ROW_SHIFT / 2;
const HALF_ROW = ROW_STEP / 2;

/** The lanes of one triangle of every cell of the region, A or B, at the index of the cell's vertex. A
 *  triangle with a corner outside the region holds zeros: a paste bakes it where it lands. */
interface RegionTriangles {
  /** An index into the region's `patterns`: the pattern it was copied with. */
  readonly pattern: Uint16Array;
  /** 1 where it takes the rule's tile wherever it lands, so the ground stays seamless: where its pattern
   *  was the one the ground rules tile its material with where it was copied, and wherever a quarter
   *  turn resampled it. */
  readonly tiled: Uint8Array;
  /** 1 where its cell was in `picks`. */
  readonly picked: Uint8Array;
  readonly layers: readonly [RegionLayer, RegionLayer];
}

/** One layer of overlays of a triangle, its corners as a mask whose bit `i` is corner `i` (A: own,
 *  south-east, south-west; B: own, east, south-east). */
interface RegionLayer {
  /** 0 for none, else one past an index into the region's `transitions`. */
  readonly record: Uint16Array;
  readonly corners: Uint8Array;
  /** What the transition rule laid there where it was copied: a ground kind on `ruledCorners`, which
   *  are 0 for a bare layer. A paste keeps the copied overlays where the rule answers so again. */
  readonly ruledKind: Uint8Array;
  readonly ruledCorners: Uint8Array;
}

/** Things on the region's nodes, each at its packed place (`regionNode`). */
interface RegionNodes {
  readonly roads: Uint32Array;
  /** The road nodes of a kind other than stone, a subset of `roads`. */
  readonly roadKinds: {
    readonly at: Uint32Array;
    /** An index into the region's `roadKinds`. */
    readonly kind: Uint16Array;
  };
  readonly roughness: { readonly at: Uint32Array; readonly values: Uint8Array };
  readonly objects: {
    readonly at: Uint32Array;
    /** An index into the region's `objects`. */
    readonly type: Uint32Array;
    readonly level: Uint8Array;
    /** A seat, or `NO_OWNER`. */
    readonly owner: Uint8Array;
    /** A chest's contents (`objectChest`), or `NO_CHEST`. */
    readonly chest: Uint8Array;
    /** The object's tint (`objectTint`), or `NEUTRAL_TINT`. */
    readonly tint: Uint32Array;
    /** Whether the deposit is infinite (`objectInfinite`), `IN_SET` or `OUT_OF_SET`. */
    readonly infinite: Uint8Array;
  };
}

/** A region as the clipboard holds it, independent of the map it came from. */
export interface Region extends RegionShape {
  /** The names its indexes take: ground materials, patterns, transition records, object kinds, road
   *  kinds. */
  readonly names: {
    readonly materials: readonly string[];
    readonly patterns: readonly string[];
    readonly transitions: readonly string[];
    readonly objects: readonly string[];
    readonly roadKinds: readonly string[];
  };
  /** Per vertex, row-major `rows x columns`: an index into `materials`, the height, the tint and the
   *  shade exception (`NO_SHADE_EXCEPTION` where none). */
  readonly vertices: {
    readonly materials: Uint16Array;
    readonly elevation: Uint8Array;
    readonly tints: Uint32Array;
    readonly shade: Uint16Array;
  };
  readonly a: RegionTriangles;
  readonly b: RegionTriangles;
  readonly nodes: RegionNodes;
  readonly fish: readonly { readonly at: number; readonly count: number }[];
  /** The units on its nodes as the map held them, in the map's order, each with its place. */
  readonly units: readonly { readonly at: number; readonly unit: Unit }[];
  /** The family links between two of its units. */
  readonly families: readonly Family[];
  /** The family links between one of its units and a unit outside it: a paste leaves them out, a move
   *  keeps them. */
  readonly outsideFamilies: number;
}

/** Where a region lies: the place of its step `(0, 0)` in the map's half-node steps. */
export interface RegionPlace {
  readonly u: number;
  readonly v: number;
}

/** Whether a row of the region sits half a cell east. */
const rowShift = (shape: RegionShape, row: number): number => (row + shape.shift) & 1;

/** The steps of the vertex of `row` and `column`. */
export function regionVertex(shape: RegionShape, row: number, column: number): readonly [number, number] {
  return [COLUMN_STEP * column + ROW_SHIFT * rowShift(shape, row), ROW_STEP * row];
}

/** The index of the region's vertex at steps `(u, v)`, or -1 where none lies. */
export function vertexIndexAt(shape: RegionShape, u: number, v: number): number {
  if (v < 0 || v % ROW_STEP !== 0) return -1;
  const row = v / ROW_STEP;
  const across = u - ROW_SHIFT * rowShift(shape, row);
  if (row >= shape.rows || across < 0 || across % COLUMN_STEP !== 0) return -1;
  const column = across / COLUMN_STEP;
  return column < shape.columns ? row * shape.columns + column : -1;
}

/** How many steps across a region's places reach, so a place packs as `v * width + u`. */
const stepsAcross = (shape: RegionShape): number => COLUMN_STEP * shape.columns - 1;

/** The packed place of steps `(u, v)`, which lie on the region. */
export function regionNode(shape: RegionShape, u: number, v: number): number {
  return v * stepsAcross(shape) + u;
}

/** The steps of a packed place. */
export function regionSteps(shape: RegionShape, at: number): readonly [number, number] {
  const width = stepsAcross(shape);
  return [at % width, Math.floor(at / width)];
}

/** The vertices whose edge has its middle at steps `(u, v)`, along a row or slanted between two rows,
 *  or null where no edge of the region does. */
export function edgeEnds(shape: RegionShape, u: number, v: number): readonly [number, number] | null {
  const ends = (u0: number, v0: number, u1: number, v1: number): readonly [number, number] | null => {
    const [first, second] = [vertexIndexAt(shape, u0, v0), vertexIndexAt(shape, u1, v1)];
    return first >= 0 && second >= 0 ? [first, second] : null;
  };
  if (v % ROW_STEP === 0) return ends(u - ROW_SHIFT, v, u + ROW_SHIFT, v);
  return (
    ends(u - HALF_SHIFT, v - HALF_ROW, u + HALF_SHIFT, v + HALF_ROW) ??
    ends(u + HALF_SHIFT, v - HALF_ROW, u - HALF_SHIFT, v + HALF_ROW)
  );
}

/** Whether the node at steps `(u, v)` belongs to the region: one of its vertices, or the middle of an
 *  edge between two of them. */
export function holdsNode(shape: RegionShape, u: number, v: number): boolean {
  return vertexIndexAt(shape, u, v) >= 0 || edgeEnds(shape, u, v) !== null;
}

/** The steps from a node to its six neighbours on the lattice: along its row and on either slant. */
const NODE_NEIGHBOURS: readonly (readonly [number, number])[] = [
  [-NODE_STEPS, 0],
  [NODE_STEPS, 0],
  [-HALF_SHIFT, -HALF_ROW],
  [HALF_SHIFT, -HALF_ROW],
  [-HALF_SHIFT, HALF_ROW],
  [HALF_SHIFT, HALF_ROW],
];

/** The steps from a vertex to each vertex it shares an edge with: along its row and on either slant. */
export const VERTEX_NEIGHBOURS: readonly (readonly [number, number])[] = [
  [-COLUMN_STEP, 0],
  [COLUMN_STEP, 0],
  [-ROW_SHIFT, -ROW_STEP],
  [ROW_SHIFT, -ROW_STEP],
  [-ROW_SHIFT, ROW_STEP],
  [ROW_SHIFT, ROW_STEP],
];

/** How many pieces the packed places `at` of the region make, a place next to another on the lattice
 *  in the same piece. */
function piecesOf(shape: RegionShape, at: ArrayLike<number>): number {
  const held = new Set(Array.from(at));
  const seen = new Set<number>();
  const width = stepsAcross(shape);
  let pieces = 0;
  for (const start of held) {
    if (seen.has(start)) continue;
    pieces++;
    seen.add(start);
    const open = [start];
    for (let place = open.pop(); place !== undefined; place = open.pop()) {
      const [u, v] = regionSteps(shape, place);
      for (const [du, dv] of NODE_NEIGHBOURS) {
        if (u + du < 0 || u + du >= width || v + dv < 0) continue;
        const next = regionNode(shape, u + du, v + dv);
        if (!held.has(next) || seen.has(next)) continue;
        seen.add(next);
        open.push(next);
      }
    }
  }
  return pieces;
}

/** How many pieces the region's roads make, and its walls and gates, the objects with an owner. */
export interface LinePieces {
  readonly roads: number;
  readonly walls: number;
}

/** The pieces of the region's roads and walls. It costs a pass over its roads and objects. */
export function linePieces(region: Region): LinePieces {
  const { objects } = region.nodes;
  const owned = objects.at.filter((_, index) => objects.owner[index] !== NO_OWNER);
  return { roads: piecesOf(region, region.nodes.roads), walls: piecesOf(region, owned) };
}

/** The steps of each corner of a triangle from its cell's vertex, in the order of its corner mask. */
export const TRIANGLE_CORNERS: Readonly<Record<'a' | 'b', readonly (readonly [number, number])[]>> = {
  a: [
    [0, 0],
    [ROW_SHIFT, ROW_STEP],
    [-ROW_SHIFT, ROW_STEP],
  ],
  b: [
    [0, 0],
    [COLUMN_STEP, 0],
    [ROW_SHIFT, ROW_STEP],
  ],
};

/** Whether triangle `triangle` of the cell of `row` and `column` has every corner on the region: the
 *  row below holds its south-east corner in column `column + s` and its south-west one in the column
 *  before, `s` 1 for a row half a cell east. */
export function interiorTriangle(
  shape: RegionShape,
  row: number,
  column: number,
  triangle: 'a' | 'b',
): boolean {
  if (row + 1 >= shape.rows) return false;
  const southEast = column + rowShift(shape, row);
  return triangle === 'a'
    ? southEast >= 1 && southEast < shape.columns
    : column + 1 < shape.columns && southEast < shape.columns;
}

/** The rank of triangle `triangle` of the cell of `row` and `column`: the largest of `ranks` over the
 *  materials its corners hold, the rule `triangleRankA` and `triangleRankB` read a map's lane by. */
export function regionTriangleRank(
  region: Region,
  ranks: ArrayLike<number>,
  row: number,
  column: number,
  triangle: 'a' | 'b',
): number {
  const [u, v] = regionVertex(region, row, column);
  let rank = 0;
  for (const [du, dv] of TRIANGLE_CORNERS[triangle]) {
    const at = vertexIndexAt(region, u + du, v + dv);
    rank = Math.max(rank, ranks[region.vertices.materials[at] ?? 0] ?? 0);
  }
  return rank;
}

/** Calls `visit` with the steps of each node of the region: each vertex, then the middles of its edges
 *  to its east, south-east and south-west neighbours on the region, so each edge once. */
export function forEachRegionNode(shape: RegionShape, visit: (u: number, v: number) => void): void {
  for (let row = 0; row < shape.rows; row++) {
    const shift = rowShift(shape, row);
    const below = row + 1 < shape.rows;
    for (let column = 0; column < shape.columns; column++) {
      const u = COLUMN_STEP * column + ROW_SHIFT * shift;
      const v = ROW_STEP * row;
      visit(u, v);
      if (column + 1 < shape.columns) visit(u + ROW_SHIFT, v);
      if (!below) continue;
      if (column + shift < shape.columns) visit(u + 1, v + 1);
      if (column + shift >= 1) visit(u - 1, v + 1);
    }
  }
}

/** The shape of the region copied from the cells of `box`: its odd rows sit half a cell east as the
 *  map's do. */
export function shapeOfCells(box: CellBox): RegionShape {
  return {
    columns: box.maxCol - box.minCol + 1,
    rows: box.maxRow - box.minRow + 1,
    shift: (box.minRow & 1) as 0 | 1,
  };
}

/** Where the region copied from the cells of `box` lies. */
export function placeOfCells(box: CellBox): RegionPlace {
  return { u: COLUMN_STEP * box.minCol, v: ROW_STEP * box.minRow };
}

/** The node of the map the region's steps `(u, v)` lie on at `place`. */
export function placedNode(
  place: RegionPlace,
  u: number,
  v: number,
): { readonly hx: number; readonly hy: number } {
  const hy = place.v + v;
  return { hx: (place.u + u - (hy & 1)) / NODE_STEPS, hy };
}

/** The steps a node of the map lies at in a region at `place`. */
export function stepsOfNode(place: RegionPlace, hx: number, hy: number): readonly [number, number] {
  return [NODE_STEPS * hx + (hy & 1) - place.u, hy - place.v];
}

/** The cell of the map the vertex of `row` and `column` lands on at `place`. */
export function placedCell(
  shape: RegionShape,
  place: RegionPlace,
  row: number,
  column: number,
): { readonly column: number; readonly row: number } {
  const [u, v] = regionVertex(shape, row, column);
  const mapRow = (place.v + v) / ROW_STEP;
  return { column: (place.u + u - ROW_SHIFT * (mapRow & 1)) / COLUMN_STEP, row: mapRow };
}

/** The map's cells the region's vertices land on at `place`, which lie on the map. */
export function placedBox(shape: RegionShape, place: RegionPlace): CellBox {
  const first = placedCell(shape, place, 0, 0);
  const columns = [0, 1].flatMap((row) =>
    row < shape.rows
      ? [placedCell(shape, place, row, 0).column, placedCell(shape, place, row, shape.columns - 1).column]
      : [],
  );
  return {
    minCol: Math.min(...columns),
    maxCol: Math.max(...columns),
    minRow: first.row,
    maxRow: first.row + shape.rows - 1,
  };
}

/** `value` modulo `by`, never negative. */
const modulo = (value: number, by: number): number => ((value % by) + by) % by;

/**
 * The place nearest to centring the region on node `(hx, hy)` where each of its vertices lands on a
 * vertex of the map: its first row on any row of the map, and across on the nearest step that keeps
 * the rows half a cell east that must be. A region moved by an odd number of rows has its shifted
 * rows on the map's even rows, so it snaps half a cell east or west.
 */
export function placeNear(shape: RegionShape, hx: number, hy: number): RegionPlace {
  const [u, v] = [
    NODE_STEPS * hx + (hy & 1) - (COLUMN_STEP * shape.columns - ROW_SHIFT) / 2,
    hy - (shape.rows - 1),
  ];
  const firstRow = Math.round(v / ROW_STEP);
  // The map's row `firstRow` sits half a cell east when it is odd; the region's first row when `shift` is 1.
  const across = ROW_SHIFT * modulo(firstRow - shape.shift, 2);
  return {
    u: across + COLUMN_STEP * Math.round((u - across) / COLUMN_STEP),
    v: ROW_STEP * firstRow,
  };
}

/** Whether every cell of the region lands on a map of `size` at `place`. */
export function placeFits(shape: RegionShape, place: RegionPlace, size: CellSize): boolean {
  const first = placedCell(shape, place, 0, 0);
  if (first.row < 0 || first.row + shape.rows > size.height) return false;
  for (let row = 0; row < Math.min(2, shape.rows); row++) {
    const west = placedCell(shape, place, row, 0).column;
    const east = placedCell(shape, place, row, shape.columns - 1).column;
    if (west < 0 || east >= size.width) return false;
  }
  return true;
}

/** Whether the region lands whole somewhere on a map of `size`. Its rows land on as many columns as it
 *  has where its first row lands on a row of its own shift, the map's even rows unshifted; elsewhere
 *  two rows of it reach a column more. */
export function fitsSomewhere(shape: RegionShape, size: CellSize): boolean {
  if (shape.rows > size.height) return false;
  const ownShift = shape.shift === 0 || shape.rows < size.height || shape.rows === 1;
  return shape.columns + (ownShift ? 0 : 1) <= size.width;
}

/** The cells of a map of `size` a rectangle dragged on the screen between nodes `from` and `to` meets:
 *  the rows whose vertices it holds and the columns whose vertices of an even or an odd row it holds,
 *  one of each at the least, every row the same columns. */
export function cellsBetween(
  from: { readonly hx: number; readonly hy: number },
  to: { readonly hx: number; readonly hy: number },
  size: CellSize,
): CellBox {
  const clamp = (value: number, most: number) => Math.min(Math.max(value, 0), most);
  // A column's vertices lie on node `2c` in an even row and `2c + 1` in an odd one: a column is taken
  // where the rectangle meets either.
  const [x0, x1] = [Math.min(from.hx, to.hx), Math.max(from.hx, to.hx)];
  const [y0, y1] = [Math.min(from.hy, to.hy), Math.max(from.hy, to.hy)];
  const minCol = clamp(Math.ceil((x0 - 1) / HALF_CELLS_PER_CELL), size.width - 1);
  const minRow = clamp(Math.ceil(y0 / HALF_CELLS_PER_CELL), size.height - 1);
  return {
    minCol,
    maxCol: Math.max(minCol, clamp(Math.floor(x1 / HALF_CELLS_PER_CELL), size.width - 1)),
    minRow,
    maxRow: Math.max(minRow, clamp(Math.floor(y1 / HALF_CELLS_PER_CELL), size.height - 1)),
  };
}

/** A mirror of the region's steps onto themselves, and what it does to the rows' shift. */
interface Flip {
  readonly u: (u: number) => number;
  readonly v: (v: number) => number;
  readonly shift: 0 | 1;
}

const FLIPS: Readonly<Record<'horizontal' | 'vertical', (shape: RegionShape) => Flip>> = {
  // Left for right: a row that sat half a cell east now sits half a cell west of its neighbours.
  horizontal: (shape) => ({
    u: (u) => COLUMN_STEP * shape.columns - ROW_SHIFT - u,
    v: (v) => v,
    shift: (1 - shape.shift) as 0 | 1,
  }),
  // Top for bottom: each row keeps its shift, so the first row's changes with the count of rows.
  vertical: (shape) => ({
    u: (u) => u,
    v: (v) => ROW_STEP * (shape.rows - 1) - v,
    shift: ((shape.shift + shape.rows + 1) & 1) as 0 | 1,
  }),
};

/** Where a flip takes one kind of triangle: the kind it becomes, its vertex's steps from the image of
 *  the old vertex, and for each of its corners the old corner it comes from. */
interface TriangleImage {
  readonly triangle: 'a' | 'b';
  readonly offset: readonly [number, number];
  readonly from: readonly number[];
}

function triangleImage(flip: Flip, triangle: 'a' | 'b'): TriangleImage {
  const corners = TRIANGLE_CORNERS[triangle].map(
    ([du, dv]) => [flip.u(du) - flip.u(0), flip.v(dv) - flip.v(0)] as const,
  );
  // A triangle with one corner on top is an A, with two a B whose vertex is the western of them.
  const top = Math.min(...corners.map(([, v]) => v));
  const upper = corners.filter(([, v]) => v === top);
  const image = upper.length === 1 ? 'a' : 'b';
  const [vertex] = [...upper].sort((p, q) => p[0] - q[0]);
  if (vertex === undefined) throw new Error('region: a triangle has no corner');
  const from = TRIANGLE_CORNERS[image].map(([du, dv]) =>
    corners.findIndex(([u, v]) => u === vertex[0] + du && v === vertex[1] + dv),
  );
  if (from.includes(-1)) throw new Error('region: a flip does not map a triangle onto one');
  return { triangle: image, offset: vertex, from };
}

/** `mask` with each bit `i` taken from bit `from[i]`. */
function remapped(mask: number, from: readonly number[]): number {
  let out = 0;
  for (const [bit, source] of from.entries()) if ((mask & (1 << source)) !== 0) out |= 1 << bit;
  return out;
}

function emptyTriangles(cells: number): RegionTriangles {
  const layer = (): RegionLayer => ({
    record: new Uint16Array(cells),
    corners: new Uint8Array(cells),
    ruledKind: new Uint8Array(cells),
    ruledCorners: new Uint8Array(cells),
  });
  return {
    pattern: new Uint16Array(cells),
    tiled: new Uint8Array(cells),
    picked: new Uint8Array(cells),
    layers: [layer(), layer()],
  };
}

/** Empty lanes for a region of `shape`, which a copy fills. */
export function emptyRegionLanes(shape: RegionShape): Pick<Region, 'vertices' | 'a' | 'b'> {
  const cells = shape.columns * shape.rows;
  return {
    vertices: {
      materials: new Uint16Array(cells),
      elevation: new Uint8Array(cells),
      tints: new Uint32Array(cells).fill(NEUTRAL_TINT),
      shade: new Uint16Array(cells),
    },
    a: emptyTriangles(cells),
    b: emptyTriangles(cells),
  };
}

/** What stands on the nodes of `region`, each thing on the node `moved` takes its own to. */
export function carriedNodes(
  region: Region,
  moved: (at: number) => number,
): Pick<Region, 'nodes' | 'fish' | 'units' | 'families' | 'outsideFamilies'> {
  const { roads, roadKinds, roughness, objects } = region.nodes;
  return {
    nodes: {
      roads: roads.map(moved),
      roadKinds: { at: roadKinds.at.map(moved), kind: roadKinds.kind.slice() },
      roughness: { at: roughness.at.map(moved), values: roughness.values.slice() },
      objects: {
        at: objects.at.map(moved),
        type: objects.type.slice(),
        level: objects.level.slice(),
        owner: objects.owner.slice(),
        chest: objects.chest.slice(),
        tint: objects.tint.slice(),
        infinite: objects.infinite.slice(),
      },
    },
    fish: region.fish.map((shoal) => ({ at: moved(shoal.at), count: shoal.count })),
    units: region.units.map(({ at, unit }) => ({ at: moved(at), unit })),
    families: region.families,
    outsideFamilies: region.outsideFamilies,
  };
}

/** `region` under `flip`: every vertex, triangle, node and unit at its image, its corner masks with it.
 *  It costs a pass over the cells and the things on the nodes. */
function flipped(region: Region, flip: Flip): Region {
  const shape: RegionShape = { columns: region.columns, rows: region.rows, shift: flip.shift };
  const lanes = emptyRegionLanes(shape);
  const images = { a: triangleImage(flip, 'a'), b: triangleImage(flip, 'b') };
  const indexOf = (u: number, v: number): number => {
    const index = vertexIndexAt(shape, u, v);
    if (index < 0) throw new Error(`region: a flip took a vertex off the region at ${u}, ${v}`);
    return index;
  };
  const copyTriangle = (triangle: 'a' | 'b', from: number, at: number, mask: readonly number[]): void => {
    const source = region[triangle];
    const target = lanes[images[triangle].triangle];
    target.pattern[at] = source.pattern[from] ?? 0;
    target.tiled[at] = source.tiled[from] ?? 0;
    target.picked[at] = source.picked[from] ?? 0;
    for (const [layer, lane] of source.layers.entries()) {
      const into = target.layers[layer];
      if (into === undefined) continue;
      into.record[at] = lane.record[from] ?? 0;
      into.corners[at] = remapped(lane.corners[from] ?? 0, mask);
      into.ruledKind[at] = lane.ruledKind[from] ?? 0;
      into.ruledCorners[at] = remapped(lane.ruledCorners[from] ?? 0, mask);
    }
  };
  for (let row = 0; row < region.rows; row++) {
    const v = flip.v(ROW_STEP * row);
    const shift = ROW_SHIFT * rowShift(region, row);
    for (let column = 0; column < region.columns; column++) {
      const from = row * region.columns + column;
      const u = flip.u(COLUMN_STEP * column + shift);
      const to = indexOf(u, v);
      lanes.vertices.materials[to] = region.vertices.materials[from] ?? 0;
      lanes.vertices.elevation[to] = region.vertices.elevation[from] ?? 0;
      lanes.vertices.tints[to] = region.vertices.tints[from] ?? NEUTRAL_TINT;
      lanes.vertices.shade[to] = region.vertices.shade[from] ?? 0;
      for (const triangle of ['a', 'b'] as const) {
        if (!interiorTriangle(region, row, column, triangle)) continue;
        const { offset, from: mask } = images[triangle];
        copyTriangle(triangle, from, indexOf(u + offset[0], v + offset[1]), mask);
      }
    }
  }
  const width = stepsAcross(region);
  const moved = (at: number): number => regionNode(shape, flip.u(at % width), flip.v(Math.floor(at / width)));
  return { ...shape, names: region.names, ...lanes, ...carriedNodes(region, moved) };
}

/** `region` mirrored left for right or top for bottom. Exact: a mirror twice gives the region back. */
export function mirroredRegion(region: Region, axis: 'horizontal' | 'vertical'): Region {
  return flipped(region, FLIPS[axis](region));
}

/** `region` turned by half a turn: both mirrors. Exact. */
export function halfTurnedRegion(region: Region): Region {
  return mirroredRegion(mirroredRegion(region, 'horizontal'), 'vertical');
}
