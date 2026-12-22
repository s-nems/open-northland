import { describe, expect, it } from 'vitest';
import { buildTerrainGraph, ClearanceField, MAX_CLEARANCE_CLASS, type NodeId } from '../../src/index.js';
import { hexDisc } from '../../src/systems/footprint/index.js';
import { testContent } from '../fixtures/content.js';
import { waterColumnMap } from '../fixtures/terrain.js';

/**
 * The free-size class field (docs/formats/VEHICLES.md "Movement", the Open Northland reading): a node's
 * class is the largest hexagon-disc radius of in-bounds, open, same-component nodes around it, capped
 * at 7. Pinned against the disc definition itself, node by node, and the local recompute against a
 * fresh build.
 */

/** The definition the field is checked against: the widest disc every point of which is open. */
function discClass(
  graph: ReturnType<typeof buildTerrainGraph>,
  open: (n: NodeId) => boolean,
  node: NodeId,
): number {
  if (!open(node)) return 0;
  const { x, y } = graph.coordsOf(node);
  const component = graph.componentOf(node);
  for (let r = 1; r <= MAX_CLEARANCE_CLASS; r++) {
    for (const { hx, hy } of hexDisc({ hx: x, hy: y }, r)) {
      if (!graph.inBounds(hx, hy)) return r - 1;
      const n = graph.nodeAt(hx, hy);
      if (!open(n) || graph.componentOf(n) !== component) return r - 1;
    }
  }
  return MAX_CLEARANCE_CLASS;
}

function expectMatchesDefinition(
  graph: ReturnType<typeof buildTerrainGraph>,
  field: ClearanceField,
  open: (n: NodeId) => boolean,
): void {
  for (let node = 0; node < graph.nodeCount; node++) {
    const id = node as NodeId;
    expect(field.classOf(id), `node ${node}`).toBe(discClass(graph, open, id));
  }
}

/** The local recompute's contract: every node reads what a field built from scratch reads. */
function expectMatchesFreshBuild(
  graph: ReturnType<typeof buildTerrainGraph>,
  field: ClearanceField,
  open: (n: NodeId) => boolean,
): void {
  const fresh = new ClearanceField(graph, open);
  for (let node = 0; node < graph.nodeCount; node++) {
    const id = node as NodeId;
    if (field.classOf(id) !== fresh.classOf(id)) {
      expect.fail(`node ${node} holds ${field.classOf(id)}, fresh ${fresh.classOf(id)}`);
    }
  }
}

describe('ClearanceField', () => {
  it('reads the disc radius at every node of a map with a wall, water and the map edge', () => {
    // 20x20 cells with a water column at cell 10: two banks, each its own component, 40x40 nodes.
    const graph = buildTerrainGraph(testContent(), waterColumnMap(20, 20, 10));
    const wall = new Set<NodeId>();
    for (let y = 8; y < 30; y++) wall.add(graph.nodeAt(6, y)); // a fence down the left bank
    wall.add(graph.nodeAt(30, 14)); // one post on the right bank
    const open = (n: NodeId): boolean => graph.isWalkable(n) && !wall.has(n);
    const field = new ClearanceField(graph, open);
    expectMatchesDefinition(graph, field, open);
    expect(field.classOf(graph.nodeAt(6, 10))).toBe(0); // the fence itself
    expect(field.classOf(graph.nodeAt(7, 10))).toBe(0); // beside the fence
    expect(field.classOf(graph.nodeAt(30, 30))).toBe(MAX_CLEARANCE_CLASS); // open ground far from anything
    expect(field.classOf(graph.nodeAt(20, 20))).toBe(0); // in the water
  });

  it('lands every batch of a long run of local recomputes on the fresh build and its lanes, on land and water', () => {
    // 30x30 cells, a water column at cell 12: two banks and a strait, so posts hem across components.
    const graph = buildTerrainGraph(testContent(), waterColumnMap(30, 30, 12));
    const blocked = new Set<NodeId>();
    const open = (n: NodeId): boolean => (graph.isWalkable(n) || graph.isWater(n)) && !blocked.has(n);
    const field = new ClearanceField(graph, open);
    const lane = field.belowLane(LANE_HULL_SIZE);
    // A fixed Lehmer walk, exact in doubles, so the run is the same on every machine.
    let state = RANDOM_SEED;
    const nextNode = (): NodeId => {
      state = (state * LEHMER_MULTIPLIER) % LEHMER_MODULUS;
      return (state % graph.nodeCount) as NodeId;
    };
    for (let batch = 0; batch < RANDOM_BATCHES; batch++) {
      const changed = new Set<NodeId>();
      for (let i = 0; i <= batch % RANDOM_BATCH_SPREAD; i++) {
        const node = nextNode();
        if (blocked.has(node)) blocked.delete(node);
        else blocked.add(node);
        changed.add(node);
      }
      field.recompute(open, changed);
      expectMatchesFreshBuild(graph, field, open);
      for (let node = 0; node < graph.nodeCount; node++) {
        if ((lane[node] === 1) !== field.classOf(node as NodeId) < LANE_HULL_SIZE) {
          expect.fail(`node ${node}'s lane disagrees with its class ${field.classOf(node as NodeId)}`);
        }
      }
    }
  });
});

/** The hull size whose below-class lane the long run keeps beside the classes. */
const LANE_HULL_SIZE = 2;
const RANDOM_SEED = 12345;
const LEHMER_MULTIPLIER = 48271;
const LEHMER_MODULUS = 2 ** 31 - 1;
/** Batches the random run recomputes, each checked against a fresh build. */
const RANDOM_BATCHES = 12;
/** A batch toggles 1 to this many posts, so discs overlap and edges clip them. */
const RANDOM_BATCH_SPREAD = 6;
