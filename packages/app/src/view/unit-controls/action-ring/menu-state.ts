import { JOB_IDLE } from '@open-northland/content/catalog/jobs';
import type { ContentSet } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { components, entityById, jobAllowsAtomic, systems, type WorldSnapshot } from '@open-northland/sim';
import {
  childOrderOf,
  holdsHaulFlagPost,
  isAdult,
  isAnimalForm,
  isBoundByMarriage,
  isFemale,
  isJobLocked,
  isMarrying,
  isMonster,
  isPlayerControllable,
  marriageOf,
  ownerPlayerOf,
  personJobType,
  pinnedSiteOf,
  populationFullIn,
  regeneratesInWorld,
  residenceHomeOf,
  ridesPinnedShip,
  type SnapshotEntity,
  settlersIn,
  stanceModeOf,
  trainingHouseOf,
  workAreaOf,
  workplaceOf,
} from '@open-northland/world/game/snapshot/index';
import { ACTION_COMMANDS, type ActionCommandId } from '../../../hud/action-ring/index.js';

/**
 * Which orders a selection may issue: the ones at least one selected settler allows, and a selection of
 * several drops the single-settler orders entirely. Deliberate deviation from the original, which draws
 * an order only when every selected settler allows it; here a mixed group keeps the order and
 * {@link orderRecipients} sends it to the settlers that allow it. Each gate follows the original's row as
 * far as the simulation honours it, and otherwise what the command accepts, so a lit button never
 * issues an order the next tick sheds.
 */
export function allowedActions(
  content: ContentSet,
  snapshot: WorldSnapshot,
  ids: readonly number[],
): ReadonlySet<ActionCommandId> {
  const settlers = settlersIn(snapshot, ids);
  const several = settlers.length > 1;
  const allowed = new Set<ActionCommandId>();
  for (const command of ACTION_COMMANDS) {
    if (several && !command.multi) continue;
    if (settlers.some((e) => allows(content, snapshot, e, command.id, several))) allowed.add(command.id);
  }
  return allowed;
}

/** Why the ring shows an order greyed out instead of leaving it off: the match's population limit. */
export type WithheldReason = 'populationLimit';

const CHILD_ORDERS: readonly ActionCommandId[] = ['haveBoy', 'haveGirl'];

/**
 * The orders the ring shows greyed out with their reason: the child orders while every selected woman who
 * could order a child stands on a seat at the population limit, which the `makeChild` command refuses.
 */
export function withheldActions(
  snapshot: WorldSnapshot,
  ids: readonly number[],
): ReadonlyMap<ActionCommandId, WithheldReason> {
  const mothers = settlersIn(snapshot, ids).filter(
    (e) => isPlayerControllable(e) && canOrderChild(snapshot, e),
  );
  const withheld = new Map<ActionCommandId, WithheldReason>();
  if (mothers.length > 0 && mothers.every((e) => seatPopulationFull(snapshot, e))) {
    for (const id of CHILD_ORDERS) withheld.set(id, 'populationLimit');
  }
  return withheld;
}

/**
 * The orders an opened ring shows, and the ones among them greyed out with the reason the player reads on
 * hover. `refusal` says why the session refuses every order of the seat, null while it takes them; showing
 * a work area is no order, so it stays.
 */
export function ringOrders(
  content: ContentSet,
  snapshot: WorldSnapshot,
  ids: readonly number[],
  refusal: string | null,
): { readonly shown: ReadonlySet<ActionCommandId>; readonly withheld: ReadonlyMap<ActionCommandId, string> } {
  const reasons = messages().userMessages.familyBlocked.short;
  const withheld = new Map<ActionCommandId, string>();
  for (const [id, reason] of withheldActions(snapshot, ids)) withheld.set(id, reasons[reason]);
  const shown = new Set([...allowedActions(content, snapshot, ids), ...withheld.keys()]);
  if (refusal !== null) for (const id of shown) if (id !== 'showWorkArea') withheld.set(id, refusal);
  return { shown, withheld };
}

/** The selected settlers order `id` goes to: the ones that allow it, in selection order. */
export function orderRecipients(
  content: ContentSet,
  snapshot: WorldSnapshot,
  ids: readonly number[],
  id: ActionCommandId,
): number[] {
  const settlers = settlersIn(snapshot, ids);
  const several = settlers.length > 1;
  if (several && ACTION_COMMANDS.find((command) => command.id === id)?.multi !== true) return [];
  return settlers.filter((e) => allows(content, snapshot, e, id, several)).map((e) => e.id);
}

