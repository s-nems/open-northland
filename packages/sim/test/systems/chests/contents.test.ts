import { describe, expect, it } from 'vitest';
import { CHEST_CONTENTS, type ChestReward } from '../../../src/systems/chests/contents.js';

/** The chest types maps were made against, by the kind of reward each hands out. A map's chest holds
 *  its type as a number, so a type may be added to the table but never removed or given another kind
 *  of reward. */
const PINNED: Readonly<Record<ChestReward['kind'], readonly number[]>> = {
  goods: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 20, 21, 22, 23, 24, 25, 26],
  nothing: [13, 100],
  paper: [50, 51, 52, 53, 54, 55, 56, 57, 60, 61, 62, 63, 64, 65],
  workshop: [70, 71, 72, 73, 74],
  animals: [90, 96],
  vehicle: [91],
  settlers: [92, 93, 94, 95],
};

describe('chest contents table', () => {
  it('keeps every chest type a map may hold, with the kind of reward it was made against', () => {
    for (const [kind, types] of Object.entries(PINNED)) {
      for (const type of types) expect(CHEST_CONTENTS.get(type)?.kind, `chest type ${type}`).toBe(kind);
    }
  });
});
