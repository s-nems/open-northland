import { type MixerVolumes, volumeGain } from '@open-northland/audio';

/** What a film's sound follows: the game's sound settings, and whether the page is in the background. */
export interface FilmSoundState {
  readonly soundEnabled: boolean;
  readonly volumes: MixerVolumes;
  readonly soundInBackground: boolean;
  readonly pageInBackground: boolean;
}

/** The host's sound state now, and word of every change to it. */
export interface FilmSoundSource {
  current(): FilmSoundState;
  onChange(listener: () => void, signal: AbortSignal): void;
}

/**
 * A film's loudness on its media element. It follows the master slider alone: the film's own track
 * mixes voice, music and effects, which no bus of the game's mixer stands for. Sound off mutes it, and
 * so does a page in the background unless sound is to play there.
 */
export function filmLoudness(state: FilmSoundState): { readonly volume: number; readonly muted: boolean } {
  return {
    volume: volumeGain(state.volumes.master),
    muted: !state.soundEnabled || (state.pageInBackground && !state.soundInBackground),
  };
}

/** Keeps `element` at the film's loudness, live, until `signal` ends. */
export function followFilmSound(
  element: HTMLMediaElement,
  sound: FilmSoundSource,
  signal: AbortSignal,
): void {
  const apply = (): void => {
    const loudness = filmLoudness(sound.current());
    element.volume = loudness.volume;
    element.muted = loudness.muted;
  };
  sound.onChange(apply, signal);
  apply();
}

/** Silences the page's music at once and answers the call that brings it back. */
export type MusicSilencer = () => () => void;

/**
 * The music's silence over one film: taken once, given back once, whichever of end, skip, load failure
 * or cancellation comes first.
 */
export function filmMusicHold(silence: MusicSilencer | undefined): { release(): void } {
  let restore: (() => void) | null = silence?.() ?? null;
  return {
    release() {
      const pending = restore;
      restore = null;
      pending?.();
    },
  };
}
