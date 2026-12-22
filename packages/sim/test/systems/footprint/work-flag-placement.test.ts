import { describe, expect, it } from 'vitest';
import type { Simulation } from '../../../src/index.js';
import type { NodeId } from '../../../src/nav/terrain/index.js';
import { nearestWorkFlagPlacement, workFlagPlacementBlocks } from '../../../src/systems/index.js';
import { placing } from '../../fixtures/buildings.js';
import { ctxOf } from '../../fixtures/context.js';
import { HUT, mappedSim, terrainOf, VIKING } from './building-placement/support.js';

/** The HUT's anchor in every placement fixture - body (5,5)+(6,5), door (4,5). */
const ANCHOR = { x: 5, y: 5 };

/** The uncapped whole-map scan `nearestWorkFlagPlacement`'s ring search replaced - the reference its
 *  `(distance, then lowest node id)` winner must match byte-identically. */
function linearReference(sim: Simulation, from: NodeId): NodeId | null {
  const terrain = terrainOf(sim);
  const origin = terrain.coordsOf(from);
  const blocked = workFlagPlacementBlocks(sim.world, sim.content, terrain);
  let best: NodeId | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let y = 0; y < terrain.height; y++) {
    for (let x = 0; x < terrain.width; x++) {
      const candidate = terrain.nodeAt(x, y);
      if (!terrain.isWalkable(candidate) || blocked.has(candidate)) continue;
      const distance = Math.abs(x - origin.x) + Math.abs(y - origin.y);
      if (distance < bestDistance || (distance === bestDistance && (best === null || candidate < best))) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }
  return best;
}

describe('nearestWorkFlagPlacement', () => {
  it('picks the whole-map reference winner from every origin around a placed building', () => {
    const sim = mappedSim();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    const terrain = terrainOf(sim);
    for (let y = 0; y < terrain.height; y++) {
      for (let x = 0; x < terrain.width; x++) {
        const from = terrain.nodeAt(x, y);
        expect(nearestWorkFlagPlacement(sim.world, ctxOf(sim), terrain, from)).toBe(
          linearReference(sim, from),
        );
      }
    }
  });
});
