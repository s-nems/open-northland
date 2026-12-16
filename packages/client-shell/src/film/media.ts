import { type FilmPlayback, playFile } from './playback.js';
import { syncTracks } from './sync.js';

/** Where a film's picture and sound come from, as URLs the page can load. */
export type FilmSource =
  /** A silent picture and a separate sound track played as one film, as the campaigns ship them. */
  | { readonly kind: 'tracks'; readonly picture: string; readonly sound: string }
  /** One file that carries its own sound. */
  | { readonly kind: 'file'; readonly url: string };

export interface FilmMedia {
  readonly picture: HTMLVideoElement;
  /** The element the film is heard from. */
  readonly sound: HTMLMediaElement;
  readonly elements: readonly HTMLMediaElement[];
  readonly playback: FilmPlayback;
  /** Stops the film and unloads every element. */
  release(): void;
}

function mediaElement<K extends 'video' | 'audio'>(tag: K, url: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.src = url;
  element.preload = 'auto';
  return element;
}

/** The elements and playback of `source`; `onEnd` runs once when the whole film has played. */
export function filmMedia(source: FilmSource, onEnd: () => void): FilmMedia {
  const picture = mediaElement('video', source.kind === 'tracks' ? source.picture : source.url);
  picture.playsInline = true;
  const sound: HTMLMediaElement = source.kind === 'tracks' ? mediaElement('audio', source.sound) : picture;
  const playback = sound === picture ? playFile(picture, onEnd) : syncTracks(picture, sound, onEnd);
  const elements = sound === picture ? [picture] : [picture, sound];
  return {
    picture,
    sound,
    elements,
    playback,
    release() {
      playback.dispose();
      playback.pause();
      for (const element of elements) {
        element.removeAttribute('src');
        element.load();
      }
    },
  };
}
