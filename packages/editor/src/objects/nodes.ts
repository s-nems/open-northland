import { GROUND_VOID, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type GroundTable, nodeKindsInBox } from '@open-northland/data/map-format';
import type { EditorTerrain } from '../model/index.js';

/** A node of the half-cell lattice. */
export interface LatticeNode {
  readonly hx: number;
  readonly hy: number;
}

/** Whether node `(hx, hy)` lies on the half-cell lattice of `terrain`. */
export function onLattice(terrain: EditorTerrain, hx: number, hy: number): boolean {
  return (
    Number.isInteger(hx) &&
    Number.isInteger(hy) &&
    hx >= 0 &&
    hy >= 0 &&
    hx < terrain.width * HALF_CELLS_PER_CELL &&
    hy < terrain.height * HALF_CELLS_PER_CELL
  );
}

/** The index of node `(hx, hy)` in the terrain's node lanes. */
export function nodeIndex(terrain: EditorTerrain, hx: number, hy: number): number {
  return hy * terrain.width * HALF_CELLS_PER_CELL + hx;
}

/** The ground kind of node `(hx, hy)` as the game's lattice reads it from the triangles round it:
 *  `GROUND_LAND`, `GROUND_WATER` or `GROUND_VOID`. `grounds` reads the kind of the ground patterns. Its
 *  cost is the node's surroundings, never the map. */
export function groundKindAt(terrain: EditorTerrain, grounds: GroundTable, hx: number, hy: number): number {
  const source = {
    width: terrain.width,
    height: terrain.height,
    ground: { patterns: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB },
  };
  const [kind] = nodeKindsInBox(source, grounds, { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy });
  return kind ?? GROUND_VOID;
}
