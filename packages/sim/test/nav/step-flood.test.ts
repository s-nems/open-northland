import { expect, it } from 'vitest';
import { buildTerrainGraph } from '../../src/index.js';
import { StepFlood } from '../../src/nav/step-flood.js';
import { testContent } from '../fixtures/content.js';
import { grassNodeMap } from '../fixtures/terrain.js';

it('refreshes block lanes between levels and keeps the first shortest walk', () => {
  const terrain = buildTerrainGraph(testContent(), grassNodeMap(4, 4));
  const flood = new StepFlood(terrain);
  const start = terrain.nodeAt(1, 1);
  const east = terrain.nodeAt(2, 1);
  const southeast = terrain.nodeAt(2, 2);
  const target = terrain.nodeAt(3, 2);
  const closed = terrain.nodeAt(3, 1);
  let bytes = new Uint8Array(terrain.nodeCount);
  flood.begin(start, {
    size: 1,
    has: (node) => bytes[node] === 1,
    blockLanes: () => ({ bytes, extra: undefined, players: undefined, hostile: 0 }),
  });
  expect(flood.nextLevel()).toBe(true);
  bytes = new Uint8Array(terrain.nodeCount);
  bytes[closed] = 1;
  expect(flood.nextLevel()).toBe(true);
  expect(flood.reached(closed)).toBe(false);
  expect(flood.reached(target)).toBe(true);
  expect(flood.walkTo(target)).toEqual([start, east, target]);

  flood.begin(start, new Set([east]));
  expect(flood.nextLevel()).toBe(true);
  expect(flood.nextLevel()).toBe(true);
  expect(flood.stepsTo(target)).toBe(2);
  expect(flood.reached(target)).toBe(true);
  expect(flood.walkTo(target)).toEqual([start, southeast, target]);
});
