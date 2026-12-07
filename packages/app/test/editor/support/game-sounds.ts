import type { MusicManifest } from '@open-northland/audio';
import { onTestFinished, vi } from 'vitest';
import type { SoundChoice } from '../../../src/editor/reading/choices.js';
import {
  createGameSoundPlayer,
  type GameSoundPlayer,
  type GameSoundSources,
} from '../../../src/editor/shell/game-sound.js';

/** A rendered track of the music manifest at `file`, its loop and loudness the ones a test ignores. */
export function musicTrack(file: string): MusicManifest['tracks'][string] {
  return { file, loopStartS: 0, loopEndS: 1, loudnessLufs: null, gainDb: 0, segmentSha256: '0'.repeat(64) };
}

/** The editor's player of the game's sounds over `sounds`, its music manifest holding `tracks`, the
 *  map's recordings read from `recordings`. */
export function testSoundPlayer(
  sounds: readonly SoundChoice[] = [],
  tracks: MusicManifest['tracks'] = {},
  recordings: GameSoundSources['recordings'] = () => undefined,
): GameSoundPlayer {
  return createGameSoundPlayer({
    clips: (sound) => sounds.find((choice) => choice.sound === sound)?.clips ?? [],
    recordings,
    manifest: async () => ({ tracks }),
  });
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

/** Object URLs, which jsdom lacks, for the rest of the test: each made one is `blob:<n>`; the URLs
 *  made and given back are listed. */
export function stubObjectUrls(): { readonly made: string[]; readonly revoked: string[] } {
  const made: string[] = [];
  const revoked: string[] = [];
  const urls = URL as Partial<Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>>;
  urls.createObjectURL = () => {
    const url = `blob:${made.length}`;
    made.push(url);
    return url;
  };
  urls.revokeObjectURL = (url: string) => {
    revoked.push(url);
  };
  onTestFinished(() => {
    delete urls.createObjectURL;
    delete urls.revokeObjectURL;
  });
  return { made, revoked };
}
