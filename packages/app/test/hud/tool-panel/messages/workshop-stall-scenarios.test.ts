import { grassTerrain } from '@open-northland/content/catalog/buildings';
import {
  BUILDING_BAKERY,
  BUILDING_HEADQUARTERS,
  GOOD_BREAD,
} from '@open-northland/content/catalog/ids/index';
import { JOB_COLLECTOR } from '@open-northland/content/catalog/jobs';
import { components, type Entity, type Simulation, systems } from '@open-northland/sim';
import {
  placeBuiltSandboxBuilding,
  spawnSandboxSettler,
  spawnWorkersAtDoor,
} from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { createSceneSim } from '../../../../src/scenes/index.js';
import type { SceneWorld } from '../../../../src/scenes/types.js';
import { watchStalls } from '../../../support/stall-watch.js';

/** The bakery's bread shelf, full from the start. */
const BAKERY_SHELF = 20;

/** The bakeries' spots. */
const BAKERIES_AT = [
  { x: 12, y: 10 },
  { x: 12, y: 18 },
] as const;

/** Staffed bakeries with a full bread shelf beside a headquarters with every slot full. */
function fullHeadquarters(): { scene: SceneWorld; headquarters: () => number } {
  let headquarters = -1;
  return {
    headquarters: () => headquarters,
    scene: {
      seed: 7,
      terrain: grassTerrain(40, 24),
      build: (sim) => {
        spawnSandboxSettler(sim, JOB_COLLECTOR, 2, 2);
        const hq = placeBuiltSandboxBuilding(sim, BUILDING_HEADQUARTERS, 24, 10);
        headquarters = hq;
        const slots = sim.content.buildings.find((b) => b.typeId === BUILDING_HEADQUARTERS)?.stock ?? [];
        const shelf = sim.world.mut(hq, components.Stockpile).amounts;
        for (const slot of slots) shelf.set(slot.goodType, slot.capacity);
        for (const at of BAKERIES_AT) {
          const bakery = placeBuiltSandboxBuilding(sim, BUILDING_BAKERY, at.x, at.y);
          sim.world.mut(bakery, components.Stockpile).amounts.set(GOOD_BREAD, BAKERY_SHELF);
          spawnWorkersAtDoor(sim, bakery, 1);
        }
      },
    },
  };
}

/** Sweeps until the bakery has stood the stall grace with its shelf full and nowhere to take bread: the
 *  baker's first loaves go out before its shelf stays full. */
const STALL_FORMED_SWEEPS = 150;

/** The workers posted at the scene's buildings of `type`, ascending. */
function hiresOf(sim: Simulation, type: number): Entity[] {
  return [...sim.world.query(components.JobAssignment)]
    .filter((e) => {
      const workplace = sim.world.get(e, components.JobAssignment).workplace;
      return sim.world.get(workplace, components.Building)?.buildingType === type;
    })
    .sort((a, b) => a - b);
}

/** The food a storehouse banks bread as. */
function storedBread(sim: Simulation): number {
  return systems.edibleGoodFormOf(sim.content, GOOD_BREAD);
}

describe('storage-full notes over real runs', () => {
  it('speaks for both bakeries once no store takes bread, and retires once the headquarters has room or no limit', () => {
    const { scene, headquarters } = fullHeadquarters();
    const sim = createSceneSim(scene);
    sim.run(2);
    const watch = watchStalls(sim);
    const blocked = watch.run(STALL_FORMED_SWEEPS);
    expect(blocked.storageFull.map((m) => m.goodType)).toEqual([storedBread(sim)]);
    const bakers = hiresOf(sim, BUILDING_BAKERY);
    expect(bakers).toHaveLength(BAKERIES_AT.length);
    expect([...blocked.noted].sort((a, b) => a - b)).toEqual(bakers);
    // The bakers stand for want of a store, which the stall note would name; it leaves that to this note.
    for (const baker of bakers) {
      expect(sim.workStatus(baker)).toMatchObject({
        kind: 'outputFull',
        outputs: [{ goodType: GOOD_BREAD, destination: 'none' }],
      });
    }
    expect(blocked.raised).toEqual([]);
    expect(blocked.standing).toEqual([]);
    // A store its map leaves without a stock limit is never full.
    sim.world.add(headquarters() as Entity, components.UnlimitedStock, {});
    expect(watch.run(1).storageFull).toEqual([]);
    sim.world.remove(headquarters() as Entity, components.UnlimitedStock);
    sim.world.mut(headquarters() as Entity, components.Stockpile).amounts.set(storedBread(sim), 0);
    expect(watch.run(1).storageFull).toEqual([]);
  });
});
