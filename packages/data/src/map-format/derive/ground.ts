import {
  GROUND_LAND,
  GROUND_VOID,
  GROUND_WATER,
  type GroundKind,
  type GroundLattice,
  groundLattice,
} from '../../ground-lattice.js';
import { LOGIC_TYPE_NONE } from '../../schema/landscape/objects.js';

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

/** A map's ground: each cell's two triangle patterns, as indexes into `patterns`. */
export interface GroundLanes {
  readonly patterns: readonly string[];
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

/** The grounds of `ground.patterns`, by the pattern indexes the lanes hold. */
export function patternGrounds(ground: GroundLanes, table: GroundTable): readonly TriangleGround[] {
  return ground.patterns.map((name) => table.groundOf(name));
}

/** The `width x height`-cell map's ground lattice, its triangles' kinds read through `table`. */
export function groundLatticeOf(
  width: number,
  height: number,
  ground: GroundLanes,
  table: GroundTable,
): GroundLattice {
  const kinds = patternGrounds(ground, table).map(({ kind }) => kind);
  const kindOf = (lane: ArrayLike<number>) =>
    Array.from(lane, (pattern) => kinds[pattern] ?? UNRESOLVED.kind);
  return groundLattice(width, height, kindOf(ground.a), kindOf(ground.b));
}
