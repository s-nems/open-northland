import { describe, expect, it } from 'vitest';
import { Building, Position } from '../../../src/components/index.js';
import { fx } from '../../../src/core/fixed.js';
import { positionOfNode, type Simulation } from '../../../src/index.js';
import { placementGridRebuilds } from '../../../src/systems/footprint/placement/blocker-grid.js';
import { canPlaceBuilding } from '../../../src/systems/index.js';
import { placing, retypeHouse, standingHouse, typeHouse } from '../../fixtures/buildings.js';
import {
  ctxOf,
  HQ,
  HUT,
  mappedSim,
  referenceCanPlace,
  terrainOf,
  VIKING,
} from './building-placement/support.js';

/**
 * The placement grid is maintained incrementally against the blocker stores' membership journals, so a
 * blocker that appears or leaves must land in the counts without a map-wide re-stamp: an overlapping
 * blocker's removal must leave the node blocked, both removals must free it, and an in-place tier swap
 * must move the cells. The oracle is the independent `referenceCanPlace` derive plus the registered
 * `verifyCaches` verifier, which re-stamps the whole map and compares count for count.
 */

/** Anchors around the mutation sites, every one of them far enough from the map edge to place. */
const ANCHORS = [4, 5, 6, 7, 8, 9].flatMap((y) => [4, 5, 6, 7, 8, 9].map((x) => ({ x, y })));

function canPlaceHut(sim: Simulation, x: number, y: number): boolean {
  return canPlaceBuilding(sim.world, ctxOf(sim), terrainOf(sim), typeHouse(sim.content, HUT), x, y);
}

/** Every anchor answers what a from-scratch derive answers, and the grid verifier agrees with a full
 *  re-stamp. */
function expectFreshAnswers(sim: Simulation, step: string): void {
  const terrain = terrainOf(sim);
  const live = ANCHORS.map(({ x, y }) => canPlaceHut(sim, x, y));
  const reference = ANCHORS.map(({ x, y }) => referenceCanPlace(sim, terrain, HUT, x, y));
  expect(live, step).toEqual(reference);
  expect(sim.world.verifyCaches(), step).toEqual([]);
}

describe('placement blocker grid incremental state', () => {
  it('tracks a placed building, an in-place type swap and a destroy through the journals', () => {
    const sim = mappedSim();
    expectFreshAnswers(sim, 'empty map');
    const rebuilds = placementGridRebuilds(sim.world);

    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HUT, VIKING), x: 5, y: 8 });
    sim.step();
    expect(canPlaceHut(sim, 5, 8)).toBe(false); // its own reserved ring
    expectFreshAnswers(sim, 'a hut placed through the command seam');

    // The tier-adoption write: an in-place `buildingType` swap, invisible to the membership journals.
    // HQ is footprint-less (anchor-only), HUT carries a body and a margin ring, so the swap moves cells.
    const site = sim.world.create();
    sim.world.add(site, Position, positionOfNode(9, 4));
    sim.world.add(site, Building, {
      ...standingHouse(sim.content, HQ, VIKING),
      built: fx.fromInt(1),
      level: 0,
    });
    expectFreshAnswers(sim, 'a footprint-less building');
    retypeHouse(sim.content, sim.world.mut(site, Building), HUT);
    expectFreshAnswers(sim, 'the same building swapped to a footprinted type');

    // A swap and a destroy inside one catch-up window: the replay must converge on the final state.
    retypeHouse(sim.content, sim.world.mut(site, Building), HQ);
    sim.world.destroy(site);
    expectFreshAnswers(sim, 'swapped and destroyed between reads');

    expect(placementGridRebuilds(sim.world)).toBe(rebuilds);
  });
});
