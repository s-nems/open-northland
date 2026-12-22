import { describe, expect, it } from 'vitest';
import * as components from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Rng, Simulation } from '../../../src/index.js';
import { positionOfNode } from '../../../src/nav/halfcell.js';
import { nearestLiveResource } from '../../../src/systems/computer-player/live-resources.js';
import { anchorOnlyFootprint, stampResourceFootprintData } from '../../../src/systems/index.js';
import { canonicalResources, resourcesNearNode } from '../../../src/systems/spatial/resources.js';
import { testContent } from '../../fixtures/content.js';

/**
 * The resource REGION index (`systems/spatial/resources.ts`) - the golden-rule-6 fix that lets a flag-bound
 * gatherer's `nearestHarvestableFor` scan read only the nodes near its flag instead of every resource
 * on a decoded map (~17k). Correctness contract pinned here: the query is a SUPERSET of the anchors
 * within the reach box, returned ascending-id (the canonical first-wins order the nearest-pick
 * comparator depends on), and the index refreshes when a resource is created or destroyed (the
 * Resource store generation). The winner-parity itself is covered by the flag-bound gatherer suite +
 * the golden slice (both run through the indexed path).
 */

const { Position, Resource } = components;

function newSim(): Simulation {
  return new Simulation({ seed: 1, content: testContent() });
}

/** A bare resource node anchored at half-cell node (hx, hy) - the fixture idiom (no footprint). */
function nodeAt(sim: Simulation, hx: number, hy: number) {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, hy));
  sim.world.add(e, Resource, { goodType: 1, remaining: 3, harvestAtomic: 24 });
  stampResourceFootprintData(sim.world, e, anchorOnlyFootprint());
  return e;
}

describe('resourcesNearNode (the flag-bound scan index)', () => {
  it('returns exactly the anchors within the reach box, ascending-id, across region borders', () => {
    const sim = newSim();
    const far = nodeAt(sim, 2, 2); // outside the box
    const b = nodeAt(sim, 31, 31); // inside - one side of the 32-node region border
    const c = nodeAt(sim, 33, 33); // inside - the other side of the border
    const beyond = nodeAt(sim, 60, 60); // outside
    const near = resourcesNearNode(sim.world, 32, 32, 5);
    expect(near).toEqual([b, c]); // ascending id, both border-straddling nodes present
    expect(near).not.toContain(far);
    expect(near).not.toContain(beyond);
  });

  it('stays exact when reads interleave with plants and fells (the mid-dispatch pattern)', () => {
    const sim = newSim();
    // The atomic-dispatch interleave the ticket measured: sow (create) and fell (destroy) between
    // reads of the same index - each read must cost a delta replay, never a wrong answer.
    const standing: ReturnType<typeof nodeAt>[] = [];
    for (let i = 0; i < 20; i++) {
      const planted = nodeAt(sim, 10 + i, 10);
      standing.push(planted);
      expect(resourcesNearNode(sim.world, 10 + i, 10, 0)).toEqual([planted]);
      if (i % 2 === 1) {
        const felled = standing.shift();
        if (felled !== undefined) {
          sim.world.destroy(felled);
          expect(canonicalResources(sim.world)).toEqual(standing);
        }
      }
    }
    expect(canonicalResources(sim.world)).toEqual(standing);
    expect(sim.world.verifyCaches()).toEqual([]);
  });
});

describe('resourceBoxHoldsAll (the dry-map stop of the expanding searches)', () => {
  it.each([
    {
      label: 'a map-sized span: misses, corner hits and a box that holds every region',
      span: 480,
      nodes: 30,
    },
    { label: 'a crowded patch: many nodes tie on distance', span: 24, nodes: 60 },
    { label: 'a sparse span past the box cap: the whole-good fold', span: 3000, nodes: 8 },
  ])("picks the reference scan's winner over $label", ({ span: SPAN, nodes: NODES }) => {
    const TRIALS = 40;
    const QUERIES = 10;
    const GOODS = 3;
    const rng = new Rng(7);
    for (let trial = 0; trial < TRIALS; trial++) {
      const sim = newSim();
      const nodes: { e: Entity; hx: number; hy: number }[] = [];
      for (let i = 0; i < NODES; i++) {
        const e = sim.world.create();
        const hx = rng.int(SPAN);
        const hy = rng.int(SPAN);
        sim.world.add(e, Position, positionOfNode(hx, hy));
        sim.world.add(e, Resource, { goodType: rng.int(GOODS), remaining: rng.int(2), harvestAtomic: 24 });
        stampResourceFootprintData(sim.world, e, anchorOnlyFootprint());
        nodes.push({ e, hx, hy });
      }
      const odd = (e: Entity): boolean => e % 2 === 1;
      for (let q = 0; q < QUERIES; q++) {
        const from = { hx: rng.int(SPAN), hy: rng.int(SPAN) };
        const good = rng.int(GOODS + 1); // one good no node carries
        for (const workable of [undefined, odd]) {
          let best: Entity | null = null;
          let bestDistance = Number.POSITIVE_INFINITY;
          for (const { e, hx, hy } of nodes) {
            const r = sim.world.get(e, Resource);
            if (r.goodType !== good || r.remaining <= 0 || (workable !== undefined && !workable(e))) continue;
            const distance = Math.abs(hx - from.hx) + Math.abs(hy - from.hy);
            if (distance < bestDistance) {
              best = e;
              bestDistance = distance;
            }
          }
          expect(nearestLiveResource(sim.world, good, from, workable)).toBe(best);
        }
      }
    }
  });
});
