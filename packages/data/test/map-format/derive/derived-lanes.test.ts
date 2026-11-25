import { describe, expect, it } from 'vitest';
import { derivedLanes, laneExceptions } from '../../../src/map-format/derive/derived-lanes.js';
import { groundLatticeOf, groundTable } from '../../../src/map-format/derive/ground.js';
import { BRIGHTNESS_NEUTRAL } from '../../../src/schema/maps/terrain/layers.js';
import { GROUND_VIEW, groundMap, PATTERN } from '../../support/ground.js';

const SIDE = 6;
const TABLE = groundTable(GROUND_VIEW);
const MEADOW_ROUGHNESS = 2;

describe('derived lanes', () => {
  it('writes the stored exceptions over the rules’ values', () => {
    const map = groundMap(SIDE, SIDE, PATTERN.meadow);
    const terrain = {
      ...map,
      elevation: new Array<number>(SIDE * SIDE).fill(0),
      roads: { nodes: [] },
      shade: { cells: [8, 9], values: [90, 0] },
      roughness: { nodes: [30], values: [5] },
    };
    const lanes = derivedLanes(terrain, TABLE, groundLatticeOf(SIDE, SIDE, map.ground, TABLE).kinds);
    expect([lanes.shade[8], lanes.shade[9], lanes.shade[10]]).toEqual([90, 0, BRIGHTNESS_NEUTRAL]);
    expect([lanes.roughness[30], lanes.roughness[31]]).toEqual([5, MEADOW_ROUGHNESS]);
    expect(new Set(lanes.continents)).toEqual(new Set([1]));
  });

  it('lists where a stored lane differs from the computed one, with the stored values', () => {
    expect(laneExceptions([127, 0, 4, 2], [127, 3, 4, 0])).toEqual({
      indexes: Uint32Array.from([1, 3]),
      values: Uint8Array.from([3, 0]),
    });
  });
});
