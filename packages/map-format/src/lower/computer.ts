import {
  figureMembership,
  MAP_AI_ANY_VEHICLE,
  type MAP_AI_CASUALTY_TALLIES,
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
  BUILD_DEFAULT_COUNT,
  type ComputerSeat,
  PATROL_DEFAULT_PAUSE_SECONDS,
} from '../script/computer.js';
import type { CASUALTY_TALLIES } from '../script/line-values.js';
import { dressedInto, type LineScope, placeOf } from './lines.js';
import type { LoweringNames } from './names.js';
import { filled, named } from './refusal.js';

type Scope = Pick<LineScope, 'places' | 'groups' | 'signals' | 'rules' | 'counters'>;
type AiRef = ConditionRef | 'always' | 'never' | null;

/** The tally a casualty condition reads, by its format name. */
const TALLIES = {
  peopleLost: 'humansDied',
  soldiersLost: 'soldiersDied',
  peopleKilled: 'humansKilled',
} as const satisfies Readonly<
  Record<(typeof CASUALTY_TALLIES)[number], (typeof MAP_AI_CASUALTY_TALLIES)[number]>
>;

/** The priority a task with no weight runs with; it takes no share. */
const UNWEIGHTED_TASK_PRIORITY = 1;

/** A plan time in seconds as the game's ticks. */
const ticks = (seconds: number): number => seconds * MAP_AI_TICKS_PER_SECOND;

/** A reference as the slot it names, or the loader's number of a fixed answer. */
function reference(ref: AiRef, where: string): number {
  const value = filled(ref, where);
  if (value === 'always') return AI_ALWAYS_REFERENCE;
  return value === 'never' ? AI_NEVER_REFERENCE : idNumber(value);
}

/** The script player a range condition counts: `others` is player 20. */
function countedPlayer(seat: number | 'others'): number {
  return seat === 'others' ? NAMED_SEAT_PLAYER : seat;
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
    return { kind: 'onExternal', slot: idNumber(id), raised: condition.raisedAtStart === true };
  }
  const slot = idNumber(condition.id);
  const sticky = 'sticky' in condition && condition.sticky === true;
  switch (condition.kind) {
    case 'always':
      return { kind: 'true', slot };
    case 'timeSinceStart':
      return { kind: 'onTime', slot, ticks: ticks(condition.seconds) };
    case 'randomTimeSinceStart':
      return {
        kind: 'onRandomTime',
        slot,
        minTicks: ticks(condition.minSeconds),
        maxTicks: ticks(condition.maxSeconds),
      };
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
    case 'seatDiedOut':
      return { kind: 'onPlayerDead', slot, player: condition.seat };
    case 'soldierCount':
      return {
        kind: 'onNumberOfSoldiers',
        slot,
        sticky,
        count: condition.count,
        player: condition.seat,
      };
    case 'timerCycle': {
      const { delaySeconds, onSeconds, offSeconds } = condition;
      return {
        kind: 'onTimer',
        slot,
        delayTicks: ticks(delaySeconds),
        activeTicks: ticks(onSeconds),
        inactiveTicks: ticks(offSeconds),
      };
    }
    case 'seatAttacked':
      return { kind: 'onPlayerAttacked', slot, victim: condition.victim, attacker: condition.attacker };
    case 'goodsAmount':
      return {
        kind: 'onGoods',
        slot,
        sticky,
        player: condition.seat,
        good: names.good(condition.good, `${where}.good`),
        amount: condition.amount,
      };
    case 'inhabitantCount':
      return { kind: 'onPopulation', slot, sticky, player: condition.seat, count: condition.count };
    case 'casualtyCount':
      return {
        kind: 'onCasualties',
        slot,
        sticky,
        player: condition.seat,
        tally: TALLIES[condition.tally],
        count: condition.count,
      };
    case 'counterIs':
      return {
        kind: 'onCounter',
        slot,
        sticky,
        counter: named(scope.counters, filled(condition.counter, `${where}.counter`), `${where}.counter`),
        comparison: condition.comparison,
        value: condition.value,
      };
    case 'forceInArea':
      return {
        kind: 'onForceInRange',
        slot,
        sticky,
        ...areaOf(scope, condition.area, `${where}.area`),
        ownPct: condition.atLeastPct,
      };
    case 'seatDefenceless':
      return { kind: 'onDefenceless', slot, sticky, player: condition.seat };
    case 'enemyNearBuildings':
      return {
        kind: 'onEnemyNearBuildings',
        slot,
        sticky,
        player: condition.seat,
        range: condition.range,
        soldiersOnly: condition.soldiersOnly === true,
      };
  }
}

/** The priority of a task that takes no weight, or none for an inactive one. */
const unweightedPriorityOf = (task: { readonly inactive?: true | undefined }): number =>
  task.inactive === true ? MAP_AI_INACTIVE_PRIORITY : UNWEIGHTED_TASK_PRIORITY;

/** The game's priority of a task that has a weight: its weight, or none for an inactive one. */
const priorityOf = (task: { readonly weight: number; readonly inactive?: true | undefined }): number =>
  task.inactive === true ? MAP_AI_INACTIVE_PRIORITY : task.weight;

