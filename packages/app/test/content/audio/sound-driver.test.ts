import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentAudioOptions } from '../../../src/content/audio/sound-driver.js';

/** The page's audio context: one for every engine the menu, a game and the editor build. */

class StubContext {
  static created = 0;
  state: AudioContextState = 'running';
  sampleRate = 48_000;
  baseLatency = 0.01;
  constructor() {
    StubContext.created++;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contentAudioOptions', () => {
  it('hands every engine the page`s one context, and a new one only after it closed', () => {
    vi.stubGlobal('AudioContext', StubContext);
    const menu = contentAudioOptions('compact');
    const game = contentAudioOptions('lossless');
    expect(menu.sharedContext).toBe(true);
    const first = menu.createContext?.();
    expect(game.createContext?.()).toBe(first);
    expect(StubContext.created).toBe(1);
    if (first !== null && first !== undefined) (first as unknown as StubContext).state = 'closed';
    expect(game.createContext?.()).not.toBe(first);
    expect(StubContext.created).toBe(2);
  });
});
