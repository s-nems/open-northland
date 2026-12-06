import {
  type ContentSet,
  heroPersonOf,
  KEEP_GROUP_NUMBER,
  speciesJob,
  weaponClassOf,
} from '@open-northland/data';
import {
  Building,
  Female,
  Hero,
  JobAssignment,
  Monster,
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
import { isSoldier, playedClass, stageOf } from '../../readviews/index.js';
import type { MissionPass } from '../pass.js';
import type { MissionGoalOp } from '../script.js';
import { someMissionMember } from '../targets.js';
import { countReaches } from './count.js';

/** Who a counting line names: a trade, and the weapon good a soldier holds, the stage of life a civilian
 *  stands at, a woman's sex and the hero a person of the hero profession is beside it. */
type NamedPerson = Pick<
  Extract<MissionGoalOp, { opcode: 'BuildHumans' }>,
  'job' | 'weapon' | 'stage' | 'female' | 'hero'
>;

/**
 * Whether `e` is the person a line names, exact on every axis: of the trade's job, at the named stage, of
 * the named sex, the named hero, and for a soldier played as the class the weapon good arms where one is
 * named. A line's trade alone names a grown man unarmed, and the hero profession alone the hero its own
 * job is played as, as in the original, whose woman, children, unarmed soldier and each hero are jobs of
 * their own (reading). A hero's sex is his hero's, so the hero answers it. A monster holds no trade: a
 * line names it by the job its species is played as, which the original stores as its job.
 */
function isNamedPerson(world: World, content: ContentSet, e: Entity, named: NamedPerson): boolean {
  if (stageOf(world, e) !== named.stage) return false;
  const jobType = world.get(e, Settler).jobType;
  if (jobType === null) return isNamedMonster(world, content, e, named);
  if (jobType !== named.job) return false;
  const hero = named.hero ?? heroPersonOf(content, named.job)?.hero;
  if (world.tryGet(e, Hero)?.hero !== hero) return false;
  if (hero === undefined && world.has(e, Female) !== (named.female === true)) return false;
  const armedClass = playedClass(world, content, e);
  if (named.weapon === undefined) return armedClass === undefined;
  return armedClass !== undefined && weaponClassOf(content, named.job, named.weapon) === armedClass;
}

/** {@link isNamedPerson} of a monster: a grown man of no hero, played as the job the line names with the
 *  weapon good it names, as a soldier would be. */
function isNamedMonster(world: World, content: ContentSet, e: Entity, named: NamedPerson): boolean {
  const species = world.tryGet(e, Monster)?.species;
  if (species === undefined || named.hero !== undefined || named.female === true) return false;
  const job = named.weapon === undefined ? named.job : weaponClassOf(content, named.job, named.weapon);
  return job !== undefined && speciesJob(content, species) === job;
}

/** Holds once the player fields `amount` humans the line names, and stamps the goal's object id
 *  on every one it counted, so a later line can address exactly the group that satisfied it; the keep
 *  number stamps nothing. */
export function buildHumansHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'BuildHumans' }>,
): boolean {
  const { world, ctx } = pass;
  const matches = playerHumans(world, op.player, (e) => isNamedPerson(world, ctx.content, e, op));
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
  const soldiers = countPlayerHumans(world, player, (e) => isSoldier(world, pass.ctx.content, e));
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

/** Humans of the player the line names that hold a post in a workplace. */
export function attachedToWorkHouseHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'HumanAttachedToWorkHouse' }>,
): boolean {
  const { world, ctx } = pass;
  const posted = countPlayerHumans(
    world,
    op.player,
    (e) => isNamedPerson(world, ctx.content, e, op) && world.has(e, JobAssignment),
  );
  return countReaches(posted, op.amount);
}

/** Whether any human stamped with the id is the one the line names; with id 0, any human of any
 *  player never given an id, which on most maps holds once anyone has the job. */
export function humanJobHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'CheckHumanJob' }>,
): boolean {
  const { world, ctx } = pass;
  return someMissionMember(world, 'human', op.humanId, (e) => isNamedPerson(world, ctx.content, e, op));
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
