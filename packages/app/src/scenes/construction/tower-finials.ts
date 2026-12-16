import { grassTerrain, VIKING } from '@open-northland/content/catalog/buildings';
import { FRANK, SARACEN } from '@open-northland/content/catalog/civilizations';
import { BUILDING_WATCHTOWER } from '@open-northland/content/catalog/ids/index';
import { JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { components, type Entity, type Simulation, systems } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  ARMED,
  placeBuiltSandboxBuilding,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const { Building, Garrison } = components;

const MAP_W = 26;
const MAP_H = 14;
const TOWER_ROW = 8;
const ARCHER_ROW = 12;
/** Each civilization's tower twice, manned on the left and bare on the right. */
const TOWERS = [
  { tribe: FRANK, x: 4, manned: true },
  { tribe: FRANK, x: 9, manned: false },
  { tribe: SARACEN, x: 15, manned: true },
  { tribe: SARACEN, x: 20, manned: false },
] as const;
const RUN_TICKS = 300;

function build(sim: Simulation): void {
  for (const { tribe, x, manned } of TOWERS) {
    const tower = placeBuiltSandboxBuilding(sim, BUILDING_WATCHTOWER, x, TOWER_ROW, HUMAN_PLAYER, { tribe });
    if (!manned) continue;
    const archer = spawnSettlerDirect(sim, ARMED.shortBow, x, ARCHER_ROW);
    sim.enqueueSetup({ kind: 'assignWorker', entity: archer, building: tower, jobPriority: [JOB_SOLDIER] });
  }
}

/** How many of `tribe`'s towers an archer holds. */
function heldTowers(sim: Simulation, tribe: number): number {
  const posts = new Set<Entity>();
  for (const e of sim.world.query(Garrison)) posts.add(sim.world.get(e, Garrison).post);
  let held = 0;
  for (const e of sim.world.query(Building))
    if (systems.houseNationOf(sim.content, sim.world.get(e, Building)) === tribe && posts.has(e)) held++;
  return held;
}

/** The frank tower's pennant and the saracen tower's crescent give way to the garrison flag. */
export const towerFinialsScene: SceneDefinition = {
  id: 'tower-finials',
  seed: 12,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  graphicTribes: [VIKING, FRANK, SARACEN],
  initialZoom: 0.9,
  runTicks: RUN_TICKS,
  checks: [
    {
      label: 'an archer holds one tower of each civilization, the other stands bare',
      predicate: (sim) => heldTowers(sim, FRANK) === 1 && heldTowers(sim, SARACEN) === 1,
    },
  ],
};
