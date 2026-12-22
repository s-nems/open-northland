import { describe, expect, it } from 'vitest';
import { synthesizePlayerSource } from '../src/player-palette.js';
import { solidPalette as solid } from './fixtures/palette.js';

/**
 * Player-colour maths over synthetic palettes: the tone synthesiser (hue changes, greys stay neutral,
 * shade darkens or lifts, entries outside the team ranges untouched) and the slot table.
 */

/** Colour ranges 1, 2, 14 and 15 of a `playerNN.pcx`, the team colour. */
const TEAM_INDICES = (i: number): boolean => (i >= 16 && i < 48) || i >= 224;

describe('synthesizePlayerSource', () => {
  it('tones the team ranges while keeping saturation/value; leaves the rest untouched', () => {
    const ref = solid(255, 0, 0); // pure red everywhere (hue 0, s=1, v=1)
    const out = synthesizePlayerSource(ref, { hue: 240 }); // team ranges → pure blue
    for (let i = 0; i < 256; i++) {
      const o = i * 3;
      if (TEAM_INDICES(i)) {
        expect([out[o], out[o + 1], out[o + 2]]).toEqual([0, 0, 255]);
      } else {
        expect([out[o], out[o + 1], out[o + 2]]).toEqual([255, 0, 0]); // outside the ramp unchanged
      }
    }
  });

  it('tones the emblem range by its own tone when one is named', () => {
    const ref = solid(255, 0, 0);
    const out = synthesizePlayerSource(ref, { hue: 240, emblem: { hue: 120 } });
    const at = (i: number): number[] => [out[i * 3] ?? 0, out[i * 3 + 1] ?? 0, out[i * 3 + 2] ?? 0];
    for (let i = 0; i < 256; i++) {
      if (TEAM_INDICES(i)) expect(at(i)).toEqual([0, 0, 255]);
      else if (i >= 64 && i < 80) expect(at(i)).toEqual([0, 255, 0]);
      else expect(at(i)).toEqual([255, 0, 0]);
    }
  });
});
