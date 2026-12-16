import { ONE } from '@open-northland/render';
import {
  type EntitySnapshot,
  type SnapshotIndexReads,
  type SnapshotIndexSpec,
  type TileBox,
  TileBuckets,
} from '@open-northland/sim';
import { placedPositionOf } from '@open-northland/world/game/snapshot/index';
import type { NodeRange } from './range.js';

/** A node's tile coordinates: two nodes a cell either way. */
const NODES_PER_TILE = 2;

/** The things of a world's snapshot that stand somewhere and that `keeps` takes, as ids by the tile they
 *  stand on, so a layer's draw reads only the buckets of its range. `reads` names what `keeps` reads
 *  besides the position. */
export function placedThings(
  name: string,
  reads: SnapshotIndexReads,
  keeps: (thing: EntitySnapshot) => boolean,
): SnapshotIndexSpec<TileBuckets<number>> {
  return {
    name,
    reads: { ...reads, values: ['Position', ...(reads.values ?? [])] },
    empty: () => new TileBuckets(),
    differs: (held, fresh) => held.differenceFrom(fresh),
    add: (buckets, thing) => {
      const at = placedPositionOf(thing);
      if (at !== undefined && keeps(thing)) buckets.set(thing.id, thing.id, at.x / ONE, at.y / ONE);
    },
    remove: (buckets, thing) => {
      buckets.delete(thing.id);
    },
  };
}

/** The tiles a thing standing on a node of `range` may stand on: a tile reaches a node past the range's
 *  own either way. */
export function tilesOf(range: NodeRange): TileBox {
  return {
    minX: range.x0 / NODES_PER_TILE - 1,
    maxX: range.x1 / NODES_PER_TILE + 1,
    minY: range.y0 / NODES_PER_TILE - 1,
    maxY: range.y1 / NODES_PER_TILE + 1,
  };
}
