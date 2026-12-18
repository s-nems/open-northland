import {
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { FrostBlows, Health, ScriptedLook, Settler, VisualScale } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import { CIVILIST_JOB } from '../../../../src/systems/lifecycle/ageclass.js';
import type { MissionPass } from '../../../../src/systems/missions/pass.js';
import {
  dressScriptedHumans,
  setScriptedHumansFrostBlows,
  setScriptedHumansHitpoints,
  setScriptedHumansScale,
} from '../../../../src/systems/missions/results/body.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import { enableMissions, firingMission, MAP_NODES, POINT, SOLDIER, scriptedSim, spawn } from '../support.js';

const GROUP = 61;
const OWNER = 0;
const POOL = 800;
const LARGE_PCT = 150;
const FULL_PCT = 100;
/** One tick places the fixture. */
const SETUP_TICKS = 1;

/** A soldier, a boy and a dead soldier in the group and a soldier outside it, in that order. */
function placed(): { readonly sim: Simulation; readonly people: Entity[] } {
  const sim = scriptedSim([], testContent());
  spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP });
  spawn(sim, { player: OWNER, job: CIVILIST_JOB, stage: 'child', missionId: GROUP });
  spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP });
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
    movedPlaces: [],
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

  it('takes the pool a counter holds as the line runs', () => {
    const sim = new Simulation({
      seed: 1,
      content: testContent(),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          firingMission([
            {
              opcode: 'SetHumansHitpoints',
              humanId: GROUP,
              hitpoints: 0,
              live: { hitpoints: { kind: 'counter', counter: 0 } },
            },
          ]),
        ],
        counters: [POOL],
      },
    });
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP });
    sim.run(SETUP_TICKS);
    const [soldier] = sim.world.query(Settler);
    if (soldier === undefined) throw new Error('unplaced');
    enableMissions(sim);
    sim.step();
    expect(sim.world.get(soldier, Health)).toEqual({ hitpoints: POOL, max: POOL });
  });

  it('takes a pool or a size past the bounds of a placed person as the nearest bound', () => {
    const { sim, people } = placed();
    const [soldier] = people;
    if (soldier === undefined) throw new Error('unplaced');
    const pool = (hitpoints: number): number => {
      setScriptedHumansHitpoints(passOf(sim), GROUP, hitpoints);
      return sim.world.get(soldier, Health).max;
    };
    const size = (pct: number): number | undefined => {
      setScriptedHumansScale(passOf(sim), GROUP, pct);
      return sim.world.tryGet(soldier, VisualScale)?.pct;
    };
    expect([pool(-POOL), pool(PLACED_HITPOINTS_MAX + POOL)]).toEqual([
      PLACED_HITPOINTS_MIN,
      PLACED_HITPOINTS_MAX,
    ]);
    expect([size(0), size(PLACED_SCALE_MAX_PCT + LARGE_PCT)]).toEqual([
      PLACED_SCALE_MIN_PCT,
      PLACED_SCALE_MAX_PCT,
    ]);
  });

  it("gives the group's living members frost blows, and takes them away", () => {
    const { sim, people } = placed();
    const chilling = () => people.map((e) => sim.world.has(e, FrostBlows));
    setScriptedHumansFrostBlows(passOf(sim), GROUP, true);
    expect(chilling()).toEqual([true, true, false, false]);
    setScriptedHumansFrostBlows(passOf(sim), GROUP, false);
    expect(chilling()).toEqual([false, false, false, false]);
  });

  it("dresses the group's living members wherever they stand, then gives them their own look back", () => {
    const { sim, people } = placed();
    const far = { hx: POINT.hx + 8, hy: POINT.hy };
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP, at: far });
    sim.run(SETUP_TICKS);
    const all = [...sim.world.query(Settler)].sort((a, b) => a - b);
    const distant = all.find((e) => !people.includes(e));
    if (distant === undefined) throw new Error('unplaced');
    sim.world.add(distant, ScriptedLook, { recipes: ['grizzuold'] });
    const looks = () => [...people, distant].map((e) => sim.world.tryGet(e, ScriptedLook)?.recipes ?? null);
    const ghost = ['ghost', 'vik_woman_pow'];
    dressScriptedHumans(passOf(sim), GROUP, ghost);
    // The soldier, the boy and the distant member; the dead man and the outsider are not.
    expect(looks()).toEqual([ghost, ghost, null, null, ghost]);
    dressScriptedHumans(passOf(sim), GROUP, []);
    expect(looks()).toEqual([null, null, null, null, null]);
  });
});
