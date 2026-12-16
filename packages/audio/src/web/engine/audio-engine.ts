import type { SoundQuality } from '@open-northland/data';
import type { OggOpusDecoder } from '@open-northland/formats/audio/opus';
import { JINGLE_DUCK_FULL_DB } from '../../data/bank/bindings.js';
import type { RecordingShot } from '../../data/director/recordings.js';
import {
  clampVolume,
  DEFAULT_VOLUMES,
  type MixerVolumes,
  oneShotBus,
  SOUND_BUSES,
  type SoundBus,
  VOLUME_CHANNELS,
  type VolumeChannel,
  volumeGain,
} from '../../data/mixer.js';
import { CALM_RETURN_MAX_WAIT_S, type MusicSequence, type MusicTransition } from '../../data/music/index.js';
import {
  muffleCutoffHz,
  PERSPECTIVE_CURVES,
  type PerspectiveLayer,
  perspectiveGain,
  SHOT_LAYERS,
  type ShotLayer,
  shotPerspectiveLayer,
  zoomDistance,
} from '../../data/perspective.js';
import type { AudioFrame, OneShot } from '../../data/types.js';
import type { WeatherSoundInput } from '../../data/weather/mix.js';
import {
  type ContextFactory,
  type FetchBytes,
  httpFetchBytes,
  performanceNow,
  type RandomFn,
  type WallClock,
  webAudioContextFactory,
} from '../platform.js';
import { AmbientMixer } from './ambient-mixer.js';
import { BusDuck, type DuckHold } from './bus-duck.js';
import { type MapRecordingLoader, MapRecordings } from './map-recordings.js';
import { MusicPlayer } from './music-player.js';
import {
  NARRATION_IDLE,
  Narration,
  type NarrationCue,
  type NarrationRate,
  type NarrationState,
} from './narration.js';
import { opusProbe } from './opus-probe.js';
import { CLICK_FREE_RAMP_S, rampParam } from './ramps.js';
import { RecordingDecoder } from './recording-decoder.js';
import {
  DEFAULT_SOUND_QUALITY,
  type PreloadSample,
  SampleCache,
  type SamplePreloadReport,
} from './sample-cache.js';
import { WeatherSoundscape } from './weather-soundscape.js';

/**
 * The impure Web Audio playback sink - the only part of the package that owns an `AudioContext`. It
 * takes the pure {@link AudioFrame} the director decided and makes it audible: plays the one-shots
 * the arbiter let through, each on its one wav, through a per-play gain+pan graph, and hands the ambient set to the {@link AmbientMixer}
 * to reconcile ({@link SampleCache} loads/decodes). All timing rides the audio clock
 * (`ctx.currentTime`), never `Date.now`, so ramps stay sample-accurate.
 *
 * Graph: each sound feeds its {@link SoundBus} gain (one-shots by {@link oneShotBus}, beds and weather
 * on `ambient`, music through its jingle and voice ducks), every bus feeds the master gain, and the
 * master ends in a peak limiter before the destination. Zoom-following sounds enter their bus through one shared gain
 * per perspective layer ({@link import('../../data/perspective.js').PerspectiveLayer}), so a zoom moves
 * a handful of layer gains, never a playing sound.
 *
 * The context starts suspended ({@link resume} starts it); before then, and on any decode/fetch
 * failure, playback is a graceful no-op (silence), never a throw.
 */

/** A finished preload: what the cache holds, the wall time it took from the context's start, and the
 *  context rate every wav was resampled to. */
export interface SoundPreloadReport extends SamplePreloadReport {
  readonly elapsedMs: number;
  readonly sampleRate: number;
}

/** Options for {@link WebAudioEngine}. Platform seams default to the real browser behaviour. */
export interface AudioEngineOptions {
  /** URL prefix the sound tree is served under (a clip or bank path is appended). Default {@link DEFAULT_SOUNDS_BASE_URL}. */
  readonly baseUrl?: string;
  /** Which encoding of the sound clips to fetch. Default {@link DEFAULT_SOUND_QUALITY}. */
  readonly soundQuality?: SoundQuality;
  /** URL prefix the rendered music files are served under. Default {@link DEFAULT_MUSIC_BASE_URL}. */
  readonly musicBaseUrl?: string;
  /** Initial slider positions. Default {@link DEFAULT_VOLUMES}. */
  readonly volumes?: MixerVolumes;
  /** Creates the `AudioContext` - override in tests with a fake. Default the real Web Audio context. */
  readonly createContext?: ContextFactory;
  /** `createContext` answers one context that outlives this engine, for every engine of the page:
   *  {@link WebAudioEngine.close} then takes this engine's mix off it instead of closing it. */
  readonly sharedContext?: boolean;
  /** Loads a wav's bytes by URL - override in tests with a stub. Default HTTP `fetch`. */
  readonly fetchBytes?: FetchBytes;
  /** Wall clock the preload timing and the stalled-clock check read - override in tests. Default
   *  `performance.now`. */
  readonly now?: WallClock;
  /** The [0,1) source of each ambient bed's loop start - override in tests. Default `Math.random`. */
  readonly random?: RandomFn;
  /** Loads a JavaScript Ogg Opus decoder, asked only where the context decodes no Ogg Opus, so a
   *  narration clip still speaks there. Default none: such a clip stays silent. */
  readonly oggOpusDecoder?: () => Promise<OggOpusDecoder>;
}

