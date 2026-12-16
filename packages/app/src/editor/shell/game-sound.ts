import {
  DEFAULT_MUSIC_BASE_URL,
  DEFAULT_SOUNDS_BASE_URL,
  MUSIC_VARIANTS,
  type MusicManifest,
} from '@open-northland/audio';
import { loadMusicManifest } from '@open-northland/content/audio/music';
import { contentUrl } from '@open-northland/content/url';
import {
  type AssetId,
  type LogicSound,
  type MapMusic,
  SOUND_EXTENSIONS,
  soundClipPath,
} from '@open-northland/data';
import { formatMessage } from '@open-northland/i18n';
import type { MapAssetFile } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { SHELL_GLYPH } from './glyphs.js';

/** A sound the editor plays to the author: what a script's sound plays, a music piece of the game, or
 *  a recording of the map. */
export type GameSound =
  | { readonly kind: 'sound'; readonly sound: LogicSound }
  | { readonly kind: 'music'; readonly piece: MapMusic }
  | { readonly kind: 'recording'; readonly asset: AssetId };

/** What the player does with a sound: nothing, plays it (its file still loading included), or could
 *  not play it the last time it was asked to. */
export type PreviewState = 'idle' | 'playing' | 'failed';

/** The one player of the game's sounds in the editor: one sound at a time, each from its start. */
export interface GameSoundPlayer {
  /** Whether there is something to play for `sound`: a clip of its group, the bytes of a recording;
   *  every music piece has segments. */
  has(sound: GameSound): boolean;
  /** Plays `sound` from its start, stopping what plays, or stops `sound` when it plays. */
  toggle(sound: GameSound): void;
  state(sound: GameSound): PreviewState;
  stop(): void;
  /** `changed` is told whenever a sound starts, ends, stops or fails; the function returned stops it. */
  listen(changed: () => void): () => void;
  dispose(): void;
}

/** The stem of a music piece's first segment, which the editor plays it by. */
function musicStem(piece: MapMusic): string {
  const variants = MUSIC_VARIANTS[piece];
  switch (variants.family) {
    case 'theme':
      return variants.stems.neutral;
    case 'mission':
      return variants.stems.standard;
    case 'attack':
      return variants.stem;
  }
}

function keyOf(sound: GameSound): string {
  switch (sound.kind) {
    case 'sound':
      return `sound:${sound.sound}`;
    case 'music':
      return `music:${sound.piece}`;
    case 'recording':
      return `recording:${sound.asset}`;
  }
}

/** Where the player finds what it plays. */
export interface GameSoundSources {
  readonly clips: (sound: LogicSound) => readonly string[];
  /** The bytes of the map's recording `asset`, undefined when the session holds none. */
  readonly recordings?: (asset: AssetId) => MapAssetFile | undefined;
  readonly manifest?: () => Promise<MusicManifest | null>;
}

/**
 * The player over the content: a sound id plays the first clip `clips` gives it, in the lossless encoding
 * every clip is served in; a music piece plays its stem's rendered track, which the music manifest, read on
 * the first piece played and again after a read that brought none, names; a recording plays the bytes
 * `recordings` holds for it. A plain audio element plays each, outside the game's mixer. A file the
 * browser cannot fetch or play ends as a failure of its sound.
 */
