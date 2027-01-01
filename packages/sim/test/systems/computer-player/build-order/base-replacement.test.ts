import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { JobAssignment, Settler } from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Simulation } from '../../../../src/index.js';
import { buildOrderModule, DEFAULT_BUILD_ORDER } from '../../../../src/systems/computer-player/index.js';
import type { SystemContext } from '../../../../src/systems/context.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placedType } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  aiSim,
  BUILDER,
  COLLECTOR,
  collectModule,
  completeSites,
  ctxOf,
  entityOfBuilding,
  FARM_TYPE,
  FARMER,
  HQ_TYPE,
  placeResources,
  SEAT,
  STOCK_TOP_TYPE,
  STOCK_TYPE,
  spawnMen,
  UNARMED,
  VIKING,
  WOOD,
} from '../support.js';

/** A seat the map starts with people and no building. */

const module = buildOrderModule(DEFAULT_BUILD_ORDER);
const WHEAT = 90;
const WHEAT_HARVEST = 90;

/** The warehouses' bill takes a crop only the farm grows, as the shipped thatched roofs do. */
function cropContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [
        ...base.goods,
        {
          typeId: WHEAT,
          id: 'wheat',
          weight: 1,
          atomics: { harvest: WHEAT_HARVEST, cultivate: WHEAT_HARVEST + 1 },
        },
      ],
      buildings: base.buildings.map((b) => {
        if (b.typeId === FARM_TYPE) return { ...b, produces: [WHEAT] };
        if (b.typeId !== STOCK_TYPE && b.typeId !== STOCK_TOP_TYPE) return b;
        return { ...b, construction: [...b.construction, { goodType: WHEAT, amount: 1 }] };
      }),
    }),
  );
}

/** Content whose warehouses wait until the seat discovers wood, which a living collector does. */
function lockedContent(): ContentSet {
  const base = aiContent();
  const houses = [STOCK_TYPE, STOCK_TOP_TYPE].map((house) => ({ house, jobs: [], goods: [WOOD] }));
  return parseContentSet(
    withLooks({
      ...base,
      tribes: base.tribes.map((t) =>
        t.typeId === VIKING
          ? {
              ...t,
              technology: { houses },
              jobEnables: [...t.jobEnables, { jobType: COLLECTOR, kind: 'good', targetId: WOOD }],
            }
          : t,
      ),
    }),
  );
}

function contextOf(sim: Simulation): SystemContext {
  return { ...ctxOf(sim), content: sim.content };
}

function placements(sim: Simulation): Extract<Command, { kind: 'placeBuilding' }>[] {
  return [...module.run(sim.world, contextOf(sim), SEAT)].filter((c) => c.kind === 'placeBuilding');
}

function hires(sim: Simulation, jobType: number): Command[] {
  return [...collectModule.run(sim.world, contextOf(sim), SEAT)].filter(
    (c) => c.kind === 'setJob' && c.jobType === jobType,
  );
}

describe('the first base of a seat that starts with people alone', () => {
  it('raises a warehouse among its men and crews it', () => {
    const sim = aiSim();
    spawnMen(sim, 6);
    sim.step();
    const [warehouse, ...rest] = placements(sim);
    expect(rest).toEqual([]);
    expect(placedType(sim.content, warehouse)).toBe(STOCK_TOP_TYPE);
    expect(warehouse?.underConstruction).toBe(true);
    // Six men two nodes apart from (4, 4): their centroid is (9, 4).
    expect(Math.abs((warehouse?.x ?? 0) - 9) + Math.abs((warehouse?.y ?? 0) - 4)).toBeLessThanOrEqual(8);

    if (warehouse === undefined) return;
    sim.enqueueSetup(warehouse);
    sim.step();
    expect(hires(sim, BUILDER).length).toBeGreaterThan(0);
    expect(placements(sim)).toEqual([]);
  });

  it('spends a headquarters paper before it raises a warehouse', () => {
    const sim = aiSim();
    spawnMen(sim, 6);
    const paper = { kind: 'placeHouse', param: HQ_TYPE } as const;
    sim.enqueueSetup({ kind: 'grantPaper', player: SEAT, paper });
    sim.step();
    const [headquarters] = placements(sim);
    expect(placedType(sim.content, headquarters)).toBe(HQ_TYPE);
    expect(headquarters?.paper).toEqual(paper);
  });

  it('places nothing for a seat of soldiers', () => {
    const sim = aiSim();
    spawnMen(sim, 6, UNARMED);
    sim.step();
    expect(placements(sim)).toEqual([]);
  });

  it('puts men to the goods of a warehouse it may not raise yet', () => {
    const sim = aiSim(1, lockedContent());
    sim.enqueueSetup({ kind: 'setProfessionProgression', enabled: true });
    spawnMen(sim, 6);
    placeResources(sim);
    sim.step();
    expect(placements(sim)).toEqual([]);
    expect(hires(sim, COLLECTOR).length).toBeGreaterThan(0);
    expect(hires(sim, BUILDER)).toEqual([]);
  });

  it('raises the farm of a crop the warehouse takes first, and keeps its farmer until the crop is in', () => {
    const sim = aiSim(1, cropContent());
    spawnMen(sim, 6);
    sim.step();
    const [farm] = placements(sim);
    expect(placedType(sim.content, farm)).toBe(FARM_TYPE);
    if (farm === undefined) return;
    sim.enqueueSetup(farm);
    sim.step();
    completeSites(sim);
    sim.step();

    const [warehouse] = placements(sim);
    expect(placedType(sim.content, warehouse)).toBe(STOCK_TOP_TYPE);
    if (warehouse === undefined) return;
    sim.enqueueSetup(warehouse);
    sim.step();
    const house = entityOfBuilding(sim, FARM_TYPE);
    const farmers = () =>
      [...sim.world.query(Settler, JobAssignment)].filter(
        (e) =>
          sim.world.get(e, JobAssignment).workplace === house && sim.world.get(e, Settler).jobType === FARMER,
      );
    for (let round = 0; round < 3; round++) {
      for (const c of collectModule.run(sim.world, contextOf(sim), SEAT)) sim.enqueueSetup(c);
      sim.step();
      expect(farmers()).toHaveLength(1);
    }
  });
});
