import { DEFAULT_VOLUMES, volumeGain } from '@open-northland/audio';
import { describe, expect, it } from 'vitest';
import { filmLoudness } from '../../src/film/sound.js';

describe('filmLoudness', () => {
  const state = {
    soundEnabled: true,
    volumes: { ...DEFAULT_VOLUMES, master: 60 },
    soundInBackground: false,
    pageInBackground: false,
  };

  it('plays at the master volume whatever the buses say', () => {
    const quietBuses = { ...state.volumes, music: 0, ui: 0, world: 0 };
    expect(filmLoudness({ ...state, volumes: quietBuses })).toEqual({
      volume: volumeGain(60),
      muted: false,
    });
  });

  it('is muted with sound off, and in the background unless sound plays there', () => {
    const behind = { ...state, pageInBackground: true };
    expect(filmLoudness({ ...state, soundEnabled: false }).muted).toBe(true);
    expect(filmLoudness(behind).muted).toBe(true);
    expect(filmLoudness({ ...behind, soundInBackground: true }).muted).toBe(false);
  });
});
