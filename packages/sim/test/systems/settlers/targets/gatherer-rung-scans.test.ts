import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { ResourceFootprintCell } from '../../../../src/components/index.js';
import { HarvestedBy, Position, Resource } from '../../../../src/components/index.js';
import { contentIndex } from '../../../../src/core/content-index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { type NodeId, positionOfNode, Simulation } from '../../../../src/index.js';
import { NO_WALK, type WalkLengths } from '../../../../src/nav/node-circle.js';
import { stampResourceFootprintData } from '../../../../src/systems/index.js';
import { playedIdentity } from '../../../../src/systems/readviews/index.js';
import { dropGroundPile } from '../../../../src/systems/settlers/atomics/effects/goods/piles.js';
import type { PlannerContext } from '../../../../src/systems/settlers/planner/context.js';
import {
  collectTargets,
  nearestCollectablePileFor,
  nearestHarvestableFor,
  nearestOwnDropFor,
} from '../../../../src/systems/settlers/targets/index.js';
import { GossipCandidates } from '../../../../src/systems/social/index.js';
import { collectSupplyTally } from '../../../../src/systems/stores/index.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { settlerAt } from '../../../fixtures/settler.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

/**
 * The gatherer rung's scans visit only candidates the seeker's trade can take: pile scans by the goods
 * the trade harvests, a bounded harvest scan by the job's harvest atomics, and the flag-radius scan skips
 * the work-cell resolve of an anchor that cannot reach the radius. Each still returns the full scan's
 * winner; the goldens pin that on the long runs.
 */

const VIKING = 1;
const WOODCUTTER = 1; // harvest atomic 24
const MINER = 5; // harvest atomic 25
const CIVILIST = 6; // no harvest atomic
const WOOD = 1;
const STONE = 4;
const CHOP = 24;
const MINE = 25;

function newSim(): Simulation {
  return new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(48, 32) });
}

function node(sim: Simulation, hx: number, hy: number): NodeId {
  if (sim.terrain === undefined) throw new Error('fixture map missing');
  return sim.terrain.nodeAt(hx, hy);
}

function planFor(sim: Simulation, jobType: number, hx: number, hy: number): PlannerContext {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('fixture map missing');
  const ctx = ctxOf(sim);
  const entity = settlerAt(sim, { jobType, tribe: VIKING, position: positionOfNode(hx, hy) });
  return {
    world: sim.world,
    ctx,
    terrain,
    entity,
    here: terrain.nodeAt(hx, hy),
    tribe: VIKING,
    jobType,
    identity: playedIdentity(VIKING, jobType),
    experience: new Map(),
    owner: undefined,
    limit: null,
    targets: collectTargets(sim.world, ctx, terrain),
    supply: collectSupplyTally(sim.world),
    gossipCandidates: new GossipCandidates(sim.world, sim.content),
  };
}

function pileAt(sim: Simulation, hx: number, hy: number, goodType: number): Entity {
  const at = positionOfNode(hx, hy);
  return dropGroundPile(sim.world, at.x, at.y, goodType, 1);
}

function resourceAt(
  sim: Simulation,
  hx: number,
  hy: number,
  goodType: number,
  harvestAtomic: number,
  work: readonly ResourceFootprintCell[] = [{ dx: 0, dy: 0 }],
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, hy));
  sim.world.add(e, Resource, { goodType, remaining: 3, harvestAtomic });
  stampResourceFootprintData(sim.world, e, { walk: [], build: [], work: [...work] });
  return e;
}

describe('pile scan', () => {
  it('a trade takes the nearest pile of a good it harvests', () => {
    const sim = newSim();
    pileAt(sim, 6, 10, WOOD); // nearer, but not the miner's good
    const stone = pileAt(sim, 12, 10, STONE);
    const plan = planFor(sim, MINER, 4, 10);

    expect(nearestCollectablePileFor(plan)?.pile).toBe(stone);
  });
});

describe('claimed piles', () => {
  it('a pile whose unit another settler walks to lift is passed over, an own drop included', () => {
    const sim = newSim();
    const near = pileAt(sim, 8, 10, STONE);
    const far = pileAt(sim, 14, 10, STONE);
    const plan = planFor(sim, MINER, 4, 10);
    sim.world.add(near, HarvestedBy, { by: plan.entity });
    const porter = settlerAt(sim, { jobType: CIVILIST, tribe: VIKING, position: positionOfNode(6, 10) });
    const fresh = { ...plan, targets: collectTargets(sim.world, plan.ctx, plan.terrain) };
    expect(nearestOwnDropFor(fresh)?.pile).toBe(near);

    fresh.supply.stampPickupClaim(porter, { source: near, goodType: STONE, amount: 1 });

    expect(nearestCollectablePileFor(fresh)?.pile).toBe(far);
    expect(nearestOwnDropFor(fresh)).toBeNull();
  });
});