/** The sound tree's path inside the content tree, used bare when no base is given; the app passes it
 *  through its content URL so a hashed, immutable tree is fetched. */
export const DEFAULT_SOUNDS_BASE_URL = '/sounds/';
/** The music tree's path inside the content tree; see {@link DEFAULT_SOUNDS_BASE_URL}. */
export const DEFAULT_MUSIC_BASE_URL = '/music/';
/** A slider move ramps its bus over this many seconds - long enough to avoid a zipper click. */
export const VOLUME_RAMP_S = 0.05;
/** A zoom step ramps the layer gains over this many seconds, so a wheel zoom glides the mix rather
 *  than stepping it. Approximation. */
export const PERSPECTIVE_RAMP_S = 0.1;
/** The zoom low-pass's resonance, in the dB Web Audio reads a low-pass Q in: -3 dB is a Butterworth
 *  response, flat with no bump at the corner. */
export const MUFFLE_Q_DB = -3;

/** The original music master's fixed -5 dB offset under the music slider. */
const MUSIC_MASTER_OFFSET_DB = -5;
/** Clip headroom the music stage bakes into the rendered files (its `MASTER_GAIN`, -3 dB). The
 *  original chain has no counterpart for it, so the bus adds it back; the two must move together. */
const RENDERED_MUSIC_HEADROOM_DB = 3;

/** Music-slider position to music bus gain: the shared slider curve with the original's offset and the
 *  file headroom undone. */
export function musicBusGain(position: number): number {
  return volumeGain(position) * 10 ** ((MUSIC_MASTER_OFFSET_DB + RENDERED_MUSIC_HEADROOM_DB) / 20);
}

// The master peak limiter, a `DynamicsCompressorNode` set to catch only the peaks of a dense mix. All
// approximations to tune by ear. The node adds the spec's automatic makeup gain (0.6 of the gain it
// takes off a full-scale input, about +1.7 dB here): the whole mix sits that much higher, and a 0 dBFS
// input leaves at about -1.1 dBFS.
/** Level the limiter starts to act at; below it the mix passes untouched. */
export const LIMITER_THRESHOLD_DB = -3;
/** Hard knee: no gradual onset below the threshold. */
export const LIMITER_KNEE_DB = 0;
/** The node's highest ratio, as close to a brick wall as it goes. */
export const LIMITER_RATIO = 20;
/** Fast enough to catch a transient, slow enough not to distort low frequencies. */
export const LIMITER_ATTACK_S = 0.003;
/** Recovery after a peak, short enough that the mix does not audibly pump. */
export const LIMITER_RELEASE_S = 0.15;
/** A closing engine fades the master out and closes the context this long after: the fade plus the
 *  output still buffered on its way to the device. Approximation. */
export const CLOSE_GRACE_S = 0.1;
/** The master's fade to silence when the page goes to the background, and back on return.
 *  Approximation. */
export const BACKGROUND_FADE_S = 0.3;
/** A running context whose clock has not moved for this long is stalled (a backgrounded Safari
 *  context can report `running` and stand still), so it counts as paused. Approximation. */
export const CLOCK_STALL_MS = 1000;
/** The master's channel count while the mix folds to mono; the destination spreads it to both ears. */
const MONO_CHANNELS = 1;
/** The mono switch fades the master out, flips its channel layout this long after, and fades it back:
 *  the same wait a close gives its fade, since a layout flip is not scheduled on the audio clock. */
export const MONO_SWAP_DELAY_S = CLOSE_GRACE_S;

/** The music's gain under a jingle that names no depth of its own ({@link OneShot.jingleDuckDb}). */
export const MUSIC_DUCK_GAIN = 10 ** (JINGLE_DUCK_FULL_DB / 20);
/** The duck's fade time each way in the original: 300 ms, exponential because the original ramps the
 *  audiopath volume linearly in dB. */
export const MUSIC_DUCK_RAMP_S = 0.3;

/** The voice duck's dip under a spoken line ({@link OneShot.duckMusicDb}): gentle enough that the
 *  score sinks under the voice rather than dropping out. Approximation. */
export const VOICE_DUCK_DIP_S = 0.15;
/** The voice duck's lift back to full music: much slower than its dip, so the score does not jump back
 *  between two quick answers and swells back in after the last. Approximation. */
export const VOICE_DUCK_RELEASE_S = 0.8;

/** A silence's depth on the voice duck: the music drops out entirely. */
const MUSIC_SILENT_DB = Number.NEGATIVE_INFINITY;
/** A silence runs until its release; the duck schedules its lift at a finite time, so it holds this
 *  long, longer than any film, and the release moves the lift up to now. */
export const MUSIC_SILENCE_HOLD_S = 24 * 60 * 60;

