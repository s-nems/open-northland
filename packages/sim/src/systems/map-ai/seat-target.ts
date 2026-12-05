import { hexDistanceBetween, type MapAiTask } from '@open-northland/data';
import { diplomacyStance, type MapAiTarget, type MapAiTaskRecord, Owner } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { NO_COMPONENT, type TerrainGraph } from '../../nav/terrain/index.js';
import { anchorNodeOf } from '../ai-shared/node-geometry.js';
import { ownedBuildings, ownedSettlers } from '../ai-shared/seat-roster.js';

type AttackPlayer = Extract<MapAiTask, { kind: 'attackPlayer' }>;

/**
 * Keep each active `attackPlayer` task on a target: the one it holds while that still stands as a
 * building or person of the target seat, else the target seat's building nearest the rally point, else
 * its person nearest it, the lower id on a tie. Only what stands on the rally point's land is a target,
 * so the band can walk to it; a seat across water is a `landing`'s to strike, and a rally point on no
 * walkable land limits nothing. A task whose condition does not hold, whose seat does not stand as an
 * enemy to the target seat, or whose target seat has nothing on that land holds none. A held target
 * costs one read a turn; a pick costs the target seat's buildings, or its people.
 */
export function aimAtSeats(
  world: World,
  terrain: TerrainGraph,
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
    const land = rallyLandOf(terrain, def);
    const held = record.target;
    const at = held === undefined ? null : standing(world, terrain, held.entity, def.player, land);
    if (held !== undefined && at !== null) {
      // A person walks on; a building's anchor never moves.
      if (held.hx !== at.hx || held.hy !== at.hy) record.target = { entity: held.entity, ...at };
      return;
    }
    record.target = nearestTarget(world, terrain, def, land) ?? undefined;
  });
}

/** The static label of node `(hx, hy)`, {@link NO_COMPONENT} off the map. A building's anchor keeps
 *  the label of its ground, which the building's own block does not change. */
function landOf(terrain: TerrainGraph, hx: number, hy: number): number {
  return terrain.inBounds(hx, hy) ? terrain.componentOf(terrain.nodeAt(hx, hy)) : NO_COMPONENT;
}

/** The land label of the task's rally point, or {@link NO_COMPONENT} for one on no walkable land. */
function rallyLandOf(terrain: TerrainGraph, def: AttackPlayer): number {
  if (!terrain.inBounds(def.rallyX, def.rallyY)) return NO_COMPONENT;
  const node = terrain.nodeAt(def.rallyX, def.rallyY);
  return terrain.isWalkable(node) ? terrain.componentOf(node) : NO_COMPONENT;
}

/** Whether `at` stands on `land`, any place for {@link NO_COMPONENT}. */
function onLand(terrain: TerrainGraph, at: { hx: number; hy: number }, land: number): boolean {
  return land === NO_COMPONENT || landOf(terrain, at.hx, at.hy) === land;
}

/** Where `e` stands while it is still `player`'s, on the map and on `land`, else null. */
function standing(
  world: World,
  terrain: TerrainGraph,
  e: Entity,
  player: number,
  land: number,
): { hx: number; hy: number } | null {
  if (!world.isAlive(e) || world.tryGet(e, Owner)?.player !== player) return null;
  // A person aboard a vehicle stands nowhere.
  const at = anchorNodeOf(world, e);
  return at !== null && onLand(terrain, at, land) ? at : null;
}

function nearestTarget(
  world: World,
  terrain: TerrainGraph,
  def: AttackPlayer,
  land: number,
): MapAiTarget | null {
  return (
    nearestOf(world, terrain, ownedBuildings(world, def.player), def, land) ??
    nearestOf(world, terrain, ownedSettlers(world, def.player), def, land)
  );
}

/** The entity of `owned`, ascending by id, standing on `land` nearest the task's rally point; the first
 *  on a tie. */
function nearestOf(
  world: World,
  terrain: TerrainGraph,
  owned: readonly Entity[],
  def: AttackPlayer,
  land: number,
): MapAiTarget | null {
  let best: MapAiTarget | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < owned.length; i++) {
    const e = owned[i] as Entity;
    const at = anchorNodeOf(world, e);
    if (at === null || !onLand(terrain, at, land)) continue;
    const distance = hexDistanceBetween(at.hx, at.hy, def.rallyX, def.rallyY);
    if (distance >= bestDistance) continue;
    best = { entity: e, ...at };
    bestDistance = distance;
  }
  return best;
}
