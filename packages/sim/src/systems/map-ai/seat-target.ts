import { hexDistanceBetween, type MapAiTask } from '@open-northland/data';
import { diplomacyStance, type MapAiTarget, type MapAiTaskRecord, Owner } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { anchorNodeOf } from '../ai-shared/node-geometry.js';
import { ownedBuildings, ownedSettlers } from '../ai-shared/seat-roster.js';

type AttackPlayer = Extract<MapAiTask, { kind: 'attackPlayer' }>;

/**
 * Keep each active `attackPlayer` task on a target: the one it holds while that still stands as a
 * building or person of the target seat, else the target seat's building nearest the rally point, else
 * its person nearest it, the lower id on a tie. A task whose condition does not hold, whose seat does
 * not stand as an enemy to the target seat, or whose target seat has nothing left holds none. A held
 * target costs one read a turn; a pick costs the target seat's buildings, or its people.
 */
export function aimAtSeats(
  world: World,
  seat: number,
  defs: readonly MapAiTask[],
  records: readonly MapAiTaskRecord[],
): void {
  defs.forEach((def, i) => {
    const record = records[i];
    if (record === undefined || def.kind !== 'attackPlayer') return;
    if (record.priority === 0 || diplomacyStance(world, seat, def.player) !== 'enemy') {
      if (record.target !== undefined) record.target = undefined;
      return;
    }
    const held = record.target;
    const at = held === undefined ? null : standing(world, held.entity, def.player);
    if (held !== undefined && at !== null) {
      // A person walks on; a building's anchor never moves.
      if (held.hx !== at.hx || held.hy !== at.hy) record.target = { entity: held.entity, ...at };
      return;
    }
    record.target = nearestTarget(world, def) ?? undefined;
  });
}

/** Where `e` stands while it is still `player`'s and on the map, else null. */
function standing(world: World, e: Entity, player: number): { hx: number; hy: number } | null {
  if (!world.isAlive(e) || world.tryGet(e, Owner)?.player !== player) return null;
  return anchorNodeOf(world, e);
}

function nearestTarget(world: World, def: AttackPlayer): MapAiTarget | null {
  return (
    nearestOf(world, ownedBuildings(world, def.player), def) ??
    nearestOf(world, ownedSettlers(world, def.player), def)
  );
}

/** The entity of `owned`, ascending by id, standing nearest the task's rally point; the first on a tie. */
function nearestOf(world: World, owned: readonly Entity[], def: AttackPlayer): MapAiTarget | null {
  let best: MapAiTarget | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < owned.length; i++) {
    const e = owned[i] as Entity;
    // A person aboard a vehicle stands nowhere.
    const at = anchorNodeOf(world, e);
    if (at === null) continue;
    const distance = hexDistanceBetween(at.hx, at.hy, def.rallyX, def.rallyY);
    if (distance >= bestDistance) continue;
    best = { entity: e, ...at };
    bestDistance = distance;
  }
  return best;
}
