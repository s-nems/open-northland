import { describe, expect, it } from 'vitest';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  bitOfName,
  CHEST_CONTENTS,
  MASK_BITS,
  type MaskTable,
  maskName,
  maskNameList,
  maskNames,
  nameOfBit,
  namesMask,
  PERSON_TRAITS,
  withMaskName,
} from '../../src/map-format/masks.js';
import { UINT32_MAX } from '../../src/schema/maps/values.js';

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

  it('names each bit the release knows and writes any other by its position', () => {
    expect(maskNames(PERSON_TRAITS, 524_321)).toEqual(['needsFrozen', 'uncontrollable', 'glows']);
    expect(maskNames(PERSON_TRAITS, 1088)).toEqual(['jobLocked', 'bit10']);
    expect(maskNames(CHEST_CONTENTS, 1 + 2 ** 31)).toEqual(['soldiers', 'bit31']);
    expect(nameOfBit(BUILDING_TRAITS, 0)).toBe('indestructible');
    expect(nameOfBit(BUILDING_TRAITS, 3)).toBe('bit3');
    expect([bitOfName(ANIMAL_TRAITS, 'staysClose'), bitOfName(ANIMAL_TRAITS, 'bit7')]).toEqual([2, 7]);
  });

  it('refuses a name of no bit, a bit past the mask and a repeat', () => {
    const list = maskNameList(PERSON_TRAITS, 1);
    for (const names of [
      ['bit32'],
      ['bit07'],
      ['toString'],
      ['passive', 'passive'],
      ['needsFrozen', 'bit0'],
      [],
    ]) {
      expect(list.safeParse(names).success, names.join()).toBe(false);
    }
    expect(maskNameList(PERSON_TRAITS).safeParse([]).success).toBe(true);
    expect(maskName(BUILDING_TRAITS).safeParse('bit31').success).toBe(true);
    expect(() => maskNames(PERSON_TRAITS, -1)).toThrow();
    expect(() => maskNames(PERSON_TRAITS, UINT32_MAX + 1)).toThrow();
  });

  it('reads a named bit by its position too and writes it by its name', () => {
    expect(maskName(BUILDING_TRAITS).parse('bit0')).toBe('indestructible');
    expect(maskNameList(PERSON_TRAITS).parse(['bit10', 'bit2', 'bit0'])).toEqual([
      'needsFrozen',
      'passive',
      'bit10',
    ]);
  });

  it('gives and takes one name, keeping the others in bit order', () => {
    expect(withMaskName(PERSON_TRAITS, ['glows', 'bit10'], 'passive', true)).toEqual([
      'passive',
      'bit10',
      'glows',
    ]);
    expect(withMaskName(PERSON_TRAITS, ['passive', 'glows'], 'passive', false)).toEqual(['glows']);
  });
});
