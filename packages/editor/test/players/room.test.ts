import { describe, expect, it } from 'vitest';
import { openMapModel } from '../../src/model/index.js';
import { oreYieldOf, setFixedColors, setOreYield } from '../../src/players/room.js';
import { openedFixture } from '../fixtures/map.js';
import { playersScript } from '../fixtures/players.js';

describe('room settings', () => {
  it('a preset ore yield is stored, and the room’s choice stores nothing', () => {
    const { meta } = openMapModel(openedFixture().map);
    const preset = setOreYield(meta, 3);
    expect(preset.listing.roomDefaults).toEqual({ oreYield: 3 });
    expect(oreYieldOf(preset)).toBe(3);
    expect('roomDefaults' in setOreYield(preset, null).listing).toBe(false);
  });

  it('fixed colors write a lobby table on a map without one, and unlocked ones leave the flag out', () => {
    const locked = setFixedColors(playersScript(), true);
    expect(locked.lobby).toEqual({ offers: [], fixedColors: true });
    expect(setFixedColors(locked, false).lobby).toEqual({ offers: [] });
    expect(setFixedColors(locked, true)).toBe(locked);
  });
});
