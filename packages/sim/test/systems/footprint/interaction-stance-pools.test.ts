import { describe, expect, it, vi } from 'vitest';
import { Position, ResourceFootprint } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { positionOfNode } from '../../../src/index.js';
import type { NodeId } from '../../../src/nav/terrain/index.js';
import {
  forEachResourceStanceBound,
  resourceStanceCells,
  resourceWorkCell,
} from '../../../src/systems/footprint/interaction.js';
import { footprintCellsOf } from '../../../src/systems/footprint/resource-footprint-cells.js';
import {
  stampResourceFootprint,
  unstampResourceFootprint,
} from '../../../src/systems/footprint/resources.js';
import { RouteRegions } from '../../../src/systems/footprint/route-regions.js';
import { nearestCell } from '../../../src/systems/spatial/metric.js';
import { STONE, STONE_ATOMIC } from './resource-footprint/content.js';
import { ctxOf, mappedSim, placeResource, terrainOf } from './resource-footprint/support.js';

describe('interaction stance pools', () => {
  it('lists a resource stance pool inside its static stance bound under any overlay', () => {
    const sim = mappedSim();
    const terrain = terrainOf(sim);
    const resource = placeResource(sim, STONE, STONE_ATOMIC, 8, 4);
    const bound = new Set<NodeId>();
    forEachResourceStanceBound(sim.world, terrain, resource, (cell) => bound.add(cell));
    const insideBound = () =>
      resourceStanceCells(sim.world, ctxOf(sim), terrain, resource).every((cell) => bound.has(cell));
    expect(resourceStanceCells(sim.world, ctxOf(sim), terrain, resource).length).toBeGreaterThan(0);
    expect(insideBound()).toBe(true);
    for (const [x, y] of [
      [7, 4],
      [9, 4],
      [8, 3],
      [8, 5],
    ] as const) {
      placeResource(sim, STONE, STONE_ATOMIC, x, y);
      expect(insideBound()).toBe(true);
    }
  });
});

describe('stance validation work', () => {
  it('re-derives a pool after its resource leaves and is stamped elsewhere, across another terrain read', () => {
    const sim = mappedSim();
    const terrain = terrainOf(sim);
    const target = placeResource(sim, STONE, STONE_ATOMIC, 8, 4);
    const other = mappedSim();
    resourceStanceCells(sim.world, ctxOf(other), terrainOf(other), target);
    const held = resourceStanceCells(sim.world, ctxOf(sim), terrain, target);
    const before = [...held];
    unstampResourceFootprint(sim.world, target);
    sim.world.remove(target, Position);
    expect(sim.world.verifyCaches()).toEqual([]);
    sim.world.add(target, Position, positionOfNode(10, 4));
    expect(stampResourceFootprint(sim.world, sim.content, target, STONE)).toBe(true);
    const moved = resourceStanceCells(sim.world, ctxOf(sim), terrain, target);
    expect(moved).not.toBe(held);
    expect(moved).not.toEqual(before);
    expect(held).toEqual(before);
    expect(sim.world.verifyCaches()).toEqual([]);
  });
});

describe('stance pick', () => {
  const FROMS: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [16, 8],
    [8, 0],
    [3, 7],
    [12, 4],
  ];

  function spreadStone(): { sim: ReturnType<typeof mappedSim>; resource: Entity; pool: readonly NodeId[] } {
    const sim = mappedSim();
    const resource = placeResource(sim, STONE, STONE_ATOMIC, 8, 4);
    sim.world.add(resource, ResourceFootprint, {
      ...footprintCellsOf(sim.world, resource),
      work: [
        { dx: 4, dy: 0 },
        { dx: -4, dy: 0 },
        { dx: 2, dy: -2 },
        { dx: -2, dy: 2 },
        { dx: 0, dy: -4 },
      ],
    });
    const pool = resourceStanceCells(sim.world, ctxOf(sim), terrainOf(sim), resource);
    expect(pool.length).toBeGreaterThan(3);
    return { sim, resource, pool };
  }

  it('works the nearest stance cell of the pool from every side', () => {
    const { sim, resource, pool } = spreadStone();
    const terrain = terrainOf(sim);
    for (const [x, y] of FROMS) {
      const from = terrain.nodeAt(x, y);
      expect(resourceWorkCell(sim.world, ctxOf(sim), terrain, resource, from)).toBe(
        nearestCell(terrain, pool, from),
      );
    }
  });

  it('still skips a sealed nearest cell for the next nearest open one', () => {
    const { sim, resource, pool } = spreadStone();
    const terrain = terrainOf(sim);
    const from = terrain.nodeAt(16, 8);
    const sealed = nearestCell(terrain, pool, from);
    const pocketed = vi
      .spyOn(RouteRegions.prototype, 'pocketed')
      .mockImplementation((cell) => cell === sealed);
    const unroutable = vi.spyOn(RouteRegions.prototype, 'unroutable').mockReturnValue(true);
    try {
      const open = nearestCell(terrain, pool, from, (cell) => cell !== sealed);
      expect(open).not.toBeNull();
      expect(resourceWorkCell(sim.world, ctxOf(sim), terrain, resource, from)).toBe(open);
    } finally {
      pocketed.mockRestore();
      unroutable.mockRestore();
    }
  });
});
