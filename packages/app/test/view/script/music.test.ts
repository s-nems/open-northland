import { describe, expect, it } from 'vitest';
import { heardMusic, type MapSoundtrack, onceMusic } from '../../../src/view/script/music.js';

const RECORDING = 'aa11bb22cc33dd44';
const soundtrack: MapSoundtrack = { listed: 'missionArabs1', recordings: [RECORDING], load: null };
const piece = { kind: 'piece', music: 'cultureViking' } as const;

describe('the music a viewer hears', () => {
  it("is the script's choice for the seat, else for every seat, else the map's own", () => {
    const forEvery = { seat: null, music: { kind: 'recording', recording: 0 } } as const;
    const forSeat = { seat: 2, music: piece } as const;
    expect(heardMusic(soundtrack, [], 2)).toEqual({ music: 'missionArabs1', chosen: false });
    expect(heardMusic(soundtrack, [forEvery, forSeat], 2)).toEqual({ music: 'cultureViking', chosen: true });
    expect(heardMusic(soundtrack, [forEvery, forSeat], 3)).toEqual({
      music: { recording: RECORDING },
      chosen: true,
    });
    // A viewer of no seat hears the choice for every seat.
    expect(heardMusic(soundtrack, [forSeat], null)).toEqual({ music: 'missionArabs1', chosen: false });
  });

  it("plays the map's own again for the listed music and for a recording the map lacks", () => {
    const listed = { seat: null, music: { kind: 'listed' } } as const;
    const missing = { seat: null, music: { kind: 'recording', recording: 5 } } as const;
    expect(heardMusic(soundtrack, [listed], 0)).toEqual({ music: 'missionArabs1', chosen: false });
    expect(heardMusic(soundtrack, [missing], 0)).toEqual({ music: 'missionArabs1', chosen: false });
  });
});

describe('the music a rule plays once', () => {
  it("is the listed music, a piece or the map's recording, and nothing for a recording the map lacks", () => {
    expect(onceMusic(soundtrack, { kind: 'listed' })).toBe('missionArabs1');
    expect(onceMusic(soundtrack, piece)).toBe('cultureViking');
    expect(onceMusic(soundtrack, { kind: 'recording', recording: 0 })).toEqual({ recording: RECORDING });
    expect(onceMusic(soundtrack, { kind: 'recording', recording: 5 })).toBeNull();
  });
});
