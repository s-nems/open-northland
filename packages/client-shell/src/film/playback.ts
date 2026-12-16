/** One film's playback over its media elements, whatever files carry its picture and sound. */
export interface FilmPlayback {
  /** Rejects, with the film paused, when the picture fails or the browser refuses autoplay. */
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  position(): number;
  /** Zero while the length is unknown. */
  duration(): number;
  dispose(): void;
}

export function knownDuration(element: HTMLMediaElement): number {
  return Number.isFinite(element.duration) ? element.duration : 0;
}

/** A pause of our own (a stall, a seek, the end) interrupts a pending start; `playing` restarts it. */
export function isInterruption(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** The browser's autoplay refusal: only the viewer's play button can start the film now. */
export function isRefusal(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotAllowedError';
}

/** A file that carries its own sound: the element is the film. `onEnd` runs once, at its end. */
export function playFile(video: HTMLMediaElement, onEnd: () => void): FilmPlayback {
  let ended = false;
  const end = (): void => {
    if (ended) return;
    ended = true;
    onEnd();
  };
  video.addEventListener('ended', end);
  return {
    async play() {
      try {
        await video.play();
      } catch (error) {
        if (isInterruption(error)) return;
        video.pause();
        throw error;
      }
    },
    pause: () => video.pause(),
    seek(seconds) {
      video.currentTime = seconds;
    },
    position: () => video.currentTime,
    duration: () => knownDuration(video),
    dispose: () => video.removeEventListener('ended', end),
  };
}
