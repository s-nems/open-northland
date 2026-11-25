import { describe, expect, it } from 'vitest';
import { mixToMono, toInt16 } from '../../src/audio/pcm.js';

describe('toInt16', () => {
  it('maps the -1..1 scale onto the 16-bit range, clamping past full scale', () => {
    const samples = Float32Array.from([-1, 1, 0, -2, 2, 0.5, 1 / 32768]);
    expect([...toInt16(samples)]).toEqual([-32768, 32767, 0, -32768, 32767, 16384, 1]);
  });
});

describe('mixToMono', () => {
  it('weights each channel equally', () => {
    const left = Float32Array.from([1, 0.5, -1]);
    const right = Float32Array.from([0, 0.5, 1]);
    expect([...mixToMono([left, right])]).toEqual([0.5, 0.5, 0]);
  });

  it('passes one channel through and gives none for no channel', () => {
    const only = Float32Array.from([0.25, -0.25]);
    expect(mixToMono([only])).toBe(only);
    expect(mixToMono([])).toHaveLength(0);
  });
});
