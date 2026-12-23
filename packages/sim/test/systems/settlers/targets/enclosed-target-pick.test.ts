import type { FootprintCell } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  CurrentAtomic,
  GroundDrop,
  Position,
  Resource,
  Stockpile,
  Stranded,
  UnreachableGoals,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { positionOfNode, type Simulation } from '../../../../src/index.js';
import { HEX_NEIGHBOUR_OFFSETS } from '../../../../src/nav/halfcell.js';
import { stampResourceFootprintData } from '../../../../src/systems/index.js';
import { ownedWoodcutter, sim, woodAt } from '../../conflict/orders/support.js';

/**
 * The route-aware harvest pick: a clear-but-enclosed node must never win, however many enclosed
 * nodes there are. The failed-goal memo alone could not hold this line - with more enclosed cells
 * than memo entries the pick cycled through them forever (the soaked iron-collector stall this
 * guards against) - so the assertions demand the pick avoids the pocket WITHOUT a single route
 * failure, not that it recovers after some.
 */

/** A walk-blocking wall entity anchored at half-cell NODE (x, y) with the given cell offsets. */
function wallAt(s: Simulation, x: number, y: number, offsets: readonly FootprintCell[]): Entity {
  const e = s.world.create();
  s.world.add(e, Position, positionOfNode(x, y));
  // Fresh cells: a component never holds a shared constant's objects.
  stampResourceFootprintData(s.world, e, {
    walk: offsets.map(({ dx, dy }) => ({ dx, dy })),
    build: [],
    work: [],
  });
  return e;
}

function harvestedResource(s: Simulation, e: Entity): Entity | null {
  const atomic = s.world.tryGet(e, CurrentAtomic);
  return atomic?.effect.kind === 'harvest' ? atomic.effect.resource : null;
}

/** Drive the sim until `done`, failing loudly on timeout and on any route failure along the way -
 *  the fix's whole point is that the pick never chooses a doomed goal in the first place. */
function stepUntilWithoutRouteFailure(s: Simulation, e: Entity, limit: number, done: () => boolean): void {
  for (let i = 0; i < limit && !done(); i++) {
    s.step();
    expect(s.world.has(e, UnreachableGoals)).toBe(false);
    expect(s.world.has(e, Stranded)).toBe(false);
  }
  if (!done()) throw new Error(`condition not reached within ${limit} ticks`);
}

describe('the harvest pick against enclosed resource nodes', () => {
  it('skips a hemmed deposit whose stance falls back to its own blocked anchor', () => {
    // A deposit blocking its own anchor with no work cells resolves its stance through
    // resourceStanceCells' fallbacks; with all six anchor neighbours resource-blocked the last
    // fallback returns the bare anchor - statically walkable but overlay-blocked, a goal findPath
    // refuses. The pick must refuse it too (the magiczny_las iron-field stall signature:
    // walkable=true, dynamically blocked, no route ever succeeds).
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    const UNTOUCHED = 5;
    const near = woodAt(s, 4, 1, UNTOUCHED); // anchor node (9, 2)
    stampResourceFootprintData(s.world, near, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    wallAt(s, 9, 2, HEX_NEIGHBOUR_OFFSETS);
    const far = woodAt(s, 8, 0, UNTOUCHED);

    stepUntilWithoutRouteFailure(s, e, 400, () => harvestedResource(s, e) !== null);
    expect(harvestedResource(s, e)).toBe(far);
    expect(s.world.get(near, Resource).remaining).toBe(UNTOUCHED);
  });

  it('walks past a pocket holding more enclosed trees than the failed-goal memo could remember', () => {
    // 12×4 cells = 24×8 nodes. The rectangle wall spans nodes x 3..15, y 1..5, sealing an 11×3-node
    // interior that holds 11 tree anchors - more than UNREACHABLE_GOAL_MEMO_SIZE, the count that made
    // the memo-only pick cycle forever. Anchored on an EVEN row so the offsets stamp literally.
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    const UNTOUCHED = 5;
    const wallOffsets: Array<{ dx: number; dy: number }> = [];
    for (let dx = 0; dx <= 12; dx++) wallOffsets.push({ dx, dy: 1 }, { dx, dy: 5 });
    for (let dy = 2; dy <= 4; dy++) wallOffsets.push({ dx: 0, dy }, { dx: 12, dy });
    wallAt(s, 3, 0, wallOffsets);
    const enclosed: Entity[] = [];
    // Tiles (2..6, 1) anchor on nodes (5..13 odd, 2); tiles (2..7, 2) on nodes (4..14 even, 4).
    for (let x = 2; x <= 6; x++) enclosed.push(woodAt(s, x, 1, UNTOUCHED));
    for (let x = 2; x <= 7; x++) enclosed.push(woodAt(s, x, 2, UNTOUCHED));
    const far = woodAt(s, 10, 0, UNTOUCHED);

    stepUntilWithoutRouteFailure(s, e, 800, () => harvestedResource(s, e) !== null);
    expect(harvestedResource(s, e)).toBe(far);
    for (const tree of enclosed) expect(s.world.get(tree, Resource).remaining).toBe(UNTOUCHED);
  });

  it('leaves a trunk sealed in a pocket for a reachable tree, with no route failure', () => {
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    const UNTOUCHED = 5;
    const TRUNK_UNITS = 3;
    const WOOD = s.world.get(woodAt(s, 8, 0, UNTOUCHED), Resource).goodType;
    const far = [...s.world.query(Resource)][0];
    // A trunk on node (9, 2), nearer than the tree, whose six lattice neighbours the ring blocks.
    const trunk = s.world.create();
    s.world.add(trunk, Position, positionOfNode(9, 2));
    s.world.add(trunk, Stockpile, { amounts: new Map([[WOOD, TRUNK_UNITS]]) });
    s.world.add(trunk, GroundDrop, { goodType: WOOD });
    wallAt(s, 9, 2, HEX_NEIGHBOUR_OFFSETS);

    stepUntilWithoutRouteFailure(s, e, 400, () => harvestedResource(s, e) !== null);
    expect(harvestedResource(s, e)).toBe(far);
    expect(s.world.get(trunk, Stockpile).amounts.get(WOOD)).toBe(TRUNK_UNITS);
  });
});
