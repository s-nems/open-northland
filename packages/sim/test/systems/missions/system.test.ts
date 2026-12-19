import { describe, expect, it } from 'vitest';
import {
  MISSION_LOAD_CLOCK,
  missionCounters,
  missionRecords,
  missionStateExists,
} from '../../../src/components/index.js';
import type { SimEvent } from '../../../src/core/events.js';
import {
  exportSaveGame,
  parseSaveGame,
  restoreSimulation,
  Simulation,
  TICKS_PER_SECOND,
} from '../../../src/index.js';
import { MAX_RULE_PROBE_DEPTH } from '../../../src/systems/missions/check.js';
import type {
  MissionDefinition,
  MissionGoalOp,
  MissionResultOp,
  MissionScript,
} from '../../../src/systems/missions/index.js';
import { MISSION_EVALUATION_TICKS, SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { MAX_RESULT_RUN_DEPTH, MAX_RESULT_RUNS_PER_PASS } from '../../../src/systems/missions/script.js';
import { testContent } from '../../fixtures/content.js';
import { LOAD_PASS, PASS_TICKS, POINT } from './support.js';

/**
 * The mission engine: its evaluation cadence, the `successfullif` verdicts, the deactivate-then-execute
 * order, and the control-flow opcodes. Every world here is mapless: these opcodes read mission records
 * and the clock, never the map.
 */

function mission(definition: Partial<MissionDefinition> = {}): MissionDefinition {
  return {
    successfullIf: SUCCESSFUL_IF.all,
    active: true,
    visible: false,
    goals: [],
    results: [],
    ...definition,
  };
}

function missionSim(missions: readonly MissionDefinition[], seed = 1): Simulation {
  const script: MissionScript = { missions };
  const sim = new Simulation({ seed, content: testContent(), missions: script });
  sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
  return sim;
}

function records(sim: Simulation): ReturnType<typeof missionRecords> {
  return missionRecords(sim.world);
}

function eventsOfKind(sim: Simulation, kind: SimEvent['kind']): SimEvent[] {
  return sim.events.current().filter((e) => e.kind === kind);
}

/** Run until `predicate` holds at a tick boundary, or fail after `limit` ticks. */
function runUntil(sim: Simulation, limit: number, predicate: (sim: Simulation) => boolean): number {
  for (let tick = 0; tick < limit; tick++) {
    sim.step();
    if (predicate(sim)) return sim.tick;
  }
  throw new Error(`condition never held within ${limit} ticks`);
}

const TRUE_GOAL: MissionGoalOp = { opcode: 'True' };
const NO_RESULT: MissionResultOp = { opcode: 'None' };

describe('the mission system gate', () => {
  it('materializes no state and runs nothing while MissionRules is off', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), missions: { missions: [mission()] } });
    sim.run(MISSION_EVALUATION_TICKS + 1);
    expect(missionStateExists(sim.world)).toBe(false);
  });

  it('leaves a world built with no script untouched', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    sim.run(MISSION_EVALUATION_TICKS + 1);
    expect(missionStateExists(sim.world)).toBe(false);
  });

  it('takes the authored active and visible flags as the records it starts from', () => {
    // A timer the load pass cannot satisfy, so the records are read as authored.
    const sim = missionSim([
      mission({ active: true, visible: true, goals: [{ opcode: 'TimeGone', seconds: 999 }] }),
      mission({ active: false }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim).map((r) => [r.active, r.visible])).toEqual([
      [true, true],
      [false, false],
    ]);
    // An authored-active mission counts the load as its activation.
    expect(records(sim).map((r) => r.activationClock)).toEqual([MISSION_LOAD_CLOCK, 0]);
  });
});

