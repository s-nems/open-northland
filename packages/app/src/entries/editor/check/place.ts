import type { SubMapId } from '@open-northland/data/map-format';
import type { Finding } from '@open-northland/editor/check';
import { type ElevationField, projectTile } from '@open-northland/render/data';
import type { CellGrid } from '../layers/cells.js';
import { nodeCentre } from '../layers/grid.js';

/** A point of the drawn map in projected pre-camera px, lifted by the ground under it. */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Where a finding stands on the map the view draws, the main map or sub-map `shown`: its cell's lifted
 * corner, or its node's lifted centre. A seat, an id without a node, an asset, the whole map and
 * anything of another scope have no place here.
 */
export function placeOf(
  finding: Pick<Finding, 'subject' | 'node'>,
  shown: SubMapId | null,
  cells: CellGrid,
  elevation: ElevationField,
): MapPoint | null {
  const { subject, node } = finding;
  if (subject.subMap !== shown) return null;
  if (subject.thing.kind === 'cell') {
    const { cell } = subject.thing;
    return projectTile(elevation, cell % cells.width, Math.floor(cell / cells.width));
  }
  return node === undefined ? null : nodeCentre(node.hx, node.hy, cells);
}