function lowerTask(
  scope: Scope,
  names: LoweringNames,
  task: AiTask,
  ownTribe: string | undefined,
  where: string,
): MapAiTask {
  const condition = reference(task.condition, `${where}.condition`);
  if (task.kind === 'disband') return { kind: 'selfDestroyPlayer', condition };
  if (task.kind === 'build') {
    const priority = unweightedPriorityOf(task);
    return {
      kind: 'buildHouse',
      priority,
      condition,
      houseType: names.houseType(task.houseType, `${where}.houseType`),
      ...areaOf(scope, task.area, `${where}.area`),
      count: task.count ?? BUILD_DEFAULT_COUNT,
    };
  }
  if (task.kind === 'manTowers')
    return {
      kind: 'manTowers',
      priority: unweightedPriorityOf(task),
      condition,
      archers: task.archers ?? MAP_AI_NO_CAP,
    };
  if (task.kind === 'setParts' || task.kind === 'switchOnRule') {
    const priority = unweightedPriorityOf(task);
    if (task.kind === 'setParts')
      return { kind: 'setComputerModules', priority, condition, modules: [...task.parts], enabled: task.on };
    const rule = named(scope.rules, filled(task.rule, `${where}.rule`), `${where}.rule`);
    return { kind: 'activateMission', priority, condition, mission: rule };
  }
  switch (task.kind) {
    case 'defend': {
      const { min, max = MAP_AI_NO_CAP } = task.soldiers;
      const area = areaOf(scope, task.area, `${where}.area`);
      return { kind: 'defend', priority: priorityOf(task), condition, ...area, min, max };
    }
    case 'attack': {
      const { min, max = MAP_AI_NO_CAP } = task.soldiers;
      const rally = placeOf(scope, filled(task.rally, `${where}.rally`), 'point', `${where}.rally`);
      return {
        kind: 'attack',
        priority: priorityOf(task),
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
      const played = names.figure(task.figure, ownTribe, `${where}.figure`);
      return {
        kind: 'createCreatures',
        priority: unweightedPriorityOf(task),
        condition,
        tribe: names.tribe(played.tribe, `${where}.figure`),
        ...(played.species === undefined ? { job: names.job(played.job, `${where}.figure`) } : {}),
        ...(played.weapon === undefined ? {} : { weaponGood: names.good(played.weapon, `${where}.figure`) }),
        ...(played.stage === undefined ? {} : { stage: played.stage }),
        ...(played.female === true ? { female: true } : {}),
        ...(played.hero === undefined ? {} : { hero: names.hero(played.hero, `${where}.figure`) }),
        ...(played.species === undefined
          ? {}
          : { species: names.monster(played.species, `${where}.figure`) }),
        ...(figureMembership(task.figure) === 'pinned' ? { pinned: true } : {}),
        ...dressedInto(scope, task.into),
        x: point.hx,
        y: point.hy,
        missionId:
          task.into === 'none'
            ? UNTAGGED_GROUP_NUMBER
            : idNumber(named(scope.groups, task.into, `${where}.into`).id),
        count: task.count,
        once: task.once === true,
      };
    }
    case 'setStance':
      return {
        kind: 'changeDiplomacy',
        priority: unweightedPriorityOf(task),
        condition,
        player: task.to,
        state: stanceCode(task.stance),
      };
    case 'patrol': {
      const { min, max = MAP_AI_NO_CAP } = task.soldiers;
      const path = `${where}.route`;
      const points = placeOf(scope, filled(task.route, path), 'route', path).nodes.map(({ hx, hy }) => ({
        x: hx,
        y: hy,
      }));
      return {
        kind: 'patrol',
        priority: priorityOf(task),
        condition,
        points,
        min,
        max,
        stance: AI_ATTACK_ORDERS.indexOf(task.orders),
        pauseTicks: ticks(task.pauseSeconds ?? PATROL_DEFAULT_PAUSE_SECONDS),
      };
    }
    case 'landing': {
      const { min, max = MAP_AI_NO_CAP } = task.soldiers;
      const rally = placeOf(scope, filled(task.rally, `${where}.rally`), 'point', `${where}.rally`);
      const shore = placeOf(scope, filled(task.landAt, `${where}.landAt`), 'point', `${where}.landAt`);
      return {
        kind: 'landing',
        priority: priorityOf(task),
        condition,
        ...areaOf(scope, task.area, `${where}.area`),
        min,
        max,
        rallyX: rally.hx,
        rallyY: rally.hy,
        vehicleType:
          task.vehicleType === undefined
            ? MAP_AI_ANY_VEHICLE
            : names.vehicleType(task.vehicleType, `${where}.vehicleType`),
        landX: shore.hx,
        landY: shore.hy,
        stance: AI_ATTACK_ORDERS.indexOf(task.orders),
      };
    }
    case 'attackSeat': {
      const { min, max = MAP_AI_NO_CAP } = task.soldiers;
      const rally = placeOf(scope, filled(task.rally, `${where}.rally`), 'point', `${where}.rally`);
      return {
        kind: 'attackPlayer',
        priority: priorityOf(task),
        condition,
        player: task.target,
        min,
        max,
        rallyX: rally.hx,
        rallyY: rally.hy,
        stance: AI_ATTACK_ORDERS.indexOf(task.orders),
      };
    }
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
  ownTribe: string | undefined,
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
    tasks: seat.tasks.map((task, at) => lowerTask(scope, names, task, ownTribe, `${where}.tasks.${at}`)),
  };
}