describe('the evaluation cadence', () => {
  it('runs the load pass on the tick the script is enabled', () => {
    const sim = missionSim([mission({ goals: [TRUE_GOAL], results: [{ opcode: 'Exit' }] })]);
    sim.run(LOAD_PASS);
    expect(records(sim)[0]?.active).toBe(false);
    expect(eventsOfKind(sim, 'missionExit')).toEqual([{ kind: 'missionExit', mission: 0 }]);
  });

  it('fires nothing between the load pass and the first multiple of the cadence', () => {
    // One second: held from tick 13 on, so only the cadence pass at 36 can fire it.
    const sim = missionSim([
      mission({ goals: [{ opcode: 'TimeGone', seconds: 1 }], results: [{ opcode: 'Exit' }] }),
    ]);
    sim.run(MISSION_EVALUATION_TICKS - 1);
    expect(records(sim)[0]?.active).toBe(true);
    sim.step();
    expect(sim.tick).toBe(MISSION_EVALUATION_TICKS);
    expect(records(sim)[0]?.active).toBe(false);
    expect(eventsOfKind(sim, 'missionExit')).toEqual([{ kind: 'missionExit', mission: 0 }]);
  });

  it('stops touching the world once no mission is active', () => {
    const sim = missionSim([mission({ goals: [TRUE_GOAL] })]);
    sim.run(LOAD_PASS);
    expect(records(sim)[0]?.active).toBe(false);
    const settled = sim.world.mutationVersion;
    sim.run(PASS_TICKS * 3);
    // A finished script must not re-dirty the world every three seconds: nothing derived from it
    // would ever stay cached.
    expect(sim.world.mutationVersion).toBe(settled);
  });

  it.each([
    // 2 seconds from the load clock of 1 is clock 25, held by the first cadence pass at 36.
    [2, 36],
    // 3 seconds is clock 37, one past that pass, so the one at 72 fires it.
    [3, 72],
    [5, 72],
    [6, 108],
  ])('counts a TimeGone of %i seconds from the activation clock, firing on the pass at %i', (seconds, at) => {
    const sim = missionSim([mission({ goals: [{ opcode: 'TimeGone', seconds }] })]);
    const fired = runUntil(sim, 200, (s) => records(s)[0]?.active === false);
    expect(fired).toBe(at);
  });

  it('counts the cadence from the tick the script loads, not from the world start', () => {
    const SETTLE_TICKS = 10;
    const script: MissionScript = {
      missions: [mission({ goals: [{ opcode: 'TimeGone', seconds: 1 }], results: [{ opcode: 'Exit' }] })],
    };
    const sim = new Simulation({ seed: 1, content: testContent(), missions: script });
    sim.run(SETTLE_TICKS);
    sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    const fired = runUntil(sim, 200, (s) => eventsOfKind(s, 'missionExit').length > 0);
    // The load pass on the tick after the settling ones is too early; the cadence pass a period later fires.
    expect(fired).toBe(SETTLE_TICKS + MISSION_EVALUATION_TICKS);
  });

  it('keeps the clock of a script enabled late across a save', () => {
    const SETTLE_TICKS = 10;
    const SAVED_AT = 20;
    const script: MissionScript = {
      missions: [mission({ goals: [{ opcode: 'TimeGone', seconds: 2 }], results: [{ opcode: 'Exit' }] })],
    };
    const sim = new Simulation({ seed: 1, content: testContent(), missions: script });
    sim.run(SETTLE_TICKS);
    sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    sim.run(SAVED_AT - SETTLE_TICKS);
    const save = parseSaveGame(JSON.parse(JSON.stringify(exportSaveGame(sim))));
    const restored = restoreSimulation(save, { content: testContent(), missions: script });
    const fired = (s: Simulation) => runUntil(s, 200, (t) => eventsOfKind(t, 'missionExit').length > 0);
    expect(fired(restored)).toBe(SETTLE_TICKS + MISSION_EVALUATION_TICKS);
    expect(fired(sim)).toBe(SETTLE_TICKS + MISSION_EVALUATION_TICKS);
  });
});

