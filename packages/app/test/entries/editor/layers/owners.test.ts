import { describe, expect, it } from 'vitest';
import { pennantInk } from '../../../../src/entries/editor/layers/owners.js';

const DARK_INK = 0x14110c;
const LIGHT_INK = 0xfff6de;
const BLACK_PLAYER = 0x2c2c2c;
const NAVY_PLAYER = 0x172e73;
const YELLOW_PLAYER = 0xe6d33e;

describe('a pennant', () => {
  it('outlines and numbers a dark flag in light ink and a light flag in dark ink', () => {
    expect([pennantInk(BLACK_PLAYER), pennantInk(NAVY_PLAYER)]).toEqual([LIGHT_INK, LIGHT_INK]);
    expect(pennantInk(YELLOW_PLAYER)).toBe(DARK_INK);
  });
});
