import { bucketedWhere, indexesOf, type TileBox, type WorldSnapshot } from '@open-northland/sim';
import type { SnapshotEntity } from '@open-northland/world/game/snapshot/index';

/** The buildings by where they stand, so a screen query meets buildings only, not the walkers around
 *  them. */
const BUILDINGS_BY_POSITION = bucketedWhere(
  (entity) => entity.components.Building !== undefined,
  'building position buckets',
  { presence: ['Building'] },
  'few',
);

/** Reused output of the box query; the slots past a query's count hold earlier frames' bodies. */
const boxed: SnapshotEntity[] = [];

/** The buildings standing in `box`'s position buckets, ascending by id. */
export function buildingsIn(snapshot: WorldSnapshot, box: TileBox): SnapshotEntity[] {
  const count = indexesOf(snapshot).get(BUILDINGS_BY_POSITION).collect(box, boxed);
  const buildings = boxed.slice(0, count) as SnapshotEntity[];
  return buildings.sort((a, b) => a.id - b.id);
}