describe('collector signpost stance boundary', () => {
  it('uses an alternate allowed stance without drawing from the random stream', () => {
    const sim = newSim();
    const tree = resourceAt(sim, 7, 1, WOOD, CHOP, [
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
    const plan = planFor(sim, WOODCUTTER, 1, 1);
    const far = node(sim, 8, 1);
    const confined = {
      ...plan,
      limit: { allowsNode: (cell: NodeId) => cell === far, bounds: { minX: 8, maxX: 8, minY: 1, maxY: 1 } },
    };
    const rng = sim.rng.getState();
    expect(nearestHarvestableFor(confined, confined.here)).toEqual({ entity: tree, cell: far, dist: 7 });
    expect(sim.rng.getState()).toEqual(rng);
  });
});

describe('harvest scan sources', () => {
  /** A deterministic LCG, so a failure replays. */
  function rng(seed: number): (n: number) => number {
    let s = seed >>> 0;
    return (n) => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s % n;
    };
  }

  const WIDE_W = 400;
  const WIDE_H = 300;
  const TREES = 260;
  const QUERIES = 100;
  /** Gate half-widths: a small gate is searched in its region box, a wide one in growing boxes. */
  const SMALL_GATE = { min: 20, span: 40 };
  const WIDE_GATE = { min: 150, span: 100 };
  const AREA_RADIUS = { min: 10, span: 60 };
  /** The made-up walk's longest length, and the share of nodes it leaves unreached or sends on a detour. */
  const WALK_MAX_STEPS = 94;
  const WALK_UNREACHED_ONE_IN = 6;
  const WALK_DETOUR_SPAN = 30;

  /** A walk from `from` whose lengths scatter over the hex distance, the least a walk can take, so a
   *  search that prunes by distance where the walk decides misses the full scan's winner. A length past
   *  the asked cap is not told, as the real walk's is not. */
  function walkFrom(from: NodeId): WalkLengths {
    const [hx, hy] = [from % WIDE_W, Math.floor(from / WIDE_W)];
    return {
      from,
      maxSteps: WALK_MAX_STEPS,
      stepsTo: (n, within = WALK_MAX_STEPS) => {
        if (n % WALK_UNREACHED_ONE_IN === 0) return NO_WALK;
        const direct = hexDistanceBetween(hx, hy, n % WIDE_W, Math.floor(n / WIDE_W));
        const steps = direct + ((n * 7919) % WALK_DETOUR_SPAN);
        return steps > Math.min(within, WALK_MAX_STEPS) ? NO_WALK : steps;
      },
    };
  }

  it.each([1])(
    'the growing-box, region-box and list searches pick the full scan winner (seed %i)',
    (seed) => {
      const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(WIDE_W, WIDE_H) });
      const roll = rng(seed);
      const offset = contentIndex(sim.content).maxResourceWorkOffset;
      const trees: Entity[] = [];
      for (let i = 0; i < TREES; i++) {
        const dx = roll(2 * offset + 1) - offset;
        const dy = (roll(2) === 0 ? 1 : -1) * roll(offset - Math.abs(dx) + 1);
        const x = offset + roll(WIDE_W - 2 * offset);
        const y = offset + roll(WIDE_H - 2 * offset);
        // Clusters and lone trees alike, so some searches end in the first box and some cross the map.
        const work = roll(3) === 0 ? [{ dx: 0, dy: 0 }] : [{ dx, dy }];
        trees.push(resourceAt(sim, x, y, roll(5) === 0 ? STONE : WOOD, roll(5) === 0 ? MINE : CHOP, work));
      }
      const base = planFor(sim, WOODCUTTER, 0, 0);
      for (let q = 0; q < QUERIES; q++) {
        const here = node(sim, roll(WIDE_W), roll(WIDE_H));
        // Sparse on odd queries, so their searches run past the first boxes.
        const exclude = new Set(trees.filter(() => (q % 2 === 0 ? roll(4) === 0 : roll(16) !== 0)));
        let plan: PlannerContext = { ...base, here };
        if (roll(3) === 0) {
          const [cx, cy] = [roll(WIDE_W), roll(WIDE_H)];
          const size = roll(2) === 0 ? SMALL_GATE : WIDE_GATE;
          const half = size.min + roll(size.span);
          const bounds = { minX: cx - half, maxX: cx + half, minY: cy - half, maxY: cy + half };
          const allowsNode = (cell: NodeId): boolean => {
            const x = cell % WIDE_W;
            const y = Math.floor(cell / WIDE_W);
            return x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY;
          };
          plan = { ...plan, limit: { bounds, allowsNode } };
        }
        const area =
          roll(4) === 0
            ? {
                center: node(sim, roll(WIDE_W), roll(WIDE_H)),
                radius: AREA_RADIUS.min + roll(AREA_RADIUS.span),
              }
            : undefined;
        // Ranked from the seeker or from the area's centre, as a flag is, and every third query by a walk
        // from there, so the same searches also run under the walk's order.
        const origin = area !== undefined && roll(2) === 0 ? area.center : here;
        const rank = q % 3 === 0 ? walkFrom(origin) : origin;
        const opts = { exclude, bound: area };
        const full = nearestHarvestableFor(plan, rank, { ...opts, diagnostic: { eligibleInArea: false } });
        expect(nearestHarvestableFor(plan, rank, opts), `query ${q}`).toEqual(full);
        expect(
          nearestHarvestableFor(plan, rank, { ...opts, candidates: plan.targets.resources }),
          `listed query ${q}`,
        ).toEqual(full);
      }
    },
  );
});
