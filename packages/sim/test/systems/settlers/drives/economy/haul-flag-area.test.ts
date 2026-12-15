import { describe, expect, it } from 'vitest';
import { type LandscapeProps, TerrainGraph } from '../../../../../src/nav/terrain/index.js';
import { workAreaGate } from '../../../../../src/systems/settlers/drives/economy/haul-flag-area.js';

const GRASS = 0;
const PROPS = new Map<number, LandscapeProps>([
  [GRASS, { walkable: true, buildable: true, plantable: true }],
]);
const SIZE = 24;

describe('workAreaGate', () => {
  it('rules a spot out only when no node of the area lies within the asked radius', () => {
    const terrain = new TerrainGraph(SIZE, SIZE, new Int32Array(SIZE * SIZE).fill(GRASS), PROPS);
    const gate = workAreaGate(terrain, terrain.nodeAt(9, 12), 5, null);
    const allowed: [number, number][] = [];
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) if (gate.allowsNode(terrain.nodeAt(x, y))) allowed.push([x, y]);
    }
    for (const radius of [0, 1, 3]) {
      let ruledOut = 0;
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const near = allowed.some(([ax, ay]) => Math.abs(ax - x) + Math.abs(ay - y) <= radius);
          const may = gate.mayAllowNear?.(x, y, radius) ?? true;
          if (near) expect(may, `(${x}, ${y}) within ${radius} of the area`).toBe(true);
          if (!may) ruledOut++;
        }
      }
      expect(ruledOut).toBeGreaterThan(0);
    }
  });
});
