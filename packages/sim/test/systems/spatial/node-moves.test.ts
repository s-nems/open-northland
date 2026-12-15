import { describe, expect, it } from 'vitest';
import { PathFollow, PathRoute, Position, pathFollowRecord } from '../../../src/components/index.js';
import { type Fixed, fx, ONE, ZERO } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { World } from '../../../src/ecs/world.js';
import { nodeOfPosition, nodeWorldX, positionOfNode, positionXOfWorld } from '../../../src/nav/halfcell.js';
import type { NodeId } from '../../../src/nav/terrain/index.js';
import {
  heldMoverNode,
  mutFollowKeepingNode,
  mutWalkerPosition,
  type NodeMoveFeed,
  watchNodeMoves,
} from '../../../src/systems/spatial/node-moves.js';

/** An east step far short of a half-cell node's width, so it never leaves the node's centre column. */
const SUB_NODE_STEP = fx.div(ONE, fx.fromInt(16));

const drained = (feed: NodeMoveFeed): Entity[] => {
  const out: Entity[] = [];
  feed.drain((e) => out.push(e));
  return out;
};

function placeAt(world: World, e: Entity, hx: number, hy: number): void {
  const at = positionOfNode(hx, hy);
  const p = world.mut(e, Position);
  p.x = at.x;
  p.y = at.y;
}

describe('watchNodeMoves', () => {
  it('names an entity when its node changes, not for a step inside the node', () => {
    const world = new World();
    const walker = world.create();
    world.add(walker, Position, positionOfNode(4, 2));
    const feed = watchNodeMoves(world);

    world.mut(walker, Position).x = fx.add(world.get(walker, Position).x, SUB_NODE_STEP);
    expect(drained(feed)).toEqual([]);

    placeAt(world, walker, 5, 2);
    expect(drained(feed)).toEqual([walker]);
    expect(world.verifyCaches()).toEqual([]);
  });

  it('serves the held node only until a write to the entity awaits the next pass', () => {
    const world = new World();
    const walker = world.create();
    world.add(walker, Position, positionOfNode(4, 2));
    const feed = watchNodeMoves(world);

    placeAt(world, walker, 5, 2);
    expect({ ...heldMoverNode(world, walker) }).toEqual({ hx: 5, hy: 2 });
    drained(feed);
    expect({ ...heldMoverNode(world, walker) }).toEqual({ hx: 5, hy: 2 });
    placeAt(world, walker, 6, 2);
    expect({ ...heldMoverNode(world, walker) }).toEqual({ hx: 6, hy: 2 });
  });

  it('gives every subscriber the changes since its own last drain', () => {
    const world = new World();
    const walker = world.create();
    world.add(walker, Position, positionOfNode(4, 2));
    const early = watchNodeMoves(world);
    const late = watchNodeMoves(world);

    placeAt(world, walker, 5, 2);
    expect(drained(early)).toEqual([walker]);
    placeAt(world, walker, 6, 2);
    expect(drained(late)).toEqual([walker]);
    expect(drained(early)).toEqual([walker]);
  });

  it('follows a Position re-added elsewhere, so a step back onto the old node is still named', () => {
    const world = new World();
    const walker = world.create();
    world.add(walker, Position, positionOfNode(4, 2));
    const feed = watchNodeMoves(world);

    world.remove(walker, Position);
    world.add(walker, Position, positionOfNode(10, 2));
    drained(feed);
    placeAt(world, walker, 4, 2);
    expect(drained(feed)).toEqual([walker]);
  });

  it("hears a walker's step only when it moves the walker's node, reading a column step by its stops", () => {
    const world = new World();
    const walker = world.create();
    // A column step from (6, 2) to (6, 4) of a lattice 16 nodes wide, passing the row it skips at half
    // progress.
    const width = 16;
    const nodeOn = (hx: number, hy: number): NodeId => (hy * width + hx) as NodeId;
    const from = nodeOn(6, 2);
    const to = nodeOn(6, 4);
    const fromAt = positionOfNode(6, 2);
    const toAt = positionOfNode(6, 4);
    world.add(walker, Position, { ...fromAt });
    world.add(walker, PathRoute, { width, nodes: [from, to, nodeOn(6, 6)] });
    world.add(walker, PathFollow, pathFollowRecord({ index: 1, legElapsed: 0, legCost: 0 }));
    const feed = watchNodeMoves(world);
    const positions = world.watchChanges([], [Position]);
    const stepTo = (y: Fixed, push: Fixed): void => {
      const was = { ...world.get(walker, Position) };
      const p = { x: positionXOfWorld(fx.add(nodeWorldX(6, 2), push), y), y };
      const moved = mutWalkerPosition(world, walker, was, p, width, from, to);
      moved.x = p.x;
      moved.y = p.y;
    };
    const span = fx.sub(toAt.y, fromAt.y);

    // Held east off the line short of the skipped row, where the position alone reads that row.
    const short = fx.add(fromAt.y, fx.div(fx.mul(span, fx.fromInt(15)), fx.fromInt(32)));
    stepTo(short, fx.div(ONE, fx.fromInt(32)));
    expect(nodeOfPosition(world.get(walker, Position).x, short).hy).toBe(3);
    expect(drained(feed)).toEqual([]);
    expect(positions.pending).toBe(true);
    expect(world.mutationPending(walker)).toBe(true);
    expect(world.verifyCaches()).toEqual([]);

    stepTo(fx.add(fromAt.y, fx.div(fx.mul(span, fx.fromInt(17)), fx.fromInt(32))), ZERO);
    expect(drained(feed)).toEqual([walker]);
    expect(world.verifyCaches()).toEqual([]);

    // On the stop, advancing onto the next column step leaves the node as it is.
    stepTo(toAt.y, ZERO);
    expect(world.get(walker, Position)).toEqual(toAt);
    mutFollowKeepingNode(world, walker, true).index += 1;
    expect(drained(feed)).toEqual([]);
    expect(world.verifyCaches()).toEqual([]);
  });

  it('reports a node the shared pass missed', () => {
    const world = new World();
    const walker = world.create();
    world.add(walker, Position, positionOfNode(4, 2));
    watchNodeMoves(world);
    expect(world.verifyCaches()).toEqual([]);

    // A write past `mut`, which no feed hears.
    const unlogged = world.get(walker, Position) as { x: Fixed; y: Fixed };
    unlogged.y = positionOfNode(4, 6).y;
    expect(world.verifyCaches()).toContain(`nodeMoves holds a stale node for entity ${walker}`);
  });
});