describe('the successfullif rules', () => {
  const held: MissionGoalOp = { opcode: 'True' };
  const unheld: MissionGoalOp = { opcode: 'IfMissionIsActive', missionIndex: 99 };
  const never: MissionGoalOp = { opcode: 'False' };

  it.each([
    ['all, every goal held', SUCCESSFUL_IF.all, [held, held], true],
    ['all, one goal short', SUCCESSFUL_IF.all, [held, unheld], false],
    ['any, one goal held', SUCCESSFUL_IF.any, [unheld, held], true],
    ['any, none held', SUCCESSFUL_IF.any, [unheld, unheld], false],
    ['half of three, two held', SUCCESSFUL_IF.half, [held, held, unheld], true],
    ['half of three, one held', SUCCESSFUL_IF.half, [held, unheld, unheld], false],
    ['none, nothing held', SUCCESSFUL_IF.none, [unheld, unheld], true],
    ['none, one held', SUCCESSFUL_IF.none, [held, unheld], false],
    ['an unknown rule never holds', 7, [held, held], false],
    ['all, the never-met goal among them', SUCCESSFUL_IF.all, [held, never], false],
    ['none, the never-met goal alone', SUCCESSFUL_IF.none, [never], true],
  ])('judges %s', (_label, successfullIf, goals, fires) => {
    const sim = missionSim([mission({ successfullIf, goals })]);
    sim.run(LOAD_PASS);
    expect(records(sim)[0]?.evaluated).toBe(fires);
  });

  it.each([
    ['all', SUCCESSFUL_IF.all, true],
    ['any', SUCCESSFUL_IF.any, false],
    ['half', SUCCESSFUL_IF.half, true],
    ['none', SUCCESSFUL_IF.none, true],
  ])('holds a goalless mission under %s', (_label, successfullIf, fires) => {
    const sim = missionSim([mission({ successfullIf, goals: [] })]);
    sim.run(LOAD_PASS);
    expect(records(sim)[0]?.evaluated).toBe(fires);
  });
});

