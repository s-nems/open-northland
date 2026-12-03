import {
  GROUND_KINDS,
  type GroundTable,
  groundKindNamed,
  type MaterialTable,
} from '@open-northland/map-format';
import { ALL_CORNERS, type CellBox, growBox, mixBits, PAIR_BY_CORNERS } from '@open-northland/render/data';

/**
 * The transition rule: which ground kinds lie over a triangle, on which of its corners, in at most
 * two layers. Observation on the content maps, not the original's rule: it gives back 98.6% of the
 * land triangles that carry or should carry an overlay
 * (`docs/formats/MAP-GROUND.md`, "Transition rule").
 *
 * Each vertex has the set of kinds of the six triangles that touch it. The kinds in the sets of a
 * triangle's three corners that rank above the triangle's own ground lie over it, the highest in
 * layer 1 and the next in layer 2, each on the corners whose set holds it. A kind on all three corners
 * leaves its layer bare, since no pair covers three. A void triangle and a cell of the map's frame
 * take no overlay, and a vertex of the frame has an empty set.
 */

/** A transition record as the rule reads it: `GfxPatternTransition` narrowed to its name and kind. */
export interface TransitionRecord {
  readonly editName?: string | undefined;
  /** The ground kind the record draws, compared ignoring letter case. */
  readonly pointType?: string | undefined;
}

/**
 * How a triangle's ground enters the rule: an index into `GROUND_KINDS`, where a smaller one lies
 * over a larger one, or one of the two below. Ground of no listed kind takes every kind's overlay and
 * gives none; void takes none and gives none.
 */
export const NO_KIND = GROUND_KINDS.length;
export const VOID_KIND = NO_KIND + 1;

/** The transition rule's reading of a content set. */
export interface TransitionRules {
  /** How the ground of the pattern named `editName` enters the rule; a name the content lacks is
   *  ground of no kind. */
  kindOf(editName: string): number;
  /** The kind the record named `editName` draws; {@link NO_KIND} for a record of no listed kind and
   *  for a name the content lacks. */
  kindOfRecord(editName: string): number;
  /** The kinds that have a record, bit `kind` set; a kind without one, as `water`, draws nothing. */
  readonly drawn: number;
  /** The record a layer of `kind` takes on a triangle of the cell `(column, row)`. Throws a
   *  RangeError for a kind without a record. */
  recordAt(kind: number, column: number, row: number, triangle: 'a' | 'b', layer: number): string;
  /** The records the rule writes for `kind`, in the content's order; none for a kind without one. */
  recordsOf(kind: number): readonly string[];
}

/**
 * How many of a kind's records the rule writes, an editor design value after an observation on the
 * content maps: they hold one of a kind's first two records, in equal shares and with no pattern by
 * position, and never a later one. The rule picks by a fixed mix of column, row, triangle and layer.
 */
const RECORD_VARIANTS = 2;

/** The layers of overlays a triangle holds, and the triangles of a cell. */
const LAYERS = 2;
export const TRIANGLES = 2;
/** The layers of one cell, in the order {@link ruledLayers} gives them: A1, B1, A2, B2. */
export const LAYERS_PER_CELL = LAYERS * TRIANGLES;

/** The index of the highest bit of a 32-bit word. */
const TOP_BIT = 31;
/** The most ground kinds the rule ranks: a set of kinds is one bit per kind of a 32-bit word. */
export const MOST_GROUND_KINDS = TOP_BIT + 1;

/** How many cells from the map's edge its frame reaches, where the rule lays no overlay. */
export const FRAME_CELLS = 2;

/**
 * How far, in cells, the ground of a triangle reaches into the rule's answers: a triangle's corners
 * lie within one cell of it, and the six triangles of a corner within one more.
 */
export const OVERLAY_REACH = 2;

/** A layer the rule leaves without an overlay; any other is {@link ruledLayer}. */
export const BARE_LAYER = 0;
const CORNER_MASKS = ALL_CORNERS + 1;

