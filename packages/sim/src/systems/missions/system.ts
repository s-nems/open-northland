import {
  closeSeatQuestion,
  createMissionState,
  everyOpenQuestion,
  expireCameraHolds,
  isMachinePlayer,
  MISSION_LOAD_CLOCK,
  type MissionRecord,
  missionClock,
  missionCounterStarts,
  missionRecords,
  missionStateExists,
  missionsEnabled,
  writeMissionState,
} from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import type { System, SystemContext } from '../context.js';
import { checkMission } from './check.js';
import { tallyBaselines } from './goals/casualties.js';
import type { MissionPass } from './pass.js';
import { expireTimedBehaviour } from './results/behaviour.js';
import { releaseForeignOccupants } from './results/handed-houses.js';
import { settleLandscapePass } from './results/landscape.js';
import type { MissionScript } from './script.js';
import { type SeatAct, waitingMissions } from './waiting.js';

/**
 * The script clock period between two evaluation passes, 3 seconds at 12 ticks per second. Original
 * behavior (byte-level): a pass runs when the game-time counter is a multiple of 36.
 */
export const MISSION_EVALUATION_TICKS = 36;

/**
 * Which (mission, opcode, kind) triples already reported, so a script reaching an opcode this build
 * cannot run says so once instead of every pass. Diagnostic only - the events it gates are
 * presentation - so it is world-keyed rather than saved state, and a restored run reports again.
 */
const reported = new WeakMap<World, Set<string>>();

/**
 * Runs the map's `[MissionData]` script: it loads the records on the first tick the script is enabled
 * and passes over them at once, then whenever the {@link missionClock} reaches a multiple of
 * {@link MISSION_EVALUATION_TICKS}. A pass visits the active missions in index order and fires the
 * results of each whose goals satisfy its `successfullif` rule. Inert without a script or with
 * `MissionRules` off, which is every world that does not opt in.
 *
 * The load pass is a deliberate deviation: the original's first pass comes 35 ticks after load, so its
 * opening briefing appears three seconds into the map. Here the map opens on it.
 */
export const missionSystem: System = (world, ctx) => {
  const script = ctx.missions;
  if (script === undefined || script.missions.length === 0 || !missionsEnabled(world)) return;
  const loadPass = !missionStateExists(world);
  if (loadPass) loadMissionState(world, script, ctx.tick);
  const clock = missionClock(world, ctx.tick);
  if (!loadPass && clock % MISSION_EVALUATION_TICKS !== 0) return;
  // Before the check below: a timed behaviour or camera hold runs out on a finished map too, and before
  // the pass, so a camera line of the pass moves a view its hold no longer keeps.
  expireTimedBehaviour(world, clock);
  const holds = expireCameraHolds(world, ctx.tick);
  if (holds !== null) ctx.events.emit({ kind: 'missionCameraHolds', holds });
  answerForMachines(world, ctx, script);
  // A script with nothing active has no pass to run, and taking the write seam anyway would dirty the
  // world - and every cache derived from it - every three seconds for the rest of a finished map.
  if (!missionRecords(world).some((record) => record.active)) return;
  writeMissionState(world, (records, counters, movedPlaces) => {
    runPass(world, ctx, script, { records, counters, movedPlaces }, clock);
  });
};

/** Whether a switched-on mission holds a goal of `act`; none does before the script loaded. */
export function actIsWaitedFor(world: World, script: MissionScript, act: SeatAct): boolean {
  if (!missionStateExists(world)) return false;
  const records = missionRecords(world);
  return waitingMissions(script, act).some((index) => records[index]?.active === true);
}

/**
 * The pass a seat's act calls for, at once instead of with the clock: it visits, in index order, only
 * the active missions that hold a goal of this act ({@link waitingMissions}), so no other mission is
 * judged, or draws, off its beat. Nothing runs before the script loaded. True where a mission fired.
 */
export function runActPass(world: World, ctx: SystemContext, script: MissionScript, act: SeatAct): boolean {
  if (!actIsWaitedFor(world, script, act)) return false;
  const waiting = waitingMissions(script, act);
  const clock = missionClock(world, ctx.tick);
  let fired = false;
  writeMissionState(world, (records, counters, movedPlaces) => {
    fired = runPass(world, ctx, script, { records, counters, movedPlaces }, clock, { act, waiting });
  });
  return fired;
}

