import {
  MAP_AI_INACTIVE_PRIORITY,
  MAP_AI_NO_CAP,
  MAP_AI_TICKS_PER_SECOND,
  type MapAiCondition,
  type MapAiSeat,
  type MapAiTask,
} from '../../schema/maps/script.js';
import {
  AI_ALWAYS_REFERENCE,
  AI_ANY_HOUSE,
  AI_ANY_HOUSE_TYPE,
  AI_ATTACK_STANCES,
  AI_COMBINATORS,
  AI_NEVER_REFERENCE,
  type AiCondition,
  type AiTask,
  type ComputerSeat,
} from '../computer.js';
import { FORMAT_AI_UNIT_LIMIT } from '../defaults.js';
import { NAMED_SEAT_PLAYER, UNTAGGED_GROUP_NUMBER } from '../ids.js';
import { stanceCode } from '../values.js';
import { type LineScope, placeOf } from './lines.js';
import type { LoweringNames } from './names.js';
import { filled, named } from './refusal.js';

type Scope = Pick<LineScope, 'places' | 'groups' | 'signals'>;
type AiRef = number | 'always' | 'never' | null;

/** A plan time in seconds as the game's ticks. */
const ticks = (seconds: number): number => seconds * MAP_AI_TICKS_PER_SECOND;

function reference(ref: AiRef, where: string): number {
  const value = filled(ref, where);
  if (value === 'always') return AI_ALWAYS_REFERENCE;
  return value === 'never' ? AI_NEVER_REFERENCE : value;
}

/** The script player a range condition counts: `any` is player 20. */
function countedPlayer(player: number | 'any'): number {
  return player === 'any' ? NAMED_SEAT_PLAYER : player;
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
  if (condition.kind === 'onExternal') {
    const { slot } = named(scope.signals, condition.signal, `${where}.signal`);
    return { kind: 'onExternal', slot, raised: condition.raised };
  }
  const { slot } = condition;
  switch (condition.kind) {
    case 'true':
      return { kind: 'true', slot };
    case 'onTime':
      return { kind: 'onTime', slot, ticks: ticks(condition.seconds) };
    case 'onConditions':
      return {
        kind: 'onConditions',
        slot,
        sticky: condition.sticky,
        mode: AI_COMBINATORS.indexOf(condition.mode),
        slots: condition.slots.map((ref, at) => reference(ref, `${where}.slots.${at}`)),
      };
    case 'onConditionChangeDelayed': {
      const { kind, sticky, source, onActivation } = condition;
      return { kind, slot, sticky, source, onActivation, delayTicks: ticks(condition.delaySeconds) };
    }
    case 'onDiplomacyChange': {
      const { kind, sticky, from, to, stance } = condition;
      return { kind, slot, sticky, from, to, state: stanceCode(stance) };
    }
    case 'onCreatureInRange': {
      const { kind, sticky, enemiesOnly, soldiersOnly } = condition;
      const area = areaOf(scope, condition.area, `${where}.area`);
      return {
        kind,
        slot,
        sticky,
        ...area,
        player: countedPlayer(condition.player),
        enemiesOnly,
        soldiersOnly,
      };
    }
    case 'onHouseInRange': {
      const { kind, sticky, enemiesOnly, finishedOnly } = condition;
      const houseType =
        condition.houseType === AI_ANY_HOUSE
          ? AI_ANY_HOUSE_TYPE
          : names.houseType(condition.houseType, `${where}.houseType`);
      const area = areaOf(scope, condition.area, `${where}.area`);
      const player = countedPlayer(condition.player);
      return { kind, slot, sticky, ...area, player, enemiesOnly, houseType, finishedOnly };
    }
    case 'onPlayerSeen': {
      const { kind, sticky, seer, seen } = condition;
      return { kind, slot, sticky, seer, seen };
    }
    case 'onPlayerDead':
      return { kind: 'onPlayerDead', slot, player: condition.player };
    case 'onNumberOfSoldiers': {
      const { kind, sticky, count } = condition;
      return { kind, slot, sticky, count, player: countedPlayer(condition.player) };
    }
    case 'onTimer': {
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
  if (task.kind === 'selfDestroyPlayer') return { kind: 'selfDestroyPlayer', condition };
  const priority = priorityOf(task);
  switch (task.kind) {
    case 'defend': {
      const { kind, min } = task;
      const max = task.max ?? MAP_AI_NO_CAP;
      return { kind, priority, condition, ...areaOf(scope, task.area, `${where}.area`), min, max };
    }
    case 'attack': {
      const { kind, min } = task;
      const rally = placeOf(scope, filled(task.rally, `${where}.rally`), 'point', `${where}.rally`);
      return {
        kind,
        priority,
        condition,
        ...areaOf(scope, task.area, `${where}.area`),
        min,
        max: task.max ?? MAP_AI_NO_CAP,
        rallyX: rally.hx,
        rallyY: rally.hy,
        stance: AI_ATTACK_STANCES.indexOf(task.stance),
      };
    }
    case 'createCreatures': {
      const { kind, count, once } = task;
      const point = placeOf(scope, filled(task.point, `${where}.point`), 'point', `${where}.point`);
      return {
        kind,
        priority,
        condition,
        tribe: names.tribe(task.tribe, `${where}.tribe`),
        job: names.job(task.job, `${where}.job`),
        x: point.hx,
        y: point.hy,
        missionId:
          task.group === undefined
            ? UNTAGGED_GROUP_NUMBER
            : named(scope.groups, task.group, `${where}.group`).number,
        count,
        once,
      };
    }
    case 'changeDiplomacy': {
      const { kind, player, stance } = task;
      return { kind, priority, condition, player, state: stanceCode(stance) };
    }
  }
}

/**
 * The typed half of a computer seat's program as the `[AIData]` rows the game runs: places as their
 * nodes and ranges, names as type ids, signals as their slots, seconds as ticks, the named references
 * and seat forms as the loader's numbers, and every absent field as the format default it stands for.
 * The seat's `unparsed` lines are not read here. Throws `ScriptNotLowered` for an empty field, an id
 * that names nothing and a name the content lacks.
 */
export function lowerComputerSeat(
  scope: Scope,
  names: LoweringNames,
  seat: ComputerSeat,
  where: string,
): MapAiSeat {
  const { defaultPosition } = seat;
  return {
    player: seat.seat,
    allDisabled: seat.allDisabled,
    computerDisabled: seat.computerDisabled,
    disabledComputerModules: [...seat.disabledModules],
    unitLimit: seat.unitLimit ?? FORMAT_AI_UNIT_LIMIT,
    maxUnitLimit: seat.maxUnitLimit ?? MAP_AI_NO_CAP,
    ...(defaultPosition === undefined
      ? {}
      : { defaultPosition: areaOf(scope, defaultPosition, `${where}.defaultPosition`) }),
    conditions: seat.conditions.map((condition, at) =>
      lowerCondition(scope, names, condition, `${where}.conditions.${at}`),
    ),
    tasks: seat.tasks.map((task, at) => lowerTask(scope, names, task, `${where}.tasks.${at}`)),
  };
}
