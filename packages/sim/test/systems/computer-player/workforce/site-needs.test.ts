import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Settler } from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import type { TerrainMap } from '../../../../src/nav/terrain/index.js';
import { baselessSignpostTarget } from '../../../../src/systems/computer-player/scout/index.js';
import type { SystemContext } from '../../../../src/systems/context.js';
import { heldGatherGood } from '../../../../src/systems/economy/gather-goods.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { grassNodeMap, roughNodeMap } from '../../../fixtures/terrain.js';
import {
  BUILDER,
  COLLECTOR,
  collectModule,
  ctxOf,
  MILL_TYPE,
  placeResources,
  SEAT,
  STOCK_TOP_TYPE,
  STOCK_TYPE,
  STONE,
  STONE_HARVEST,
  spawnMen,
  VIKING,
  WOOD,
  WOOD_HARVEST,
} from '../support.js';

/** The crew of a seat with no base, whose one mill site waits on goods. */

const SITE = { x: 30, y: 16 };
const WOOD_SPOT = { x: 24, y: 24, good: WOOD, harvest: WOOD_HARVEST };
const STONE_SPOT = { x: 36, y: 24, good: STONE, harvest: STONE_HARVEST };

function seatWithSite(
  men: number,
  who: number | undefined,
  spots: Parameters<typeof placeResources>[1],
  content: ContentSet = aiContent(),
  map: TerrainMap = grassNodeMap(96, 48),
): Simulation {
  const sim = new Simulation({ seed: 1, content, map });
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
  spawnMen(sim, men, who);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, MILL_TYPE, VIKING),
    ...SITE,
    owner: SEAT,
    underConstruction: true,
  });
  placeResources(sim, spots);
  sim.step();
  return sim;
}

function contextOf(sim: Simulation): SystemContext {
  return { ...ctxOf(sim), content: sim.content };
}

function decide(sim: Simulation): readonly Command[] {
  return collectModule.run(sim.world, contextOf(sim), SEAT);
}

function apply(sim: Simulation): void {
  for (const c of decide(sim)) sim.enqueueSetup(c);
  sim.step();
}

function jobs(sim: Simulation, job: number): Entity[] {
  return [...sim.world.query(Settler)].filter((e) => sim.world.get(e, Settler).jobType === job);
}

/** The mill's bill takes wood and stone. */
function stoneMillContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: base.buildings.map((b) =>
        b.typeId === MILL_TYPE
          ? { ...b, construction: [...b.construction, { goodType: STONE, amount: 2 }] }
          : b,
      ),
    }),
  );
}

/** The warehouses take stone and wait until the seat discovers it, which a living collector does. */
function lockedStoneContent(): ContentSet {
  const base = aiContent();
  const warehouses = [STOCK_TYPE, STOCK_TOP_TYPE];
  return parseContentSet(
    withLooks({
      ...base,
      buildings: base.buildings.map((b) =>
        warehouses.includes(b.typeId)
          ? { ...b, construction: [{ goodType: STONE, amount: 1 }, ...b.construction] }
          : b,
      ),
      tribes: base.tribes.map((t) =>
        t.typeId === VIKING
          ? {
              ...t,
              technology: { houses: warehouses.map((house) => ({ house, jobs: [], goods: [STONE] })) },
              jobEnables: [...t.jobEnables, { jobType: COLLECTOR, kind: 'good', targetId: STONE }],
            }
          : t,
      ),
    }),
  );
}

describe('the crew of a seat with no base', () => {
  it('keeps its builders while heaps in reach cover the site, and gathers once they do not', () => {
    const covered = seatWithSite(4, BUILDER, [WOOD_SPOT]);
    for (let i = 0; i < 2; i++)
      covered.enqueueSetup({ kind: 'dropGood', x: 32, y: 22, good: WOOD, amount: 1 });
    covered.step();
    expect(decide(covered).filter((c) => c.kind === 'setJob')).toEqual([]);

    const bare = seatWithSite(4, BUILDER, [WOOD_SPOT]);
    expect(decide(bare)).toContainEqual(expect.objectContaining({ kind: 'setJob', jobType: COLLECTOR }));
  });

  it('gives the one man short of the sites to their good before one the warehouse only unlocks by', () => {
    const sim = seatWithSite(2, BUILDER, [STONE_SPOT, WOOD_SPOT], lockedStoneContent());
    sim.enqueueSetup({ kind: 'setProfessionProgression', enabled: true });
    sim.step();
    apply(sim);
    const gatherers = jobs(sim, COLLECTOR);
    expect(gatherers.map((e) => heldGatherGood(sim.world, contextOf(sim), e))).toEqual([WOOD]);
    expect(jobs(sim, BUILDER)).toHaveLength(1);
  });

  it('takes one gatherer to build when it has no builder left, not all of them', () => {
    const sim = seatWithSite(3, BUILDER, [STONE_SPOT, WOOD_SPOT], stoneMillContent());
    apply(sim);
    expect(jobs(sim, COLLECTOR)).toHaveLength(2);
    for (const e of jobs(sim, BUILDER)) sim.world.destroy(e);
    sim.step();
    const ordered = new Set(decide(sim).flatMap((c) => ('entity' in c ? [c.entity] : [])));
    expect(ordered.size).toBe(1); // the other gatherer works on
    apply(sim);
    expect(jobs(sim, BUILDER)).toHaveLength(1);
    expect(jobs(sim, COLLECTOR)).toHaveLength(1);
  });

  it('has a lone man gather what the site lacks, then build', () => {
    const sim = seatWithSite(1, undefined, [WOOD_SPOT]);
    apply(sim);
    expect(jobs(sim, COLLECTOR)).toHaveLength(1);
    for (let i = 0; i < 2; i++) sim.enqueueSetup({ kind: 'dropGood', x: 32, y: 22, good: WOOD, amount: 1 });
    sim.step();
    apply(sim);
    expect(jobs(sim, BUILDER)).toHaveLength(1);
  });

  it('wants signposts to a deposit rough ground keeps from the builders, not to one on easy ground', () => {
    const spot = { x: SITE.x + 30, y: SITE.y, good: WOOD, harvest: WOOD_HARVEST };
    const target = (roughness: number) => {
      const sim = seatWithSite(
        4,
        BUILDER,
        [spot],
        aiContent(),
        roughNodeMap(96, 48, () => roughness),
      );
      sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
      sim.step();
      return baselessSignpostTarget(sim.world, contextOf(sim), SEAT);
    };
    expect(target(2)).toBeNull();
    expect(target(5)).not.toBeNull();
  });
});
