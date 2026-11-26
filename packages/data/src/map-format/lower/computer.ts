import type { MapAiCondition, MapAiSeat, MapAiTask } from '../../schema/maps/script.js';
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
import { NAMED_SEAT_PLAYER, UNTAGGED_GROUP_NUMBER } from '../ids.js';
import { stanceCode } from '../values.js';
import { type LineScope, placeOf } from './lines.js';
import type { LoweringNames } from './names.js';
import { filled, named } from './refusal.js';

type Scope = Pick<LineScope, 'places' | 'groups'>;
type AiRef = number | 'always' | 'never' | null;

/** The cap an absent `maxUnitLimit` stands for: none. */
const NO_UNIT_CAP = 0;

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
  const { slot } = condition;
  switch (condition.kind) {
    case 'true':
      return { kind: 'true', slot };
    case 'onTime':
      return { kind: 'onTime', slot, ticks: condition.ticks };
    case 'onConditions':
      return {
        kind: 'onConditions',
        slot,
        sticky: condition.sticky,
        mode: AI_COMBINATORS.indexOf(condition.mode),
        slots: condition.slots.map((ref, at) => reference(ref, `${where}.slots.${at}`)),
      };
    case 'onConditionChangeDelayed': {
      const { kind, sticky, source, onActivation, delayTicks } = condition;
      return { kind, slot, sticky, source, onActivation, delayTicks };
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
    case 'onExternal':
      return { kind: 'onExternal', slot, raised: condition.raised };
    case 'onTimer': {
      const { kind, delayTicks, activeTicks, inactiveTicks } = condition;
      return { kind, slot, delayTicks, activeTicks, inactiveTicks };
    }
  }
}

function lowerTask(scope: Scope, names: LoweringNames, task: AiTask, where: string): MapAiTask {
  const condition = reference(task.condition, `${where}.condition`);
  switch (task.kind) {
    case 'defend': {
      const { kind, priority, min, max } = task;
      return { kind, priority, condition, ...areaOf(scope, task.area, `${where}.area`), min, max };
    }
    case 'attack': {
      const { kind, priority, min, max } = task;
      const rally = placeOf(scope, filled(task.rally, `${where}.rally`), 'point', `${where}.rally`);
      return {
        kind,
        priority,
        condition,
        ...areaOf(scope, task.area, `${where}.area`),
        min,
        max,
        rallyX: rally.hx,
        rallyY: rally.hy,
        stance: AI_ATTACK_STANCES.indexOf(task.stance),
      };
    }
    case 'createCreatures': {
      const { kind, priority, count, once } = task;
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
      const { kind, priority, player, stance } = task;
      return { kind, priority, condition, player, state: stanceCode(stance) };
    }
    case 'selfDestroyPlayer':
      return { kind: 'selfDestroyPlayer', condition };
  }
}

/**
 * The typed half of a computer seat's program as the `[AIData]` rows the game runs: places as their
 * nodes and ranges, names as type ids, the named references and seat forms as the loader's numbers.
 * An absent unit limit stays absent, which the game reads as its default; an absent cap is no cap.
 * The seat's `unparsed` lines are not read here. Throws `ScriptNotLowered` for an empty field, an id
 * that names nothing and a name the content lacks.
 */
export function lowerComputerSeat(
  scope: Scope,
  names: LoweringNames,
  seat: ComputerSeat,
  where: string,
): MapAiSeat {
  const { defaultPosition, unitLimit } = seat;
  return {
    player: seat.seat,
    allDisabled: seat.allDisabled,
    computerDisabled: seat.computerDisabled,
    disabledComputerModules: [...seat.disabledModules],
    ...(unitLimit === undefined ? {} : { unitLimit }),
    maxUnitLimit: seat.maxUnitLimit ?? NO_UNIT_CAP,
    ...(defaultPosition === undefined
      ? {}
      : { defaultPosition: areaOf(scope, defaultPosition, `${where}.defaultPosition`) }),
    conditions: seat.conditions.map((condition, at) =>
      lowerCondition(scope, names, condition, `${where}.conditions.${at}`),
    ),
    tasks: seat.tasks.map((task, at) => lowerTask(scope, names, task, `${where}.tasks.${at}`)),
  };
}
