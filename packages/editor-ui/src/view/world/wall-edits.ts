import { nodeOfPosition, type WorldSnapshot } from '@open-northland/sim';
import { num, placedPositionOf } from '@open-northland/world/game/snapshot/index';

type Entity = WorldSnapshot['entities'][number];

/** A built world's walls and gates: the entity standing on each node, with its graphic. */
export type WallJoin = ReadonlyMap<number, { readonly entity: Entity; readonly gfxIndex: number }>;

/** The walls and gates of a world drawn on a lattice `nodeWidth` nodes wide. One pass over its entities,
 *  once a build. */
export function joinWalls(snapshot: WorldSnapshot, nodeWidth: number): WallJoin {
  const walls = new Map<number, { readonly entity: Entity; readonly gfxIndex: number }>();
  for (const entity of snapshot.entities) {
    const gfxIndex = num((entity.components.Palisade as { gfxIndex?: unknown } | undefined)?.gfxIndex);
    const at = placedPositionOf(entity);
    if (gfxIndex === undefined || at === undefined) continue;
    const { hx, hy } = nodeOfPosition(at.x, at.y);
    walls.set(hy * nodeWidth + hx, { entity, gfxIndex });
  }
  return walls;
}

/**
 * `snapshot` with the walls and gates on `touched` given the hit points the documents' levels give them
 * since the world was built, so a changed condition sinks or raises a post on the next frame as the
 * game draws it. `hitpointsAt` reads a node's level as the hit points of a wall of `gfxIndex`, or null
 * where the node no longer holds that wall, which the next world draws. The same snapshot when nothing
 * differs from the built world.
 */
export function drawWallEdits(
  snapshot: WorldSnapshot,
  join: WallJoin,
  touched: ReadonlySet<number>,
  hitpointsAt: (node: number, gfxIndex: number) => number | null,
): WorldSnapshot {
  const healed = new Map<number, number>();
  for (const node of touched) {
    const wall = join.get(node);
    const hitpoints = wall === undefined ? null : hitpointsAt(node, wall.gfxIndex);
    if (wall !== undefined && hitpoints !== null) healed.set(wall.entity.id, hitpoints);
  }
  if (healed.size === 0) return snapshot;
  const entities = snapshot.entities.map((entity) => {
    const hitpoints = healed.get(entity.id);
    const health = entity.components.Health as { readonly max?: unknown } | undefined;
    const max = num(health?.max);
    if (hitpoints === undefined || max === undefined) return entity;
    return {
      ...entity,
      components: { ...entity.components, Health: { ...health, hitpoints: Math.min(max, hitpoints) } },
    };
  });
  return { ...snapshot, entities };
}