/** The buses an alert ducks ({@link OneShot.duckWorldDb}): the world's action and its beds. */
export const ALERT_DUCKED_BUSES: readonly SoundBus[] = ['world', 'ambient'];

/** The per-layer gains in front of the buses: the two {@link ShotLayer}s of the `world` bus, which
 *  carries every world one-shot, and the ambient bed layer the terrain beds, the weather and the object
 *  ambience share. A
 *  muffled layer's gain feeds its bus through one low-pass in `filters`. */
interface LayerGains {
  readonly shots: Readonly<Record<ShotLayer, GainNode>>;
  readonly bed: GainNode;
  readonly filters: readonly BiquadFilterNode[];
}

/** A narration line asked for and not speaking yet, with what settles its request. */
interface PendingNarration {
  readonly clip: Uint8Array;
  fromS: number;
  paused: boolean;
  readonly settle: (spoken: boolean) => void;
}

/** A started world one-shot's nodes, kept so a steal can fade and stop it. */
interface StoppableShot {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

export class WebAudioEngine {
  private readonly baseUrl: string;
  private readonly musicBaseUrl: string;
  private readonly createContext: ContextFactory;
  private readonly sharedContext: boolean;
  private readonly fetchBytes: FetchBytes;
  private readonly soundQuality: SoundQuality;
  private readonly now: WallClock;
  private readonly random: RandomFn;
  private readonly oggOpusDecoder: (() => Promise<OggOpusDecoder>) | null;
  private ctx: AudioContext | null = null;
  /** The node the mix leaves through into the context's destination. */
  private output: AudioNode | null = null;
  /** This engine's `statechange` handler on its context. */
  private stateHandler: (() => void) | null = null;
  /** A start was asked for while muted; unmuting creates and starts the context. */
  private startOnUnmute = false;
  private master: GainNode | null = null;
  private buses: Readonly<Record<SoundBus, GainNode>> | null = null;
  private layers: LayerGains | null = null;
  /** The camera's zoom distance the layer gains are set for, kept here so a zoom before the context
   *  exists still lands. */
  private zoom = 0;
  /** The music's dip under a ringing jingle. */
  private musicDuck: BusDuck | null = null;
  /** The dips behind {@link ALERT_DUCKED_BUSES}. */
  private alertDucks: readonly BusDuck[] = [];
  /** The music's dip under a spoken line ({@link OneShot.duckMusicDb}), after the jingle duck. */
  private voiceDuck: BusDuck | null = null;
  /** The running {@link silenceMusic} holds; null for one taken before the context, held once it exists. */
  private readonly musicSilences = new Map<symbol, DuckHold | null>();
  private samples: SampleCache | null = null;
  /** Settles {@link samplesReady}: with the cache once the context exists, null if it never will. */
  private settleSamples: (samples: SampleCache | null) => void = () => undefined;
  /** The cache a preload waits for, which exists only once a gesture has created the context. */
  private readonly samplesReady = new Promise<SampleCache | null>((resolve) => {
    this.settleSamples = resolve;
  });
  /** The page is hidden or its window unfocused. */
  private pageInBackground = false;
  /** The player's "sound in background" choice; off silences a page in the background. */
  private playInBackground = true;
  /** The mix folds to one channel ({@link setMono}). */
  private mono = false;
  /** A mono switch waits under a silent master for its layout flip. */
  private monoSwapPending = false;
  /** The audio clock at the last stall check, and the wall time it was first seen at. */
  private lastClock = { audio: -1, wallMs: 0 };
  private mixer: AmbientMixer | null = null;
  private music: MusicPlayer | null = null;
  private weather: WeatherSoundscape | null = null;
  private narration: Narration | null = null;
  /** The map's recordings the rules play, once a context exists; the loader may come before it. */
  private recordings: MapRecordings | null = null;
  private recordingLoader: MapRecordingLoader | null = null;
  /** A narration asked for and not speaking yet: before a gesture started the context, or while its
   *  clip decodes. It starts once audio is live and the clip decoded, held paused if the player paused
   *  it meanwhile. */
  private pendingNarration: PendingNarration | null = null;
  /** The narration tempo, kept here so a setter before the context exists still lands. */
  private narrationRate: NarrationRate = 1;
  /** The graphics "Weather" switch, kept here so a setter before the context exists still lands. */
  private weatherEnabled = true;
  /** Current slider positions - kept here so a setter before the context exists still lands. */
  private readonly volumes: Record<VolumeChannel, number>;
  /** The music that should be playing - re-asserted when a resume/unmute brings playback back. */
  private desiredMusic: MusicSequence | null = null;
  private enabled = true;
  /** Set by {@link close}; a closed engine never resumes its context again. */
  private closed = false;
  /** The world one-shots the arbiter may still stop, by {@link OneShot.instance}: null while the wav
   *  loads. An entry leaves when its source ends, its load fails, or a stop takes it. */
  private readonly stoppable = new Map<number, StoppableShot | null>();

