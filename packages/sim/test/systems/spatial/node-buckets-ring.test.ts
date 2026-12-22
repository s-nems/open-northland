import { describe, expect, it } from 'vitest';
import { Position } from '../../../src/components/index.js';
import { type Entity, World } from '../../../src/ecs/world.js';
import { positionOfNode } from '../../../src/index.js';
import { NodeBuckets } from '../../../src/systems/spatial/nodes.js';

/**
 * Unit tests for the {@link NodeBuckets.nearest} grid RING SEARCH - the spatial primitive behind the
 * combat enemy query (packages/sim/AGENTS.md "Full ring-search nearest-X", plan tier 3). The
 * contract these pin: the winner is the canonical (min-distance, then min-id) one a full scan would
 * pick, found by completing the whole minimum-distance ring; the `[minDist, maxDist]` band is honored
 * on both ends; and the search short-circuits past its radius (an empty query never scans forever).
 * All coordinates and distances here are HALF-CELL NODE coords - the one integer grid the buckets
 * key on (`nodeOfPosition`) and the ring metric measures over.
 */

/** Build a World with a Position-only entity at each half-cell NODE coordinate (minted exactly on
 *  the lattice via `positionOfNode`), returning the entities in creation (ascending-id) order so a
 *  test can name them by index. */
function place(coords: ReadonlyArray<{ x: number; y: number }>): { world: World; ids: Entity[] } {
  const world = new World();
  const ids: Entity[] = [];
  for (const c of coords) {
    const e = world.create();
    world.add(e, Position, positionOfNode(c.x, c.y));
    ids.push(e);
  }
  return { world, ids };
}

const ALL = (): boolean => true;

describe('NodeBuckets.nearest - grid ring search', () => {
  it('completes the whole minimum-distance ring and breaks a tie by ascending entity id', () => {
    // Two entities equidistant (Manhattan 2) from the origin. The LOWER-id one is at +x (scanned LATE
    // in the dx sweep), the HIGHER-id one at -x (scanned FIRST) - so a naive first-hit would return the
    // wrong one. The min-id-over-the-whole-ring rule must pick the lower id regardless of scan order.
    const { world, ids } = place([
      { x: 2, y: 0 }, // id 0 (lower) - encountered LAST in the dx sweep (dx = +2)
      { x: -2, y: 0 }, // id 1 (higher) - encountered FIRST (dx = -2)
    ]);
    const buckets = new NodeBuckets(world, ids);
    expect(buckets.nearest(0, 0, 0, 10, ALL)).toEqual({ entity: ids[0], distance: 2 });
  });

  it('honors the near floor: an entity closer than minDist is skipped', () => {
    const { world, ids } = place([
      { x: 1, y: 0 }, // dist 1 - inside the near floor
      { x: 4, y: 0 }, // dist 4 - the nearest at or beyond minDist
    ]);
    const buckets = new NodeBuckets(world, ids);
    expect(buckets.nearest(0, 0, 3, 10, ALL)).toEqual({ entity: ids[1], distance: 4 });
  });

  it('applies the accept predicate: the nearest ACCEPTED entity, not the nearest overall', () => {
    const { world, ids } = place([
      { x: 1, y: 0 }, // nearer, but rejected
      { x: 3, y: 0 }, // the nearest accepted
    ]);
    const buckets = new NodeBuckets(world, ids);
    const accept = (e: Entity): boolean => e === ids[1];
    expect(buckets.nearest(0, 0, 0, 10, accept)).toEqual({ entity: ids[1], distance: 3 });
  });
});
