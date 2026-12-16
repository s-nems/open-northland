import { grassTerrain, resolveVikingBuilding } from '@open-northland/content/catalog/buildings';
import { BUILDING_HEADQUARTERS } from '@open-northland/content/catalog/ids/index';
import { JOB_COLLECTOR } from '@open-northland/content/catalog/jobs';
import type { Entity, Simulation } from '@open-northland/sim';
import { components, PRODUCTION_UNLIMITED, productionCountOf } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  assignmentPriority,
  buildingDef,
  placeBuiltSandboxBuilding,
  placeSandboxBuilding,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import { goodBySlug } from '../sandbox-queries.js';
import type { SceneDefinition } from '../types.js';

const MAP_W = 30;
const MAP_H = 18;
const HQ = { x: 14, y: 6 } as const;
/** Where the potter is hired and set to tiles. */
const FIRST_POTTERY = { x: 6, y: 6 } as const;
/** The higher tier he moves to straight from the first pottery. */
const SECOND_POTTERY = { x: 22, y: 6 } as const;
const POTTER = { x: 6, y: 12 } as const;
/** Long enough for the walk across and several batches. */
const RUN_TICKS = 6_000;
const INITIAL_ZOOM = 0.8;

const { Building, CompletedCycles, JobAssignment, ProductionCounters } = components;

const FIRST_POTTERY_TYPE = resolveVikingBuilding('work_pottery_01').typeId;
const SECOND_POTTERY_TYPE = resolveVikingBuilding('work_pottery_02').typeId;

function hire(sim: Simulation, settler: Entity, building: Entity, buildingType: number): void {
  const jobPriority = assignmentPriority(buildingDef(sim, buildingType)?.workers);
  sim.enqueueSetup({ kind: 'assignWorker', entity: settler, building, jobPriority });
}

function build(sim: Simulation): void {
  placeSandboxBuilding(sim, BUILDING_HEADQUARTERS, HQ.x, HQ.y, HUMAN_PLAYER, { fillStock: true });
  const first = placeBuiltSandboxBuilding(sim, FIRST_POTTERY_TYPE, FIRST_POTTERY.x, FIRST_POTTERY.y);
  const second = placeBuiltSandboxBuilding(sim, SECOND_POTTERY_TYPE, SECOND_POTTERY.x, SECOND_POTTERY.y);
  sim.world.add(second, CompletedCycles, { byGood: new Map() });
  const potter = spawnSettlerDirect(sim, JOB_COLLECTOR, POTTER.x, POTTER.y);
  // Every product is open to the potter, so only his production counters hold him to tiles.
  sim.enqueueSetup({ kind: 'setProfessionProgression', enabled: false });
  hire(sim, potter, first, FIRST_POTTERY_TYPE);
  sim.enqueueSetup({ kind: 'setProductionGoods', entity: potter, goods: [goodBySlug(sim, 'tile')] });
  hire(sim, potter, second, SECOND_POTTERY_TYPE);
}

function secondPottery(sim: Simulation): Entity | undefined {
  return [...sim.world.query(Building)].find(
    (e) => sim.world.get(e, Building).buildingType === SECOND_POTTERY_TYPE,
  );
}

function potterAt(sim: Simulation, pottery: Entity | undefined): Entity | undefined {
  if (pottery === undefined) return undefined;
  return [...sim.world.query(JobAssignment)].find(
    (e) => sim.world.get(e, JobAssignment).workplace === pottery,
  );
}

export const workshopTransferScene: SceneDefinition = {
  id: 'workshop-transfer',
  seed: 7,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  runTicks: RUN_TICKS,
  initialZoom: INITIAL_ZOOM,
  checks: [
    {
      label: 'the potter moved to the higher pottery still makes only tiles; its new product starts stopped',
      predicate: (sim) => {
        const potter = potterAt(sim, secondPottery(sim));
        if (potter === undefined) return false;
        const selection = sim.world.tryGet(potter, ProductionCounters);
        return (
          productionCountOf(selection, goodBySlug(sim, 'tile')) === PRODUCTION_UNLIMITED &&
          productionCountOf(selection, goodBySlug(sim, 'brick')) === 0 &&
          productionCountOf(selection, goodBySlug(sim, 'crockery')) === 0
        );
      },
    },
    {
      label: 'the higher pottery fired tiles and nothing else',
      predicate: (sim) => {
        const pottery = secondPottery(sim);
        const fired = pottery === undefined ? undefined : sim.world.tryGet(pottery, CompletedCycles)?.byGood;
        if (fired === undefined) return false;
        const tile = goodBySlug(sim, 'tile');
        return (fired.get(tile) ?? 0) > 0 && [...fired.keys()].every((good) => good === tile);
      },
    },
  ],
};
