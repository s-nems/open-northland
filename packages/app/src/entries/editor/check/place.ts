import type { ProblemSubject } from '@open-northland/editor/check';
import { type ElevationField, projectTile } from '@open-northland/render/data';

/** A point of the drawn map in projected pre-camera px, lifted by the ground under it. */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Where a problem's subject stands on the map the view draws, the main map: a cell's lifted corner.
 * A seat, an id, an asset, the whole map and anything on a sub-map have no place here.
 */
export function placeOf(
  subject: ProblemSubject,
  mapWidth: number,
  elevation: ElevationField,
): MapPoint | null {
  if (subject.subMap !== null || subject.thing.kind !== 'cell') return null;
  const { cell } = subject.thing;
  return projectTile(elevation, cell % mapWidth, Math.floor(cell / mapWidth));
}
