import type { LoweredMapScript } from '@open-northland/data';
import { MAX_MAP_OPTION_CHOICES } from '@open-northland/lockstep';
import { MAX_MAP_OPTIONS } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  initialMapOptions,
  mapOptionsParam,
  optionCounterStarts,
  roomMapOptions,
  writeMapOptionsParam,
} from '../../../src/game/match/map-options.js';

/** The fields of a lowered script the options read: two counters, the second one the player's choice. */
const script = {
  counters: [7, 0],
  options: [{ counter: 'ct1', index: 1, values: [0, 2] }],
} as unknown as LoweredMapScript;

describe('the options of a map', () => {
  it('start a counter at the picked value, where the map offers it', () => {
    expect(optionCounterStarts(script, { ct1: 2 })).toEqual([7, 2]);
    for (const unoffered of [undefined, {}, { ct1: 5 }, { ct9: 2 }, { ct1: 0 }])
      expect(optionCounterStarts(script, unoffered)).toBeUndefined();
  });

  it('travel in the address, and a mistyped one plays the map as authored', () => {
    const params = new URLSearchParams();
    writeMapOptionsParam(params, { ct1: 2, sc3: -1 });
    expect(mapOptionsParam(params)).toEqual({ ct1: 2, sc3: -1 });
    for (const options of ['', 'ct1', 'ct1:', 'x1:2', 'ct1:1.5'])
      expect(mapOptionsParam(new URLSearchParams({ options }))).toBeUndefined();
  });

  it('open the menu at what was picked before, else at the author’s own value', () => {
    const options = [{ counter: 'ct1', initial: 0, choices: [{ value: 0 }, { value: 2 }] }];
    expect(initialMapOptions(options, { ct1: 2, ct8: 1 })).toEqual({ ct1: 2 });
    expect(initialMapOptions(options, { ct1: 9 })).toEqual({ ct1: 0 });
    expect(initialMapOptions([], { ct1: 2 })).toBeUndefined();
  });

  it('are written into a new room, so the game starts at what the room shows', () => {
    const named = { ...script, counters: [7, 9] };
    expect(roomMapOptions(named, new URLSearchParams())).toEqual({ options: { ct1: 0 } });
    expect(roomMapOptions(script, new URLSearchParams({ options: 'ct1:2' }))).toEqual({
      options: { ct1: 2 },
    });
    expect(roomMapOptions(null, new URLSearchParams())).toEqual({});
  });

  it('are as many in a session as a map may give', () => {
    expect(MAX_MAP_OPTION_CHOICES).toBe(MAX_MAP_OPTIONS);
  });
});
