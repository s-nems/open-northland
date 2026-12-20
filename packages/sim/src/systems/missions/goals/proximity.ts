import { UNTAGGED_GROUP_NUMBER } from '@open-northland/data';
import {
  Building,
  isAboardVehicle,
  isValidPlayer,
  ownerOf,
  Position,
  Settler,
  Signpost,
  Vehicle,
  vehiclePassengers,
} from '../../../components/index.js';
import { ONE } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import { type HalfCellNode, hexDistance } from '../../../nav/halfcell.js';
import { ownedBuildings } from '../../ai-shared/seat-roster.js';
import type { ContentContext } from '../../context.js';
import { isHero, isSoldier } from '../../readviews/index.js';
import { vehicleIndex } from '../../vehicles/registry.js';
import { missionGroupsNear, nearAny } from '../nearby.js';
import type { MissionPass } from '../pass.js';
import type { MissionGoalOp } from '../script.js';
import {
  carriedPoint,
  isMissionAnimal,
  missionHumans,
  ownedBy,
  peopleOwnedBy,
  someMissionMember,
  withinRange,
} from '../targets.js';
import { neededMatches } from './count.js';

/**
 * The range goals: every one measures in map points through `hexDistance`, and every one holds on the
 * first match rather than counting, except the four that carry an `amount`.
 *
 * A goal keyed on an object id reads the id index, id 0 the kind's store (`missionMembers`); a goal
 * between two groups indexes the named one and walks the untagged one to its first match. One keyed
 * on a player walks that player's roster once: the region index maintains itself against a store
 * generation on the promise that a member never moves, which a walking human breaks, so these goals
 * scan rather than index.
 */

/** Any human with the id stands within `range` of the point, a passenger where its carrier stands. Maps
 *  use id 0, every human never given one, for "anyone reaches the point". */
export function humansNearPoint(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'FindPosByHumans' }>,
): boolean {
  return someMissionMember(world, 'human', op.humanId, (e) => {
    const at = carriedPoint(world, e);
    return at !== undefined && hexDistance(at, op.point) <= op.range;
  });
}

/** Any human of the player stands within `range` of the point, a passenger where its carrier stands;
 *  the vehicle half of the goal lives with the vehicle goals. */
export function playerNearPoint(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'FindPosByPlayersMapMoveable' }>,
): boolean {
  for (const e of peopleOwnedBy(world, op.player)) {
    const at = carriedPoint(world, e);
    if (at !== undefined && hexDistance(at, op.point) <= op.range) return true;
  }
  return false;
}

export function guideNearPoint(world: World, op: Extract<MissionGoalOp, { opcode: 'DetectGuide' }>): boolean {
  for (const e of world.query(Signpost, Position)) {
    if (ownerOf(world, e) === op.player && withinRange(world, e, op.point, op.range)) return true;
  }
  return false;
}

/** Any human with id A stands within `range` of any human with id B. */
export function humansNearHumans(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'FindHumansByHumans' }>,
): boolean {
  return missionGroupsNear(
    world,
    { kind: 'human', id: op.humanId },
    { kind: 'human', id: op.otherHumanId },
    op.range,
  );
}

/** Any human with the id stands within `range` of any house with the object id. */
export function humansNearHouses(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'FindHousesByHumans' }>,
): boolean {
  return missionGroupsNear(
    world,
    { kind: 'human', id: op.humanId },
    { kind: 'house', id: op.objectId },
    op.range,
  );
}

/** Any human with the id has a human or vehicle of the player within `range` of it. The metric is
 *  symmetric, so the marked humans are indexed and the player's units walked once; the untagged humans,
 *  nearly all of them, are walked against an index of the player's units instead. */
export function playerNearHumans(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'FindHumansByPlayersMM' }>,
): boolean {
  if (op.humanId === UNTAGGED_GROUP_NUMBER) {
    const near = nearAny(world, playerMoveables(world, op.player), op.range);
    return near !== undefined && someMissionMember(world, 'human', op.humanId, near);
  }
  const near = nearAny(world, missionHumans(world, op.humanId), op.range);
  if (near === undefined) return false;
  for (const e of playerMoveables(world, op.player)) if (near(e)) return true;
  return false;
}

/** Our condition: a human or vehicle of the player is within `range` of a building of the other
 *  player, as {@link unitsNearBuildings} measures. */
export function playerNearPlayerHouses(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'FindHousesByPlayersMM' }>,
): boolean {
  return unitsNearBuildings(world, op.otherPlayer, op.range, playerMoveables(world, op.player));
}

/** Whether one of `units`, a passenger where its carrier stands, is within `range` of a building of
 *  `owner`, a construction site included, measured to the building's own point as `FindHousesByHumans`
 *  measures. The owner's buildings are indexed and `units` walked to the first match, so a lazy walk
 *  stops there. */
export function unitsNearBuildings(
  world: World,
  owner: number,
  range: number,
  units: Iterable<Entity>,
): boolean {
  const near = nearAny(world, ownedBuildings(world, owner), range);
  if (near === undefined) return false;
  for (const e of units) if (near(e)) return true;
  return false;
}

/** The player's people, then its vehicles. */
export function* playerMoveables(world: World, player: number): Generator<Entity> {
  yield* peopleOwnedBy(world, player);
  if (isValidPlayer(player)) yield* vehicleIndex(world).ownedBy(player);
}