  constructor(options: AudioEngineOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_SOUNDS_BASE_URL;
    this.soundQuality = options.soundQuality ?? DEFAULT_SOUND_QUALITY;
    this.musicBaseUrl = options.musicBaseUrl ?? DEFAULT_MUSIC_BASE_URL;
    this.volumes = clampedVolumes(options.volumes ?? DEFAULT_VOLUMES);
    this.createContext = options.createContext ?? webAudioContextFactory;
    this.sharedContext = options.sharedContext ?? false;
    this.fetchBytes = options.fetchBytes ?? httpFetchBytes;
    this.now = options.now ?? performanceNow;
    this.random = options.random ?? Math.random;
    this.oggOpusDecoder = options.oggOpusDecoder ?? null;
  }

  /** Whether the context runs: a user gesture resumed it, and neither the platform nor a stalled clock
   *  has paused it since. */
  get started(): boolean {
    return this.ctx !== null && this.ctx.state === 'running' && !this.clockStalled(this.ctx);
  }

  /** Live and audible (started and not muted). While false, applied frames are dropped unheard -
   *  callers can skip building them at all. */
  get audible(): boolean {
    return this.canPlay();
  }

  /** The audio clock in seconds, the time base of every cooldown here; 0 before the context exists. */
  get clock(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /**
   * Start (or resume) the audio context - must be called from within a user gesture the first time,
   * or the browser keeps it suspended. Creates the context lazily on first call. Safe to call repeatedly.
   * A muted engine creates none until it is unmuted: creating one opens the output device on the main
   * thread, which has blocked it for seconds on some machines.
   */
  async resume(): Promise<void> {
    if (this.closed) return;
    if (!this.enabled && this.ctx === null) {
      this.startOnUnmute = true;
      return;
    }
    const ctx = this.ensureContext();
    if (ctx === null) return;
    const stalled = ctx.state === 'running' && this.clockStalled(ctx);
    if (ctx.state !== 'running' || stalled) {
      try {
        // A context that claims to run on a frozen clock restarts only through a suspend.
        if (stalled) await ctx.suspend();
        await ctx.resume();
      } catch {
        // A browser that refuses to resume outside a gesture just stays silent - not an error.
      }
    }
    // Music and a narration requested while suspended start on the gesture that unlocked audio.
    this.assertMusic();
    this.assertNarration();
  }

  /** Mute/unmute without tearing down state: the master fades out, and running ambient loops and music
   *  stop under it. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.rampChannel('master', CLICK_FREE_RAMP_S);
    if (!enabled) {
      this.mixer?.stopAll();
      this.music?.stop();
      this.weather?.stop();
      this.stopNarration();
    } else if (this.startOnUnmute && this.ctx === null) {
      void this.resume();
    } else {
      this.assertMusic();
    }
  }

  /** The page went to the background (hidden or unfocused) or came back. */
  setPageInBackground(inBackground: boolean): void {
    if (inBackground === this.pageInBackground) return;
    this.pageInBackground = inBackground;
    this.rampChannel('master', BACKGROUND_FADE_S);
  }

  /** Whether the mix keeps sounding while the page is in the background. Off fades the master to
   *  silence there and back on return; unlike {@link setEnabled}, music and beds run on underneath. */
  setPlayInBackground(play: boolean): void {
    if (play === this.playInBackground) return;
    this.playInBackground = play;
    this.rampChannel('master', BACKGROUND_FADE_S);
  }

  /** Fold the whole mix to mono for a player who hears on one ear. Each sound keeps its pan, which
   *  then only sets its share of the one channel. A running mix fades out around the flip, which would
   *  otherwise jump every channel at once. */
  setMono(mono: boolean): void {
    if (mono === this.mono) return;
    this.mono = mono;
    const master = this.master;
    if (master === null || this.monoSwapPending) return; // a pending flip takes the latest choice
    this.monoSwapPending = true;
    this.rampChannel('master', CLICK_FREE_RAMP_S);
    setTimeout(() => {
      this.monoSwapPending = false;
      if (this.closed) return;
      foldMaster(master, this.mono);
      this.rampChannel('master', CLICK_FREE_RAMP_S);
    }, MONO_SWAP_DELAY_S * 1000);
  }

  /**
   * Decode `samples` into the sample cache in order, once a gesture has created the context; null when
   * the engine closes first or the platform has no Web Audio. A close stops the preload after the
   * wavs already loading and settles it null too.
   */
  async preload(samples: readonly PreloadSample[]): Promise<SoundPreloadReport | null> {
    const cache = await this.samplesReady;
    if (cache === null || this.closed) return null;
    const startMs = this.now();
    const report = await cache.preload(samples, () => this.closed);
    if (this.closed) return null;
    return { ...report, elapsedMs: this.now() - startMs, sampleRate: this.ctx?.sampleRate ?? 0 };
  }

  /**
   * Release the audio context and go permanently silent. A view that hands over to another one closes
   * its engine, so a page never accumulates contexts past the browser's cap. A shared context stays
   * open for the page's next engine; only this engine's mix leaves it.
   */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.settleSamples(null);
    const ctx = this.ctx;
    if (ctx === null) return;
    this.mixer?.stopAll();
    this.music?.stop();
    this.weather?.stop();
    this.stopNarration();
    // Fade the master first: closing a context cuts whatever still sounds mid-wave.
    this.rampChannel('master', CLICK_FREE_RAMP_S);
    setTimeout(() => {
      if (this.sharedContext) this.leaveContext(ctx);
      else void ctx.close().catch(() => undefined); // a context already closed elsewhere rejects
    }, CLOSE_GRACE_S * 1000);
  }