/** A seat's answer to a question it has open: the question closes and the missions that wait for
 *  this answer are judged at once. A question the seat does not have open takes no answer. */
export function takeAnswer(
  world: World,
  ctx: SystemContext,
  script: MissionScript,
  answer: Extract<SeatAct, { kind: 'answer' }>,
): void {
  if (!closeSeatQuestion(world, answer.question, answer.player)) return;
  ctx.events.emit({ kind: 'missionQuestions', seat: answer.player });
  runActPass(world, ctx, script, answer);
}

/** A computer seat answers each question it has open with the answer the question names for it; a
 *  question that names none stays open. */
function answerForMachines(world: World, ctx: SystemContext, script: MissionScript): void {
  for (const { player, questions } of everyOpenQuestion(world)) {
    if (!isMachinePlayer(world, player)) continue;
    for (const question of questions) {
      const answer = script.questions?.[question]?.computerAnswer;
      if (answer !== undefined) takeAnswer(world, ctx, script, { kind: 'answer', question, answer, player });
    }
  }
}

function loadMissionState(world: World, script: MissionScript, tick: number): void {
  const given = missionCounterStarts(world);
  createMissionState(
    world,
    tick,
    script.missions.map((definition): MissionRecord => {
      const baselines = definition.active ? tallyBaselines(world, definition.goals) : undefined;
      return {
        active: definition.active,
        visible: definition.visible,
        activationClock: definition.active ? MISSION_LOAD_CLOCK : 0,
        goalsHeld: definition.goals.map(() => false),
        randomSeconds: definition.goals.map(() => 0),
        ...(baselines === undefined ? {} : { tallyBaselines: baselines }),
        evaluated: false,
      };
    }),
    (script.counters ?? []).map((start, index) => given[index] ?? start),
  );
}

/**
 * One pass in index order. A mission activated by an earlier mission's results is visited later in
 * this same pass, exactly as the original's single forward walk does, unless a result halted the
 * pass, after which the rest wait for the next one. A pass for a seat's act visits its waiting missions alone.
 */
function runPass(
  world: World,
  ctx: SystemContext,
  script: MissionScript,
  { records, counters, movedPlaces }: Pick<MissionPass, 'records' | 'counters' | 'movedPlaces'>,
  clock: number,
  answered?: { readonly act: SeatAct; readonly waiting: readonly number[] },
): boolean {
  const pass: MissionPass = {
    world,
    ctx,
    script,
    records,
    counters,
    movedPlaces,
    clock,
    report: (mission, opcode) => report(world, ctx, 'missionUnsupported', mission, opcode),
    reportFailed: (mission, opcode) => report(world, ctx, 'missionResultFailed', mission, opcode),
    checking: new Set(),
    halted: false,
    ...(answered === undefined ? {} : { act: answered.act }),
  };
  let fired = false;
  if (answered === undefined) {
    for (let index = 0; index < records.length && !pass.halted; index++) {
      if (records[index]?.active === true && checkMission(pass, index, true) === true) fired = true;
    }
  } else {
    // An act is never state, so a page or a film one of its rules shows holds back none of the others:
    // a rule left for the next beat would never hear of the act.
    for (const index of answered.waiting) {
      if (records[index]?.active === true && checkMission(pass, index, true) === true) fired = true;
    }
  }
  releaseForeignOccupants(pass);
  settleLandscapePass(pass);
  if (pass.subMission !== undefined)
    ctx.events.emit({ kind: 'missionSubMission', transition: pass.subMission });
  return fired;
}

function report(
  world: World,
  ctx: SystemContext,
  kind: 'missionUnsupported' | 'missionResultFailed',
  mission: number,
  opcode: string,
): void {
  let seen = reported.get(world);
  if (seen === undefined) {
    seen = new Set<string>();
    reported.set(world, seen);
  }
  const key = `${kind}:${mission}:${opcode}`;
  if (seen.has(key)) return;
  seen.add(key);
  ctx.events.emit({ kind, mission, opcode });
}
