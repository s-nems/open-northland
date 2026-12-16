import type { ScriptDocument } from '@open-northland/map-format';
import { entityById, nodeOfPosition, type WorldSnapshot } from '@open-northland/sim';
import {
  isBuilding,
  isSettler,
  isSignpost,
  isVehicle,
  isWildlife,
  placedPositionOf,
  type SnapshotEntity,
} from '@open-northland/world/game/snapshot/index';

type Unit = ScriptDocument['units'][number];

/** Which unit of the documents an entity of the editor world stands as. */
export interface WorldUnits {
  /** The unit entity `id` of `world` stands as: the first unit of its kind on its node in the documents'
   *  units; null for an entity no unit places, as a resource, or one the documents no longer hold. */
  unitOf(world: WorldSnapshot, id: number): Unit | null;
}

/** The kinds of entity the world places units as: a monster stands as a person does. */
export type PlacedKind = Exclude<Unit['kind'], 'monster'>;
export const placedKindOf = (unit: Unit): PlacedKind => (unit.kind === 'monster' ? 'person' : unit.kind);

/** The kind of unit a world entity stands as, or null for an entity no unit places. */
export function unitKindOfEntity(entity: SnapshotEntity): PlacedKind | null {
  if (isBuilding(entity)) return 'building';
  if (isVehicle(entity)) return 'vehicle';
  if (isSignpost(entity)) return 'signpost';
  if (isWildlife(entity)) return 'animal';
  return isSettler(entity) ? 'person' : null;
}

/** The kind of unit the world's spawn pushes off a building's walls onto a free node beside them. */
const PUSHED_KIND: PlacedKind = 'person';
/** The farthest, in nodes, a pushed person is looked for from its unit. Approximation: the spawn takes
 *  the nearest free node, which lies past the widest building's walls. */
const PUSH_REACH_NODES = 12;

const keyOf = (kind: PlacedKind, hx: number, hy: number): string => `${kind}:${hx},${hy}`;

/** How many entities of a world stand as units on each node, counted once a world. */
const unitsOnNodes = new WeakMap<WorldSnapshot, ReadonlyMap<string, number>>();

/** How many entities of `world` stand on node `(hx, hy)` as units of the documents would. */
export function unitEntitiesAt(world: WorldSnapshot, hx: number, hy: number): number {
  let counts = unitsOnNodes.get(world);
  if (counts === undefined) {
    const counted = new Map<string, number>();
    for (const entity of world.entities) {
      const position = placedPositionOf(entity);
      if (position === undefined || unitKindOfEntity(entity) === null) continue;
      const node = nodeOfPosition(position.x, position.y);
      const key = `${node.hx},${node.hy}`;
      counted.set(key, (counted.get(key) ?? 0) + 1);
    }
    unitsOnNodes.set(world, counted);
    counts = counted;
  }
  return counts.get(`${hx},${hy}`) ?? 0;
}

/**
 * The documents' units as the world shows them, `units` read as they stand. The world places each unit
 * on its node, as the game's load does, so an entity is the first unit of its kind on its node. A
 * person the world's spawn pushed off a building's walls stands on another node: it is the nearest unit
 * of its kind that no entity stands on, entities taken in id order. The units are indexed once per list
 * of units, the pushed ones once per world.
 */
export function createWorldUnits(units: () => readonly Unit[]): WorldUnits {
  let indexed: { readonly units: readonly Unit[]; readonly byNode: ReadonlyMap<string, Unit> } | null = null;
  /** The unit each pushed entity of a world stands as, for the units indexed now. */
  let pushedOf = new WeakMap<WorldSnapshot, ReadonlyMap<number, Unit>>();
  const index = (): ReadonlyMap<string, Unit> => {
    const now = units();
    if (indexed?.units !== now) {
      const byNode = new Map<string, Unit>();
      for (const unit of now) {
        const key = keyOf(placedKindOf(unit), unit.hx, unit.hy);
        if (!byNode.has(key)) byNode.set(key, unit);
      }
      indexed = { units: now, byNode };
      pushedOf = new WeakMap();
    }
    return indexed.byNode;
  };
  const onOwnNode = (entity: SnapshotEntity): Unit | null => {
    const kind = unitKindOfEntity(entity);
    const position = placedPositionOf(entity);
    if (kind === null || position === undefined) return null;
    const node = nodeOfPosition(position.x, position.y);
    return index().get(keyOf(kind, node.hx, node.hy)) ?? null;
  };
  const pushed = (world: WorldSnapshot): ReadonlyMap<number, Unit> => {
    // Indexing a new list of units forgets the pushed ones found for the old.
    index();
    const known = pushedOf.get(world);
    if (known !== undefined) return known;
    const met = new Set<Unit>();
    const strays: { readonly id: number; readonly hx: number; readonly hy: number }[] = [];
    for (const entity of world.entities) {
      const unit = onOwnNode(entity);
      const position = placedPositionOf(entity);
      if (unit !== null) met.add(unit);
      else if (unitKindOfEntity(entity) === PUSHED_KIND && position !== undefined)
        strays.push({ id: entity.id, ...nodeOfPosition(position.x, position.y) });
    }
    const left = units().filter((unit) => placedKindOf(unit) === PUSHED_KIND && !met.has(unit));
    const found = new Map<number, Unit>();
    for (const stray of strays.sort((a, b) => a.id - b.id)) {
      let nearest: Unit | null = null;
      let nearestDistance = Number.POSITIVE_INFINITY;
      for (const unit of left) {
        const distance = Math.hypot(unit.hx - stray.hx, unit.hy - stray.hy);
        if (!met.has(unit) && distance <= PUSH_REACH_NODES && distance < nearestDistance) {
          nearest = unit;
          nearestDistance = distance;
        }
      }
      if (nearest === null) continue;
      met.add(nearest);
      found.set(stray.id, nearest);
    }
    pushedOf.set(world, found);
    return found;
  };
  return {
    unitOf(world, id) {
      const entity = entityById(world, id);
      if (entity === undefined) return null;
      return onOwnNode(entity) ?? pushed(world).get(id) ?? null;
    },
  };
}
