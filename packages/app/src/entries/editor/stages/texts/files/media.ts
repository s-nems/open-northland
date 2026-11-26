import { NARRATION_IDLE, type NarrationRate, type NarrationState } from '@open-northland/audio';
import type { AssetId } from '@open-northland/data/map-format';
import type { AssetFiles } from '@open-northland/editor/model';

/** The map's files as the page shows and plays them: one object URL per file, made when first asked
 *  and given back on `dispose`, and one recording at a time, which a held press keeps where it stands. */
export interface FileMedia {
  /** The URL of the file `id`, or null when the session holds no bytes for it. */
  url(id: AssetId): string | null;
  /** Plays the recording `id` from its start, stopping the one the player stands on. */
  play(id: AssetId): void;
  /** Holds the current recording where it stands. */
  pause(): void;
  /** Plays the held recording on from where it stands. */
  resume(): void;
  /** Plays `id` from its start, or holds or resumes it when it is the current recording. */
  toggle(id: AssetId): void;
  /** Moves the current recording to `atS` seconds into it. */
  seek(atS: number): void;
  stop(): void;
  /** The recording the player stands on, playing or held, or null. */
  readonly current: AssetId | null;
  /** The recording that sounds now: none while the current one is held. */
  readonly playing: AssetId | null;
  /** Where the current recording stands. */
  state(): NarrationState;
  /** The tempo every recording plays at, 1 as recorded. */
  readonly rate: NarrationRate;
  setRate(rate: NarrationRate): void;
  dispose(): void;
}

/** Media over `files`; `changed` is told when a recording starts, is held, plays on or stops. */
export function createFileMedia(files: AssetFiles, changed: () => void): FileMedia {
  const urls = new Map<AssetId, string>();
  let audio: HTMLAudioElement | null = null;
  let current: AssetId | null = null;
  let held = false;
  let rate: NarrationRate = 1;

  const url = (id: AssetId): string | null => {
    const known = urls.get(id);
    if (known !== undefined) return known;
    const file = files.get(id);
    if (file === undefined) return null;
    const made = URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.type }));
    urls.set(id, made);
    return made;
  };
  const stop = (): void => {
    audio?.pause();
    audio = null;
    held = false;
    if (current === null) return;
    current = null;
    changed();
  };
  const lengthOf = (player: HTMLAudioElement): number =>
    Number.isFinite(player.duration) ? player.duration : 0;
  /** Plays `player` on; a file the browser does not play ends as a stop, not as an unhandled refusal. */
  const sound = (player: HTMLAudioElement): void => {
    void player.play().catch(() => {
      if (audio === player) stop();
    });
  };

  const play = (id: AssetId): void => {
    stop();
    const source = url(id);
    if (source === null) return;
    const player = new Audio(source);
    player.playbackRate = rate;
    player.addEventListener('ended', () => {
      if (audio === player) stop();
    });
    sound(player);
    audio = player;
    current = id;
    changed();
  };
  const pause = (): void => {
    if (audio === null || held) return;
    audio.pause();
    held = true;
    changed();
  };
  const resume = (): void => {
    if (audio === null || !held) return;
    held = false;
    sound(audio);
    changed();
  };

  return {
    url,
    play,
    pause,
    resume,
    toggle(id) {
      if (current !== id) play(id);
      else if (held) resume();
      else pause();
    },
    seek(atS) {
      if (audio === null) return;
      const durationS = lengthOf(audio);
      audio.currentTime = Math.max(0, durationS > 0 ? Math.min(atS, durationS) : atS);
    },
    stop,
    get current() {
      return current;
    },
    get playing() {
      return held ? null : current;
    },
    state() {
      if (audio === null) return NARRATION_IDLE;
      return {
        status: held ? 'paused' : 'playing',
        positionS: audio.currentTime,
        durationS: lengthOf(audio),
      };
    },
    get rate() {
      return rate;
    },
    setRate(next) {
      rate = next;
      if (audio !== null) audio.playbackRate = next;
    },
    dispose() {
      stop();
      for (const made of urls.values()) URL.revokeObjectURL(made);
      urls.clear();
    },
  };
}
