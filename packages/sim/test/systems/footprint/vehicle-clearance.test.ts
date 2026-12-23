import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Position, ResourceFootprint } from '../../../src/components/index.js';
import { fx, ONE, positionOfNode, Simulation } from '../../../src/index.js';
import { ClearanceField } from '../../../src/nav/clearance.js';
import type { NodeId } from '../../../src/nav/terrain/index.js';
import { dynamicBlockOverlay } from '../../../src/systems/footprint/blocked.js';
import { vehicleClearance } from '../../../src/systems/footprint/vehicle-clearance.js';
import { retypeHouse, standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/**
 * The vehicle free-size classes over the ground walk-block: a construction site's progress is a Building
 * value write that moves no cell, so the memo keeps its classes without walking every building, while a
 * type swap in place still re-derives the region around the building.
 */

const BLOCK_TYPE = 30; // walk-blocks its anchor node
const OPEN_TYPE = 31; // no walk-block
const VIKING = 1;
const SITE_AT = { hx: 10, hy: 6 };

function siteSim(): Simulation {
  const content = parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [{ typeId: 0, id: 'none' }],
      jobs: [{ typeId: 0, id: 'idle' }],
      landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
      buildings: [
        { typeId: BLOCK_TYPE, id: 'block', kind: 'storage', footprint: { blocked: [{ dx: 0, dy: 0 }] } },
        { typeId: OPEN_TYPE, id: 'open', kind: 'storage' },
      ],
    }),
  );
  return new Simulation({ seed: 1, content, map: grassNodeMap(24, 12) });
}

describe('vehicleClearance', () => {
  it('keeps its classes through construction progress and follows a type swap', () => {
    const sim = siteSim();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const site = sim.world.create();
    sim.world.add(site, Position, positionOfNode(SITE_AT.hx, SITE_AT.hy));
    sim.world.add(site, Building, {
      ...standingHouse(sim.content, BLOCK_TYPE, VIKING),
      built: fx.fromInt(0),
      level: 0,
    });
    const node = terrain.nodeAt(SITE_AT.hx, SITE_AT.hy);
    expect(vehicleClearance(sim.world, ctxOf(sim), terrain).classOf(node)).toBe(0);

    sim.world.mut(site, Building).built = ONE;
    expect(vehicleClearance(sim.world, ctxOf(sim), terrain).classOf(node)).toBe(0);

    retypeHouse(sim.content, sim.world.mut(site, Building), OPEN_TYPE);
    expect(vehicleClearance(sim.world, ctxOf(sim), terrain).classOf(node)).toBeGreaterThan(0);
    expect(sim.world.verifyCaches()).toEqual([]);
  });
});

function resourceFootprint(dx = 0) {
  return { walk: [{ dx, dy: 0 }], build: [], work: [] };
}

function expectFreshClearance(sim: Simulation): void {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('map missing');
  const overlay = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
  const fresh = new ClearanceField(
    terrain,
    (node) => (terrain.isWalkable(node) || terrain.isWater(node)) && !overlay.has(node),
  );
  const held = vehicleClearance(sim.world, ctxOf(sim), terrain);
  for (let index = 0; index < terrain.nodeCount; index++) {
    const node = index as NodeId;
    expect(held.classOf(node)).toBe(fresh.classOf(node));
  }
  expect(sim.world.verifyCaches()).toEqual([]);
}

describe('vehicle resource changes', () => {
  it('updates old and new cells while retaining overlapping blockers', () => {
    const sim = siteSim();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const first = sim.world.create();
    const second = sim.world.create();
    for (const entity of [first, second]) {
      sim.world.add(entity, Position, positionOfNode(10, 6));
      sim.world.add(entity, ResourceFootprint, resourceFootprint());
    }
    const field = vehicleClearance(sim.world, ctxOf(sim), terrain);
    sim.world.remove(first, ResourceFootprint);
    sim.world.add(first, ResourceFootprint, resourceFootprint(2));
    expect(vehicleClearance(sim.world, ctxOf(sim), terrain)).toBe(field);
    expect(field.classOf(terrain.nodeAt(10, 6))).toBe(0);
    expect(field.classOf(terrain.nodeAt(12, 6))).toBe(0);
    expectFreshClearance(sim);
    sim.world.remove(second, ResourceFootprint);
    expect(vehicleClearance(sim.world, ctxOf(sim), terrain)).toBe(field);
    expect(field.classOf(terrain.nodeAt(10, 6))).toBeGreaterThan(0);
    expectFreshClearance(sim);
  });
});
