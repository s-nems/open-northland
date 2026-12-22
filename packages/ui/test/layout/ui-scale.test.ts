import { describe, expect, it } from 'vitest';
import {
  clampUiScaleFactor,
  MIN_UI_SCALE,
  REFERENCE_DISPLAY_HEIGHT,
  UI_SCALE_FACTOR_MAX,
  UI_SCALE_FACTOR_MIN,
  uiScaleFor,
} from '../../src/layout/ui-scale.js';

const UHD_HEIGHT = 2160;

describe('uiScaleFor', () => {
  it('shrinks to fit a window too short for the chrome at the display size', () => {
    expect(uiScaleFor({ displayHeight: UHD_HEIGHT, viewportWidth: 1440, viewportHeight: 860 })).toBeCloseTo(
      860 / 768,
    );
  });

  it('floors at the legibility minimum', () => {
    expect(uiScaleFor({ displayHeight: 500, viewportWidth: 800, viewportHeight: 500 })).toBe(MIN_UI_SCALE);
    expect(
      uiScaleFor({ displayHeight: REFERENCE_DISPLAY_HEIGHT, viewportWidth: 1920, viewportHeight: 1000 }, 0.5),
    ).toBe(MIN_UI_SCALE);
  });
});

describe('clampUiScaleFactor', () => {
  it('bounds a wild factor to the player-facing range', () => {
    expect(clampUiScaleFactor(9)).toBe(UI_SCALE_FACTOR_MAX);
    expect(clampUiScaleFactor(0.1)).toBe(UI_SCALE_FACTOR_MIN);
    expect(clampUiScaleFactor(1.25)).toBe(1.25);
  });
});
