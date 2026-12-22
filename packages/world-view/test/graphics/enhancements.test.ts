import { defaultSettings, parseStoredSettings } from '@open-northland/client-shell/settings/store';
import { describe, expect, it } from 'vitest';
import { enhancementsOf } from '../../src/graphics/enhancements.js';

describe('graphics enhancement choices', () => {
  it('keeps each saved choice and ignores malformed values', () => {
    const settings = parseStoredSettings(
      '{"enhancedSampling":false,"pixelArtScaler":"nearest","softShadows":false,"enhancedWater":false,"environmentMotion":"off","groundedBuildings":false,"occlusionFill":false,"occlusionOutline":false}',
    );
    expect(enhancementsOf(settings)).toEqual({
      enhancedSampling: false,
      pixelArtScaler: defaultSettings().pixelArtScaler,
      softShadows: false,
      enhancedWater: false,
      environmentMotion: true,
      groundedBuildings: false,
      buildingDamage: true,
      dayNight: true,
      occlusionFill: false,
      occlusionOutline: false,
    });
  });

  it('keeps a known pixel-art filter and reads a retired one as the default', () => {
    expect(parseStoredSettings('{"pixelArtScaler":"xbrz"}').pixelArtScaler).toBe('xbrz');
    for (const retired of ['sharp', 'bilinear'])
      expect(parseStoredSettings(`{"pixelArtScaler":"${retired}"}`).pixelArtScaler).toBe(
        defaultSettings().pixelArtScaler,
      );
  });
});
