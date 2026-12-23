import { describe, expect, it } from 'vitest';
import {
  aiControlEntity,
  GroundPlan,
  type GroundPlanState,
  type GroundPlot,
} from '../../../../../src/components/index.js';
import type { DeepReadonly } from '../../../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  restoreSimulation,
  type Simulation,
  serializeSaveGame,
} from '../../../../../src/index.js';
import type { TerrainGraph } from '../../../../../src/nav/terrain/index.js';
import { plottedNodes } from '../../../../../src/systems/computer-player/build-order/ground/plots.js';
import type { BuildOrderEntry } from '../../../../../src/systems/computer-player/index.js';
import { placedType, placing } from '../../../../fixtures/buildings.js';
import {
  BARRACKS_AND_HOME_END,
  BARRACKS_ZONE,
  content,
  contextOf,
  decide,
  HQ,
  island,
  islandMap,
  LONG_END,
  MILL_ZONE,
  settle,
} from '../../../../fixtures/island-strip.js';
import { BARRACKS_TYPE, placeResources, RESOURCE_SPOTS, SEAT, STOCK_TYPE, VIKING } from '../../support.js';

function planOf(sim: Simulation): DeepReadonly<GroundPlanState> {
  const carrier = aiControlEntity(sim.world, SEAT);
  const plan = carrier === null ? undefined : sim.world.tryGet(carrier, GroundPlan);
  if (plan === undefined) throw new Error('expected a ground plan');
  return plan;
}

const HELD = { kind: 'tick', tick: Number.MAX_SAFE_INTEGER } as const;
const HOMES: BuildOrderEntry = { kind: 'place', building: 'home_level_00', count: 2 };
const BARRACKS: BuildOrderEntry = { kind: 'place', building: 'barracks', count: 1 };
const HELD_BARRACKS: BuildOrderEntry = { ...BARRACKS, holdUntil: HELD };
const HELD_MILL: BuildOrderEntry = {
  kind: 'place',
  building: 'work_mill_00',
  count: 1,
  holdUntil: HELD,
};
/** A step whose zone a home-sized gap takes: it needs no plot. */
const HELD_WELL: BuildOrderEntry = { ...HELD_MILL, building: 'work_well_00' };

function terrainOf(sim: Simulation): TerrainGraph {
  if (sim.terrain === undefined) throw new Error('setup: a map');
  return sim.terrain;
}

/** A plot's anchor, by building. */
function plotAt(sim: Simulation, building: string): GroundPlot {
  const plot = planOf(sim).plots.find((held) => held.building === building);
  if (plot === undefined) throw new Error(`expected a plot of ${building}`);
  return { ...plot };
}

function placesBarracks(sim: Simulation, steps: readonly BuildOrderEntry[]): boolean {
  return decide(sim, steps).some(
    (c) => c.kind === 'placeBuilding' && placedType(sim.content, c) === BARRACKS_TYPE,
  );
}

describe('ground plan', () => {
  it('plots the steps too big for a home-sized gap, biggest first and apart, and no seat with room', () => {
    const sim = island(LONG_END);
    decide(sim, [HOMES, HELD_MILL, HELD_WELL, HELD_BARRACKS]);
    expect(planOf(sim).plots.map((plot) => plot.building)).toEqual(['barracks', 'work_mill_00']);
    expect(plottedNodes(sim.world, contextOf(sim), terrainOf(sim), SEAT)?.size).toBe(
      BARRACKS_ZONE.length + MILL_ZONE.length,
    );

    const roomy = island(LONG_END, []);
    decide(roomy, [HOMES, HELD_BARRACKS]);
    const carrier = aiControlEntity(roomy.world, SEAT);
    expect(carrier !== null && roomy.world.has(carrier, GroundPlan)).toBe(false);
  });

  it('keeps homes off the plot, and lets the plotted building stand and release it', () => {
    const order = [HOMES, HELD_BARRACKS];
    const sim = island(BARRACKS_AND_HOME_END);
    settle(sim, order);
    // The second home has no room and passes: the line still reaches the barracks.
    expect(placesBarracks(sim, [HOMES, BARRACKS])).toBe(true);
    settle(sim, [HOMES, BARRACKS]);
    expect(planOf(sim).plots).toEqual([]);

    const unplanned = island(BARRACKS_AND_HOME_END, []);
    settle(unplanned, order);
    expect(placesBarracks(unplanned, [HOMES, BARRACKS])).toBe(false);
  });

  it('moves a plot something came to block, and drops it where no ground is left', () => {
    const sim = island(LONG_END);
    decide(sim, [HELD_BARRACKS]);
    const before = plotAt(sim, 'barracks');
    const blockAt = { x: before.hx, y: before.hy };
    placeResources(sim, [{ ...RESOURCE_SPOTS.wood, ...blockAt }]);
    sim.step();
    decide(sim, [HELD_BARRACKS]);
    expect(plotAt(sim, 'barracks').hx).not.toBe(before.hx);

    const crowded = island(BARRACKS_AND_HOME_END);
    decide(crowded, [HELD_BARRACKS]);
    // Every barracks zone the strip holds covers this node.
    const STRIP_MIDDLE = { x: 26, y: HQ.y };
    crowded.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(crowded.content, STOCK_TYPE, VIKING),
      ...STRIP_MIDDLE,
      owner: SEAT + 1,
      force: true,
    });
    crowded.step();
    decide(crowded, [HELD_BARRACKS]);
    expect(planOf(crowded).plots).toEqual([]);
  });

  it('saves and restores the plan', () => {
    const sim = island(LONG_END);
    decide(sim, [HOMES, HELD_BARRACKS]);
    const plan = planOf(sim);
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim)))), {
      content,
      map: islandMap(LONG_END),
    });
    const carrier = aiControlEntity(restored.world, SEAT);
    expect(carrier === null ? undefined : restored.world.tryGet(carrier, GroundPlan)).toEqual(plan);
  });
});
