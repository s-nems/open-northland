import { KEEP_GROUP_NUMBER } from '@open-northland/data';
import {
  Building,
  JobAssignment,
  ownerOf,
  Person,
  Residence,
  restampMissionId,
  Settler,
  Vehicle,
} from '../../../components/index.js';
import { ONE } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import { ownedSettlers } from '../../ai-shared/seat-roster.js';
import { isMinor } from '../../family/households.js';
import { isSoldierJob } from '../../readviews/index.js';
import type { MissionPass } from '../pass.js';
import type { MissionGoalOp } from '../script.js';
import { someMissionMember } from '../targets.js';
import { countReaches } from './count.js';

/** Holds once the player fields `amount` humans of the job, and stamps the goal's object id on every
 *  one it counted, so a later line can address exactly the group that satisfied it; the keep number
 *  stamps nothing. */
export function buildHumansHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'BuildHumans' }>,
): boolean {
  const { world } = pass;
  const matches = playerHumans(world, op.player, (e) => world.get(e, Settler).jobType === op.job);
  if (op.humanId !== KEEP_GROUP_NUMBER) tagMatches(world, matches, op.humanId);
  return countReaches(matches.length, op.amount);
}

/** Holds once the player owns `amount` finished houses of the type, tagging them like
 *  {@link buildHumansHolds}. */
export function buildHousesHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'BuildHouses' }>,
): boolean {
  const { world } = pass;
  const matches: Entity[] = [];
  for (const e of world.query(Building)) {
    const building = world.get(e, Building);
    if (building.buildingType !== op.houseType || building.built !== ONE) continue;
    if (ownerOf(world, e) === op.player) matches.push(e);
  }
  if (op.objectId !== KEEP_GROUP_NUMBER) tagMatches(world, matches, op.objectId);
  return countReaches(matches.length, op.amount);
}

/** Holds once the player owns `amount` vehicles of the type, tagging them like {@link buildHumansHolds}. */
export function buildVehiclesHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'BuildVehicles' }>,
): boolean {
  const { world } = pass;
  const matches: Entity[] = [];
  for (const e of world.query(Vehicle)) {
    if (world.get(e, Vehicle).vehicleType !== op.vehicleType) continue;
    if (ownerOf(world, e) === op.player) matches.push(e);
  }
  if (op.vehicleId !== KEEP_GROUP_NUMBER) tagMatches(world, matches, op.vehicleId);
  return countReaches(matches.length, op.amount);
}

/** Every human of the player, babies and children included. */
export function populationHolds(world: World, player: number, amount: number): boolean {
  return countReaches(
    countPlayerHumans(world, player, () => true),
    amount,
  );
}

export function soldierCountHolds(pass: MissionPass, player: number, amount: number): boolean {
  const { world } = pass;
  const soldiers = countPlayerHumans(world, player, (e) =>
    isSoldierJob(pass.ctx.content, world.get(e, Settler).jobType),
  );
  return countReaches(soldiers, amount);
}

/** Adults of the player living in a finished home. */
export function humansWithHomeHolds(world: World, player: number, amount: number): boolean {
  const housed = countPlayerHumans(world, player, (e) => {
    if (isMinor(world, e)) return false;
    const home = world.tryGet(e, Residence)?.home;
    return home !== undefined && world.tryGet(home, Building)?.built === ONE;
  });
  return countReaches(housed, amount);
}

/** Humans of the player in the job that hold a post in a workplace. */
export function attachedToWorkHouseHolds(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'HumanAttachedToWorkHouse' }>,
): boolean {
  const posted = countPlayerHumans(
    world,
    op.player,
    (e) => world.get(e, Settler).jobType === op.job && world.has(e, JobAssignment),
  );
  return countReaches(posted, op.amount);
}

/** Whether any human stamped with the id works the job; with id 0, any human of any player never
 *  given an id, which on most maps holds once anyone has the job. */
export function humanJobHolds(world: World, id: number, job: number): boolean {
  return someMissionMember(world, 'human', id, (e) => world.get(e, Settler).jobType === job);
}

/** A count needs no array: these goals run over the player's people every pass, off his roster. */
function countPlayerHumans(world: World, player: number, keep: (e: Entity) => boolean): number {
  let count = 0;
  for (const e of ownedSettlers(world, player)) {
    if (world.has(e, Settler) && keep(e)) count++;
  }
  return count;
}

function playerHumans(world: World, player: number, keep: (e: Entity) => boolean): Entity[] {
  const out: Entity[] = [];
  for (const e of world.query(Person, Settler)) {
    if (ownerOf(world, e) === player && keep(e)) out.push(e);
  }
  return out;
}

/** Number the matches, ascending by entity id whatever order the scan found them in, since stamping
 *  changes the store. */
function tagMatches(world: World, matches: Entity[], id: number): void {
  matches.sort((a, b) => a - b);
  for (const e of matches) restampMissionId(world, e, id);
}
