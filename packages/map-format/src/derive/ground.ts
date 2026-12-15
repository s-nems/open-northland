import {
  GROUND_LAND,
  GROUND_VOID,
  GROUND_WATER,
  type GroundKind,
  type GroundLattice,
  groundLattice,
  HALF_CELLS_PER_CELL,
  LOGIC_TYPE_NONE,
  type NodeBox,
  TRIANGLE_NODE_SPAN,
} from '@open-northland/data';

/** A triangle touches the nodes up to this far from its cell's centre node. */
export const TRIANGLE_REACH_NODES = Math.max(
  TRIANGLE_NODE_SPAN.west,
  TRIANGLE_NODE_SPAN.east,
  TRIANGLE_NODE_SPAN.south,
);

/** What the computed lanes read of a triangle's ground pattern. */
export interface TriangleGround {
  readonly kind: GroundKind;
  /** Of logic type 0, the map's border and void filler. */
  readonly border: boolean;
  /** Its logic type's `moveresistance`; 0 without a row or without the field, which the source
   *  leaves out for a cost of 0. */
  readonly resistance: number;
}

/** The ground of every pattern of a content set. */
export interface GroundTable {
  /** The ground of the pattern named `editName`; a name the content lacks walks as land at no
   *  resistance. */
  groundOf(editName: string): TriangleGround;
}

/** A map's ground: each cell's two triangle patterns, as indexes into `names`. */
export interface GroundLanes {
  readonly names: readonly string[];
  readonly a: ArrayLike<number>;
  readonly b: ArrayLike<number>;
}

/** The content rows a table reads: `GfxPattern` and `[trianglepatterntype]`, narrowed. */
export interface GroundRows {
  readonly patterns: readonly { readonly editName?: string | undefined; readonly logicType: number }[];
  readonly triangleTypes: readonly {
    readonly type: number;
    readonly isWater?: boolean | undefined;
    readonly humanCanWalkOn?: boolean | undefined;
    readonly moveResistance?: number | undefined;
  }[];
}

/** The ground of a pattern the content lacks: land, as the collision treats it, at no resistance. */
const UNRESOLVED: TriangleGround = { kind: GROUND_LAND, border: false, resistance: 0 };

/**
 * The kind of a triangle of logic type `logicType` whose row is `row`: land a row with
 * `humancanwalkon`, water the `iswater` row, void the other rows and the row-less border.
 */
function triangleGroundKind(
  logicType: number,
  row: GroundRows['triangleTypes'][number] | undefined,
): GroundKind {
  if (logicType === LOGIC_TYPE_NONE) return GROUND_VOID;
  if (row === undefined || row.humanCanWalkOn === true) return GROUND_LAND;
  return row.isWater === true ? GROUND_WATER : GROUND_VOID;
}

/** The ground table of `rows`' patterns and logic types; of patterns sharing a name, the last. */
export function groundTable(rows: GroundRows): GroundTable {
  const types = new Map(rows.triangleTypes.map((row) => [row.type, row]));
  const grounds = new Map<string, TriangleGround>();
  for (const { editName, logicType } of rows.patterns) {
    if (editName === undefined) continue;
    const row = types.get(logicType);
    grounds.set(editName, {
      kind: triangleGroundKind(logicType, row),
      border: logicType === LOGIC_TYPE_NONE,
      resistance: row?.moveResistance ?? 0,
    });
  }
  return { groundOf: (editName) => grounds.get(editName) ?? UNRESOLVED };
}

/** The grounds of `ground.names`, by the pattern indexes the lanes hold. */
export function patternGrounds(ground: GroundLanes, table: GroundTable): readonly TriangleGround[] {
  return ground.names.map((name) => table.groundOf(name));
}

/** The `width x height`-cell map's ground lattice, its triangles' kinds read through `table`. */
export function groundLatticeOf(
  width: number,
  height: number,
  ground: GroundLanes,
  table: GroundTable,
): GroundLattice {
  const kinds = patternGrounds(ground, table).map(({ kind }) => kind);
  // Indexed: `Array.from` would walk a typed lane through its iterator.
  const kindOf = (lane: ArrayLike<number>) => {
    const out: GroundKind[] = [];
    for (let at = 0; at < lane.length; at++) {
      const pattern = lane[at];
      out.push(pattern === undefined ? UNRESOLVED.kind : (kinds[pattern] ?? UNRESOLVED.kind));
    }
    return out;
  };
  return groundLattice(width, height, kindOf(ground.a), kindOf(ground.b));
}

/** A map's ground: its size in cells and its triangle patterns. */
export interface GroundSource {
  readonly width: number;
  readonly height: number;
  readonly ground: GroundLanes;
}

/**
 * The cells within `reachCells` of a node box, cut out of a map's ground as a map of their own. Its
 * first row is even, so every row keeps the half-cell shift it has on the map.
 */
export interface GroundWindow extends GroundSource {
  readonly firstColumn: number;
  readonly firstRow: number;
  /** The node `(hx, hy)` of the map among the window's nodes, row-major. */
  local(hx: number, hy: number): number;
}

export function groundWindow(terrain: GroundSource, box: NodeBox, reachCells: number): GroundWindow {
  const { ground } = terrain;
  const firstColumn = Math.max(0, Math.floor(box.minHx / HALF_CELLS_PER_CELL) - reachCells);
  const firstRow = Math.max(0, Math.floor(box.minHy / HALF_CELLS_PER_CELL) - reachCells) & ~1;
  const endColumn = Math.min(terrain.width, Math.floor(box.maxHx / HALF_CELLS_PER_CELL) + reachCells + 1);
  const endRow = Math.min(terrain.height, Math.floor(box.maxHy / HALF_CELLS_PER_CELL) + reachCells + 1);
  const width = endColumn - firstColumn;
  const height = endRow - firstRow;
  const a = new Uint16Array(width * height);
  const b = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    const from = (firstRow + y) * terrain.width + firstColumn;
    for (let x = 0; x < width; x++) {
      a[y * width + x] = ground.a[from + x] ?? 0;
      b[y * width + x] = ground.b[from + x] ?? 0;
    }
  }
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  return {
    width,
    height,
    ground: { names: ground.names, a, b },
    firstColumn,
    firstRow,
    local: (hx, hy) =>
      (hy - firstRow * HALF_CELLS_PER_CELL) * nodeWidth + (hx - firstColumn * HALF_CELLS_PER_CELL),
  };
}

/** The cells on each side of a node's cell whose triangles may touch it; an odd row sits half a cell
 *  east. */
const KIND_REACH_CELLS = Math.ceil(TRIANGLE_REACH_NODES / HALF_CELLS_PER_CELL) + 1;

/**
 * The kind {@link groundLatticeOf} gives each node of `box`, row-major over the box, without the
 * lattice of the whole map: the rule run over the cells whose triangles touch the box. The box lies on
 * the map.
 */
export function nodeKindsInBox(terrain: GroundSource, table: GroundTable, box: NodeBox): Uint8Array {
  const window = groundWindow(terrain, box, KIND_REACH_CELLS);
  const { kinds } = groundLatticeOf(window.width, window.height, window.ground, table);
  const columns = box.maxHx - box.minHx + 1;
  const out = new Uint8Array(columns * (box.maxHy - box.minHy + 1));
  for (let hy = box.minHy; hy <= box.maxHy; hy++) {
    const from = window.local(box.minHx, hy);
    out.set(kinds.subarray(from, from + columns), (hy - box.minHy) * columns);
  }
  return out;
}
