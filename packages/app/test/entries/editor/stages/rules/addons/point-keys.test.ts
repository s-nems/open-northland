import { describe, expect, it } from 'vitest';
import {
  afterLandingDeleted,
  afterTargetDeleted,
  KEEP_POINT,
  landingKey,
  marchKey,
} from '../../../../../../src/entries/editor/stages/rules/addons/point-keys.js';

describe('points not set yet', () => {
  it("drops a deleted target's points and moves the later targets' up one", () => {
    const keys = new Set([
      KEEP_POINT,
      marchKey(0),
      marchKey(1),
      landingKey(1, 0, 'sea'),
      marchKey(2),
      landingKey(2, 1, 'shore'),
    ]);
    expect([...afterTargetDeleted(keys, 1)].sort()).toEqual(
      [KEEP_POINT, marchKey(0), marchKey(1), landingKey(1, 1, 'shore')].sort(),
    );
  });

  it("drops a deleted landing's points and moves the target's later landings up one", () => {
    const keys = new Set([
      landingKey(0, 0, 'sea'),
      landingKey(0, 1, 'sea'),
      landingKey(0, 2, 'shore'),
      landingKey(1, 2, 'sea'),
    ]);
    expect([...afterLandingDeleted(keys, 0, 1)].sort()).toEqual(
      [landingKey(0, 0, 'sea'), landingKey(0, 1, 'shore'), landingKey(1, 2, 'sea')].sort(),
    );
  });
});
