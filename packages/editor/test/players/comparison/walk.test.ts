import {
  GROUND_LAND,
  GROUND_WATER,
  type GroundKind,
  groundLattice,
  HALF_CELLS_PER_CELL,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createWalkFlood, UNREACHED, type WalkingGround } from '../../../src/players/comparison/walk.js';

/** Ground of `width x height` nodes whose every edge to a neighbour is open. */
function openEdges(width: number, height: number): Uint8Array {
  const edges = new Uint8Array(width * height);
  for (let hy = 0; hy < height; hy++) {
    for (let hx = 0; hx < width; hx++) {
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const x = hexEdgeNeighbourX(hx, hy, edge);
        const y = hexEdgeNeighbourY(hy, edge);
        const node = hy * width + hx;
        if (x >= 0 && y >= 0 && x < width && y < height) edges[node] = (edges[node] ?? 0) | (1 << edge);
      }
    }
  }
  return edges;
}

describe('the walking route to the nearest rival', () => {
  it('goes round what stands in the way, one hex a step', () => {
    const width = 12;
    // Column 5 of the first two rows takes no step: the route goes down to the third row and back up.
    const blocked = new Set([5, width + 5]);
    const ground: WalkingGround = {
      width,
      height: 3,
      edges: openEdges(width, 3),
      enters: (node) => !blocked.has(node),
    };
    const flood = createWalkFlood();
    expect(flood.nearest(ground, { hx: 0, hy: 0 }, [{ seat: 1, hx: 10, hy: 0 }])).toEqual({
      seat: 1,
      hexes: 12,
    });
    const open = { ...ground, enters: () => true };
    expect(flood.nearest(open, { hx: 0, hy: 0 }, [{ seat: 1, hx: 10, hy: 0 }])).toEqual({
      seat: 1,
      hexes: 10,
    });
    // A released walk takes its scratch anew.
    flood.release();
    expect(flood.nearest(ground, { hx: 0, hy: 0 }, [{ seat: 1, hx: 10, hy: 0 }])?.hexes).toBe(12);
  });

  it('gives the steps to every node as the nearest walk to it counts them, none past a wall', () => {
    const width = 12;
    const height = 3;
    // Column 5 takes no step on any row: a walk comes to it but never past it.
    const ground: WalkingGround = {
      width,
      height,
      edges: openEdges(width, height),
      enters: (node) => node % width !== 5,
    };
    const flood = createWalkFlood();
    const steps = flood.steps(ground, { hx: 0, hy: 0 });
    for (let node = 0; node < width * height; node++) {
      const hx = node % width;
      const hy = (node - hx) / width;
      const route = flood.nearest(ground, { hx: 0, hy: 0 }, [{ seat: 1, hx, hy }]);
      expect(steps[node]).toBe(route?.hexes ?? UNREACHED);
    }
    expect(steps[5]).toBe(5);
    expect(steps[6]).toBe(UNREACHED);
  });

  it('finds the rival nearest by the route, not by the straight line', () => {
    const width = 30;
    // A wall across the lattice west of the start, but for its last row.
    const ground: WalkingGround = {
      width,
      height: 20,
      edges: openEdges(width, 20),
      enters: (node) => node % width !== 9 || Math.floor(node / width) === 19,
    };
    const from = { hx: 10, hy: 0 };
    const goals = [
      { seat: 2, hx: 5, hy: 0 },
      { seat: 3, hx: 22, hy: 0 },
    ];
    expect(createWalkFlood().nearest(ground, from, goals)).toEqual({ seat: 3, hexes: 12 });
  });

  it('crosses no river the ground’s edges close, and takes the ford', () => {
    const width = 12;
    const height = 6;
    /** Two columns of water cells down the map, but for the ford's row. */
    const riverColumns = new Set([width / 2, width / 2 + 1]);
    const river = (ford: boolean): GroundKind[] =>
      Array.from({ length: width * height }, (_, cell) =>
        riverColumns.has(cell % width) && !(ford && Math.floor(cell / width) === height / 2)
          ? GROUND_WATER
          : GROUND_LAND,
      );
    const walk = (ford: boolean): WalkingGround => {
      const { edges } = groundLattice(width, height, river(ford), river(ford));
      return {
        width: width * HALF_CELLS_PER_CELL,
        height: height * HALF_CELLS_PER_CELL,
        edges,
        enters: () => true,
      };
    };
    const from = { hx: 6, hy: 6 };
    const goals = [{ seat: 1, hx: 18, hy: 6 }];
    const flood = createWalkFlood();
    expect(flood.nearest(walk(false), from, goals)).toBeNull();
    expect(flood.nearest(walk(true), from, goals)?.seat).toBe(1);
  });
});
