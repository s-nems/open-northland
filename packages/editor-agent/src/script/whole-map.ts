import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import type { Place } from '@open-northland/map-format';

/** How an answer names a stored size or box that reaches past every edge of the scope. */
export const WHOLE_MAP = 'whole map';

/** The scope's lattice in nodes. */
const nodesOf = ({ terrain }: MapScopeModel) => ({
  width: terrain.width * HALF_CELLS_PER_CELL,
  height: terrain.height * HALF_CELLS_PER_CELL,
});

/**
 * Whether `place` covers every node of `scope` from wherever it stands; a point or a route never does.
 * Converted maps store "the whole map" as a range far past the edges (9001, 90000); a square's half
 * side counts nodes each way, an area's range hexes, which never exceed the lattice's width plus its
 * height.
 */
export function coversWholeMap(place: Place, scope: MapScopeModel): boolean {
  const { width, height } = nodesOf(scope);
  switch (place.kind) {
    case 'point':
    case 'route':
      return false;
    case 'square':
      return place.range >= Math.max(width, height);
    case 'area':
      return place.range >= width + height;
  }
}

/** Whether a box from `min` to `max`, both inclusive, holds every node of `scope`. */
export function boxCoversWholeMap(
  min: { readonly hx: number; readonly hy: number },
  max: { readonly hx: number; readonly hy: number },
  scope: MapScopeModel,
): boolean {
  const { width, height } = nodesOf(scope);
  return min.hx <= 0 && min.hy <= 0 && max.hx >= width - 1 && max.hy >= height - 1;
}
