import type { MusicManifest } from '@open-northland/audio';
import { vi } from 'vitest';
import { createGameSoundPlayer, type GameSoundPlayer } from '../../src/entries/editor/shell/game-sound.js';
import type { SoundChoice } from '../../src/entries/editor/stages/rules/addons/choices.js';

/** A rendered track of the music manifest at `file`, its loop and loudness the ones a test ignores. */
export function musicTrack(file: string): MusicManifest['tracks'][string] {
  return { file, loopStartS: 0, loopEndS: 1, loudnessLufs: null, gainDb: 0, segmentSha256: '0'.repeat(64) };
}

/** The editor's player of the game's sounds over `sounds`, its music manifest holding `tracks`. */
export function testSoundPlayer(
  sounds: readonly SoundChoice[] = [],
  tracks: MusicManifest['tracks'] = {},
): GameSoundPlayer {
  return createGameSoundPlayer(
    (id) => sounds.find((sound) => sound.id === id)?.clips ?? [],
    async () => ({ tracks }),
  );
}

/** The audio elements jsdom starts playing, which it cannot play itself: each play answers at once, or
 *  with `refuse` refuses. Call in `beforeEach`; `vi.restoreAllMocks()` undoes it. */
export function stubMedia(refuse = false): { readonly playing: () => HTMLMediaElement | null } {
  let playing: HTMLMediaElement | null = null;
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    playing = this;
    return refuse ? Promise.reject(new Error('refused')) : Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    if (playing === this) playing = null;
  });
  return { playing: () => playing };
}
