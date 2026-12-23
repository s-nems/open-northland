import { describe, expect, it } from 'vitest';
import { VOLUME_MAX, volumeGain } from '../../src/index.js';

describe('volumeGain', () => {
  it('mutes fully at zero instead of stopping at the range floor', () => {
    expect(volumeGain(0)).toBe(0);
  });

  it('clamps positions outside the slider and silences a non-number', () => {
    expect(volumeGain(VOLUME_MAX + 40)).toBe(1);
    expect(volumeGain(-3)).toBe(0);
    expect(volumeGain(Number.NaN)).toBe(0);
  });
});
