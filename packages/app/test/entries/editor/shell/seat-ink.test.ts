import { describe, expect, it } from 'vitest';
import { seatInk } from '../../../../src/entries/editor/shell/seat-ink.js';

const DARK_INK = 0x14110c;
const LIGHT_INK = 0xfff6de;
const BLACK_PLAYER = 0x2c2c2c;
const NAVY_PLAYER = 0x172e73;
const YELLOW_PLAYER = 0xe6d33e;

describe("a seat's ink", () => {
  it('numbers and outlines a dark colour in light ink and a light colour in dark ink', () => {
    expect([seatInk(BLACK_PLAYER), seatInk(NAVY_PLAYER)]).toEqual([LIGHT_INK, LIGHT_INK]);
    expect(seatInk(YELLOW_PLAYER)).toBe(DARK_INK);
  });
});
