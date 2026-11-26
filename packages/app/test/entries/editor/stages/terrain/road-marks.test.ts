import { NODE_FACT } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { laysRoad } from '../../../../../src/entries/editor/stages/terrain/road-marks.js';

describe('the road marks', () => {
  it('count a node the game lays where a walker may stand, and none under a body, on water or rock', () => {
    expect(laysRoad(NODE_FACT.walk | NODE_FACT.build)).toBe(true);
    expect(laysRoad(NODE_FACT.walk)).toBe(true);
    expect(laysRoad(NODE_FACT.walk | NODE_FACT.blocked)).toBe(false);
    expect(laysRoad(NODE_FACT.water)).toBe(false);
    expect(laysRoad(0)).toBe(false);
  });
});
