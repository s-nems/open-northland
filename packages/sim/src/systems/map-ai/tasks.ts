import {
  MAP_AI_INACTIVE_PRIORITY,
  MAP_AI_NO_CAP,
  type MapAiTask,
  MISSION_SPAWN_HUMANS,
  stanceOfCode,
} from '@open-northland/data';
import {
  isValidPlayer,
  type MapAiConditionRecord,
  type MapAiTaskRecord,
  setDiplomacyStance,
} from '../../components/index.js';
import type { PlayerCommand } from '../../core/commands/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { ownedSettlers } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { removeSettlerSilently } from '../lifecycle/death.js';
import { switchOnMissionOutsidePass } from '../missions/index.js';
import { setComputerModules } from '../orders/ai.js';
import { spawnedWho, spawnSettler } from '../spawn/index.js';
import { conditionActive } from './conditions.js';
import { LANDING_GATHER_POINTS } from './landing.js';
import { PATROL_ARRIVE_POINTS, patrolPoint } from './patrol.js';

// The main tasks of one seat's program, as the original's scripted AI handler reads them
// (`docs/formats/MISSIONS.md`, AI data).

/** `SelfDestroyPlayer` carries no priority of its own; the loader gives it this one. */
const SELF_DESTROY_PRIORITY = 1;

/** How many Attack tasks on one point one group takes, and how many groups a seat runs. */
const GROUP_TASK_LIMIT = 10;
const GROUP_LIMIT = 50;

/** A soldier task: the kinds the assignment hands soldiers to, which last while their condition holds. */
export type SoldierTask = Extract<
  MapAiTask,
  { kind: 'defend' | 'attack' | 'attackPlayer' | 'patrol' | 'landing' }
>;

const SOLDIER_KINDS: ReadonlySet<MapAiTask['kind']> = new Set([
  'defend',
  'attack',
  'attackPlayer',
  'patrol',
  'landing',
]);

export function isSoldierTask(def: MapAiTask): def is SoldierTask {
  return SOLDIER_KINDS.has(def.kind);
}

/** A band that goes out: it is given its task's stance, gathers at its rally point when it has one and
 *  scattered, and takes no hero. */
type StrikeKind = Exclude<SoldierTask['kind'], 'defend'>;
export const isStrikeKind = (kind: SoldierTask['kind']): kind is StrikeKind => kind !== 'defend';

export function freshTaskRecord(): MapAiTaskRecord {
  return { done: false, priority: 0 };
}

/**
 * Re-judge every task against its condition: a task whose condition holds and that has not run out
 * takes its priority, the rest read 0. A one-shot task whose priority is set runs here and is marked
 * done (`CreateCreatures` only when told to run once); the soldier tasks keep their priority for the
 * assignment, and a build and the towers' crew for their own passes.
 */
export function recheckTasks(
  world: World,
  ctx: SystemContext,
  seat: number,
  defs: readonly MapAiTask[],
  records: MapAiTaskRecord[],
  conditions: readonly (MapAiConditionRecord | null)[],
): void {
  defs.forEach((def, i) => {
    const record = records[i];
    if (record === undefined || isSwitchedTask(def)) return;
    if (record.done || !conditionActive(conditions, def.condition)) {
      record.priority = 0;
      return;
    }
    record.priority = priorityOf(def);
    if (record.priority === 0 || isSoldierTask(def) || isStandingTask(def)) return;
    record.done = runOnce(world, ctx, seat, def);
    record.priority = 0;
  });
}

/** A task of our own that takes no soldiers and lasts while its condition holds, read by its own pass. */
type StandingTask = Extract<MapAiTask, { kind: 'buildHouse' | 'manTowers' }>;

const isStandingTask = (def: MapAiTask): def is StandingTask =>
  def.kind === 'buildHouse' || def.kind === 'manTowers';

/** A task of our own that acts each time its condition turns on: {@link runSwitchedTasks} runs it. */
type SwitchedTask = Extract<MapAiTask, { kind: 'setComputerModules' | 'activateMission' }>;

function isSwitchedTask(def: MapAiTask): def is SwitchedTask {
  return def.kind === 'setComputerModules' || def.kind === 'activateMission';
}

