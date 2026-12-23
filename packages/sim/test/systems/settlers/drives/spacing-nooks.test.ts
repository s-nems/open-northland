import { describe, expect, it } from 'vitest';
import { Owner } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { positionOfNode, Simulation } from '../../../../src/index.js';
import { hexNeighboursOf } from '../../../../src/nav/halfcell.js';
import { hasOpenSide, nearestUnblockedNode } from '../../../../src/nav/nearest.js';
import type { NodeId, TerrainGraph } from '../../../../src/nav/terrain/index.js';
import { loiterCell, nearestFreeCell } from '../../../../src/systems/settlers/drives/spacing.js';
import { PlannerSpacing } from '../../../../src/systems/settlers/planner/spacing.js';
import { NodeBuckets } from '../../../../src/systems/spatial/nodes.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { settlerAt } from '../../../fixtures/settler.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

// Walls on five lattice sides of a one-node nook N whose sixth side is the blocked node S west of it. N is
// S's east neighbour, the first in the canonical order E, SE, SW, W, NW, NE, so every stand picker reaches
// N first from S and must reject it on its exit.

const MAP_NODES = 16;
const PLAYER = 0;
const WOODCUTTER = 1;
/** The blocked node the stack stands on and the nook's only neighbour not walled. */
const S = { x: 8, y: 8 } as const;
const NOOK = { x: S.x + 1, y: S.y } as const;
/** The walls closing the nook's other five sides. */
const NOOK_WALLS = hexNeighboursOf(NOOK.x, NOOK.y).filter(({ hx, hy }) => hx !== S.x || hy !== S.y);

interface Fixture {
  readonly sim: Simulation;
  readonly terrain: TerrainGraph;
  readonly blocked: ReadonlySet<NodeId>;
  readonly nook: NodeId;
  readonly from: NodeId;
}

function fixture(): Fixture {
  const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(MAP_NODES, MAP_NODES) });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('setup: terrain missing');
  const from = terrain.nodeAt(S.x, S.y);
  const blocked = new Set<NodeId>([from, ...NOOK_WALLS.map(({ hx, hy }) => terrain.nodeAt(hx, hy))]);
  return { sim, terrain, blocked, nook: terrain.nodeAt(NOOK.x, NOOK.y), from };
}

function ownedAt(sim: Simulation, x: number, y: number): Entity {
  const e = settlerAt(sim, { jobType: WOODCUTTER, position: positionOfNode(x, y) });
  sim.world.add(e, Owner, { player: PLAYER });
  return e;
}

function spacingOf(f: Fixture, settlers: readonly Entity[]): PlannerSpacing {
  return PlannerSpacing.overExplicit(
    f.sim.world,
    ctxOf(f.sim),
    f.terrain,
    new NodeBuckets(f.sim.world, settlers),
    f.blocked,
  );
}

describe('stands keep an exit', () => {
  it('never offers the nook as the nearest free cell, though the ring reaches it first', () => {
    const f = fixture();
    expect(f.terrain.neighbours(f.from)[0]).toBe(f.nook);
    const stand = nearestFreeCell(f.terrain, f.from, spacingOf(f, []), ownedAt(f.sim, S.x, S.y));
    expect(stand).not.toBeNull();
    expect(stand).not.toBe(f.nook);
    if (stand !== null) expect(hasOpenSide(f.terrain, stand, f.blocked)).toBe(true);
  });

  it('moves a loiterer already alone in the nook off it', () => {
    const f = fixture();
    const loiterer = ownedAt(f.sim, NOOK.x, NOOK.y);
    // The yard grows from the blocked anchor below the nook, so the nook is a yard cell.
    const stand = loiterCell(f.sim.world, f.terrain, loiterer, f.nook, f.from, spacingOf(f, [loiterer]));
    expect(stand).not.toBe(f.nook);
    expect(hasOpenSide(f.terrain, stand, f.blocked)).toBe(true);
  });

  it('lands a push off blocked ground beside the nook, never in it', () => {
    const f = fixture();
    const landing = nearestUnblockedNode(f.terrain, f.from, f.blocked);
    expect(landing).not.toBeNull();
    expect(landing).not.toBe(f.nook);
  });
});
