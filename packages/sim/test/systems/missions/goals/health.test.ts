import { describe, expect, it } from 'vitest';
import { Building, Health, stampMissionId } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import type { MissionGoalOp } from '../../../../src/systems/missions/index.js';
import { createVehicle } from '../../../../src/systems/vehicles/index.js';
import { placing } from '../../../fixtures/buildings.js';
import { ctxOf } from '../../../fixtures/context.js';
import {
  goalMission,
  HUT,
  HUT_LARGE,
  holds,
  houseContent,
  POINT,
  runLoadPass,
  SOLDIER,
  scriptedSim,
  spawn,
  stamped,
  VIKING,
} from '../support.js';

const GROUP = 12;
const OTHER = 13;
const HALF_PCT = 50;
const WHOLE_PCT = 100;
/** One tick places the setup units. */
const PLACED = 1;
const HANDCART = 1;

function sim(goal: MissionGoalOp): Simulation {
  return scriptedSim([goalMission(goal)], houseContent());
}

/** Leave `e` with `pct` percent of its full hit points. */
function hurt(sim: Simulation, e: Entity, pct: number): void {
  const { max } = sim.world.get(e, Health);
  sim.world.mut(e, Health).hitpoints = Math.floor((max * pct) / WHOLE_PCT);
}

const people = (healthPct: number, comparison: 'atMost' | 'below' = 'atMost'): MissionGoalOp => ({
  opcode: 'HumansHealthAtMost',
  humanId: GROUP,
  healthPct,
  ...(comparison === 'below' ? { comparison } : {}),
});

describe('groupHealthAtMost', () => {
  it("holds while the group's weakest living member is at most the share, its edge included", () => {
    for (const [pct, held] of [
      [HALF_PCT, true],
      [HALF_PCT + 1, false],
    ] as const) {
      const world = sim(people(HALF_PCT));
      spawn(world, { player: 0, job: SOLDIER, missionId: GROUP });
      spawn(world, { player: 0, job: SOLDIER, missionId: GROUP, at: { hx: POINT.hx + 2, hy: POINT.hy } });
      spawn(world, { player: 0, job: SOLDIER, missionId: OTHER, at: { hx: POINT.hx + 4, hy: POINT.hy } });
      world.run(PLACED);
      const [weak] = [...world.world.query(Health)].filter((e) => e !== stamped(world, OTHER));
      if (weak === undefined) throw new Error('unplaced');
      hurt(world, weak, pct);
      hurt(world, stamped(world, OTHER), 1);
      runLoadPass(world);
      expect([pct, holds(world)]).toEqual([pct, held]);
    }
  });

  it('below its share holds strictly under it, so below the whole pool means any damage', () => {
    for (const [comparison, healthPct, pct, held] of [
      ['atMost', WHOLE_PCT, WHOLE_PCT, true],
      ['below', WHOLE_PCT, WHOLE_PCT, false],
      ['below', WHOLE_PCT, WHOLE_PCT - 1, true],
      ['below', HALF_PCT, HALF_PCT + 1, false],
      ['below', HALF_PCT, HALF_PCT - 1, true],
    ] as const) {
      const world = sim(people(healthPct, comparison));
      spawn(world, { player: 0, job: SOLDIER, missionId: GROUP });
      world.run(PLACED);
      hurt(world, stamped(world, GROUP), pct);
      runLoadPass(world);
      expect([comparison, healthPct, pct, holds(world)]).toEqual([comparison, healthPct, pct, held]);
    }
  });

  it('does not hold for an empty or a dead group', () => {
    const empty = sim(people(HALF_PCT));
    runLoadPass(empty);
    expect(holds(empty)).toBe(false);

    const dead = sim(people(HALF_PCT));
    spawn(dead, { player: 0, job: SOLDIER, missionId: GROUP });
    dead.run(PLACED);
    dead.world.mut(stamped(dead, GROUP), Health).hitpoints = 0;
    runLoadPass(dead);
    expect(holds(dead)).toBe(false);
  });

  it('reads a vehicles group and a buildings group, a rising foundation no member', () => {
    const vehicles = sim({ opcode: 'VehiclesHealthAtMost', vehicleId: GROUP, healthPct: HALF_PCT });
    const cart = createVehicle(vehicles.world, ctxOf(vehicles), {
      vehicleType: HANDCART,
      tribe: VIKING,
      owner: 0,
      x: POINT.hx,
      y: POINT.hy,
      missionId: GROUP,
    });
    if (cart === null) throw new Error('no cart');
    hurt(vehicles, cart, HALF_PCT);
    runLoadPass(vehicles);
    expect(holds(vehicles)).toBe(true);

    for (const [site, held] of [
      [false, true],
      [true, false],
    ] as const) {
      const houses = sim({ opcode: 'HousesHealthAtMost', objectId: GROUP, healthPct: HALF_PCT });
      houses.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(houses.content, site ? HUT : HUT_LARGE, VIKING),
        x: POINT.hx,
        y: POINT.hy,
        owner: 0,
        underConstruction: site,
      });
      houses.run(PLACED);
      const [house] = [...houses.world.query(Building, Health)];
      if (house === undefined) throw new Error('no house');
      stampMissionId(houses.world, house, GROUP);
      hurt(houses, house, HALF_PCT);
      runLoadPass(houses);
      expect([site, holds(houses)]).toEqual([site, held]);
    }
  });
});
