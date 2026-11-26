import { describe, expect, it } from 'vitest';
import { openMapModel } from '../../src/model/index.js';
import { oreYieldOf, setFixedColours, setOreYield } from '../../src/players/room.js';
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

  it('fixed colours write a lobby table on a map without one', () => {
    expect(setFixedColours(playersScript(), true).lobby).toEqual({
      offers: [],
      hidden: [],
      fixedColours: true,
      unparsed: [],
    });
  });
});
