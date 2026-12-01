import {
  type ComputerModuleId,
  MAP_AI_TICKS_PER_SECOND,
  MapAiCondition,
  type MapAiSeat,
  MapAiTask,
} from '../schema/maps/script.js';
import { holdsUnsafeInt, ownEntry, type ScriptLine, safeInt, type TokenCode } from './tokens.js';

/** The `HAI_Disable<Module>` keywords, lower-cased, by the computer-player capability each one stops. */
const HAI_MODULE_KEYWORDS: Readonly<Record<string, ComputerModuleId>> = {
  hai_disablecollectresources: 'collectResources',
  hai_disableguidebuild: 'guideBuild',
  hai_disablehomeexpansion: 'homeExpansion',
  hai_disablemilitary: 'military',
  hai_disableroadbuild: 'roadBuild',
};

/** Seconds per authored minute: the loader converts `OnTime` from minutes and
 *  `OnConditionChangeDelayed` from seconds to ticks. */
const SECONDS_PER_MINUTE = 60;
const TICKS_PER_MINUTE = SECONDS_PER_MINUTE * MAP_AI_TICKS_PER_SECOND;

/** The ints after the player of one `[AIData]` line, the way the loader reads them: each in turn, a
 *  macro through the code table, and a missing one as 0. Approximation: a token that is neither reads
 *  as 0, where the loader takes the first digits it finds in it; the corpus has one such token, on a
 *  slot no task reads. */
class AiLineReader {
  private next = 1;
  constructor(
    private readonly values: readonly string[],
    private readonly code: TokenCode,
  ) {}
  int(): number {
    return this.code(this.values[this.next++]) ?? 0;
  }
  bool(): boolean {
    return this.int() !== 0;
  }
  /** Every remaining int, up to `limit`. */
  rest(limit: number): number[] {
    const out: number[] = [];
    while (this.next < this.values.length && out.length < limit) out.push(this.int());
    return out;
  }
}

/** The `AI_SetCondition_*` keywords, lower-cased, each reading its line the way the original does. */
const AI_CONDITION_LINES: Readonly<Record<string, (slot: number, r: AiLineReader) => MapAiCondition>> = {
  ai_setcondition_true: (slot) => ({ kind: 'true', slot }),
  ai_setcondition_ontime: (slot, r) => ({ kind: 'onTime', slot, ticks: r.int() * TICKS_PER_MINUTE }),
  ai_setcondition_onconditions: (slot, r) => {
    const sticky = r.bool();
    return { kind: 'onConditions', slot, sticky, mode: r.int(), slots: r.rest(10) };
  },
  ai_setcondition_onconditionchangedelayed: (slot, r) => {
    const sticky = r.bool();
    const source = r.int();
    const onActivation = r.bool();
    return {
      kind: 'onConditionChangeDelayed',
      slot,
      sticky,
      source,
      onActivation,
      delayTicks: r.int() * MAP_AI_TICKS_PER_SECOND,
    };
  },
  ai_setcondition_ondiplomacychange: (slot, r) => {
    const sticky = r.bool();
    const from = r.int();
    const to = r.int();
    return { kind: 'onDiplomacyChange', slot, sticky, from, to, state: r.int() };
  },
  ai_setcondition_oncreatureinrange: (slot, r) => {
    const sticky = r.bool();
    const x = r.int();
    const y = r.int();
    const range = r.int();
    const player = r.int();
    const enemiesOnly = r.bool();
    return {
      kind: 'onCreatureInRange',
      slot,
      sticky,
      x,
      y,
      range,
      player,
      enemiesOnly,
      soldiersOnly: r.bool(),
    };
  },
  ai_setcondition_onhouseinrange: (slot, r) => {
    const sticky = r.bool();
    const x = r.int();
    const y = r.int();
    const range = r.int();
    const player = r.int();
    const enemiesOnly = r.bool();
    const houseType = r.int();
    return {
      kind: 'onHouseInRange',
      slot,
      sticky,
      x,
      y,
      range,
      player,
      enemiesOnly,
      houseType,
      finishedOnly: r.bool(),
    };
  },
  ai_setcondition_onplayerseen: (slot, r) => {
    const sticky = r.bool();
    const seer = r.int();
    return { kind: 'onPlayerSeen', slot, sticky, seer, seen: r.int() };
  },
  ai_setcondition_onplayerdead: (slot, r) => ({ kind: 'onPlayerDead', slot, player: r.int() }),
  ai_setcondition_onnumberofsoldiers: (slot, r) => {
    const sticky = r.bool();
    const count = r.int();
    return { kind: 'onNumberOfSoldiers', slot, sticky, count, player: r.int() };
  },
  ai_setcondition_onexternal: (slot, r) => ({ kind: 'onExternal', slot, raised: r.bool() }),
  ai_setcondition_ontimer: (slot, r) => {
    const delayTicks = r.int();
    const activeTicks = r.int();
    return { kind: 'onTimer', slot, delayTicks, activeTicks, inactiveTicks: r.int() };
  },
};

