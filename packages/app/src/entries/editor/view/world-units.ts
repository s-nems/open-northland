import type { ScriptDocument } from '@open-northland/data/map-format';
import { entityById, nodeOfPosition, type WorldSnapshot } from '@open-northland/sim';
import {
  isBuilding,
  isSettler,
  isSignpost,
  isVehicle,
  isWildlife,
  positionOf,
  type SnapshotEntity,
} from '../../../game/snapshot/index.js';

type Unit = ScriptDocument['units'][number];

/** Which unit of the documents an entity of the editor world stands as. */
export interface WorldUnits {
  /** The unit entity `id` of `world` stands as: the first unit of its kind on its node in the documents'
   *  units; null for an entity no unit places, as a resource, or one the documents no longer hold. */
  unitOf(world: WorldSnapshot, id: number): Unit | null;
}

/** The kind of unit a world entity stands as, or null for an entity no unit places. */
export function unitKindOfEntity(entity: SnapshotEntity): Unit['kind'] | null {
  if (isBuilding(entity)) return 'building';
  if (isVehicle(entity)) return 'vehicle';
  if (isSignpost(entity)) return 'signpost';
  if (isWildlife(entity)) return 'animal';
  return isSettler(entity) ? 'person' : null;
}

const keyOf = (kind: Unit['kind'], hx: number, hy: number): string => `${kind}:${hx},${hy}`;

/** How many entities of a world stand as units on each node, counted once a world. */
const unitsOnNodes = new WeakMap<WorldSnapshot, ReadonlyMap<string, number>>();

/** How many entities of `world` stand on node `(hx, hy)` as units of the documents would. */
export function unitEntitiesAt(world: WorldSnapshot, hx: number, hy: number): number {
  let counts = unitsOnNodes.get(world);
  if (counts === undefined) {
    const counted = new Map<string, number>();
    for (const entity of world.entities) {
      const position = positionOf(entity);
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
 * on its node, as the game's load does, so an entity is the unit of its kind on its node. The units are
 * indexed by kind and node once per list of units.
 */
export function createWorldUnits(units: () => readonly Unit[]): WorldUnits {
  let indexed: { readonly units: readonly Unit[]; readonly byNode: ReadonlyMap<string, Unit> } | null = null;
  const index = (): ReadonlyMap<string, Unit> => {
    const now = units();
    if (indexed?.units !== now) {
      const byNode = new Map<string, Unit>();
      for (const unit of now) {
        const key = keyOf(unit.kind, unit.hx, unit.hy);
        if (!byNode.has(key)) byNode.set(key, unit);
      }
      indexed = { units: now, byNode };
    }
    return indexed.byNode;
  };
  return {
    unitOf(world, id) {
      const entity = entityById(world, id);
      const kind = entity === undefined ? null : unitKindOfEntity(entity);
      const position = entity === undefined ? undefined : positionOf(entity);
      if (kind === null || position === undefined) return null;
      const node = nodeOfPosition(position.x, position.y);
      return index().get(keyOf(kind, node.hx, node.hy)) ?? null;
    },
  };
}
