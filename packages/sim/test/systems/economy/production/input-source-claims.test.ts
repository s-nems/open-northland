import { describe, expect, it } from 'vitest';
import { PickupClaim, PlayerOrder, SupplyRun } from '../../../../src/components/index.js';
import { Simulation } from '../../../../src/index.js';
import { plannerSystem } from '../../../../src/systems/index.js';
import { clearNavState } from '../../../../src/systems/movement/nav-state.js';
import { testContent } from '../../../fixtures/content.js';
import {
  buildingAt,
  CARPENTER,
  ctxOf,
  grassMap,
  HEADQUARTERS,
  SAWMILL,
  settlerAt,
  WOOD,
} from './producer-supply/support.js';

/**
 * A producer fetching a missing input passes over a source whose units of it are all claimed by settlers
 * already walking there, and takes it again once that claim is released. The claim steers the choice only.
 */

const STRIP_WIDTH = 14;
const NEAR_STORE_X = 6;
const FAR_STORE_X = 12;

function twoMillsSharingWood() {
  const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(STRIP_WIDTH, 1) });
  const firstMill = buildingAt(sim, SAWMILL, 0, 0);
  const secondMill = buildingAt(sim, SAWMILL, 3, 0);
  const near = buildingAt(sim, HEADQUARTERS, NEAR_STORE_X, 0, [[WOOD, 1]]);
  const far = buildingAt(sim, HEADQUARTERS, FAR_STORE_X, 0, [[WOOD, 1]]);
  // Planned first: the lower id.
  const first = settlerAt(sim, 0, 0, CARPENTER, firstMill);
  const second = settlerAt(sim, 3, 0, CARPENTER, secondMill);
  return { sim, first, second, near, far };
}

describe('workshop input fetch honours pickup claims', () => {
  it('frees the near unit once the first walker is diverted by an order', () => {
    const { sim, first, second, near, far } = twoMillsSharingWood();
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(second, PickupClaim).source).toBe(far);
    sim.world.add(first, PlayerOrder, {});
    // The second worker reaches a re-plan point, so it chooses its source again.
    clearNavState(sim.world, second);
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(first, PickupClaim)).toBe(false);
    expect(sim.world.has(first, SupplyRun)).toBe(false);
    expect(sim.world.get(second, PickupClaim).source).toBe(near);
  });
});