/** A settler the player may re-trade or post: the simulation refuses both for a child, a woman, a hero and
 *  a monster, who holds no trade. */
function tradeAssignable(content: ContentSet, e: SnapshotEntity, job: number | null): boolean {
  return isAdult(e) && !isFemale(e) && !systems.isHeroJob(content, job) && !isMonster(e);
}

/** A settler whose trade an order may change: a script can fix a trade the player could otherwise set. */
function tradeChangeable(content: ContentSet, e: SnapshotEntity, job: number | null): boolean {
  return tradeAssignable(content, e, job) && !isJobLocked(e);
}

/** A married woman with a home may order a child while her husband lives and no child of hers is still
 *  growing. Original behavior: a woman without a home is not offered the child orders. */
function canOrderChild(snapshot: WorldSnapshot, e: SnapshotEntity): boolean {
  if (!isAdult(e) || !isFemale(e) || childOrderOf(e) !== undefined) return false;
  if (residenceHomeOf(e) === undefined) return false;
  const marriage = marriageOf(e);
  if (marriage === undefined || entityById(snapshot, marriage.spouse) === undefined) return false;
  const child = marriage.child !== null ? entityById(snapshot, marriage.child) : undefined;
  return child === undefined || isAdult(child);
}

function seatPopulationFull(snapshot: WorldSnapshot, e: SnapshotEntity): boolean {
  const owner = ownerPlayerOf(e);
  return owner !== undefined && populationFullIn(snapshot, owner);
}

/** Men, and heroes of either sex: whom the original offers every strike past the one at a settler. */
function strikesAnyTarget(content: ContentSet, e: SnapshotEntity, job: number | null): boolean {
  return !isFemale(e) || systems.isHeroJob(content, job);
}

/** A lone fighter is offered the modes it is not in; a group is offered all three, as in the original. */
function offersMode(
  content: ContentSet,
  e: SnapshotEntity,
  job: number | null,
  mode: number,
  several: boolean,
): boolean {
  return systems.isFighterJob(content, job) && (several || stanceModeOf(e) !== mode);
}

/** The trades that work a harvest area or place a fishing delivery flag, and the posted workers whose post
 *  takes a flag of its own. */
function worksAnArea(
  content: ContentSet,
  snapshot: WorldSnapshot,
  e: SnapshotEntity,
  job: number | null,
): boolean {
  if (!tradeAssignable(content, e, job) || job === null) return false;
  if (workplaceOf(e) !== undefined) return holdsHaulFlagPost(content, snapshot, e);
  return systems.jobUsesWorkFlag({ content }, job);
}

