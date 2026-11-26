import type { ComputerModuleId, MapAiCondition, MapAiSeat, MapAiTask } from '@open-northland/data';
import { ScriptRefused } from './report.js';

/** One `[AIData]` line as the original reads it: its key, then the player and the line's numbers. */
export interface ComputerLine {
  readonly key: string;
  readonly values: string[];
  /** How many typed tasks of the seat stand before the line, for a task's. */
  readonly at?: number;
}

/** Ticks per authored minute and per authored second, the loader's conversions of an `OnTime` and an
 *  `OnConditionChangeDelayed` argument. */
const TICKS_PER_MINUTE = 720;
const TICKS_PER_SECOND = 12;

const MODULE_KEYS = {
  collectResources: 'HAI_DisableCollectResources',
  guideBuild: 'HAI_DisableGuideBuild',
  homeExpansion: 'HAI_DisableHomeExpansion',
  houseBuild: 'HAI_DisableHouseBuild',
  houseUpgrade: 'HAI_DisableHouseUpgrade',
  military: 'HAI_DisableMilitary',
  roadBuild: 'HAI_DisableRoadBuild',
} as const satisfies Record<ComputerModuleId, string>;

type Token = number | boolean;

function line(key: string, player: number, tokens: readonly Token[]): ComputerLine {
  const values = [player, ...tokens].map((token) =>
    typeof token === 'boolean' ? (token ? '1' : '0') : String(token),
  );
  return { key, values };
}

/** `ticks` in the unit the line is written in; a time the loader cannot have converted refuses the map. */
function authored(ticks: number, ticksPerUnit: number): number {
  if (ticks % ticksPerUnit !== 0)
    throw new ScriptRefused(`a computer condition's time of ${ticks} ticks is no whole authored time`);
  return ticks / ticksPerUnit;
}

/** The `AI_SetCondition_*` line `condition` of seat `player` was read from. */
export function conditionLine(player: number, condition: MapAiCondition): ComputerLine {
  const row = (name: string, ...tokens: Token[]) =>
    line(`AI_SetCondition_${name}`, player, [condition.slot, ...tokens]);
  switch (condition.kind) {
    case 'true':
      return row('True');
    case 'onTime':
      return row('OnTime', authored(condition.ticks, TICKS_PER_MINUTE));
    case 'onConditions':
      return row('OnConditions', condition.sticky, condition.mode, ...condition.slots);
    case 'onConditionChangeDelayed': {
      const { sticky, source, onActivation, delayTicks } = condition;
      return row(
        'OnConditionChangeDelayed',
        sticky,
        source,
        onActivation,
        authored(delayTicks, TICKS_PER_SECOND),
      );
    }
    case 'onDiplomacyChange':
      return row('OnDiplomacyChange', condition.sticky, condition.from, condition.to, condition.state);
    case 'onCreatureInRange': {
      const { sticky, x, y, range, player: counted, enemiesOnly, soldiersOnly } = condition;
      return row('OnCreatureInRange', sticky, x, y, range, counted, enemiesOnly, soldiersOnly);
    }
    case 'onHouseInRange': {
      const { sticky, x, y, range, player: counted, enemiesOnly, houseType, finishedOnly } = condition;
      return row('OnHouseInRange', sticky, x, y, range, counted, enemiesOnly, houseType, finishedOnly);
    }
    case 'onPlayerSeen':
      return row('OnPlayerSeen', condition.sticky, condition.seer, condition.seen);
    case 'onPlayerDead':
      return row('OnPlayerDead', condition.player);
    case 'onNumberOfSoldiers':
      return row('OnNumberOfSoldiers', condition.sticky, condition.count, condition.player);
    case 'onExternal':
      return row('OnExternal', condition.raised);
    case 'onTimer':
      return row('OnTimer', condition.delayTicks, condition.activeTicks, condition.inactiveTicks);
  }
}

/** The `AI_MainTask_*` line `task` of seat `player` was read from. */
export function taskLine(player: number, task: MapAiTask): ComputerLine {
  const row = (name: string, ...tokens: Token[]) => line(`AI_MainTask_${name}`, player, tokens);
  switch (task.kind) {
    case 'defend': {
      const { priority, condition, x, y, range, min, max } = task;
      return row('Defend', priority, condition, x, y, range, min, max);
    }
    case 'attack': {
      const { priority, condition, x, y, range, min, max, rallyX, rallyY, stance } = task;
      return row('Attack', priority, condition, x, y, range, min, max, rallyX, rallyY, stance);
    }
    case 'createCreatures': {
      const { priority, condition, tribe, job, x, y, missionId, count, once } = task;
      return row('CreateCreatures', priority, condition, tribe, job, x, y, missionId, count, once);
    }
    case 'changeDiplomacy':
      return row('ChangeDiplomacy', task.priority, task.condition, task.player, task.state);
    case 'selfDestroyPlayer':
      return row('SelfDestroyPlayer', task.condition);
  }
}

export function unitLimitLine(player: number, limit: number): ComputerLine {
  return line('AI_UnitLimit', player, [limit]);
}

export function maxUnitLimitLine(player: number, limit: number): ComputerLine {
  return line('AI_MaxUnitLimit', player, [limit]);
}

export function defaultPositionLine(
  player: number,
  position: NonNullable<MapAiSeat['defaultPosition']>,
): ComputerLine {
  return line('AI_SoldiersDefaultPosition', player, [position.x, position.y, position.range]);
}

/** Every line the program of `seat` was read from: its switches, limits and position, then its
 *  conditions and tasks in order. */
export function seatLines(seat: MapAiSeat): ComputerLine[] {
  const { player } = seat;
  return [
    ...(seat.allDisabled ? [line('AI_Disable', player, [])] : []),
    ...(seat.computerDisabled ? [line('HAI_Disable', player, [])] : []),
    ...seat.disabledComputerModules.map((module) => line(MODULE_KEYS[module], player, [])),
    ...(seat.unitLimit === undefined ? [] : [unitLimitLine(player, seat.unitLimit)]),
    ...(seat.maxUnitLimit === undefined ? [] : [maxUnitLimitLine(player, seat.maxUnitLimit)]),
    ...(seat.defaultPosition === undefined ? [] : [defaultPositionLine(player, seat.defaultPosition)]),
    ...seat.conditions.map((condition) => conditionLine(player, condition)),
    ...seat.tasks.map((task) => taskLine(player, task)),
  ];
}
