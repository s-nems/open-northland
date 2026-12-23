import { UINT32_MAX } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  MASK_BITS,
  type MaskTable,
  maskName,
  maskNameList,
  maskNames,
  namesMask,
  PERSON_TRAITS,
} from '../../src/script/masks.js';

const TABLES: readonly (readonly [string, MaskTable])[] = [
  ['person', PERSON_TRAITS],
  ['animal', ANIMAL_TRAITS],
  ['chest', CHEST_CONTENTS],
  ['building', BUILDING_TRAITS],
];
/** Masks the shipped maps hold, among them each of the few with the one bit no trait names (bit 10). */
const SHIPPED = [6, 524_321, 272_507, 8315, 1024, 1088, 1025, 660_769, 329_183, 1734, 2 + 8, 1 + 8 + 64];
/** The classic C library's linear congruential step, a fixed walk over the 32-bit masks. */
const WALK = { multiplier: 1_103_515_245, increment: 12_345, start: 1, steps: 200 } as const;
function sampled(): number[] {
  const masks: number[] = [];
  let seed: number = WALK.start;
  for (let at = 0; at < WALK.steps; at++) {
    seed = (Math.imul(seed, WALK.multiplier) + WALK.increment) >>> 0;
    masks.push(seed);
  }
  return masks;
}

describe('mask names', () => {
  it.each(TABLES)('takes every %s mask to names and back to the same mask', (_, table) => {
    const singles = Array.from({ length: MASK_BITS }, (__, bit) => 2 ** bit);
    for (const mask of [0, UINT32_MAX, ...singles, ...SHIPPED, ...sampled()]) {
      const names = maskNames(table, mask);
      expect(namesMask(table, names), `${mask}`).toBe(mask);
      expect(maskNameList(table).parse([...names].reverse())).toEqual(names);
    }
  });

  it('reads a named bit by its position too and writes it by its name', () => {
    expect(maskName(BUILDING_TRAITS).parse('bit0')).toBe('indestructible');
    expect(maskNameList(PERSON_TRAITS).parse(['bit10', 'bit2', 'bit0'])).toEqual([
      'needsFrozen',
      'passive',
      'bit10',
    ]);
  });
});
