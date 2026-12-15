import { Building, DefenceMode } from '../../../../components/index.js';
import type { PlayerCommand } from '../../../../core/commands/index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { TerrainGraph } from '../../../../nav/terrain/index.js';
import type { SystemContext } from '../../../context.js';
import { houseNationOf, shelterCapacityOf } from '../../../readviews/index.js';
import { isBuilt } from '../../seat-roster.js';
import {
  ALARM_MARGIN_NODES,
  ALARM_STAND_DOWN_MARGIN_NODES,
  type Raider,
  raidersNearAny,
  type Shooter,
  threatWatchNodes,
  type VehicleThreats,
  watchBandOf,
} from './threat.js';
import { gaugeDistanceWithin, wallGaugeOf } from './walls.js';

/** Ring and unring the seat's shelters: defence mode goes up on every standing shelter a raider has closed
 *  inside its {@link watchBandOf}, an armed ship inside its plain watch or a crewed catapult inside its
 *  {@link siegeBandOf}, each measured from the shelter's walls, and comes down once the last one is out. */
export function alarmOrders(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  owned: readonly Entity[],
  raiders: readonly Raider[],
  vehicles: VehicleThreats,
): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  const near = raidersNearAny(world, ctx, terrain, owned, raiders);
  for (let i = 0; i < owned.length; i++) {
    const e = owned[i] as Entity;
    const building = world.get(e, Building);
    if (shelterCapacityOf(ctx.content, building.buildingType) === 0) continue;
    const up = world.has(e, DefenceMode);
    const threatened =
      isBuilt(world, e) &&
      ((near.length > 0 && closedOn(world, ctx, terrain, e, near)) ||
        shipOff(world, ctx, terrain, e, vehicles.ships) ||
        siegeOff(world, ctx, terrain, e, vehicles.siege));
    if (threatened === up) continue;
    commands.push({ kind: 'setDefenceMode', building: e, enabled: threatened });
  }
  return commands;
}

/** Whether a raider stands inside `shelter`'s band ({@link watchBandOf} - the hysteresis lives there). */
function closedOn(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  shelter: Entity,
  raiders: readonly Raider[],
): boolean {
  const band = watchBandOf(world, ctx, shelter);
  const gauge = wallGaugeOf(world, ctx, terrain, shelter);
  // Reachability is not asked: a bow across a river still puts arrows in the street.
  return raiders.some((raider) => gaugeDistanceWithin(terrain, gauge, band, raider.x, raider.y) !== null);
}

/**
 * Whether an armed ship lies inside `shelter`'s plain watch, out from its walls. No sortie can answer a
 * ship, so the stand-down margin of {@link watchBandOf} would hold the town in cover for as long as one
 * rode at anchor past its own reach.
 */
function shipOff(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  shelter: Entity,
  ships: readonly Shooter[],
): boolean {
  if (ships.length === 0) return false;
  const watch = threatWatchNodes(ctx, houseNationOf(ctx.content, world.get(shelter, Building)));
  const gauge = wallGaugeOf(world, ctx, terrain, shelter);
  return ships.some((ship) => gaugeDistanceWithin(terrain, gauge, watch, ship.x, ship.y) !== null);
}

/**
 * Whether a crewed catapult lies inside `shelter`'s siege band, out from its walls, which the catapult
 * aims at: the farther of the house bow's reach and the catapult's own, plus {@link ALARM_MARGIN_NODES},
 * widened by {@link ALARM_STAND_DOWN_MARGIN_NODES} while the alarm stands.
 */
function siegeOff(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  shelter: Entity,
  siege: readonly Shooter[],
): boolean {
  if (siege.length === 0) return false;
  const watch = threatWatchNodes(ctx, houseNationOf(ctx.content, world.get(shelter, Building)));
  const standDown = world.has(shelter, DefenceMode) ? ALARM_STAND_DOWN_MARGIN_NODES : 0;
  const gauge = wallGaugeOf(world, ctx, terrain, shelter);
  return siege.some(
    (catapult) =>
      gaugeDistanceWithin(
        terrain,
        gauge,
        siegeBandOf(watch, catapult.reach) + standDown,
        catapult.x,
        catapult.y,
      ) !== null,
  );
}

/** How close a catapult of `reach` comes before a shelter watching `watch` nodes rings. */
function siegeBandOf(watch: number, reach: number): number {
  return Math.max(watch, reach) + ALARM_MARGIN_NODES;
}
