import { VOICE_MUSIC_DUCK_DB } from '../../data/mixer.js';
import type { BusDuck, DuckHold } from './bus-duck.js';
import { CLICK_FREE_RAMP_S, rampParam } from './ramps.js';
import { stretchChannels } from './time-stretch.js';

interface Speaking {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly duck: DuckHold | null;
  /** Context time the source started, at the line's `offsetS`. */
  readonly startedAt: number;
  /** Clip seconds the source covers per context second. */
  readonly rate: number;
}

/** The narration tempos the briefing player offers, 1 the clip as recorded. */
export const NARRATION_RATES = [1, 1.25, 1.5, 2] as const;
export type NarrationRate = (typeof NARRATION_RATES)[number];

export const isNarrationRate = (value: unknown): value is NarrationRate =>
  NARRATION_RATES.some((rate) => rate === value);

/** Where the narration line stands: `waiting` is a line asked to play before audio started. */
export type NarrationStatus = 'idle' | 'waiting' | 'playing' | 'paused' | 'ended';

export interface NarrationState {
  readonly status: NarrationStatus;
  readonly positionS: number;
  /** 0 until the clip is decoded. */
  readonly durationS: number;
}

export const NARRATION_IDLE: NarrationState = { status: 'idle', positionS: 0, durationS: 0 };

/** Where a line starts: at `fromS` into the clip, and held paused there when `paused`. */
export interface NarrationCue {
  readonly fromS?: number;
  readonly paused?: boolean;
}

/** The clip being narrated: playing while it has a source, else held at `offsetS`, in clip seconds. */
interface Line {
  readonly buffer: AudioBuffer;
  offsetS: number;
  speaking: Speaking | null;
  ended: boolean;
}

/**
 * The one narration line at a time: a briefing page's spoken text, with a transport the page's player
 * drives. A new line cuts the one still speaking, a stop or a pause fades it out click-free, and the
 * music dips under it by the voice duck while it speaks. Pause, resume and seek restart a buffer
 * source at the held offset; a faster tempo plays the clip time-stretched at its pitch. Unrationed by
 * the arbiter: the player's page turn starts and stops it, never the world. A clip decodes through the
 * context, which reads the map's Ogg Opus recordings; one it does not decode stays silent.
 */