  /** Take this engine's mix and state handler off a context the page's other engines go on using. */
  private leaveContext(ctx: AudioContext): void {
    this.output?.disconnect();
    if (ctx.onstatechange === this.stateHandler) ctx.onstatechange = null;
  }

  /** Which music should be playing (null = none); takes effect once playback is live. With `crossfade`
   *  its first cue opens under the outgoing music's fade instead of after it. */
  setMusic(sequence: MusicSequence | null, crossfade = false): void {
    this.desiredMusic = sequence;
    if (this.canPlay()) this.music?.play(sequence, crossfade);
  }

  /** Act on a mood change of the playing sequence (see {@link MusicTransition}). */
  transitionMusic(transition: MusicTransition): void {
    if (!this.canPlay()) return;
    switch (transition) {
      case 'now':
        this.music?.interrupt();
        break;
      case 'keep':
        this.music?.keepOrInterrupt();
        break;
      case 'atPassEnd':
        this.music?.endAtPassEnd();
        break;
      case 'afterFight':
        this.music?.endAtPassEnd(CALM_RETURN_MAX_WAIT_S);
        break;
      case 'none':
        break;
    }
  }

  /** Set the slider positions; each moved bus ramps over {@link VOLUME_RAMP_S}. */
  setVolumes(volumes: MixerVolumes): void {
    for (const channel of VOLUME_CHANNELS) {
      const position = clampVolume(volumes[channel]);
      if (position === this.volumes[channel]) continue;
      this.volumes[channel] = position;
      this.rampChannel(channel, VOLUME_RAMP_S);
    }
  }

  /**
   * The camera scale this frame sees the world at. A changed zoom ramps the layer gains over
   * {@link PERSPECTIVE_RAMP_S}; an unchanged one, or any zoom closer than 1:1, schedules nothing.
   */
  setCameraScale(scale: number | undefined): void {
    const zoom = zoomDistance(scale);
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    const ctx = this.ctx;
    const layers = this.layers;
    if (ctx === null || layers === null) return;
    for (const layer of SHOT_LAYERS) {
      rampParam(ctx, layers.shots[layer].gain, perspectiveGain(layer, zoom), PERSPECTIVE_RAMP_S);
    }
    rampParam(ctx, layers.bed.gain, perspectiveGain('bed', zoom), PERSPECTIVE_RAMP_S);
    for (const filter of layers.filters)
      rampParam(ctx, filter.frequency, muffleCutoffHz(zoom), PERSPECTIVE_RAMP_S);
  }

  /** Apply one decided frame: fire its one-shots and reconcile its ambient loops. */
  apply(frame: AudioFrame): void {
    if (!this.canPlay() || this.mixer === null) return;
    this.fire(frame.oneShots);
    this.mixer.reconcile(frame.ambient);
  }

  /** Play one frame of weather; `gameSeconds` is the clock the conditions advanced by (see
   *  {@link WeatherSoundscape.update}). Null conditions fade the weather out. */
  applyWeather(conditions: WeatherSoundInput | null, gameSeconds: number): void {
    if (!this.canPlay()) return;
    this.weather?.update(conditions, gameSeconds);
  }

  /** The graphics "Weather" switch: off silences the weather and forgets its pending thunder. */
  setWeatherEnabled(enabled: boolean): void {
    this.weatherEnabled = enabled;
    this.weather?.setEnabled(enabled);
  }

  /** The decoded length of `file` in seconds, or undefined until its wav has loaded. */
  clipLengthS(file: string): number | undefined {
    return this.samples?.duration(file);
  }

  /** Fade out the world one-shot started as `instance` and stop it once silent; a stop that lands while
   *  its wav still loads keeps it from starting at all. */
  stopOneShot(instance: number): void {
    const playing = this.stoppable.get(instance);
    this.stoppable.delete(instance);
    const ctx = this.ctx;
    if (playing === undefined || playing === null || ctx === null) return;
    rampParam(ctx, playing.gain.gain, 0, CLICK_FREE_RAMP_S);
    playing.source.stop(ctx.currentTime + CLICK_FREE_RAMP_S);
  }

  /** Speak `clip` on the `ui` bus as `cue` says, cutting the narration still speaking. It waits for a
   *  gesture to start audio and for the context to decode it; muted or closed, it stays silent. Settles
   *  false when the live context refused the clip: it does not decode, or the context cannot hold it;
   *  true once it speaks or another line or a stop takes its place. */
  playNarration(clip: Uint8Array, { fromS = 0, paused = false }: NarrationCue = {}): Promise<boolean> {
    this.dropPendingNarration();
    this.narration?.cut();
    if (!this.narrationAvailable) return Promise.resolve(true);
    const spoken = new Promise<boolean>((settle) => {
      this.pendingNarration = { clip, fromS, paused, settle };
    });
    this.assertNarration();
    return spoken;
  }

