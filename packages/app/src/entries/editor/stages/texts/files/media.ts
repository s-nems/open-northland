import type { AssetId } from '@open-northland/data/map-format';
import type { AssetFiles } from '@open-northland/editor/model';

/** The map's files as the page shows and plays them: one object URL per file, made when first asked
 *  and given back on `dispose`, and one recording playing at a time. */
export interface FileMedia {
  /** The URL of the file `id`, or null when the session holds no bytes for it. */
  url(id: AssetId): string | null;
  /** Plays the recording `id`, stopping the one that plays. */
  play(id: AssetId): void;
  stop(): void;
  /** The recording that plays, or null. */
  readonly playing: AssetId | null;
  dispose(): void;
}

/** Media over `files`; `changed` is told when a recording starts or stops. */
export function createFileMedia(files: AssetFiles, changed: () => void): FileMedia {
  const urls = new Map<AssetId, string>();
  let audio: HTMLAudioElement | null = null;
  let playing: AssetId | null = null;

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
    if (playing === null) return;
    playing = null;
    changed();
  };

  return {
    url,
    play(id) {
      stop();
      const source = url(id);
      if (source === null) return;
      const player = new Audio(source);
      const ended = (): void => {
        if (audio === player) stop();
      };
      player.addEventListener('ended', ended);
      // A file the browser does not play ends as a stop, not as an unhandled refusal.
      void player.play().catch(ended);
      audio = player;
      playing = id;
      changed();
    },
    stop,
    get playing() {
      return playing;
    },
    dispose() {
      stop();
      for (const made of urls.values()) URL.revokeObjectURL(made);
      urls.clear();
    },
  };
}
