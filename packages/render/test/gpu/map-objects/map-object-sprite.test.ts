import { describe, expect, it } from 'vitest';
import { objectSpriteColour, TINT_NEUTRAL_CHANNEL } from '../../../src/gpu/map-objects/map-object-sprite.js';

const NEUTRAL = TINT_NEUTRAL_CHANNEL * 0x010101;
const WHITE = 0xffffff;

describe('objectSpriteColour', () => {
  it('draws an unshaded, untinted or neutrally tinted object white', () => {
    expect(objectSpriteColour({})).toBe(WHITE);
    expect(objectSpriteColour({ tint: NEUTRAL })).toBe(WHITE);
  });

  it('multiplies the shade by the tint per channel, a brightening channel clamped', () => {
    // Red at half the neutral, green neutral, blue twice it; a shade of a half.
    const tint = ((TINT_NEUTRAL_CHANNEL / 2) << 16) | (TINT_NEUTRAL_CHANNEL << 8) | 0xff;
    expect(objectSpriteColour({ tint })).toBe(0x80ffff);
    // 0xff is just short of twice the neutral channel.
    expect(objectSpriteColour({ tint, brightness: 0.5 })).toBe(0x4080fe);
  });
});