/** The `AI_MainTask_*` keywords, lower-cased, each reading its line the way the original does. */
const AI_TASK_LINES: Readonly<Record<string, (r: AiLineReader) => MapAiTask>> = {
  ai_maintask_defend: (r) => {
    const priority = r.int();
    const condition = r.int();
    const x = r.int();
    const y = r.int();
    const range = r.int();
    const min = r.int();
    return { kind: 'defend', priority, condition, x, y, range, min, max: r.int() };
  },
  ai_maintask_attack: (r) => {
    const priority = r.int();
    const condition = r.int();
    const x = r.int();
    const y = r.int();
    const range = r.int();
    const min = r.int();
    const max = r.int();
    const rallyX = r.int();
    const rallyY = r.int();
    return { kind: 'attack', priority, condition, x, y, range, min, max, rallyX, rallyY, stance: r.int() };
  },
  ai_maintask_createcreatures: (r) => {
    const priority = r.int();
    const condition = r.int();
    const tribe = r.int();
    const job = r.int();
    const x = r.int();
    const y = r.int();
    const missionId = r.int();
    const count = r.int();
    return {
      kind: 'createCreatures',
      priority,
      condition,
      tribe,
      job,
      x,
      y,
      missionId,
      count,
      once: r.bool(),
    };
  },
  ai_maintask_changediplomacy: (r) => {
    const priority = r.int();
    const condition = r.int();
    const player = r.int();
    return { kind: 'changeDiplomacy', priority, condition, player, state: r.int() };
  },
  ai_maintask_selfdestroyplayer: (r) => ({ kind: 'selfDestroyPlayer', condition: r.int() }),
};

/**
 * Folds the lines of one `[AIData]` section into `out`, one row per player, keyed case-insensitively
 * like the original: the seat toggles, the unit limits, the soldiers' default position and the
 * scripted handler's condition and task program. A line that names no player, has an unknown key or
 * makes a row the schema refuses goes to `skipped`.
 */
export function foldAiLines(
  lines: readonly ScriptLine[],
  out: MapAiSeat[],
  code: TokenCode,
  skipped: (line: ScriptLine) => void,
): void {
  for (const p of lines) {
    const key = p.key.toLowerCase();
    const player = safeInt(p.values[0]);
    if (player === undefined || player < 0 || holdsUnsafeInt(p.values)) {
      skipped(p);
      continue;
    }
    const seat = (): MapAiSeat => {
      let row = out.find((r) => r.player === player);
      if (row === undefined) {
        row = {
          player,
          allDisabled: false,
          computerDisabled: false,
          disabledComputerModules: [],
          conditions: [],
          tasks: [],
        };
        out.push(row);
      }
      return row;
    };
    const reader = new AiLineReader(p.values, code);
    const module = ownEntry(HAI_MODULE_KEYWORDS, key);
    const condition = ownEntry(AI_CONDITION_LINES, key);
    const task = ownEntry(AI_TASK_LINES, key);
    if (key === 'ai_disable') seat().allDisabled = true;
    else if (key === 'hai_disable') seat().computerDisabled = true;
    else if (module !== undefined) {
      const row = seat();
      if (!row.disabledComputerModules.includes(module)) row.disabledComputerModules.push(module);
    } else if (key === 'ai_unitlimit') seat().unitLimit = reader.int();
    else if (key === 'ai_maxunitlimit') seat().maxUnitLimit = reader.int();
    else if (key === 'ai_soldiersdefaultposition') {
      const x = reader.int();
      const y = reader.int();
      seat().defaultPosition = { x, y, range: reader.int() };
    } else if (condition !== undefined) {
      // A row the schema refuses (a negative slot, range or count) is skipped here, where the loader
      // would read the value unsigned, rather than failing the whole sidecar at the final parse.
      const row = MapAiCondition.safeParse(condition(reader.int(), reader));
      if (row.success) seat().conditions.push(row.data);
      else skipped(p);
    } else if (task !== undefined) {
      const row = MapAiTask.safeParse(task(reader));
      if (row.success) seat().tasks.push(row.data);
      else skipped(p);
    } else skipped(p);
  }
}