/** At least `amount` non-hero soldiers of the player stand within `range` of the point. */
export function soldiersNearPoint(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'NumberOfSoldiersNearPos' }>,
): boolean {
  return countSoldiersInArea(pass.world, pass.ctx, op.player, op.point, op.range) >= op.amount;
}

/** The player's soldiers within `range` of the point; a hero is not a soldier here. */
export function countSoldiersInArea(
  world: World,
  ctx: ContentContext,
  player: number,
  point: HalfCellNode,
  range: number,
): number {
  return countPlayerHumansInRange(world, player, point, range, (e) => isSoldier(world, ctx.content, e));
}

/** Every human of the player within `range` of the point, soldier or not. */
export function countHumansInArea(world: World, player: number, point: HalfCellNode, range: number): number {
  return countPlayerHumansInRange(world, player, point, range, () => true);
}

/** At least `amount` civilians of the player stand within `range` of the point. A hero satisfies
 *  neither this goal nor the soldier one: the original subtracts it from both counts. */
export function civiliansNearPoint(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'NumberOfCivilainsNearPos' }>,
): boolean {
  return countCiviliansInArea(pass.world, pass.ctx, op.player, op.point, op.range) >= op.amount;
}

/** The player's people within `range` of the point who are neither soldier nor hero. */
export function countCiviliansInArea(
  world: World,
  ctx: ContentContext,
  player: number,
  point: HalfCellNode,
  range: number,
): number {
  return countPlayerHumansInRange(
    world,
    player,
    point,
    range,
    (e) => !isSoldier(world, ctx.content, e) && !isHero(world, e),
  );
}

/** The player has at least `amount` finished houses of the type within `range` of the point. */
export function housesInArea(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'NumberOfHousesInArea' }>,
): boolean {
  if (op.amount <= 0) return true; // as the original's `count >= amount` does over an empty area
  return countHousesInArea(world, op.player, op.houseType, op.point, op.range, op.amount) >= op.amount;
}

/** The player's finished houses of the type within `range` of the point, counted up to `limit`. */
export function countHousesInArea(
  world: World,
  player: number,
  houseType: number,
  point: HalfCellNode,
  range: number,
  limit = Number.POSITIVE_INFINITY,
): number {
  let count = 0;
  for (const e of ownedBuildings(world, player)) {
    const building = world.get(e, Building);
    if (building.buildingType !== houseType || building.built !== ONE) continue;
    if (!withinRange(world, e, point, range)) continue;
    if (++count >= limit) break;
  }
  return count;
}

/** The player has at least `amount` animals of the species within `range` of the point. */
export function animalsInArea(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'NumberOfAnimalsInArea' }>,
): boolean {
  const needed = neededMatches(op.amount);
  return countAnimalsInArea(world, op.player, op.tribe, op.point, op.range, needed) >= needed;
}

/** The player's animals of the species within `range` of the point, counted up to `limit`. */
export function countAnimalsInArea(
  world: World,
  player: number,
  tribe: number,
  point: HalfCellNode,
  range: number,
  limit = Number.POSITIVE_INFINITY,
): number {
  return countAnimals(world, player, tribe, limit, (e) => withinRange(world, e, point, range));
}

/** As {@link countAnimalsInArea} for the animals of every player of `players`, in one walk. */
export function countPlayersAnimalsInArea(
  world: World,
  players: readonly number[],
  tribe: number,
  point: HalfCellNode,
  range: number,
): number {
  return countAnimalsOf(
    world,
    (e) => {
      const owner = ownerOf(world, e);
      return owner !== undefined && players.includes(owner);
    },
    tribe,
    Number.POSITIVE_INFINITY,
    (e) => withinRange(world, e, point, range),
  );
}

export function countAnimals(
  world: World,
  player: number | undefined,
  tribe: number,
  limit: number,
  keep?: (e: Entity) => boolean,
): number {
  const owned =
    player === undefined
      ? (e: Entity) => ownerOf(world, e) === undefined
      : (e: Entity) => ownedBy(world, e, player);
  return countAnimalsOf(world, owned, tribe, limit, keep);
}

/** The animals of the tribe that `owned` takes and `keep` keeps, up to `limit`. */
function countAnimalsOf(
  world: World,
  owned: (e: Entity) => boolean,
  tribe: number,
  limit: number,
  keep?: (e: Entity) => boolean,
): number {
  let count = 0;
  for (const e of world.query(Settler, Position)) {
    if (!isMissionAnimal(world, e) || world.get(e, Settler).tribe !== tribe) continue;
    if (!owned(e) || (keep !== undefined && !keep(e))) continue;
    if (++count >= limit) break;
  }
  return count;
}

/** A count needs no order and no array: these goals run over the player's humans every pass. Original
 *  behavior: the humans on the map, then the commander and passengers aboard each of the player's
 *  vehicles standing in range, counted at the vehicle whoever owns them. */
function countPlayerHumansInRange(
  world: World,
  player: number,
  point: HalfCellNode,
  range: number,
  keep: (e: Entity) => boolean,
): number {
  let count = 0;
  for (const e of peopleOwnedBy(world, player)) {
    if (world.has(e, Settler) && withinRange(world, e, point, range) && keep(e)) count++;
  }
  if (!isValidPlayer(player)) return count;
  for (const vehicle of vehicleIndex(world).ownedBy(player)) {
    if (!withinRange(world, vehicle, point, range)) continue;
    for (const { entity } of vehiclePassengers(world.get(vehicle, Vehicle))) {
      if (isAboardVehicle(world, entity) && world.has(entity, Settler) && keep(entity)) count++;
    }
  }
  return count;
}
