import {
  goodsTradedWith,
  type MissionRecord,
  peaceHoldsUntilTick,
  tributePaid,
} from '../../components/index.js';
import { TICKS_PER_SECOND } from '../../core/loop.js';
import { casualtiesHold } from './goals/casualties.js';
import { chestNearPoint } from './goals/chests.js';
import { houseOnContinent, humanOnContinent } from './goals/continents.js';
import { neededMatches } from './goals/count.js';
import { chanceHolds, counterHolds } from './goals/counters.js';
import { groupCarriesEquipment } from './goals/equipment.js';
import {
  animalsExploredHolds,
  housesExploredHolds,
  humansExploredHolds,
  playerHouseSeenHolds,
  pointExploredHolds,
} from './goals/explored.js';
import {
  goodProduceableHolds,
  goodsGlobalHolds,
  goodsInAreaHolds,
  goodsInHousesHolds,
  goodsInHousesInAreaHolds,
  jobEnabledHolds,
} from './goals/goods.js';
import { groupHealthAtMost } from './goals/health.js';
import { landscapeOnPoint } from './goals/landscape.js';
import {
  attachedToWorkHouseHolds,
  buildHousesHolds,
  buildHumansHolds,
  buildVehiclesHolds,
  humanJobHolds,
  humansWithHomeHolds,
  populationHolds,
  soldierCountHolds,
} from './goals/population.js';
import {
  animalsInArea,
  civiliansNearPoint,
  countAnimals,
  guideNearPoint,
  housesInArea,
  humansNearHouses,
  humansNearHumans,
  humansNearPoint,
  playerNearHumans,
  playerNearPlayerHouses,
  playerNearPoint,
  soldiersNearPoint,
} from './goals/proximity.js';
import {
  defenceDiedHolds,
  diplomacyStateHolds,
  playerAttackedHolds,
  playerDiedHolds,
  playerSeenHolds,
} from './goals/standing.js';
import {
  goodsInVehiclesHolds,
  goodsInVehiclesInAreaHolds,
  humansInVehicleHolds,
  playerVehicleNearPoint,
  vehiclesExploredHolds,
  vehiclesInAreaHolds,
  vehiclesNearHouses,
  vehiclesNearHumans,
  vehiclesNearPoint,
  vehiclesNearVehicles,
} from './goals/vehicles.js';
import { lineNow } from './live-lines.js';
import type { MissionPass } from './pass.js';
import { reportUnhandled, setMissionActive } from './pass.js';
import { runResults } from './results/index.js';
import { type MissionGoalOp, ruleSatisfied } from './script.js';
import { missionGroupGone } from './targets.js';

/** How deep `ruleHolds` probes may nest below the judged rule, and how many one pass may make; past
 *  either a probe is unknown (format rule semantics, clause 10). Content nests 2 deep and makes at
 *  most 54 probes a pass, so neither binds a real map; they stop a crafted one doubling its work per level. */
export const MAX_RULE_PROBE_DEPTH = 8;
const MAX_RULE_PROBES_PER_PASS = 1024;

function probeMission(pass: MissionPass, index: number): boolean | undefined {
  const made = pass.probes ?? 0;
  if (pass.checking.size > MAX_RULE_PROBE_DEPTH || made >= MAX_RULE_PROBES_PER_PASS) return undefined;
  pass.probes = made + 1;
  return checkMission(pass, index, false);
}

/**
 * Evaluate mission `index`: store each goal's current truth, judge the count against `successfullif`
 * and, when `execute` is set and the rule holds, clear the active flag and run every result in order.
 * The verdict is stored on the record either way, which is what makes a `CheckMission` probe visible
 * to a later `IsMissionDone`.
 */
