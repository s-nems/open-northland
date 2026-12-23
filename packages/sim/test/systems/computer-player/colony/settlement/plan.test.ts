import { describe, expect, it } from 'vitest';
import { Building } from '../../../../../src/components/index.js';
import {
  type HomesRead,
  homeStepDue,
  siteFree,
} from '../../../../../src/systems/computer-player/colony/settlement/plan.js';
import { minutesToTicks } from '../../../../../src/systems/computer-player/game-phase.js';
import {
  colonyBuildingsOf,
  colonyState,
  colonyWorld,
  mooredShip,
  SMALL_SHIP,
  stepUntil,
} from '../../../../fixtures/colony-islands.js';
import { FARM_TYPE } from '../../support.js';

const SITE_DUE_TICKS = minutesToTicks(2);
const SCOUT_DUE_TICKS = minutesToTicks(12);
const SECOND_SHIP_AT = { x: 90, y: 100 };
const FOUND_DUE_TICKS = minutesToTicks(16);
const FARM_ID = 'work_farm_00';
const LADDER_DUE_TICKS = minutesToTicks(14);

const read = (over: Partial<HomesRead>): HomesRead => ({
  homeless: 1,
  freeSlots: 0,
  fed: true,
  roomy: true,
  ahead: 0,
  ...over,
});

describe('a colony site', () => {
  it("goes up on its own kind's budget, so stuck homes hold back no workshop", () => {
    const homesStuck = { industry: 0, other: 2 };
    expect(siteFree('work_farm_00', homesStuck)).toBe(true);
    expect(siteFree('home_level_00', homesStuck)).toBe(false);
    const workshopsStuck = { industry: 2, other: 0 };
    expect(siteFree('work_joinery_03', workshopsStuck)).toBe(false);
    expect(siteFree('tower_00', workshopsStuck)).toBe(true);
  });
});

describe('a colony home', () => {
  it('rises for each family it cannot house, with no fixed number, while the colony is fed and roomy', () => {
    expect(homeStepDue(read({}))).toBe(true);
    expect(homeStepDue(read({ homeless: 9, freeSlots: 8 }))).toBe(true);
    expect(homeStepDue(read({ freeSlots: 1 }))).toBe(false);
    expect(homeStepDue(read({ fed: false }))).toBe(false);
    expect(homeStepDue(read({ roomy: false }))).toBe(false);
  });
});

describe('a running colony', () => {
  it('raises a farm on the colony once the fishers do not meet its hunger', () => {
    const sim = colonyWorld();
    stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
    mooredShip(sim);
    stepUntil(sim, SCOUT_DUE_TICKS, () => colonyState(sim)?.phase === 'fittingOut');
    mooredShip(sim, SMALL_SHIP, SECOND_SHIP_AT);
    const farmRow = (): boolean => colonyState(sim)?.builds.some((b) => b.building === FARM_ID) === true;
    expect(stepUntil(sim, FOUND_DUE_TICKS, () => colonyState(sim)?.phase === 'running')).toBe(true);
    expect(farmRow()).toBe(false);
    expect(stepUntil(sim, LADDER_DUE_TICKS, farmRow)).toBe(true);
    sim.step();
    const farm = colonyBuildingsOf(sim).find((e) => sim.world.get(e, Building).buildingType === FARM_TYPE);
    expect(farm).toBeDefined();
  });
});