/**
 * Run each task that acts on its condition's switch on, once per off-to-on change, in script order so
 * the later of two acting on one turn has the last word. Its record's `done` holds while it has acted for
 * the condition's current holding and clears once the condition stops holding; a task that could not act
 * yet (a rule before the script loads) tries again on the next turn. Returns the orders the caller
 * issues for the seat.
 */
export function runSwitchedTasks(
  world: World,
  ctx: SystemContext,
  seat: number,
  defs: readonly MapAiTask[],
  records: MapAiTaskRecord[],
  conditions: readonly (MapAiConditionRecord | null)[],
): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  defs.forEach((def, i) => {
    const record = records[i];
    if (record === undefined || !isSwitchedTask(def)) return;
    if (def.priority === MAP_AI_INACTIVE_PRIORITY || !conditionActive(conditions, def.condition)) {
      record.done = false;
      return;
    }
    if (record.done) return;
    if (def.kind === 'activateMission') {
      record.done = switchOnMissionOutsidePass(world, ctx, def.mission);
      return;
    }
    commands.push(...setComputerModules(world, ctx, seat, def.modules, def.enabled));
    record.done = true;
  });
  return commands;
}

function priorityOf(def: MapAiTask): number {
  return def.kind === 'selfDestroyPlayer' ? SELF_DESTROY_PRIORITY : def.priority;
}

/** Run a one-shot task through the seams a mission result uses, and say whether it is spent. */
function runOnce(
  world: World,
  ctx: SystemContext,
  seat: number,
  def: Exclude<MapAiTask, SoldierTask | SwitchedTask | StandingTask>,
): boolean {
  switch (def.kind) {
    case 'createCreatures': {
      const wanted = Math.min(Math.max(def.count, 0), MISSION_SPAWN_HUMANS);
      for (let i = 0; i < wanted; i++) {
        spawnSettler(world, ctx, {
          kind: 'spawnSettler',
          ...spawnedWho(def.job, def.species),
          tribe: def.tribe,
          x: def.x,
          y: def.y,
          owner: seat,
          membership: def.pinned === true ? 'pinned' : 'seat',
          ...(def.missionId !== 0 ? { missionId: def.missionId } : {}),
          ...(def.weaponGood === undefined ? {} : { equipment: { weapon: { goodType: def.weaponGood } } }),
          ...(def.stage === undefined ? {} : { stage: def.stage }),
          ...(def.female === true ? { female: true } : {}),
          ...(def.hero === undefined ? {} : { hero: def.hero }),
          ...(def.palettes === undefined ? {} : { paletteRecipes: def.palettes }),
        });
      }
      return def.once;
    }
    case 'changeDiplomacy': {
      const state = stanceOfCode(def.state);
      if (state !== undefined && isValidPlayer(def.player))
        setDiplomacyStance(world, seat, def.player, state);
      return true;
    }
    case 'selfDestroyPlayer':
      // A snapshot, since removal destroys what the roster walks; a script removal is not a death.
      for (const e of [...ownedSettlers(world, seat)]) removeSettlerSilently(world, e);
      return true;
  }
}

/** How near its target an `attackPlayer` band counts as at it, in map points (authored: about a large
 *  building's span). */
const TARGET_REACH_POINTS = 12;

/** The active soldier tasks combined for the assignment: Attack tasks on one point fold into a group
 *  that pools their priority and soldier bounds and averages their rally points; any other task is a
 *  group of its own, an `attackPlayer` task only while it holds a target, a patrol on the point it
 *  walks to, a landing on its rally point while it gathers and round its men once ashore. Sorted by
 *  pooled priority, highest first. */
export interface TaskGroup {
  readonly kind: SoldierTask['kind'];
  /** The script indices of the tasks, the first naming the group. */
  readonly tasks: readonly number[];
  readonly priority: number;
  /** Where the band keeps to or strikes, which ranks the men nearest it first. */
  readonly hx: number;
  readonly hy: number;
  /** The widest range among the tasks. */
  readonly range: number;
  readonly min: number;
  /** The pooled cap, 0 for none. */
  readonly max: number;
  readonly rally: { hx: number; hy: number } | null;
  /** The building or person an `attackPlayer` band strikes; null for the other kinds. */
  readonly target: Entity | null;
  /** The men a landing set ashore, whom its band holds whatever the shares; null for a band the shares
   *  fill. */
  readonly members: readonly Entity[] | null;
}