export function checkMission(pass: MissionPass, index: number, execute: boolean): boolean | undefined {
  const definition = pass.script.missions[index];
  const record = pass.records[index];
  if (definition === undefined || record === undefined) return false;
  // A recursive probe has no known answer, including under a none-rule.
  if (pass.checking.has(index)) return undefined;
  pass.checking.add(index);
  let held = 0;
  const unknown: number[] = [];
  for (let goal = 0; goal < definition.goals.length; goal++) {
    const op = definition.goals[goal];
    const now = op === undefined ? undefined : lineNow(pass, op);
    const judged = now !== undefined && goalHolds(pass, index, record, goal, now);
    // A negated goal turns a known answer round and leaves an unknown one unknown.
    const holds = judged === undefined || op?.negated !== true ? judged : !judged;
    record.goalsHeld[goal] = holds === true;
    if (holds === undefined) unknown.push(goal);
    else if (holds) held++;
  }
  pass.checking.delete(index);
  record.unknownGoals = unknown.length > 0 ? unknown : undefined;
  const verdict = ruleVerdict(definition.successfullIf, held, definition.goals.length, unknown.length);
  if (verdict && execute) {
    // The active flag is cleared before the results run, so a mission that re-activates itself keeps
    // the activation its own results asked for.
    setMissionActive(pass, index, false);
    record.firstFiredTick ??= pass.ctx.tick;
    record.lastFiredTick = pass.ctx.tick;
    record.fireCount = (record.fireCount ?? 0) + 1;
    runResults(pass, index, definition.results);
  }
  record.evaluated = verdict === true;
  return verdict;
}