  /** Narration can speak: sound is on and the engine not closed. */
  get narrationAvailable(): boolean {
    return this.enabled && !this.closed;
  }

  pauseNarration(): void {
    if (this.pendingNarration !== null) this.pendingNarration.paused = true;
    else this.narration?.pause();
  }

  /** Speak the held narration on; an ended one starts over. */
  resumeNarration(): void {
    if (this.pendingNarration !== null) this.pendingNarration.paused = false;
    else if (this.canPlay()) this.narration?.resume();
  }

  seekNarration(atS: number): void {
    if (this.pendingNarration !== null) this.pendingNarration.fromS = Math.max(0, atS);
    else this.narration?.seek(atS);
  }

  setNarrationRate(rate: NarrationRate): void {
    this.narrationRate = rate;
    this.narration?.setRate(rate);
  }

  /** Where the narration line stands; a waiting one has no decoded length yet. */
  narrationState(): NarrationState {
    const pending = this.pendingNarration;
    if (pending !== null) {
      return { status: pending.paused ? 'paused' : 'waiting', positionS: pending.fromS, durationS: 0 };
    }
    return this.narration?.state() ?? NARRATION_IDLE;
  }

  /** Hold the music silent until the returned release, as a film plays over it: it drops out on the
   *  voice duck's dip and swells back on its release once no other hold runs. A silence taken before a
   *  gesture starts the context holds from the context's start. Release is idempotent. */
  silenceMusic(): () => void {
    const key = Symbol('music silence');
    this.musicSilences.set(key, this.holdSilence());
    return () => {
      const hold = this.musicSilences.get(key);
      if (!this.musicSilences.delete(key)) return;
      if (hold !== null && hold !== undefined && this.ctx !== null) this.voiceDuck?.release(this.ctx, hold);
    };
  }

  private holdSilence(): DuckHold | null {
    if (this.ctx === null || this.voiceDuck === null) return null;
    return this.voiceDuck.hold(this.ctx, MUSIC_SILENT_DB, MUSIC_SILENCE_HOLD_S);
  }

  /** Fade out the narration still speaking, or drop the one still waiting to start. */
  stopNarration(): void {
    this.dropPendingNarration();
    this.narration?.stop();
  }

  private dropPendingNarration(): void {
    this.pendingNarration?.settle(true);
    this.pendingNarration = null;
  }

  /** Start the pending narration once audio is live and its clip decoded, as it stands then. */
  private assertNarration(): void {
    const pending = this.pendingNarration;
    const narration = this.narration;
    if (pending === null || narration === null || !this.canPlay()) return;
    void narration.decode(pending.clip).then((buffer) => {
      if (this.pendingNarration !== pending || !this.canPlay()) return;
      this.pendingNarration = null;
      if (buffer !== null) narration.play(buffer, { fromS: pending.fromS, paused: pending.paused });
      pending.settle(buffer !== null);
    });
  }

  /** Fire one-shots outside a frame decision - a GUI cue answering an input event right away. */
  fire(shots: readonly OneShot[]): void {
    const ctx = this.ctx;
    if (!this.canPlay() || ctx === null || this.samples === null) return;
    for (const shot of shots) this.playOneShot(ctx, this.samples, shot);
  }

  private assertMusic(): void {
    if (!this.canPlay()) return;
    this.music?.play(this.desiredMusic);
  }

  /** Live and audible: not muted or closed, context created + resumed. Re-checked after every async load. */
  private canPlay(): boolean {
    return (
      this.enabled &&
      !this.closed &&
      this.ctx !== null &&
      this.ctx.state === 'running' &&
      this.master !== null
    );
  }

  /** Whether a running context's clock has stood still for {@link CLOCK_STALL_MS} of wall time. */
  private clockStalled(ctx: AudioContext): boolean {
    const nowMs = this.now();
    if (ctx.currentTime !== this.lastClock.audio) {
      this.lastClock = { audio: ctx.currentTime, wallMs: nowMs };
      return false;
    }
    return nowMs - this.lastClock.wallMs >= CLOCK_STALL_MS;
  }

  /** The gain a channel's node should hold now; a muted, closed or backgrounded engine, or one mid mono
   *  switch, holds its master at silence. */
  private channelGain(channel: VolumeChannel): number {
    if (channel === 'master') {
      const backgrounded = this.pageInBackground && !this.playInBackground;
      const silent = !this.enabled || this.closed || backgrounded || this.monoSwapPending;
      return silent ? 0 : volumeGain(this.volumes.master);
    }
    if (channel === 'music') return musicBusGain(this.volumes.music);
    return volumeGain(this.volumes[channel]);
  }