export function activeGroups(defs: readonly MapAiTask[], records: readonly MapAiTaskRecord[]): TaskGroup[] {
  const active: Array<{ index: number; priority: number; def: SoldierTask }> = [];
  defs.forEach((def, index) => {
    const priority = records[index]?.priority ?? 0;
    if (priority !== 0 && isSoldierTask(def)) active.push({ index, priority, def });
  });
  // Highest priority first; the sort is stable, so equal priorities keep script order.
  active.sort((a, b) => b.priority - a.priority);

  const groups: Array<{
    kind: SoldierTask['kind'];
    tasks: number[];
    priority: number;
    hx: number;
    hy: number;
    range: number;
    min: number;
    max: number;
    rally: { hx: number; hy: number } | null;
    target: Entity | null;
    members: readonly Entity[] | null;
  }> = [];
  for (const { index, priority, def } of active) {
    if (def.kind === 'landing') {
      const voyage = records[index]?.landing;
      // Aboard and on the way the band is no one's to share; ashore it keeps the men it set down.
      const phase = voyage?.phase ?? 'gathering';
      if (phase === 'boarding' || phase === 'sailing') continue;
      if (groups.length === GROUP_LIMIT) break;
      const ashore = phase === 'ashore';
      groups.push({
        kind: def.kind,
        tasks: [index],
        priority,
        hx: ashore ? def.x : def.rallyX,
        hy: ashore ? def.y : def.rallyY,
        range: ashore ? def.range : LANDING_GATHER_POINTS,
        min: def.min,
        max: def.max,
        rally: null,
        target: null,
        members: ashore ? (voyage?.members ?? []) : null,
      });
      continue;
    }
    if (def.kind === 'patrol') {
      if (groups.length === GROUP_LIMIT) break;
      const { hx, hy } = patrolPoint(def, records[index]);
      groups.push({
        kind: def.kind,
        tasks: [index],
        priority,
        hx,
        hy,
        range: PATROL_ARRIVE_POINTS,
        min: def.min,
        max: def.max,
        rally: null,
        target: null,
        members: null,
      });
      continue;
    }
    if (def.kind === 'attackPlayer') {
      const target = records[index]?.target;
      if (target === undefined) continue;
      if (groups.length === GROUP_LIMIT) break;
      groups.push({
        kind: def.kind,
        tasks: [index],
        priority,
        hx: target.hx,
        hy: target.hy,
        range: TARGET_REACH_POINTS,
        min: def.min,
        max: def.max,
        rally: { hx: def.rallyX, hy: def.rallyY },
        target: target.entity,
        members: null,
      });
      continue;
    }
    const joined =
      def.kind === 'attack'
        ? groups.find(
            (g) =>
              g.kind === 'attack' && g.hx === def.x && g.hy === def.y && g.tasks.length < GROUP_TASK_LIMIT,
          )
        : undefined;
    if (joined !== undefined && joined.rally !== null && def.kind === 'attack') {
      joined.tasks.push(index);
      joined.priority += priority;
      joined.min += def.min;
      // A band of a task without a cap has none, however many the others cap theirs at.
      joined.max =
        joined.max === MAP_AI_NO_CAP || def.max === MAP_AI_NO_CAP ? MAP_AI_NO_CAP : joined.max + def.max;
      joined.range = Math.max(joined.range, def.range);
      joined.rally = {
        hx: Math.trunc((joined.rally.hx + def.rallyX) / 2),
        hy: Math.trunc((joined.rally.hy + def.rallyY) / 2),
      };
      continue;
    }
    if (groups.length === GROUP_LIMIT) break;
    groups.push({
      kind: def.kind,
      tasks: [index],
      priority,
      hx: def.x,
      hy: def.y,
      range: def.range,
      min: def.min,
      max: def.max,
      rally: def.kind === 'attack' ? { hx: def.rallyX, hy: def.rallyY } : null,
      target: null,
      members: null,
    });
  }
  groups.sort((a, b) => b.priority - a.priority);
  return groups;
}