export function createGameSoundPlayer({
  clips,
  recordings = () => undefined,
  manifest = loadMusicManifest,
}: GameSoundSources): GameSoundPlayer {
  const listeners = new Set<() => void>();
  /** The music manifest asked for; one that brought none is asked for again on the next piece. */
  let tracks: Promise<MusicManifest | null> | null = null;
  let audio: HTMLAudioElement | null = null;
  /** The object URL of the recording that plays, given back once it stops. */
  let recordingUrl: string | null = null;
  /** The sound asked for last, playing or loading, and the one that failed last. */
  let current: string | null = null;
  let failed: string | null = null;
  /** Counts the plays asked for, so a file that arrives for a play since stopped or asked anew starts
   *  nothing. */
  let plays = 0;
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  const silence = (): void => {
    audio?.pause();
    audio = null;
    if (recordingUrl !== null) URL.revokeObjectURL(recordingUrl);
    recordingUrl = null;
  };
  const stop = (): void => {
    plays += 1;
    if (current === null) return;
    silence();
    current = null;
    tell();
  };
  const fail = (key: string): void => {
    silence();
    current = null;
    failed = key;
    tell();
  };
  /** Play `source` for the play numbered `play` of sound `key`, unless another play or a stop came
   *  since. */
  const start = (play: number, key: string, source: string | null): void => {
    if (play !== plays) return;
    if (source === null) {
      fail(key);
      return;
    }
    const player = new Audio(source);
    player.addEventListener('ended', () => {
      if (audio === player) stop();
    });
    player.addEventListener('error', () => {
      if (audio === player) fail(key);
    });
    audio = player;
    void player.play().catch(() => {
      if (audio === player) fail(key);
    });
  };
  const musicUrl = async (piece: MapMusic): Promise<string | null> => {
    const stem = musicStem(piece);
    tracks ??= manifest().catch(() => null);
    const read = await tracks;
    if (read === null) tracks = null;
    const track = read?.tracks[stem];
    if (track === undefined) return null;
    // A track naming an absolute path is an app asset, not rendered music under the content.
    return track.file.startsWith('/') ? track.file : contentUrl(`${DEFAULT_MUSIC_BASE_URL}${track.file}`);
  };
  const play = (sound: GameSound): void => {
    stop();
    const key = keyOf(sound);
    const asked = plays;
    current = key;
    failed = null;
    tell();
    if (sound.kind === 'recording') {
      const file = recordings(sound.asset);
      recordingUrl =
        file === undefined ? null : URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.type }));
      start(asked, key, recordingUrl);
      return;
    }
    if (sound.kind === 'music') {
      void musicUrl(sound.piece).then(
        (source) => start(asked, key, source),
        () => start(asked, key, null),
      );
      return;
    }
    const [clip] = clips(sound.sound);
    start(
      asked,
      key,
      clip === undefined
        ? null
        : contentUrl(`${DEFAULT_SOUNDS_BASE_URL}${soundClipPath(clip, SOUND_EXTENSIONS.lossless)}`),
    );
  };

  return {
    has(sound) {
      switch (sound.kind) {
        case 'sound':
          return clips(sound.sound).length > 0;
        case 'music':
          return true;
        case 'recording':
          return recordings(sound.asset) !== undefined;
      }
    },
    toggle(sound) {
      if (current === keyOf(sound)) stop();
      else play(sound);
    },
    state(sound) {
      const key = keyOf(sound);
      return current === key ? 'playing' : failed === key ? 'failed' : 'idle';
    },
    stop,
    listen(changed) {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    dispose() {
      stop();
      listeners.clear();
    },
  };
}

type PreviewWords = EditorMessages['shell']['preview'];

/** What a play button plays: a sound, or none, and the words it goes by. */
export interface PreviewTarget {
  readonly sound: GameSound | null;
  /** What the sound is, which the button's label and the note name. */
  readonly name: string;
  /** Why the button cannot play: no sound, or one the content names nothing for. */
  readonly silent: string;
}

/** A play button of the game's sounds: a play glyph, a stop glyph while its sound plays. */
export interface PreviewButton {
  readonly element: HTMLButtonElement;
  /** Play `target` from now on. */
  show(target: PreviewTarget): void;
}

/** Play buttons that follow one player, and the note that says which of their sounds failed. */
export interface PreviewButtons {
  button(): PreviewButton;
  dispose(): void;
}

/** Play buttons over `player`. `note`, a line of its own beside them, says that the last sound one of
 *  them was asked for could not play, until another one plays. */
export function createPreviewButtons(
  player: GameSoundPlayer,
  words: PreviewWords,
  note: HTMLElement,
): PreviewButtons {
  const made: { readonly control: HTMLButtonElement; target: PreviewTarget | null }[] = [];
  note.setAttribute('role', 'status');
  const draw = (control: HTMLButtonElement, target: PreviewTarget | null): string | null => {
    const sound = target?.sound ?? null;
    const state = sound === null ? 'idle' : player.state(sound);
    const playing = state === 'playing';
    const glyph = playing ? 'stop' : 'play';
    if (control.dataset.glyph !== glyph) {
      control.dataset.glyph = glyph;
      control.innerHTML = playing ? GLYPH.stop : SHELL_GLYPH.play;
    }
    const name = target?.name ?? '';
    const label = formatMessage(playing ? words.stop : words.play, { name });
    const playable = sound !== null && player.has(sound);
    setAttribute(control, 'aria-label', label);
    setAttribute(control, 'aria-pressed', String(playing));
    setDisabled(control, !playable);
    setTip(control, playable ? label : (target?.silent ?? ''));
    return state === 'failed' ? name : null;
  };
  const drawAll = (): void => {
    const failed = made
      .map(({ control, target }) => draw(control, target))
      .find((name): name is string => name !== null);
    write(note, failed === undefined ? '' : formatMessage(words.failed, { name: failed }));
    setHidden(note, failed === undefined);
  };
  const unlisten = player.listen(drawAll);
  setHidden(note, true);
  return {
    button() {
      const control = button('on-medallion editor-preview');
      const entry: (typeof made)[number] = { control, target: null };
      control.addEventListener('click', () => {
        const sound = entry.target?.sound ?? null;
        if (sound !== null && !isDisabled(control)) player.toggle(sound);
      });
      made.push(entry);
      return {
        element: control,
        show(target) {
          entry.target = target;
          drawAll();
        },
      };
    },
    dispose: unlisten,
  };
}