function allows(
  content: ContentSet,
  snapshot: WorldSnapshot,
  e: SnapshotEntity,
  id: ActionCommandId,
  several: boolean,
): boolean {
  // The sim drops every player order for a unit a script put beyond the player's reach.
  if (!isPlayerControllable(e)) return false;
  // A person in an animal body takes only the soldier's move, attack and stance orders; every other
  // command is a person's and the sim refuses it.
  if (isAnimalForm(e)) {
    switch (id) {
      case 'goTo':
      case 'attackInhabitants':
      case 'attackBuilding':
      case 'attackAnimal':
      case 'attackVehicle':
      case 'attackPosition':
        return true;
      case 'attackMode':
        return several || stanceModeOf(e) !== systems.MILITARY_MODE.ATTACK;
      case 'defenceMode':
        return several || stanceModeOf(e) !== systems.MILITARY_MODE.DEFEND;
      case 'ignorantMode':
        return several || stanceModeOf(e) !== systems.MILITARY_MODE.IGNORE;
      default:
        return false;
    }
  }
  // The job of the person's stage and sex, whose atomics the sim's drives run.
  const job = personJobType(content, e) ?? null;
  switch (id) {
    case 'goTo':
      return true;
    // The sim's attach gate is the vehicle type's own job list, read once a vehicle is picked; here only
    // a grown settler is offered the order (approximation: the original's ring row is not read).
    case 'assignVehicle':
      return isAdult(e);
    // The explicit way off a vehicle, since a commander's walk order drives the vehicle instead; a posted
    // carrier or a trader sets its hauling cart down by it. Aboard its pinned ship the order would
    // act on the ship.
    case 'removeVehicle':
      return (
        !ridesPinnedShip(e.components) &&
        (e.components.Rider !== undefined || e.components.HaulingCart !== undefined)
      );
    case 'eat':
    case 'sleep':
      return !systems.isHeroJob(content, job);
    case 'talk':
      // The chat drive leaves the fighter trades out, so the button follows it rather than the original's
      // wider "is able to talk" test.
      return !systems.isFighterJob(content, job) && jobAllowsAtomic(content, job, components.TALK_ATOMIC_ID);
    case 'pray':
      return !systems.isHeroJob(content, job) && jobAllowsAtomic(content, job, systems.PRAY_ATOMIC_ID);
    // Original behavior: the button follows the person alone; the partner search runs once the order
    // starts, and finding nobody raises the "no one to marry" message instead of hiding the button.
    case 'marry':
      return (
        isAdult(e) &&
        !isBoundByMarriage(snapshot, e) &&
        !isMarrying(e) &&
        trainingHouseOf(e) === undefined &&
        !systems.isOnMission(content, job)
      );
    case 'haveBoy':
    case 'haveGirl':
      return canOrderChild(snapshot, e) && !seatPopulationFull(snapshot, e);
    case 'changeProfession':
      return tradeChangeable(content, e, job);
    case 'changeEquipment':
      // The sim's `mayChangeEquipSlot`: a grown man, or a hero for its bag.
      return systems.isHeroJob(content, job) || (isAdult(e) && !isFemale(e));
    case 'assignWorkArea':
      return worksAnArea(content, snapshot, e, job);
    case 'showWorkArea':
      // There is a circle to draw only around a work flag: an employed gatherer without one roams for the
      // nearest node instead of working a bounded area, a fisher uses it as the delivery point, and a
      // carrier without one collects wherever its signposts reach.
      return worksAnArea(content, snapshot, e, job) && workAreaOf(e) !== undefined;
    case 'erectSignpost':
    case 'explore':
      return systems.isScoutJob(content, job);
    case 'removeBuildingSite':
      return (
        tradeAssignable(content, e, job) &&
        job !== null &&
        systems.jobCanBuild(content, job) &&
        pinnedSiteOf(e) !== undefined
      );
    case 'assignBuildingSite':
      return tradeAssignable(content, e, job) && job !== null && systems.jobCanBuild(content, job);
    case 'removeLearningPlace':
      return trainingHouseOf(e) !== undefined;
    case 'assignLearningPlace':
      return tradeChangeable(content, e, job);
    case 'removeWorkPlace':
      return tradeAssignable(content, e, job) && workplaceOf(e) !== undefined;
    case 'assignWorkPlace':
      // A settler with no trade has nothing to place; the trade itself is what a workplace employs.
      return tradeAssignable(content, e, job) && job !== null && job !== JOB_IDLE;
    case 'removeHome':
      return isAdult(e) && residenceHomeOf(e) !== undefined;
    case 'assignHome':
      return isAdult(e) && !systems.isHeroJob(content, job);
    case 'attackInhabitants':
      // Any adult can receive this order; civilian trades fight with bare hands.
      return isAdult(e);
    case 'attackBuilding':
    case 'attackAnimal':
    case 'attackVehicle':
      return isAdult(e) && strikesAnyTarget(content, e, job);
    case 'attackPosition':
      return isAdult(e) && strikesAnyTarget(content, e, job) && systems.isFighterJob(content, job);
    case 'attackMode':
      return offersMode(content, e, job, systems.MILITARY_MODE.ATTACK, several);
    case 'defenceMode':
      return offersMode(content, e, job, systems.MILITARY_MODE.DEFEND, several);
    case 'ignorantMode':
      return offersMode(content, e, job, systems.MILITARY_MODE.IGNORE, several);
    // The original's group ring lists both regeneration toggles; a lone soldier sees only the one that
    // flips the state it is in.
    case 'allowRegeneration':
      return systems.isSoldierJob(content, job) && (several || !regeneratesInWorld(e));
    case 'prohibitRegeneration':
      return systems.isSoldierJob(content, job) && (several || regeneratesInWorld(e));
    default: {
      const unreachable: never = id;
      throw new Error(`unhandled action command: ${String(unreachable)}`);
    }
  }
}