export class Narration {
  private line: Line | null = null;
  /** Each clip decodes once: a replay or a page's return reuses its buffer, a refused clip its refusal.
   *  Keyed by the bytes, which the briefing loader keeps once per clip and world. */
  private readonly buffers = new WeakMap<Uint8Array, Promise<AudioBuffer | null>>();
  /** Each clip stretches once per tempo, on the first line spoken at it. */
  private readonly stretched = new WeakMap<AudioBuffer, Map<NarrationRate, AudioBuffer>>();
  private rate: NarrationRate = 1;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly musicDuck: BusDuck | null,
  ) {}

  /** `clip` decoded for speaking, or null when the context does not decode it or cannot hold it. */
  decode(clip: Uint8Array): Promise<AudioBuffer | null> {
    let buffer = this.buffers.get(clip);
    if (buffer === undefined) {
      // The context takes the bytes it decodes, so it gets a copy and the loader keeps the clip.
      buffer = this.ctx.decodeAudioData(clip.slice().buffer).then(
        (decoded) => (decoded.duration > 0 ? decoded : null),
        () => null,
      );
      this.buffers.set(clip, buffer);
    }
    return buffer;
  }

  /** Start a decoded clip, cutting the line still speaking. */
  play(buffer: AudioBuffer, { fromS = 0, paused = false }: NarrationCue = {}): void {
    this.stop();
    this.line = { buffer, offsetS: clampTo(fromS, buffer.duration), speaking: null, ended: false };
    if (!paused) this.resume();
  }

  /** Hold the line where it stands. */
  pause(): void {
    const line = this.line;
    if (line === null || line.speaking === null) return;
    line.offsetS = this.positionOf(line);
    this.halt(line);
  }

  /** Speak the held line on from where it stands; an ended line starts over. */
  resume(): void {
    const line = this.line;
    if (line === null || line.speaking !== null) return;
    if (line.ended || line.offsetS >= line.buffer.duration) line.offsetS = 0;
    line.ended = false;
    this.speak(line);
  }

  /** Move the line to `atS`, speaking on from there if it was speaking. */
  seek(atS: number): void {
    const line = this.line;
    if (line === null) return;
    const speaking = line.speaking !== null;
    if (speaking) this.halt(line);
    line.offsetS = clampTo(atS, line.buffer.duration);
    line.ended = false;
    if (speaking) this.speak(line);
  }

  /** Speak at `rate` from now on, the line still speaking going on from where it stands. */
  setRate(rate: NarrationRate): void {
    if (rate === this.rate) return;
    const line = this.line;
    const speaking = line !== null && line.speaking !== null;
    if (line !== null && speaking) {
      line.offsetS = this.positionOf(line);
      this.halt(line);
    }
    this.rate = rate;
    if (line !== null && speaking) this.speak(line);
  }

  stop(): void {
    const line = this.line;
    this.line = null;
    if (line !== null) this.halt(line);
  }

  state(): NarrationState {
    const line = this.line;
    if (line === null) return NARRATION_IDLE;
    const status = line.speaking !== null ? 'playing' : line.ended ? 'ended' : 'paused';
    return { status, positionS: this.positionOf(line), durationS: line.buffer.duration };
  }

  private positionOf(line: Line): number {
    const at =
      line.speaking === null
        ? line.offsetS
        : line.offsetS + (this.ctx.currentTime - line.speaking.startedAt) * line.speaking.rate;
    return clampTo(at, line.buffer.duration);
  }

  private speak(line: Line): void {
    const ctx = this.ctx;
    const rate = this.rate;
    const source = ctx.createBufferSource();
    source.buffer = this.atRate(line.buffer, rate);
    const gain = ctx.createGain();
    gain.gain.value = 1;
    source.connect(gain).connect(this.out);
    const rest = (line.buffer.duration - line.offsetS) / rate;
    const duck = this.musicDuck?.hold(ctx, VOICE_MUSIC_DUCK_DB, rest) ?? null;
    const speaking = { source, gain, duck, startedAt: ctx.currentTime, rate };
    line.speaking = speaking;
    source.onended = () => {
      if (line.speaking !== speaking) return;
      line.speaking = null;
      line.offsetS = line.buffer.duration;
      line.ended = true;
    };
    source.start(ctx.currentTime, line.offsetS / rate);
  }

  private atRate(buffer: AudioBuffer, rate: NarrationRate): AudioBuffer {
    if (rate === 1) return buffer;
    let byRate = this.stretched.get(buffer);
    if (byRate === undefined) {
      byRate = new Map();
      this.stretched.set(buffer, byRate);
    }
    const known = byRate.get(rate);
    if (known !== undefined) return known;
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    const out = stretchChannels(channels, buffer.sampleRate, rate);
    const stretched = this.ctx.createBuffer(out.length, out[0]?.length ?? 0, buffer.sampleRate);
    out.forEach((samples, channel) => {
      stretched.getChannelData(channel).set(samples);
    });
    byRate.set(rate, stretched);
    return stretched;
  }

  /** Silence the line's source; the line itself stays where it was put. */
  private halt(line: Line): void {
    const speaking = line.speaking;
    line.speaking = null;
    if (speaking === null) return;
    if (speaking.duck !== null) this.musicDuck?.release(this.ctx, speaking.duck);
    rampParam(this.ctx, speaking.gain.gain, 0, CLICK_FREE_RAMP_S);
    speaking.source.stop(this.ctx.currentTime + CLICK_FREE_RAMP_S);
  }
}

const clampTo = (atS: number, durationS: number): number => Math.min(durationS, Math.max(0, atS));
