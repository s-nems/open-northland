import { describe, expect, it } from 'vitest';
import { HEIGHT_RAMP, heightRampColour } from '../../../../src/entries/editor/layers/height-ramp.js';

describe('the height ramp', () => {
  it('runs from its first stop to its last, blending between two stops and holding past its ends', () => {
    expect(heightRampColour(0)).toBe(HEIGHT_RAMP[0]);
    expect(heightRampColour(1)).toBe(HEIGHT_RAMP.at(-1));
    expect(heightRampColour(-1)).toBe(HEIGHT_RAMP[0]);
    expect(heightRampColour(2)).toBe(HEIGHT_RAMP.at(-1));
    const between = heightRampColour(0.5 / (HEIGHT_RAMP.length - 1));
    const [from = 0, to = 0] = HEIGHT_RAMP;
    expect(between >> 16).toBe(Math.round(((from >> 16) + (to >> 16)) / 2));
  });
});