function goalHolds(
  pass: MissionPass,
  index: number,
  record: MissionRecord,
  goal: number,
  op: MissionGoalOp,
): boolean | undefined {
  switch (op.opcode) {
    case 'HumanIsOnContinent':
    case 'BuildHouseOnContinent': {
      const holds =
        op.opcode === 'HumanIsOnContinent' ? humanOnContinent(pass, op) : houseOnContinent(pass, op);
      if (holds === undefined) pass.report(index, op.opcode);
      return holds;
    }
    case 'CheckNumberOfWildAnimals':
      return (
        countAnimals(pass.world, undefined, op.tribe, neededMatches(op.amount)) >= neededMatches(op.amount)
      );
    case 'IsAnyLandscapeOnPoint':
    case 'IsLandscapePlayer10ConstructionSignOnPoint': {
      const holds = landscapeOnPoint(pass, op);
      if (holds === undefined) pass.report(index, op.opcode);
      return holds;
    }
    case 'NumberOfAnimals':
      return (
        countAnimals(pass.world, op.player, op.tribe, neededMatches(op.amount)) >= neededMatches(op.amount)
      );
    case 'True':
      return true;
    case 'False':
      return false;
    case 'TimeGone':
      return elapsed(pass, record, op.seconds);
    case 'RandomTimeGone':
      return randomTimeGone(pass, record, goal, op);
    case 'IfMissionIsActive':
      return pass.records[op.missionIndex]?.active ?? false;
    case 'CheckMission':
      return probeMission(pass, op.missionIndex);
    case 'IsMissionDone':
      return missionDone(pass, op.missionIndex);
    case 'BuildHumans':
      return buildHumansHolds(pass, op);
    case 'BuildHouses':
      return buildHousesHolds(pass, op);
    case 'BuildVehicles':
      return buildVehiclesHolds(pass, op);
    case 'HumansDied':
      return missionGroupGone(pass.world, 'human', op.humanId);
    case 'HousesDied':
      return missionGroupGone(pass.world, 'house', op.objectId);
    case 'VehiclesDied':
      return missionGroupGone(pass.world, 'vehicle', op.vehicleId);
    case 'AnimalsDied':
      return missionGroupGone(pass.world, 'animal', op.objectId);
    case 'NumberOfHumansDied':
    case 'SoldiersDied':
    case 'NumberOfHumansKilled':
      return casualtiesHold(pass.world, op, record.tallyBaselines?.[goal]);
    case 'CounterIs': {
      const holds = counterHolds(pass.counters[op.counter], op.comparison, op.value);
      if (holds === undefined) pass.report(index, op.opcode);
      return holds;
    }
    case 'Chance':
      return chanceHolds(pass.ctx.rng, op.chancePct);
    case 'HumansHealthAtMost':
      return groupHealthAtMost(pass.world, 'human', op.humanId, op);
    case 'VehiclesHealthAtMost':
      return groupHealthAtMost(pass.world, 'vehicle', op.vehicleId, op);
    case 'HousesHealthAtMost':
      return groupHealthAtMost(pass.world, 'house', op.objectId, op);
    case 'HumansCarryEquipment':
      return groupCarriesEquipment(pass, op);
    case 'DefenceDied':
      return defenceDiedHolds(pass.world, pass.ctx, op.player);
    case 'PlayerHouseSeen':
      return playerHouseSeenHolds(pass, op);
    case 'FindHousesByPlayersMM':
      return playerNearPlayerHouses(pass.world, op);
    case 'PeaceHolds':
      return peaceHoldsUntilTick(pass.world) !== null;
    case 'Population':
      return populationHolds(pass.world, op.player, op.amount);
    case 'NumberOfSoldiers':
      return soldierCountHolds(pass, op.player, op.amount);
    case 'HumansWithHome':
      return humansWithHomeHolds(pass.world, op.player, op.amount);
    case 'CheckHumanJob':
      return humanJobHolds(pass, op);
    case 'HumanAttachedToWorkHouse':
      return attachedToWorkHouseHolds(pass, op);
    case 'DetectGuide':
      return guideNearPoint(pass.world, op);
    case 'FindPosByHumans':
      return humansNearPoint(pass.world, op);
    case 'FindPosByPlayersMapMoveable':
      return (
        playerNearPoint(pass.world, op) || playerVehicleNearPoint(pass.world, op.player, op.point, op.range)
      );
    case 'FindVehicles':
      return vehiclesExploredHolds(pass, op);
    case 'FindPosByVehicles':
      return vehiclesNearPoint(pass.world, op);
    case 'FindHumansByVehicles':
      return vehiclesNearHumans(pass.world, op);
    case 'FindVehiclesByVehicles':
      return vehiclesNearVehicles(pass.world, op);
    case 'FindHousesByVehicles':
      return vehiclesNearHouses(pass.world, op);
    case 'IsHumanInVehicle':
      return humansInVehicleHolds(pass.world, op.humanId, op.vehicleId);
    case 'GoodsInVehicles':
      return goodsInVehiclesHolds(pass, op.vehicleId, op.good, op.amount);
    case 'NumberOfVehiclesInArea':
      return vehiclesInAreaHolds(pass.world, op);
    case 'NumberOfGoodsInVehiclesInArea':
      return goodsInVehiclesInAreaHolds(pass, op);
    case 'FindHumansByHumans':
      return humansNearHumans(pass.world, op);
    case 'FindHumansByPlayersMM':
      return playerNearHumans(pass.world, op);
    case 'FindHousesByHumans':
      return humansNearHouses(pass.world, op);
    case 'NumberOfSoldiersNearPos':
      return soldiersNearPoint(pass, op);
    case 'NumberOfCivilainsNearPos':
      return civiliansNearPoint(pass, op);
    case 'ChestNearPos':
      return chestNearPoint(pass, op);
    case 'NumberOfHousesInArea':
      return housesInArea(pass.world, op);
    case 'NumberOfAnimalsInArea':
      return animalsInArea(pass.world, op);
    case 'GoodsInHouses':
      return goodsInHousesHolds(pass, op.objectId, op.good, op.amount);
    case 'GoodsGlobal':
      return goodsGlobalHolds(pass.world, pass.ctx, op.player, op.good, op.amount);
    case 'NumberOfGoodsInArea':
      return goodsInAreaHolds(pass, op);
    case 'NumberOfGoodsInHousesInArea':
      return goodsInHousesInAreaHolds(pass, op);
    case 'JobEnabled':
      return jobEnabledHolds(pass, op);
    case 'GoodProduceable':
      return goodProduceableHolds(pass, op);
    case 'FindPos':
      return pointExploredHolds(pass, op);
    case 'FindHumans':
      return humansExploredHolds(pass, op);
    case 'FindHouses':
      return housesExploredHolds(pass, op);
    case 'FindAnimals':
      return animalsExploredHolds(pass, op);
    case 'PlayerDied':
      return playerDiedHolds(pass.world, op.player);
    case 'DiplomacyState':
      return diplomacyStateHolds(pass.world, op);
    case 'PlayerSeen':
      return playerSeenHolds(pass, op);
    case 'PlayerAttackedByPlayer':
      return playerAttackedHolds(pass.world, op);
    case 'PayTribute':
      return tributePaid(pass.world, op.slot);
    case 'ButtonPressed':
      return pass.act?.kind === 'press' && pass.act.button === op.button && pass.act.player === op.player;
    case 'QuestionAnswered':
      return (
        pass.act?.kind === 'answer' &&
        pass.act.question === op.question &&
        pass.act.answer === op.answer &&
        pass.act.player === op.player
      );
    case 'NumberOfGoodsTraded':
      return goodsTradedWith(pass.world, op.player, op.otherPlayer) >= op.amount;
    default:
      reportUnhandled(pass, index, op);
      // Unknown is distinct from false: a none-rule must not invert missing implementation into success.
      return undefined;
  }
}

