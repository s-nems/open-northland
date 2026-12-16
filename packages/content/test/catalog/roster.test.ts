import { PLAYER_COLOR_NAMES } from '@open-northland/data';
import { en } from '@open-northland/i18n/en';
import { TEAM_HUMANS } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { PLAYER_SWATCH_COLORS } from '../../src/catalog/roster.js';

describe('player colours', () => {
  it('have a swatch, an English name and a team palette row each', () => {
    expect(PLAYER_SWATCH_COLORS).toHaveLength(PLAYER_COLOR_NAMES.length);
    expect(en.animation.playerColors).toHaveLength(PLAYER_COLOR_NAMES.length);
    expect(TEAM_HUMANS).toBeGreaterThanOrEqual(PLAYER_COLOR_NAMES.length);
  });
});