describe('activation', () => {
  it('records the clock only on the inactive-to-active transition', () => {
    // Mission 0 re-activates mission 1 on every pass; mission 1 waits out a long timer.
    const sim = missionSim([
      mission({ goals: [TRUE_GOAL], results: [{ opcode: 'ActivateMission', missionIndex: 1 }] }),
      mission({ active: false, goals: [{ opcode: 'TimeGone', seconds: 60 }] }),
    ]);
    sim.run(LOAD_PASS);
    const activated = records(sim)[1]?.activationClock;
    expect(activated).toBe(LOAD_PASS);
    sim.run(PASS_TICKS * 3);
    // Mission 0 keeps firing, but mission 1 was already active, so its clock never restarted.
    expect(records(sim)[1]?.activationClock).toBe(activated);
  });

  it('lets a mission re-activate itself to loop', () => {
    const sim = missionSim([
      mission({
        goals: [{ opcode: 'TimeGone', seconds: 1 }],
        results: [{ opcode: 'ActivateMission', missionIndex: 0 }],
      }),
    ]);
    sim.run(PASS_TICKS);
    // Deactivate-then-execute: the mission's own result re-activated it, so it is active again and
    // its clock restarted on the pass that fired it.
    expect(records(sim)[0]?.active).toBe(true);
    expect(records(sim)[0]?.activationClock).toBe(PASS_TICKS);
  });

  it('leaves the same records wherever the self re-activation stands, unless a switch-off follows it', () => {
    const SELF_ON: MissionResultOp = { opcode: 'ActivateMission', missionIndex: 0 };
    const others: MissionResultOp[] = [
      { opcode: 'ActivateMission', missionIndex: 1 },
      { opcode: 'SetVisible', missionIndex: 0, flag: true },
    ];
    const recordsAfter = (results: MissionResultOp[]) => {
      const sim = missionSim([
        mission({ goals: [{ opcode: 'TimeGone', seconds: 1 }], results }),
        mission({ active: false, goals: [{ opcode: 'TimeGone', seconds: 60 }] }),
      ]);
      sim.run(PASS_TICKS * 4);
      return records(sim);
    };
    const last = recordsAfter([...others, SELF_ON]);
    expect(recordsAfter([SELF_ON, ...others])).toEqual(last);
    const offAfter = recordsAfter([SELF_ON, { opcode: 'DeactivateMission', missionIndex: 0 }]);
    expect(offAfter[0]?.active).toBe(false);
  });

  it('clears every active flag on DisableAll', () => {
    const sim = missionSim([
      mission({ goals: [TRUE_GOAL], results: [{ opcode: 'DisableAll' }] }),
      mission({ active: true, goals: [{ opcode: 'TimeGone', seconds: 999 }] }),
      mission({ active: true, goals: [{ opcode: 'TimeGone', seconds: 999 }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim).map((r) => r.active)).toEqual([false, false, false]);
  });

  it('re-reads each active flag in a pass where DisableAll fires mid-way', () => {
    const sim = missionSim([
      mission({ goals: [TRUE_GOAL], results: [NO_RESULT] }),
      mission({
        goals: [TRUE_GOAL],
        results: [{ opcode: 'DisableAll' }, { opcode: 'SetVisible', missionIndex: 1, flag: true }],
      }),
      mission({ goals: [TRUE_GOAL], results: [{ opcode: 'Exit' }] }),
    ]);
    sim.run(LOAD_PASS);
    // The lower mission fired before DisableAll, the issuing mission finished its own results, and
    // the higher one was inactive by the time the pass reached it.
    expect(records(sim).map((r) => r.fireCount)).toEqual([1, 1, undefined]);
    expect(records(sim)[1]?.visible).toBe(true);
    expect(records(sim)[2]?.active).toBe(false);
    expect(eventsOfKind(sim, 'missionExit')).toEqual([]);
  });

  it('shows and hides a mission through SetVisible', () => {
    const sim = missionSim([
      mission({ goals: [TRUE_GOAL], results: [{ opcode: 'SetVisible', missionIndex: 1, flag: true }] }),
      mission({ active: false, visible: false }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim)[1]?.visible).toBe(true);
  });
});

describe("running another mission's results", () => {
  const run = (missionIndex: number): MissionResultOp => ({ opcode: 'RunMissionResults', missionIndex });
  const set = (value: number): MissionResultOp => ({ opcode: 'SetCounter', counter: 0, value });
  const add = (amount: number): MissionResultOp => ({ opcode: 'AddToCounter', counter: 0, amount });
  const countingSim = (missions: readonly MissionDefinition[]): Simulation => {
    const sim = new Simulation({ seed: 1, content: testContent(), missions: { missions, counters: [0] } });
    sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    return sim;
  };

  it('runs them in place of the line, unjudged and leaving the mission switched off', () => {
    const sim = countingSim([
      mission({ results: [set(1), run(1), add(10)] }),
      mission({ active: false, goals: [{ opcode: 'False' }], results: [set(2)] }),
    ]);
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)).toEqual([12]);
    expect(records(sim)[1]).toMatchObject({ active: false, activationClock: 0 });
    expect(records(sim)[1]?.fireCount).toBeUndefined();
  });

  it('runs once per line, so two lines of one pass run twice', () => {
    const sim = countingSim([
      mission({ results: [run(2)] }),
      mission({ results: [run(2)] }),
      mission({ active: false, results: [add(1)] }),
    ]);
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)).toEqual([2]);
  });

  it('leaves out the self switch-on a repeating mission ends with', () => {
    const sim = countingSim([
      mission({ results: [run(1)] }),
      mission({
        active: false,
        goals: [{ opcode: 'TimeGone', seconds: 60 }],
        results: [add(1), { opcode: 'ActivateMission', missionIndex: 1 }],
      }),
    ]);
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)).toEqual([1]);
    expect(records(sim)[1]?.active).toBe(false);
  });

  it('runs at most 8 deep below the firing mission and at most 1024 times a pass', () => {
    const chain = Array.from({ length: MAX_RESULT_RUN_DEPTH + 2 }, (_, index) =>
      mission({ active: index === 0, results: [add(1), run(index + 1)] }),
    );
    const deep = countingSim(chain);
    deep.run(LOAD_PASS);
    // The firing mission and the 8 it runs in turn each add one; the ninth run is refused.
    expect(missionCounters(deep.world)).toEqual([MAX_RESULT_RUN_DEPTH + 1]);
    expect(eventsOfKind(deep, 'missionResultFailed')).toEqual([
      { kind: 'missionResultFailed', mission: MAX_RESULT_RUN_DEPTH, opcode: 'RunMissionResults' },
    ]);
    const lines = Array.from({ length: MAX_RESULT_RUNS_PER_PASS + 1 }, () => run(1));
    const wide = countingSim([mission({ results: lines }), mission({ active: false, results: [add(1)] })]);
    wide.run(LOAD_PASS);
    expect(missionCounters(wide.world)).toEqual([MAX_RESULT_RUNS_PER_PASS]);
    expect(eventsOfKind(wide, 'missionResultFailed')).toHaveLength(1);
  });

  it('runs nothing for a mission already running, and reports the line', () => {
    const sim = countingSim([
      mission({ results: [add(1), run(1)] }),
      mission({ active: false, results: [add(10), run(0)] }),
    ]);
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)).toEqual([11]);
    expect(eventsOfKind(sim, 'missionResultFailed')).toEqual([
      { kind: 'missionResultFailed', mission: 1, opcode: 'RunMissionResults' },
    ]);
  });
});