  private rampChannel(channel: VolumeChannel, seconds: number): void {
    const node = channel === 'master' ? this.master : (this.buses?.[channel] ?? null);
    if (this.ctx === null || node === null) return;
    rampParam(this.ctx, node.gain, this.channelGain(channel), seconds);
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx !== null) return this.ctx;
    const ctx = this.createContext();
    if (ctx === null) {
      this.settleSamples(null);
      return null; // no Web Audio (headless/unsupported) → silent
    }
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.channelGain('master');
    foldMaster(master, this.mono);
    const limiter = createPeakLimiter(ctx);
    const output = limiter ?? master;
    if (limiter !== null) master.connect(limiter);
    output.connect(ctx.destination);
    this.output = output;
    const buses: Record<SoundBus, GainNode> = {
      music: ctx.createGain(),
      responses: ctx.createGain(),
      world: ctx.createGain(),
      ambient: ctx.createGain(),
      ui: ctx.createGain(),
    };
    for (const bus of SOUND_BUSES) buses[bus].gain.value = this.channelGain(bus);
    // The ducks sit behind their bus so a slider move and a running duck compose.
    const musicDuck = new BusDuck(ctx, {
      dipS: MUSIC_DUCK_RAMP_S,
      releaseS: MUSIC_DUCK_RAMP_S,
      curve: 'exponential',
    });
    for (const bus of SOUND_BUSES) {
      if (bus !== 'music' && !ALERT_DUCKED_BUSES.includes(bus)) buses[bus].connect(master);
    }
    const layers = this.createLayers(ctx, buses);
    this.alertDucks = ALERT_DUCKED_BUSES.map((bus) => {
      const duck = new BusDuck(ctx);
      buses[bus].connect(duck.node).connect(master);
      return duck;
    });
    const voiceDuck = new BusDuck(ctx, { dipS: VOICE_DUCK_DIP_S, releaseS: VOICE_DUCK_RELEASE_S });
    buses.music.connect(musicDuck.node).connect(voiceDuck.node).connect(master);
    this.voiceDuck = voiceDuck;
    const decode = (bytes: ArrayBuffer): Promise<AudioBuffer> => ctx.decodeAudioData(bytes);
    const decodesOpus = opusProbe(decode);
    const recordingDecoder = new RecordingDecoder(ctx, decodesOpus, this.oggOpusDecoder);
    this.narration = new Narration(ctx, buses.ui, voiceDuck, recordingDecoder);
    this.recordings = new MapRecordings(recordingDecoder);
    this.recordings.setLoader(this.recordingLoader);
    this.narration.setRate(this.narrationRate);
    for (const key of this.musicSilences.keys()) this.musicSilences.set(key, this.holdSilence());
    this.master = master;
    this.buses = buses;
    this.layers = layers;
    this.musicDuck = musicDuck;
    this.samples = new SampleCache(this.baseUrl, this.fetchBytes, decode, {
      quality: this.soundQuality,
      decodesOpus,
    });
    this.settleSamples(this.samples);
    this.mixer = new AmbientMixer(ctx, layers.bed, this.samples, () => this.canPlay(), this.random);
    const recordings = this.recordings;
    this.music = new MusicPlayer(
      ctx,
      buses.music,
      this.musicBaseUrl,
      this.fetchBytes,
      () => this.canPlay(),
      undefined,
      (asset) => recordings.decodeOnce(asset),
    );
    // Weather rides the ambient bed layer beside the terrain beds, so the same slider and zoom set it.
    this.weather = new WeatherSoundscape(ctx, layers.bed);
    this.weather.setEnabled(this.weatherEnabled);
    const stateHandler = (): void => this.onStateChange(ctx);
    ctx.onstatechange = stateHandler;
    this.stateHandler = stateHandler;
    return ctx;
  }

  /** The layer gains, set for the zoom already known, each feeding its bus (a muffled one through its
   *  low-pass). */
  private createLayers(ctx: AudioContext, buses: Readonly<Record<SoundBus, GainNode>>): LayerGains {
    const filters: BiquadFilterNode[] = [];
    const layerGain = (layer: PerspectiveLayer, bus: GainNode): GainNode => {
      const gain = ctx.createGain();
      gain.gain.value = perspectiveGain(layer, this.zoom);
      if (!PERSPECTIVE_CURVES[layer].muffled) {
        gain.connect(bus);
        return gain;
      }
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = MUFFLE_Q_DB;
      filter.frequency.value = muffleCutoffHz(this.zoom);
      gain.connect(filter).connect(bus);
      filters.push(filter);
      return gain;
    };
    return {
      shots: { detail: layerGain('detail', buses.world), impact: layerGain('impact', buses.world) },
      bed: layerGain('bed', buses.ambient),
      filters,
    };
  }

  /** Where a one-shot enters the mix: its zoom layer's gain ({@link shotPerspectiveLayer}), else its
   *  bus itself. */
  private shotInput(shot: OneShot, buses: Readonly<Record<SoundBus, GainNode>>): AudioNode {
    const layer = shotPerspectiveLayer(shot);
    const layers = this.layers;
    if (layer === null || layers === null) return buses[oneShotBus(shot)];
    return layer === 'bed' ? layers.bed : layers.shots[layer];
  }

  /**
   * The browser or the OS can suspend a running context (a phone call, sleep, an idle tab). Ask for it
   * back at once, which a document with sticky activation is granted; otherwise the next gesture's
   * {@link resume} brings it back. A context running again re-asserts the music a dropped load forgot.
   */
  private onStateChange(ctx: AudioContext): void {
    if (this.closed || ctx.state === 'closed') return;
    if (ctx.state === 'running') {
      this.assertMusic();
      this.assertNarration();
    } else void this.resume();
  }

