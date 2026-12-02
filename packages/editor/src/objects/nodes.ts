import { GROUND_VOID, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type GroundTable, nodeKindsInBox } from '@open-northland/data/map-format';
import { halfCellToScreenX } from '@open-northland/render/data';
import type { EditorTerrain } from '../model/index.js';

/** A cell's width on the screen, in px, which the spacing of herds and shoals counts in. */
export const CELL_PX = halfCellToScreenX(HALF_CELLS_PER_CELL, 0);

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
    ground: { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB },
  };
  const [kind] = nodeKindsInBox(source, grounds, { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy });
  return kind ?? GROUND_VOID;
}

/** Node rows to a cell row. */
const ROW_NODES = HALF_CELLS_PER_CELL;
/** On ground whose vertices are equally far apart a cell row lies the square root of three halves of a
 *  cell's width down, so a step down counts three times its square. */
const ROW_WEIGHT = 3;

/** How far node `(hx, hy)` lies from `centre` as a share of the outline's radius of a brush `size` cells
 *  wide: 0 at the centre, under 1 inside the outline ({@link brushNodes}). */
export function brushReach(centre: LatticeNode, hx: number, hy: number, size: number): number {
  // Across in quarter cells, so an odd node row's quarter cell shift is whole, and down in node rows:
  // both twice the half cells and the cell rows the radius is measured in.
  const dx = 2 * hx + (hy & 1) - (2 * centre.hx + (centre.hy & 1));
  const dy = hy - centre.hy;
  return Math.sqrt(dx * dx + ROW_WEIGHT * dy * dy) / (2 * size);
}

/**
 * The nodes of `terrain` inside the outline of a brush `size` cells wide centred on node `centre`, as
 * indexes into the node lanes: nearer than half a cell past the vertices a stamp of „Koło” covers
 * (`terrain/brush.ts`), so the outline's radius is `size` half cells and a brush one cell wide takes its
 * node alone. Its cost is the nodes in the outline's box.
 */
export function brushNodes(terrain: EditorTerrain, centre: LatticeNode, size: number): number[] {
  const rows = Math.ceil(size / Math.sqrt(ROW_WEIGHT)) * ROW_NODES;
  const nodes: number[] = [];
  for (let hy = centre.hy - rows; hy <= centre.hy + rows; hy++) {
    for (let hx = centre.hx - size; hx <= centre.hx + size; hx++) {
      if (onLattice(terrain, hx, hy) && brushReach(centre, hx, hy, size) < 1)
        nodes.push(nodeIndex(terrain, hx, hy));
    }
  }
  return nodes;
}