describe('the mission-reading goals', () => {
  it('reads IsMissionDone off the stored flags, so it stays true after the mission fired', () => {
    const sim = missionSim([
      mission({ goals: [TRUE_GOAL], results: [NO_RESULT] }),
      mission({ goals: [{ opcode: 'IsMissionDone', missionIndex: 0 }] }),
    ]);
    sim.run(LOAD_PASS);
    // Mission 0 fired and deactivated on this pass; mission 1 read its flags in the same pass.
    expect(records(sim)[0]?.active).toBe(false);
    expect(records(sim)[1]?.evaluated).toBe(true);
  });

  it('answers IsMissionDone for a never-checked mission under the none rule', () => {
    const sim = missionSim([
      mission({ active: false, successfullIf: SUCCESSFUL_IF.none, goals: [TRUE_GOAL] }),
      mission({ goals: [{ opcode: 'IsMissionDone', missionIndex: 0 }] }),
    ]);
    sim.run(LOAD_PASS);
    // Mission 0 never ran, so its goal flag is still false and its "no goal holds" rule is met.
    expect(records(sim)[1]?.evaluated).toBe(true);
  });

  it('evaluates CheckMission without firing the checked mission', () => {
    const sim = missionSim([
      mission({ active: false, goals: [TRUE_GOAL], results: [{ opcode: 'Exit' }] }),
      mission({ goals: [{ opcode: 'CheckMission', missionIndex: 0 }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim)[1]?.evaluated).toBe(true);
    // The probe stored mission 0's verdict but ran none of its results.
    expect(records(sim)[0]?.evaluated).toBe(true);
    expect(eventsOfKind(sim, 'missionExit')).toEqual([]);
  });

  it('never runs the results of an active mission it probes through CheckMission', () => {
    const sim = missionSim([
      mission({ goals: [{ opcode: 'CheckMission', missionIndex: 1 }], results: [{ opcode: 'DisableAll' }] }),
      mission({ goals: [TRUE_GOAL], results: [{ opcode: 'Exit' }] }),
    ]);
    sim.run(LOAD_PASS);
    // The probe saw mission 1's goal hold, yet only mission 0's own DisableAll deactivated it.
    expect(records(sim)[1]?.goalsHeld).toEqual([true]);
    expect(records(sim)[1]?.fireCount).toBeUndefined();
    expect(eventsOfKind(sim, 'missionExit')).toEqual([]);
  });

  it('stops a CheckMission cycle instead of recursing', () => {
    const sim = missionSim([
      mission({ goals: [{ opcode: 'CheckMission', missionIndex: 1 }] }),
      mission({ goals: [{ opcode: 'CheckMission', missionIndex: 0 }] }),
    ]);
    expect(() => sim.run(LOAD_PASS)).not.toThrow();
  });

  /** Rule 0 probes rule 1, which probes rule 2, and so on: `probesPerRule` probes each, `links` deep,
   *  the last rule plainly true. Only rule 0 is on, so it fires when its probes hold. */
  function probeChain(links: number, probesPerRule = 1): Simulation {
    return missionSim(
      Array.from({ length: links + 1 }, (_, index) =>
        mission({
          active: index === 0,
          goals:
            index === links
              ? [{ opcode: 'True' }]
              : Array.from({ length: probesPerRule }, () => ({
                  opcode: 'CheckMission',
                  missionIndex: index + 1,
                })),
        }),
      ),
    );
  }

  it('answers a probe as deep as MAX_RULE_PROBE_DEPTH and leaves a deeper one unknown', () => {
    const deepest = probeChain(MAX_RULE_PROBE_DEPTH);
    deepest.run(LOAD_PASS);
    expect(records(deepest)[0]?.active).toBe(false);
    const tooDeep = probeChain(MAX_RULE_PROBE_DEPTH + 1);
    tooDeep.run(LOAD_PASS);
    expect(records(tooDeep)[0]?.active).toBe(true);
    expect(records(tooDeep)[0]?.unknownGoals).toEqual([0]);
  });

  it('stops a probe tree that doubles per level at the pass budget', () => {
    const sim = probeChain(MAX_RULE_PROBE_DEPTH, 2);
    sim.run(LOAD_PASS);
    // 2 + 4 + ... + 2^8 = 510 probes judge the whole tree; with 3 per rule it would pass the budget.
    expect(records(sim)[0]?.active).toBe(false);
    const wide = probeChain(MAX_RULE_PROBE_DEPTH, 3);
    wide.run(LOAD_PASS);
    expect(records(wide)[0]?.active).toBe(true);
  });

  it('reads IfMissionIsActive off the live flag', () => {
    const sim = missionSim([
      mission({ active: false }),
      mission({ goals: [{ opcode: 'IfMissionIsActive', missionIndex: 0 }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim)[1]?.evaluated).toBe(false);
  });
});

describe('RandomTimeGone', () => {
  it('draws once per activation, inside [n/2, n) seconds', () => {
    const seconds = 40;
    const fireTicks = [1, 2, 3, 4, 5].map((seed) => {
      const sim = missionSim([mission({ goals: [{ opcode: 'RandomTimeGone', seconds }] })], seed);
      return runUntil(sim, 2000, (s) => records(s)[0]?.active === false);
    });
    for (const fired of fireTicks) {
      // Quantised to the cadence, and counted from the load-pass activation.
      expect(fired % MISSION_EVALUATION_TICKS).toBe(0);
      expect(fired).toBeGreaterThanOrEqual((seconds / 2) * TICKS_PER_SECOND);
      expect(fired).toBeLessThan(seconds * TICKS_PER_SECOND + MISSION_EVALUATION_TICKS + 1);
    }
    expect(new Set(fireTicks).size).toBeGreaterThan(1); // the draw actually varies with the seed
  });

  it('with minSeconds draws once over [minSeconds, n] seconds, both ends included', () => {
    const minSeconds = 10;
    const seconds = minSeconds + 1;
    const drawn = new Set<number | undefined>();
    for (let seed = 1; seed <= 20; seed++) {
      const sim = missionSim([mission({ goals: [{ opcode: 'RandomTimeGone', seconds, minSeconds }] })], seed);
      sim.run(LOAD_PASS);
      drawn.add(records(sim)[0]?.randomSeconds[0]);
    }
    expect([...drawn].sort()).toEqual([minSeconds, seconds]);

    const exact = missionSim([
      mission({ goals: [{ opcode: 'RandomTimeGone', seconds: minSeconds, minSeconds }] }),
    ]);
    const fired = runUntil(exact, 2000, (s) => records(s)[0]?.active === false);
    expect(fired).toBeGreaterThanOrEqual(minSeconds * TICKS_PER_SECOND);
    expect(fired).toBeLessThan(minSeconds * TICKS_PER_SECOND + MISSION_EVALUATION_TICKS + 1);
  });

  it('fires at once for a span too short to draw from', () => {
    const sim = missionSim([mission({ goals: [{ opcode: 'RandomTimeGone', seconds: 1 }] })]);
    sim.run(LOAD_PASS);
    expect(records(sim)[0]?.active).toBe(false);
  });

  it('draws again on every check once the span has passed but the mission has not fired', () => {
    // The span is cleared the moment it elapses, not when the mission fires, so a goal held back by
    // a second goal keeps redrawing - and keeps consuming the shared generator. The original clears
    // its cache on the same edge.
    const sim = missionSim([
      mission({
        goals: [
          { opcode: 'RandomTimeGone', seconds: 4 },
          { opcode: 'IfMissionIsActive', missionIndex: 1 },
        ],
      }),
      mission({ active: false }),
    ]);
    sim.run(PASS_TICKS * 4);
    expect(records(sim)[0]?.active).toBe(true); // the second goal never held, so it never fired
    const drawn = new Set<number>();
    for (let pass = 0; pass < 6; pass++) {
      sim.run(MISSION_EVALUATION_TICKS);
      drawn.add(records(sim)[0]?.randomSeconds[0] ?? -1);
    }
    // Cleared on every pass because the span is long past; a latched draw would hold one value.
    expect([...drawn]).toEqual([0]);
  });

  it('draws again on the next activation', () => {
    const sim = missionSim([
      mission({
        goals: [{ opcode: 'RandomTimeGone', seconds: 40 }],
        results: [{ opcode: 'ActivateMission', missionIndex: 0 }],
      }),
    ]);
    const first = runUntil(sim, 2000, (s) => records(s)[0]?.randomSeconds[0] === 0);
    // Cleared as it fired, and the mission re-activated itself, so the next pass draws a fresh span.
    const second = runUntil(sim, 2000, (s) => records(s)[0]?.randomSeconds[0] === 0 && s.tick > first);
    expect(second).toBeGreaterThan(first);
  });
});

/** A goal this world cannot judge: its map carries no landscape catalog. */
const UNKNOWN_GOAL: MissionGoalOp = { opcode: 'IsAnyLandscapeOnPoint', point: POINT };

describe('a goal the world cannot judge', () => {
  it('reports it once per mission and treats the goal as not held', () => {
    const sim = missionSim([
      mission({
        goals: [UNKNOWN_GOAL],
        results: [{ opcode: 'Exit' }],
      }),
    ]);
    sim.run(LOAD_PASS);
    expect(eventsOfKind(sim, 'missionUnsupported')).toEqual([
      { kind: 'missionUnsupported', mission: 0, opcode: UNKNOWN_GOAL.opcode },
    ]);
    expect(records(sim)[0]?.active).toBe(true);
    sim.run(PASS_TICKS);
    expect(eventsOfKind(sim, 'missionUnsupported')).toEqual([]);
  });
});

describe('unavailable goal verdicts', () => {
  const unknown = UNKNOWN_GOAL;
  const falseGoal: MissionGoalOp = { opcode: 'IfMissionIsActive', missionIndex: 999 };

  it.each([
    [SUCCESSFUL_IF.none, [unknown], false],
    [SUCCESSFUL_IF.any, [unknown, TRUE_GOAL], true],
    [SUCCESSFUL_IF.half, [unknown, TRUE_GOAL], true],
    [SUCCESSFUL_IF.all, [unknown, TRUE_GOAL], false],
  ])('only fires a rule when its known goals establish success (%s)', (successfullIf, goals, fires) => {
    const sim = missionSim([mission({ successfullIf, goals, results: [{ opcode: 'Exit' }] })]);
    sim.run(LOAD_PASS);
    expect(eventsOfKind(sim, 'missionExit')).toHaveLength(fires ? 1 : 0);
    expect(records(sim)[0]?.unknownGoals).toEqual([0]);
  });

  it('propagates an unavailable CheckMission through negation', () => {
    const sim = missionSim([
      mission({ active: false, goals: [unknown] }),
      mission({ successfullIf: SUCCESSFUL_IF.none, goals: [{ opcode: 'CheckMission', missionIndex: 0 }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim)[1]?.active).toBe(true);
    expect(records(sim)[1]?.unknownGoals).toEqual([0]);
  });

  it('allows negating a certainly false probe with an unavailable conjunct', () => {
    const sim = missionSim([
      mission({ active: false, goals: [unknown, falseGoal] }),
      mission({ successfullIf: SUCCESSFUL_IF.none, goals: [{ opcode: 'CheckMission', missionIndex: 0 }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim)[1]?.active).toBe(false);
    expect(records(sim)[1]?.unknownGoals).toBeUndefined();
  });

  it('preserves an unavailable stored verdict through IsMissionDone and save/restore', () => {
    const definitions = [
      mission({ goals: [unknown], results: [] }),
      mission({ goals: [TRUE_GOAL], results: [{ opcode: 'DeactivateMission', missionIndex: 0 }] }),
      mission({ successfullIf: SUCCESSFUL_IF.none, goals: [{ opcode: 'IsMissionDone', missionIndex: 0 }] }),
    ];
    const sim = missionSim(definitions);
    sim.run(LOAD_PASS);
    expect(records(sim)[2]?.active).toBe(true);
    const save = parseSaveGame(JSON.parse(JSON.stringify(exportSaveGame(sim))));
    const restored = restoreSimulation(save, {
      content: testContent(),
      missions: { missions: definitions },
    });
    sim.run(PASS_TICKS);
    restored.run(PASS_TICKS);
    expect(records(restored)[2]?.active).toBe(true);
    expect(restored.hashState()).toBe(sim.hashState());
  });

  it('does not turn a recursive probe into success by negation', () => {
    const sim = missionSim([
      mission({
        successfullIf: SUCCESSFUL_IF.none,
        goals: [{ opcode: 'CheckMission', missionIndex: 0 }],
      }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim)[0]?.active).toBe(true);
    expect(records(sim)[0]?.unknownGoals).toEqual([0]);
  });
});

describe('a negated goal', () => {
  it('holds where its own test fails and fails where it holds', () => {
    const sim = missionSim([
      mission({ goals: [{ opcode: 'False', negated: true }], results: [{ opcode: 'Exit' }] }),
      mission({ goals: [{ ...TRUE_GOAL, negated: true }], results: [{ opcode: 'Exit' }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim).map((record) => record.active)).toEqual([false, true]);
  });

  it('leaves an unknown answer unknown, so no rule turns it into success', () => {
    const sim = missionSim([
      mission({ successfullIf: SUCCESSFUL_IF.any, goals: [{ ...UNKNOWN_GOAL, negated: true }] }),
      mission({ successfullIf: SUCCESSFUL_IF.none, goals: [{ ...UNKNOWN_GOAL, negated: true }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(records(sim).map((record) => [record.active, record.unknownGoals])).toEqual([
      [true, [0]],
      [true, [0]],
    ]);
  });

  it('keeps its judging effects: a negated random time still draws its span', () => {
    const sim = missionSim([mission({ goals: [{ opcode: 'RandomTimeGone', seconds: 60, negated: true }] })]);
    sim.run(LOAD_PASS);
    expect(records(sim)[0]?.randomSeconds[0]).toBeGreaterThan(0);
  });
});
