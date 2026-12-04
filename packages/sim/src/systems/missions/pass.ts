import type { MissionRecord } from '../../components/index.js';
import type { SubMissionTransition } from '../../core/events.js';
import type { World } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { tallyBaselines } from './goals/casualties.js';
import type { MissionScript } from './script.js';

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
  /** The script clock (`missionClock`) of this pass, which activations record and `TimeGone` compares. */
  readonly clock: number;
  /** Report a goal or result opcode this build cannot run; deduplicated by the caller. */
  readonly report: (mission: number, opcode: string) => void;
  /** Report a result that ran but could not act on the world; deduplicated like {@link report}. */
  readonly reportFailed: (mission: number, opcode: string) => void;
  /** Missions whose goals are being evaluated right now, so a `CheckMission` cycle stops instead of
   *  recursing. Approximation: the original recurses without a guard. */
  readonly checking: Set<number>;
  /** Raised by a result that ends the pass (`PlayCutscene`); the pass finishes the mission that
   *  raised it and visits no later one. */
  halted: boolean;
  subMission?: SubMissionTransition;
  /** Walk cells the pass's landscape removals opened so far: an object laid back over them closes
   *  nothing a route could not already cross when the pass began. */
  landscapeFreed?: Set<NodeId>;
  /** The places the pass's walk lines handed out or found held so far, so a later line of the pass
   *  seats its men beside them. */
  walkGoals?: Set<NodeId>;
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
  record.active = active;
  if (!active) return;
  record.activationClock = pass.clock;
  const goals = pass.script.missions[index]?.goals ?? [];
  record.tallyBaselines = tallyBaselines(pass.world, goals);
}
