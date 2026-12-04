import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Health, Settler, VisualScale } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { CHILD_MALE } from '../../../../src/systems/lifecycle/ageclass.js';
import type { MissionPass } from '../../../../src/systems/missions/pass.js';
import {
  setScriptedHumansHitpoints,
  setScriptedHumansScale,
} from '../../../../src/systems/missions/results/body.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { SOLDIER, scriptedSim, spawn } from '../support.js';

const GROUP = 61;
const OWNER = 0;
const POOL = 800;
const LARGE_PCT = 150;
const FULL_PCT = 100;
/** One tick places the fixture. */
const SETUP_TICKS = 1;

/** The fixture with a boy's stage, which the shared one lists none of. */
function content() {
  const base = testContent();
  return parseContentSet({
    ...base,
    jobs: [...base.jobs, { typeId: CHILD_MALE, id: 'child_male', allowedAtomics: [], forbiddenAtomics: [] }],
  });
}

/** A soldier, a boy and a dead soldier in the group and a soldier outside it, in that order. */
function placed(): { readonly sim: Simulation; readonly people: Entity[] } {
  const sim = scriptedSim([], content());
  for (const job of [SOLDIER, CHILD_MALE, SOLDIER]) spawn(sim, { player: OWNER, job, missionId: GROUP });
  spawn(sim, { player: OWNER, job: SOLDIER });
  sim.run(SETUP_TICKS);
  const people = [...sim.world.query(Settler)].sort((a, b) => a - b);
  const dead = people[2];
  if (dead === undefined) throw new Error('unplaced');
  sim.world.mut(dead, Health).hitpoints = 0;
  return { sim, people };
}

function passOf(sim: Simulation): MissionPass {
  return {
    world: sim.world,
    ctx: ctxOf(sim),
    script: { missions: [] },
    records: [],
    counters: [],
    clock: 0,
    report: () => {},
    reportFailed: () => {},
    checking: new Set(),
    halted: false,
  };
}

describe('a body of their own', () => {
  it("gives the group's living grown members a filled pool of their own, and nobody else", () => {
    const { sim, people } = placed();
    const before = people.map((e) => ({ ...sim.world.get(e, Health) }));
    const [soldier] = people;
    if (soldier === undefined) throw new Error('unplaced');
    sim.world.mut(soldier, Health).hitpoints = 1;
    setScriptedHumansHitpoints(passOf(sim), GROUP, POOL);
    expect(sim.world.get(soldier, Health)).toEqual({ hitpoints: POOL, max: POOL });
    // The boy keeps his stage's pool, the dead man stays dead, the outsider is untouched.
    expect(people.slice(1).map((e) => sim.world.get(e, Health))).toEqual(before.slice(1));
  });

  it("draws the group's living grown members at the size, full size taking their own size away", () => {
    const { sim, people } = placed();
    const scaled = () => people.map((e) => sim.world.tryGet(e, VisualScale)?.pct ?? null);
    setScriptedHumansScale(passOf(sim), GROUP, LARGE_PCT);
    expect(scaled()).toEqual([LARGE_PCT, null, null, null]);
    setScriptedHumansScale(passOf(sim), GROUP, FULL_PCT);
    expect(scaled()).toEqual([null, null, null, null]);
  });
});