/**
 * One layer as the rule states it: `kind` laid over the triangle's `corners`, a mask whose bit `i`
 * is corner `i` (A: own, south-east, south-west; B: own, east, south-east).
 */
export function ruledLayer(kind: number, corners: number): number {
  return kind * CORNER_MASKS + corners;
}

/** The kind a layer other than {@link BARE_LAYER} lays, and the corners it lays it on. */
export function ruledKind(layer: number): number {
  return Math.floor(layer / CORNER_MASKS);
}
export function ruledCorners(layer: number): number {
  return layer % CORNER_MASKS;
}

/** The transition rule over `materials`' kinds, `grounds`' void and the content's `records`. */
export function transitionRules(
  materials: MaterialTable,
  grounds: GroundTable,
  records: readonly TransitionRecord[],
): TransitionRules {
  const recordsOf: string[][] = GROUND_KINDS.map(() => []);
  const kindByRecord = new Map<string, number>();
  for (const { editName, pointType } of records) {
    const kind = groundKindNamed(pointType ?? '');
    if (editName === undefined || kind === undefined) continue;
    kindByRecord.set(editName, kind);
    const ofKind = recordsOf[kind];
    if (ofKind !== undefined && ofKind.length < RECORD_VARIANTS) ofKind.push(editName);
  }
  let drawn = 0;
  for (const [kind, ofKind] of recordsOf.entries()) if (ofKind.length > 0) drawn |= 1 << kind;
  return {
    kindOf: (editName) =>
      grounds.groundOf(editName).border ? VOID_KIND : (materials.kindOf(editName) ?? NO_KIND),
    kindOfRecord: (editName) => kindByRecord.get(editName) ?? NO_KIND,
    drawn,
    recordAt: (kind, column, row, triangle, layer) => {
      const ofKind = recordsOf[kind] ?? [];
      const slot = layer * TRIANGLES + (triangle === 'a' ? 0 : 1);
      const variant = (mixBits(mixBits(mixBits(column) ^ row) ^ slot) >>> 0) % ofKind.length;
      const name = ofKind[variant];
      if (name === undefined) throw new RangeError(`transition rules: kind ${kind} has no record`);
      return name;
    },
    recordsOf: (kind) => recordsOf[kind] ?? [],
  };
}

/** The pair of a record that covers exactly `corners` of triangle `triangle`. */
export function pairOfCorners(triangle: 'a' | 'b', corners: number): number {
  const pair = PAIR_BY_CORNERS[triangle][corners];
  if (pair === undefined || pair < 0)
    throw new RangeError(`transition rule: no pair covers the corners ${corners}`);
  return pair;
}

/** The ground of the triangles of the cells of `box`, as {@link TransitionRules.kindOf} gives it,
 *  row-major over the box. */
interface TriangleKinds {
  readonly box: CellBox;
  readonly a: Uint8Array;
  readonly b: Uint8Array;
}

/** The kinds of the triangles of `box` on a map `width` cells wide, read by cell index. */
export function triangleKinds(
  width: number,
  box: CellBox,
  kindA: (cell: number) => number,
  kindB: (cell: number) => number,
): TriangleKinds {
  const columns = box.maxCol - box.minCol + 1;
  const a = new Uint8Array(columns * (box.maxRow - box.minRow + 1));
  const b = new Uint8Array(a.length);
  let at = 0;
  for (let row = box.minRow; row <= box.maxRow; row++) {
    for (let cell = row * width + box.minCol; cell <= row * width + box.maxCol; cell++, at++) {
      a[at] = kindA(cell);
      b[at] = kindB(cell);
    }
  }
  return { box, a, b };
}

/**
 * Writes the two layers of a triangle of ground `kind` whose corners have the kind sets `own`,
 * `second` and `third` into `out`: layer 1 at `at`, layer 2 a slot for each triangle further.
 */
