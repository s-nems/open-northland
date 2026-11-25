import {
  type GroundKind,
  type GroundLattice,
  groundLattice,
  triangleGroundKind,
} from '../../ground-lattice.js';
import { LOGIC_TYPE_NONE } from '../../schema/landscape/objects.js';
import type { MapConversionView } from '../conversion-view.js';

/** What the computed lanes read of a triangle's ground pattern. */
export interface TriangleGround {
  readonly kind: GroundKind;
  /** Of logic type 0, the map's border and void filler. */
  readonly border: boolean;
  /** Its logic type's `moveresistance`, 0 without a row. */
  readonly resistance: number;
}

/** The ground of every pattern of a content set. */
export interface GroundTable {
  /** The ground of the pattern named `editName`; a name the content lacks walks as land, as the
   *  collision treats it, at no resistance. */
  groundOf(editName: string): TriangleGround;
}

/** A map's ground: each cell's two triangle patterns, as indexes into `patterns`. */
export interface GroundLanes {
  readonly patterns: readonly string[];
  readonly a: ArrayLike<number>;
  readonly b: ArrayLike<number>;
}

const UNRESOLVED: TriangleGround = {
  kind: triangleGroundKind(undefined, undefined),
  border: false,
  resistance: 0,
};

/** The ground table of `view`'s patterns and logic types. */
export function groundTable(view: Pick<MapConversionView, 'patterns' | 'triangleTypes'>): GroundTable {
  const rows = new Map(view.triangleTypes.map((row) => [row.type, row]));
  const grounds = new Map<string, TriangleGround>();
  for (const { editName, logicType } of view.patterns) {
    if (editName === undefined) continue;
    const row = rows.get(logicType);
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
