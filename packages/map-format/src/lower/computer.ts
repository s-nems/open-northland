import {
  MAP_AI_INACTIVE_PRIORITY,
  MAP_AI_NO_CAP,
  MAP_AI_TICKS_PER_SECOND,
  type MapAiCondition,
  type MapAiSeat,
  type MapAiTask,
  NAMED_SEAT_PLAYER,
  stanceCode,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import { FORMAT_AI_UNIT_LIMIT } from '../defaults.js';
import { type ConditionRef, idNumber } from '../ids.js';
import {
  AI_ALWAYS_REFERENCE,
  AI_ANY_HOUSE_TYPE,
  AI_ATTACK_ORDERS,
  AI_COMBINATORS,
  AI_NEVER_REFERENCE,
  type AiCondition,
  type AiTask,
  type ComputerSeat,
} from '../script/computer.js';
import { type LineScope, placeOf } from './lines.js';
import type { LoweringNames } from './names.js';
import { filled, named } from './refusal.js';

type Scope = Pick<LineScope, 'places' | 'groups' | 'signals'>;
type AiRef = ConditionRef | 'always' | 'never' | null;

/** A plan time in seconds as the game's ticks. */
const ticks = (seconds: number): number => seconds * MAP_AI_TICKS_PER_SECOND;

/** A reference as the slot it names, or the loader's number of a fixed answer. */
function reference(ref: AiRef, where: string): number {
  const value = filled(ref, where);
  if (value === 'always') return AI_ALWAYS_REFERENCE;
  return value === 'never' ? AI_NEVER_REFERENCE : idNumber(value);
}

/** The script player a range condition counts: `any` is player 20. */
function countedPlayer(seat: number | 'any'): number {
  return seat === 'any' ? NAMED_SEAT_PLAYER : seat;
}

function areaOf(scope: Scope, id: string | null, where: string) {
  const { hx, hy, range } = placeOf(scope, filled(id, where), 'area', where);
  return { x: hx, y: hy, range };
}

function lowerCondition(
  scope: Scope,
  names: LoweringNames,
  condition: AiCondition,
  where: string,
): MapAiCondition {
  if (condition.kind === 'signalRaised') {
    const { id } = named(scope.signals, condition.signal, `${where}.signal`);
    return { kind: 'onExternal', slot: idNumber(id), raised: condition.raised === true };
  }
  const slot = idNumber(condition.id);
  const sticky = 'sticky' in condition && condition.sticky === true;
  switch (condition.kind) {
    case 'always':
      return { kind: 'true', slot };
    case 'timeSinceStart':
      return { kind: 'onTime', slot, ticks: ticks(condition.seconds) };
    case 'combined':
      return {
        kind: 'onConditions',
        slot,
        sticky,
        mode: AI_COMBINATORS.indexOf(condition.require),
        slots: condition.conditions.map((ref, at) => reference(ref, `${where}.conditions.${at}`)),
      };
    case 'delayedChange':
      return {
        kind: 'onConditionChangeDelayed',
        slot,
        sticky,
        source: reference(condition.of, `${where}.of`),
        onActivation: condition.onDeactivation !== true,
        delayTicks: ticks(condition.delaySeconds),
      };
    case 'stanceIs': {
      const { from, to, stance } = condition;
      return { kind: 'onDiplomacyChange', slot, sticky, from, to, state: stanceCode(stance) };
    }
    case 'someoneInArea':
      return {
        kind: 'onCreatureInRange',
        slot,
        sticky,
        ...areaOf(scope, condition.area, `${where}.area`),
        player: countedPlayer(condition.seat),
        enemiesOnly: condition.enemiesOnly === true,
        soldiersOnly: condition.soldiersOnly === true,
      };
    case 'buildingInArea': {
      const houseType =
        condition.houseType === undefined
          ? AI_ANY_HOUSE_TYPE
          : names.houseType(condition.houseType, `${where}.houseType`);
      return {
        kind: 'onHouseInRange',
        slot,
        sticky,
        ...areaOf(scope, condition.area, `${where}.area`),
        player: countedPlayer(condition.seat),
        enemiesOnly: condition.enemiesOnly === true,
        houseType,
        finishedOnly: condition.finishedOnly === true,
      };
    }
    case 'seatMet':
      return { kind: 'onPlayerSeen', slot, sticky, seer: condition.seer, seen: condition.seen };
    case 'seatDefeated':
      return { kind: 'onPlayerDead', slot, player: condition.seat };
    case 'soldierCount':
      return {
        kind: 'onNumberOfSoldiers',
        slot,
        sticky,
        count: condition.count,
        player: countedPlayer(condition.seat),
      };
    case 'timerCycle': {
      const { delaySeconds, activeSeconds, inactiveSeconds } = condition;
      return {
        kind: 'onTimer',
        slot,
        delayTicks: ticks(delaySeconds),
        activeTicks: ticks(activeSeconds),
        inactiveTicks: ticks(inactiveSeconds),
      };
    }
  }
}

/** The game's priority of a task that has a weight: its weight, or none for an inactive one. */
const priorityOf = (task: { readonly weight: number; readonly inactive?: true | undefined }): number =>
  task.inactive === true ? MAP_AI_INACTIVE_PRIORITY : task.weight;

function lowerTask(scope: Scope, names: LoweringNames, task: AiTask, where: string): MapAiTask {
  const condition = reference(task.condition, `${where}.condition`);
  if (task.kind === 'disband') return { kind: 'selfDestroyPlayer', condition };
  const priority = priorityOf(task);
  switch (task.kind) {
    case 'defend': {
      const { min, max = MAP_AI_NO_CAP } = task.soldiers;
      const area = areaOf(scope, task.area, `${where}.area`);
      return { kind: 'defend', priority, condition, ...area, min, max };
    }
    case 'attack': {
      const { min, max = MAP_AI_NO_CAP } = task.soldiers;
      const rally = placeOf(scope, filled(task.rally, `${where}.rally`), 'point', `${where}.rally`);
      return {
        kind: 'attack',
        priority,
        condition,
        ...areaOf(scope, task.area, `${where}.area`),
        min,
        max,
        rallyX: rally.hx,
        rallyY: rally.hy,
        stance: AI_ATTACK_ORDERS.indexOf(task.orders),
      };
    }
    case 'spawnPeople': {
      const point = placeOf(scope, filled(task.point, `${where}.point`), 'point', `${where}.point`);
      return {
        kind: 'createCreatures',
        priority,
        condition,
        tribe: names.tribe(task.tribe, `${where}.tribe`),
        job: names.job(task.job, `${where}.job`),
        x: point.hx,
        y: point.hy,
        missionId:
          task.people === undefined
            ? UNTAGGED_GROUP_NUMBER
            : idNumber(named(scope.groups, task.people, `${where}.people`).id),
        count: task.count,
        once: task.once === true,
      };
    }
    case 'setStance':
      return {
        kind: 'changeDiplomacy',
        priority,
        condition,
        player: task.to,
        state: stanceCode(task.stance),
      };
  }
}

/**
 * A computer seat's program as the `[AIData]` rows the game runs: places as their nodes and ranges,
 * names as type ids, signals as their slots, seconds as ticks, the named references and seat forms as
 * the loader's numbers, and every absent field as the format default it stands for. Throws
 * `ScriptNotLowered` for an empty field, an id that names nothing and a name the content lacks.
 */
export function lowerComputerSeat(
  scope: Scope,
  names: LoweringNames,
  seat: ComputerSeat,
  where: string,
): MapAiSeat {
  const { idleArea, civilians } = seat;
  return {
    player: seat.seat,
    allDisabled: seat.disabled === true,
    computerDisabled: seat.planOnly === true,
    disabledComputerModules: [...(seat.switchedOff ?? [])],
    unitLimit: civilians?.target ?? FORMAT_AI_UNIT_LIMIT,
    maxUnitLimit: civilians?.cap ?? MAP_AI_NO_CAP,
    ...(idleArea === undefined ? {} : { defaultPosition: areaOf(scope, idleArea, `${where}.idleArea`) }),
    conditions: seat.conditions.map((condition, at) =>
      lowerCondition(scope, names, condition, `${where}.conditions.${at}`),
    ),
    tasks: seat.tasks.map((task, at) => lowerTask(scope, names, task, `${where}.tasks.${at}`)),
  };
}