  /** Play a decided one-shot on its first wav: the arbiter has already picked it and applied every
   *  cooldown and exclusivity guard. */
  private playOneShot(ctx: AudioContext, samples: SampleCache, shot: OneShot): void {
    const file = shot.files[0];
    if (file === undefined) return;
    const instance = shot.instance;
    if (instance !== undefined) this.stoppable.set(instance, null);
    // A delay counts from the decision, so a layer whose wav loads late does not drift further behind.
    const startAt = ctx.currentTime + (shot.delayS ?? 0);
    void samples.get(file).then((buffer) => {
      const buses = this.buses;
      const stopped = instance !== undefined && !this.stoppable.has(instance);
      if (buffer === null || !this.canPlay() || buses === null || stopped) {
        if (instance !== undefined) this.stoppable.delete(instance);
        return;
      }
      const start = Math.max(startAt, ctx.currentTime);
      // The ducks follow the shots that actually ring: a missing or undecodable wav dims nothing. A dip
      // holds from now to the end of the delayed, rate-stretched wav.
      if (shot.duckMusicMs !== undefined) {
        this.musicDuck?.hold(ctx, shot.jingleDuckDb ?? JINGLE_DUCK_FULL_DB, shot.duckMusicMs / 1000);
      }
      const holdS = start - ctx.currentTime + buffer.duration / (shot.rate ?? 1);
      if (shot.duckWorldDb !== undefined) {
        for (const duck of this.alertDucks) duck.hold(ctx, shot.duckWorldDb, holdS);
      }
      if (shot.duckMusicDb !== undefined) this.voiceDuck?.hold(ctx, shot.duckMusicDb, holdS);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      if (shot.rate !== undefined) source.playbackRate.value = shot.rate;
      const gain = ctx.createGain();
      gain.gain.value = shot.gain;
      // StereoPannerNode is absent on some old `webkitAudioContext` builds; degrade to unpanned rather
      // than throwing inside this un-awaited promise (which would silently drop all positional SFX).
      const head = this.pannerFor(ctx, shot.pan) ?? source;
      if (head !== source) source.connect(head);
      head.connect(gain).connect(this.shotInput(shot, buses));
      if (instance !== undefined) {
        this.stoppable.set(instance, { source, gain });
        source.onended = () => this.stoppable.delete(instance);
      }
      source.start(start);
    });
  }

  /** Read the recordings of the map being played from `loader`, or of none. */
  setMapRecordings(loader: MapRecordingLoader | null): void {
    this.recordingLoader = loader;
    this.recordings?.setLoader(loader);
  }

  /** Play a recording a rule chose through the world's zoom layer, as a script's game sound plays.
   *  Unrationed: a rule fires it once. */
  playRecording(shot: RecordingShot): void {
    const ctx = this.ctx;
    const recordings = this.recordings;
    if (ctx === null || recordings === null || !this.canPlay()) return;
    void recordings.buffer(shot.asset).then((buffer) => {
      const buses = this.buses;
      if (buffer === null || buses === null || !this.canPlay()) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = shot.gain;
      const head = this.pannerFor(ctx, shot.pan) ?? source;
      if (head !== source) source.connect(head);
      const input = this.layers === null ? buses.world : this.layers.shots.impact;
      head.connect(gain).connect(input);
      source.start();
    });
  }

  /** A `StereoPannerNode` set to `pan`, or null when the context can't make one (old webkit). */
  private pannerFor(ctx: AudioContext, pan: number): StereoPannerNode | null {
    if (typeof ctx.createStereoPanner !== 'function') return null;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    return panner;
  }
}

function clampedVolumes(volumes: MixerVolumes): Record<VolumeChannel, number> {
  return {
    master: clampVolume(volumes.master),
    music: clampVolume(volumes.music),
    responses: clampVolume(volumes.responses),
    world: clampVolume(volumes.world),
    ambient: clampVolume(volumes.ambient),
    ui: clampVolume(volumes.ui),
  };
}

/** Mix the master's inputs down to one channel, or let it carry as many as they bring. */
function foldMaster(master: GainNode, mono: boolean): void {
  master.channelCountMode = mono ? 'explicit' : 'max';
  if (mono) master.channelCount = MONO_CHANNELS;
  master.channelInterpretation = 'speakers';
}

/** The master's peak limiter, or null on a context that cannot make a compressor (it then plays
 *  unlimited rather than not at all). */
function createPeakLimiter(ctx: AudioContext): DynamicsCompressorNode | null {
  if (typeof ctx.createDynamicsCompressor !== 'function') return null;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = LIMITER_THRESHOLD_DB;
  limiter.knee.value = LIMITER_KNEE_DB;
  limiter.ratio.value = LIMITER_RATIO;
  limiter.attack.value = LIMITER_ATTACK_S;
  limiter.release.value = LIMITER_RELEASE_S;
  return limiter;
}