function elapsed(pass: MissionPass, record: MissionRecord, seconds: number): boolean {
  return pass.clock >= record.activationClock + seconds * TICKS_PER_SECOND;
}

/**
 * Holds once a drawn span has passed since activation: uniformly over `[h, 2h)` seconds for
 * `h = floor(n/2)`, which is `[n/2, n)` for an even `n` and one second short of it for an odd one,
 * the original's own integer arithmetic; with our `minSeconds`, uniformly over `[minSeconds, n]`. The
 * draw is cached until the span elapses and cleared the moment it does, so a mission that the goal alone
 * cannot fire draws a fresh span on every later check and consumes the shared generator as it goes -
 * the original clears its cache on the same edge and draws from the one game generator too. An `n`
 * under 2 without `minSeconds` leaves an empty range and holds at once without drawing, where the
 * original divides by zero.
 */
function randomTimeGone(
  pass: MissionPass,
  record: MissionRecord,
  goal: number,
  { seconds, minSeconds }: Extract<MissionGoalOp, { opcode: 'RandomTimeGone' }>,
): boolean {
  let drawn = record.randomSeconds[goal] ?? 0;
  if (drawn === 0) {
    drawn =
      minSeconds === undefined
        ? halfToWhole(pass, seconds)
        : minSeconds + spanDraw(pass, seconds - minSeconds);
    record.randomSeconds[goal] = drawn;
  }
  if (!elapsed(pass, record, drawn)) return false;
  record.randomSeconds[goal] = 0;
  return true;
}

function halfToWhole(pass: MissionPass, seconds: number): number {
  const half = Math.floor(seconds / 2);
  return half > 0 ? half + pass.ctx.rng.int(half) : 0;
}

/** One draw of whole seconds over `[0, span]`; a span the map's bounds should have refused draws 0. */
function spanDraw(pass: MissionPass, span: number): number {
  return pass.ctx.rng.int(Math.max(span, 0) + 1);
}

/** Mission `index`'s stored goal flags judged by its own rule, with no re-evaluation: it stays true
 *  after that mission fired, and a never-checked mission answers true under the `none` rule. */
function missionDone(pass: MissionPass, index: number): boolean | undefined {
  const definition = pass.script.missions[index];
  const record = pass.records[index];
  if (definition === undefined || record === undefined) return false;
  const held = record.goalsHeld.reduce((count, flag) => (flag ? count + 1 : count), 0);
  return ruleVerdict(
    definition.successfullIf,
    held,
    definition.goals.length,
    record.unknownGoals?.length ?? 0,
  );
}

/** A rule is decided only when every possible value of its unknown goals gives the same answer. */
function ruleVerdict(rule: number, held: number, total: number, unknown: number): boolean | undefined {
  const minimum = ruleSatisfied(rule, held, total);
  const maximum = ruleSatisfied(rule, held + unknown, total);
  return minimum === maximum ? minimum : undefined;
}