function layersInto(
  out: Uint16Array,
  at: number,
  kind: number,
  own: number,
  second: number,
  third: number,
  drawn: number,
): void {
  if (kind === VOID_KIND) return;
  // The kinds that rank above the triangle's own: the bits below its own.
  let above = (own | second | third) & ((1 << kind) - 1);
  let layer = 0;
  while (above !== 0 && layer < LAYERS) {
    const highest = above & -above;
    above ^= highest;
    const over = TOP_BIT - Math.clz32(highest);
    const corners = ((own >>> over) & 1) | (((second >>> over) & 1) << 1) | (((third >>> over) & 1) << 2);
    if (corners === ALL_CORNERS) layer++;
    else if ((drawn & highest) !== 0) out[at + layer++ * TRIANGLES] = ruledLayer(over, corners);
  }
}

/**
 * The layers the rule gives the cells of `box` on a `width x height` map, {@link LAYERS_PER_CELL} a
 * cell in the order A1, B1, A2, B2, row-major over the box. `kinds` holds the triangles of `box`
 * grown by {@link OVERLAY_REACH}, as far as the map goes, and `drawn` the kinds that have a record
 * ({@link TransitionRules.drawn}).
 */
export function ruledLayers(
  width: number,
  height: number,
  kinds: TriangleKinds,
  box: CellBox,
  drawn: number,
): Uint16Array {
  const inFrame = (column: number, row: number): boolean =>
    column < FRAME_CELLS || row < FRAME_CELLS || column >= width - FRAME_CELLS || row >= height - FRAME_CELLS;
  const kindColumns = kinds.box.maxCol - kinds.box.minCol + 1;
  const bit = (lane: Uint8Array, column: number, row: number): number => {
    const kind = lane[(row - kinds.box.minRow) * kindColumns + column - kinds.box.minCol] ?? NO_KIND;
    return kind < NO_KIND ? 1 << kind : 0;
  };
  // The corners of the box's triangles lie on its own cells and one beside them.
  const vertices = growBox(box, 1, width, height);
  const setColumns = vertices.maxCol - vertices.minCol + 1;
  const sets = new Uint32Array(setColumns * (vertices.maxRow - vertices.minRow + 1));
  for (let row = vertices.minRow; row <= vertices.maxRow; row++) {
    // An odd row sits half a cell east: the cell above and west of a vertex has the vertex's column
    // when the row above is even, and the one before it when that row is odd.
    const northWestShift = (row - 1) & 1;
    for (let column = vertices.minCol; column <= vertices.maxCol; column++) {
      // Off the frame all six triangles of a vertex lie on the map.
      if (inFrame(column, row)) continue;
      const northWest = column - northWestShift;
      sets[(row - vertices.minRow) * setColumns + column - vertices.minCol] =
        bit(kinds.a, column, row) |
        bit(kinds.b, column, row) |
        bit(kinds.b, column - 1, row) |
        bit(kinds.a, northWest, row - 1) |
        bit(kinds.b, northWest, row - 1) |
        bit(kinds.a, northWest + 1, row - 1);
    }
  }
  const columns = box.maxCol - box.minCol + 1;
  const out = new Uint16Array(columns * (box.maxRow - box.minRow + 1) * LAYERS_PER_CELL);
  for (let row = box.minRow; row <= box.maxRow; row++) {
    const ownRow = (row - vertices.minRow) * setColumns - vertices.minCol;
    const kindRow = (row - kinds.box.minRow) * kindColumns - kinds.box.minCol;
    for (let column = box.minCol; column <= box.maxCol; column++) {
      if (inFrame(column, row)) continue;
      const at = ((row - box.minRow) * columns + column - box.minCol) * LAYERS_PER_CELL;
      const own = sets[ownRow + column] ?? 0;
      const east = sets[ownRow + column + 1] ?? 0;
      const southEast = sets[ownRow + setColumns + column + (row & 1)] ?? 0;
      const southWest = sets[ownRow + setColumns + column + (row & 1) - 1] ?? 0;
      layersInto(out, at, kinds.a[kindRow + column] ?? NO_KIND, own, southEast, southWest, drawn);
      layersInto(out, at + 1, kinds.b[kindRow + column] ?? NO_KIND, own, east, southEast, drawn);
    }
  }
  return out;
}
