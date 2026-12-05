import { describe, expect, it } from 'vitest';
import { tintedSample } from '../../../src/editor/layers/tints.js';

describe('a sample in a tint of the colour table', () => {
  it('brightens a sample only where it may: a standing object keeps each channel at most its own', () => {
    const sample = 0x404040;
    const brighter = 0xff8040;
    expect(tintedSample(sample, brighter)).toBe(0x804020);
    expect(tintedSample(sample, brighter, false)).toBe(0x404020);
  });
});
