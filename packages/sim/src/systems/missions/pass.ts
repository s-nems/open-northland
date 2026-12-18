import {
  type MissionRecord,
  type MovedPlace,
  missionClock,
  missionRecords,
  missionStateExists,
  writeMissionState,
} from '../../components/index.js';
import type { SubMissionTransition } from '../../core/events.js';
import type { Entity, World } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { tallyBaselines } from './goals/casualties.js';
import type { MissionScript } from './script.js';
import type { SeatAct } from './waiting.js';

/** One evaluation pass over the script: the inputs every goal and result reads, plus the mission
 *  records it writes. A result changes the world through the same seams a command handler uses, so
 *  the pass carries the world and the tick context rather than a slice of them. */
export interface MissionPass {
  readonly world: World;
  readonly ctx: SystemContext;
  readonly script: MissionScript;
  readonly records: MissionRecord[];
  /** The script's counters by index, which the counter results write. */
  readonly counters: number[];
  /** The places the script moved, ascending by place, which `MovePlace` writes. */
  readonly movedPlaces: MovedPlace[];
  /** The script clock (`missionClock`) of this pass, which activations record and `TimeGone` compares. */
  readonly clock: number;
  /** Report a goal or result opcode this build cannot run; deduplicated by the caller. */
  readonly report: (mission: number, opcode: string) => void;
  /** Report a result that ran but could not act on the world; deduplicated like {@link report}. */
  readonly reportFailed: (mission: number, opcode: string) => void;
  /** Missions whose goals are being evaluated right now, so a `CheckMission` cycle stops instead of
   *  recursing. Approximation: the original recurses without a guard. */
  readonly checking: Set<number>;
  /** `CheckMission` probes the pass made so far; absent for none. */
  probes?: number;
  /** The missions whose results are running now, outermost first: the firing one, then each one a
   *  `RunMissionResults` line runs. Absent before the first fires. */
  resultsRunning?: number[];
  /** `RunMissionResults` lines the pass ran so far; absent for none. */
  resultRuns?: number;
  /** Raised by a result that ends the pass (`PlayCutscene`); the pass finishes the mission that
   *  raised it and visits no later one. */
  halted: boolean;
  /** The seat's act this pass answers, which `ButtonPressed` or `QuestionAnswered` holds for; absent in a
   *  pass of the clock. */
  readonly act?: SeatAct;
  subMission?: SubMissionTransition;
  /** Walk cells the pass's landscape removals opened so far: an object laid back over them closes
   *  nothing a route could not already cross when the pass began. */
  landscapeFreed?: Set<NodeId>;
  /** The places the pass's walk lines handed out or found held so far, so a later line of the pass
   *  seats its men beside them. */
  walkGoals?: Set<NodeId>;
  /** The buildings the pass's results handed to another player so far, whose people it sorts out once it
   *  ends (`releaseForeignOccupants`). */
  handedHouses?: Set<Entity>;
}

/** Report a line no evaluator or executor has a case for. Typed `never`, so the compiler holds each
 *  switch over the script's lines to every opcode; a line past them still reports and never throws. */
export function reportUnhandled(pass: MissionPass, mission: number, line: never): void {
  pass.report(mission, String((line as { readonly opcode?: unknown }).opcode));
}

/**
 * Set a mission's active flag, recording the pass's clock only on the inactive-to-active
 * transition, so re-activating an active mission never restarts its `TimeGone` clock, nor the tallies
 * its casualty goals count since activation from. Out-of-range indices are the corpus's own bad
 * arguments and are skipped.
 */
export function setMissionActive(pass: MissionPass, index: number, active: boolean): void {
  const record = pass.records[index];
  if (record === undefined || record.active === active) return;
  if (active) activate(pass.world, pass.script, index, record, pass.clock);
  else record.active = false;
}

/**
 * Switch mission `index` on from outside a pass, as a computer seat's plan does, recording the activation
 * as {@link setMissionActive} records it, at the script clock of `ctx.tick`. The mission system runs
 * before the systems that call this, so the first pass after this tick judges it. False while the script
 * has not loaded, so the caller can ask again; true once done, also for a mission already on or an index
 * the script lacks.
 */
export function switchOnMissionOutsidePass(world: World, ctx: SystemContext, index: number): boolean {
  const script = ctx.missions;
  if (script === undefined || !missionStateExists(world)) return false;
  const held = missionRecords(world)[index];
  if (held === undefined || held.active) return true;
  const clock = missionClock(world, ctx.tick);
  writeMissionState(world, (records) => {
    const record = records[index];
    if (record !== undefined) activate(world, script, index, record, clock);
  });
  return true;
}

/** Switch `record` on at `clock`, the epoch its `TimeGone` goals count from, with the tallies its
 *  casualty goals count since activation from. */
function activate(
  world: World,
  script: MissionScript,
  index: number,
  record: MissionRecord,
  clock: number,
): void {
  record.active = true;
  record.activationClock = clock;
  record.tallyBaselines = tallyBaselines(world, script.missions[index]?.goals ?? []);
}
