import { hexDistanceBetween, type MapAiTask } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, COMPUTER_MODULE_IDS, type ComputerModuleEnables } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import type { Simulation } from '../../../src/index.js';
import { AI_HANDLER_ROUND_TICKS } from '../../../src/systems/ai-shared/cadence.js';
import { isBuilt, ownedBuildings } from '../../../src/systems/ai-shared/seat-roster.js';
import { razeBuilding } from '../../../src/systems/lifecycle/cleanup.js';
import { placedType } from '../../fixtures/buildings.js';
import { ctxOf } from '../../fixtures/context.js';
import {
  CIVILIST,
  CONDITION_ALWAYS,
  nodeOf,
  placeBuilt,
  planSim,
  programOf,
  SEAT,
  seatRow,
  spawnMen,
} from '../../fixtures/map-ai-seat.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

const MAP = 128;
const HQ_TYPE = 1;
const HOME_TYPE = 2;
const HQ = { x: 40, y: 40 };
const AREA = { x: 60, y: 46, range: 10 };
/** The seat's whole computer player off: the plan's town pass staffs its sites and holds its stores. */
const PLAN_ONLY: Partial<ComputerModuleEnables> = Object.fromEntries(
  COMPUTER_MODULE_IDS.map((id) => [id, false]),
);
/** An area wide enough that a remembered home at its far side stands farther from its centre than the
 *  rebuild radius, and that home. */
const WIDE_RANGE = 30;
const FAR_IN_AREA = { x: 60, y: 70 };
/** The seat's turn its plan first finds the home gone: one its build task checks the area on and its
 *  rebuild pass skips, so the build task orders first. */
const RAZE_TURN = 10;
/** Long enough after the home stands again for each pass to have run a few times more. */
const AFTER_TICKS = 20 * AI_HANDLER_ROUND_TICKS;
/** Ample time for the plan to order a site and its builders to raise it. */
const BUILD_LIMIT_TICKS = 12000;

const buildHomes = (count: number, range = AREA.range): MapAiTask => ({
  kind: 'buildHouse',
  priority: 1,
  condition: CONDITION_ALWAYS,
  houseType: HOME_TYPE,
  x: AREA.x,
  y: AREA.y,
  range,
  count,
});

function homesInArea(sim: Simulation): Entity[] {
  return ownedBuildings(sim.world, SEAT).filter((e) => {
    if (sim.world.get(e, Building).buildingType !== HOME_TYPE) return false;
    const at = nodeOf(sim, e);
    return hexDistanceBetween(at.hx, at.hy, AREA.x, AREA.y) < AREA.range;
  });
}

function seatTown(task: MapAiTask): Simulation {
  const sim = planSim(grassNodeMap(MAP, MAP), seatRow([task]), undefined, PLAN_ONLY);
  placeBuilt(sim, HQ_TYPE, HQ, SEAT);
  spawnMen(sim, 4, { x: HQ.x, y: HQ.y + 10 }, SEAT, CIVILIST);
  return sim;
}

function runUntil(sim: Simulation, done: () => boolean): boolean {
  for (let tick = 0; tick < BUILD_LIMIT_TICKS && !done(); tick++) sim.step();
  return done();
}

describe('ai program - buildHouse', () => {
  it('raises the ordered building inside its area and orders it again once it is razed', () => {
    const sim = seatTown(buildHomes(1));
    expect(runUntil(sim, () => homesInArea(sim).some((e) => isBuilt(sim.world, e)))).toBe(true);
    const [home] = homesInArea(sim);
    if (home === undefined) throw new Error('no home stands in the area');
    expect(homesInArea(sim)).toHaveLength(1);
    razeBuilding(sim.world, ctxOf(sim), home);
    expect(homesInArea(sim)).toHaveLength(0);
    expect(runUntil(sim, () => homesInArea(sim).length > 0)).toBe(true);
    expect(homesInArea(sim)).toHaveLength(1);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('keeps a remembered building of its line inside its area alone, never raised twice', () => {
    const sim = planSim(grassNodeMap(MAP, MAP), seatRow([buildHomes(1, WIDE_RANGE)]), undefined, PLAN_ONLY);
    placeBuilt(sim, HQ_TYPE, HQ, SEAT);
    const remembered = placeBuilt(sim, HOME_TYPE, FAR_IN_AREA, SEAT);
    spawnMen(sim, 4, { x: HQ.x, y: HQ.y + 10 }, SEAT, CIVILIST);
    sim.run(RAZE_TURN * AI_HANDLER_ROUND_TICKS - sim.tick);
    expect(programOf(sim).houses.some((house) => placedType(sim.content, house) === HOME_TYPE)).toBe(true);
    razeBuilding(sim.world, ctxOf(sim), remembered);
    const homes = () =>
      ownedBuildings(sim.world, SEAT).filter((e) => sim.world.get(e, Building).buildingType === HOME_TYPE);
    expect(runUntil(sim, () => homes().some((e) => isBuilt(sim.world, e)))).toBe(true);
    sim.run(AFTER_TICKS);
    expect(homes()).toHaveLength(1);
  });

  it('orders as many sites as its count lacks, apart from each other', () => {
    const sim = seatTown(buildHomes(2));
    expect(runUntil(sim, () => homesInArea(sim).length > 0)).toBe(true);
    sim.step();
    expect(homesInArea(sim)).toHaveLength(2);
  });
});
