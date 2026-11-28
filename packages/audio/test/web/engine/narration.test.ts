import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  lazyOggOpusEncoder,
  loadOggOpusDecoder,
  OGG_OPUS_DECODER_WASM,
  OGG_OPUS_WASM,
  type OggOpusDecoder,
} from '@open-northland/formats/audio/opus';
import { decodeWav } from '@open-northland/formats/audio/wav';
import { describe, expect, it } from 'vitest';
import {
  type AudioEngineOptions,
  CLICK_FREE_RAMP_S,
  VOICE_DUCK_DIP_S,
  VOICE_MUSIC_DUCK_DB,
  WebAudioEngine,
} from '../../../src/index.js';
import { FakeContext, type FakeGain } from '../../support/fake-audio.js';
import { mixerGraph } from '../../support/mixer-graph.js';

/** A briefing page's narration: one clip at a time on the `ui` bus, cut by the next or a stop. */

/** The lowest rate a Web Audio buffer holds, so test clips stay small. */
const RATE = 3000;
const DUCKED = 10 ** (VOICE_MUSIC_DUCK_DB / 20);
const PCM_16 = 16;

/** A mono 16-bit PCM wav of `seconds` at `rate`, every sample at half scale. */
function clip(seconds: number, rate = RATE): Uint8Array {
  const frames = seconds * Math.min(rate, RATE);
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string): void => {
    for (const [i, c] of [...text].entries()) view.setUint8(at + i, c.charCodeAt(0));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, PCM_16, true);
  ascii(36, 'data');
  view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, 16384, true);
  return bytes;
}

/** A context that decodes the test's wav clips as a browser decodes a recording, and refuses any
 *  other bytes; it counts what it was asked to decode. */
class DecodingContext extends FakeContext {
  decodes = 0;
  override async decodeAudioData(bytes: ArrayBuffer): Promise<AudioBuffer> {
    this.decodes++;
    const clip = decodeWav(new Uint8Array(bytes));
    const buffer = this.createBuffer(clip.channels.length, clip.channels[0]?.length ?? 0, clip.sampleRate);
    clip.channels.forEach((samples, channel) => {
      buffer.getChannelData(channel).set(samples);
    });
    return buffer as unknown as AudioBuffer;
  }
}

/** A context that cannot hold any clip, as a browser does past its limits. */
class RefusingContext extends DecodingContext {
  override async decodeAudioData(bytes: ArrayBuffer): Promise<AudioBuffer> {
    this.decodes++;
    throw new DOMException(`unsupported clip of ${bytes.byteLength} bytes`, 'EncodingError');
  }
}

/** When the lift scheduled last on the voice duck starts. */
function lastLift(ctx: FakeContext): number | undefined {
  const voiceDuck = mixerGraph(ctx).duck.connectedTo[0] as FakeGain;
  return voiceDuck.gain.events.filter((event) => event.kind === 'set' && event.value === DUCKED).at(-1)?.time;
}

async function running(
  ctx = new DecodingContext(),
  options: AudioEngineOptions = {},
): Promise<{ engine: WebAudioEngine; ctx: DecodingContext }> {
  const engine = new WebAudioEngine({ ...options, createContext: () => ctx as unknown as AudioContext });
  await engine.resume();
  return { engine, ctx };
}

describe('narration', () => {
  it('speaks the clip on the ui bus once decoded and dips the music for its length', async () => {
    const { engine, ctx } = await running();
    const { buses, duck } = mixerGraph(ctx);
    expect(await engine.playNarration(clip(3))).toBe(true);
    const source = ctx.sources.at(-1);
    if (source === undefined) throw new Error('no narration source');
    expect(source.started).toBe(true);
    const buffer = source.buffer as AudioBuffer;
    expect(buffer.duration).toBe(3);
    expect(buffer.getChannelData(0)[0]).toBe(0.5);
    const gain = source.connectedTo[0] as { connectedTo: unknown[] };
    expect(gain.connectedTo).toEqual([buses.ui]);
    const voiceDuck = duck.connectedTo[0] as { gain: { ramps: { value: number }[] } };
    expect(voiceDuck.gain.ramps[0]?.value).toBeCloseTo(10 ** (VOICE_MUSIC_DUCK_DB / 20));
  });

  it('cuts the line still speaking when the next starts or a stop comes', async () => {
    const { engine, ctx } = await running();
    await engine.playNarration(clip(3));
    const first = ctx.sources.at(-1);
    const next = engine.playNarration(clip(2));
    expect(first?.stoppedAt).toBe(CLICK_FREE_RAMP_S);
    await next;
    const second = ctx.sources.at(-1);
    engine.stopNarration();
    expect(second?.stoppedAt).toBe(CLICK_FREE_RAMP_S);
  });

  it('speaks only the last of two lines asked for while the first still decodes', async () => {
    const { engine, ctx } = await running();
    const before = ctx.sources.length;
    const first = engine.playNarration(clip(3));
    const second = engine.playNarration(clip(2));
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(ctx.sources.slice(before).map((source) => (source.buffer as AudioBuffer).duration)).toEqual([2]);
  });

  it('stays silent for bytes the context does not decode, and says it refused them', async () => {
    const { engine, ctx } = await running();
    const before = ctx.sources.length;
    expect(await engine.playNarration(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(ctx.sources.length).toBe(before);
    expect(engine.narrationState().status).toBe('idle');
    expect(await engine.playNarration(clip(1))).toBe(true);
  });

  it('stays silent while muted, and reports narration unavailable until sound returns', async () => {
    const { engine, ctx } = await running();
    expect(engine.narrationAvailable).toBe(true);
    engine.setEnabled(false);
    expect(engine.narrationAvailable).toBe(false);
    const before = ctx.sources.length;
    expect(await engine.playNarration(clip(1))).toBe(true);
    expect(ctx.sources.length).toBe(before);
    engine.setEnabled(true);
    expect(engine.narrationAvailable).toBe(true);
  });

  it('keeps only the clip last asked for decoded, a refused one included, and lets it go on a stop', async () => {
    const { engine, ctx } = await running();
    const recording = clip(2);
    await engine.playNarration(recording);
    await engine.playNarration(recording);
    expect(ctx.decodes).toBe(1);
    expect(ctx.sources.at(-1)?.buffer).toBe(ctx.sources.at(-2)?.buffer);
    await engine.playNarration(clip(1));
    await engine.playNarration(recording);
    expect(ctx.decodes).toBe(3);
    engine.stopNarration();
    await engine.playNarration(recording);
    expect(ctx.decodes).toBe(4);

    const { engine: refused, ctx: refusing } = await running(new RefusingContext());
    expect(await refused.playNarration(recording)).toBe(false);
    expect(await refused.playNarration(recording)).toBe(false);
    expect(refusing.decodes).toBe(1);
  });

  it('starts a line held paused when the cue asks', async () => {
    const { engine, ctx } = await running();
    const before = ctx.sources.length;
    await engine.playNarration(clip(3), { paused: true });
    expect(ctx.sources).toHaveLength(before);
    expect(engine.narrationState()).toEqual({ status: 'paused', positionS: 0, durationS: 3 });
  });

  it('waits for the gesture that starts audio, unless a stop comes first', async () => {
    const ctx = new DecodingContext();
    const engine = new WebAudioEngine({ createContext: () => ctx as unknown as AudioContext });
    const spoken = engine.playNarration(clip(1));
    await engine.resume();
    expect(await spoken).toBe(true);
    expect(ctx.sources.filter((source) => source.started)).toHaveLength(1);

    const later = new DecodingContext();
    const stopped = new WebAudioEngine({ createContext: () => later as unknown as AudioContext });
    const dropped = stopped.playNarration(clip(1));
    stopped.stopNarration();
    expect(await dropped).toBe(true);
    await stopped.resume();
    expect(later.sources.filter((source) => source.started)).toHaveLength(0);
  });

  it('lifts the music when a stop cuts the line, not at the end of the clip', async () => {
    const { engine, ctx } = await running();
    await engine.playNarration(clip(45));
    expect(lastLift(ctx)).toBe(45);
    const STOP_AT_S = 2;
    ctx.currentTime = STOP_AT_S;
    engine.stopNarration();
    expect(lastLift(ctx)).toBe(STOP_AT_S);
  });

  it('keeps one dip across page turns, ending with the line still speaking', async () => {
    const { engine, ctx } = await running();
    await engine.playNarration(clip(45));
    ctx.currentTime = 1;
    await engine.playNarration(clip(3));
    expect(lastLift(ctx)).toBe(1 + 3);
  });

  it('never lifts before the dip has landed', async () => {
    const { engine, ctx } = await running();
    await engine.playNarration(clip(45));
    engine.stopNarration();
    expect(lastLift(ctx)).toBe(VOICE_DUCK_DIP_S);
  });

  it('stays silent for a clip the context cannot hold, now or once audio starts', async () => {
    const { engine, ctx: refusing } = await running(new RefusingContext());
    const before = refusing.sources.length;
    expect(await engine.playNarration(clip(1))).toBe(false);
    expect(refusing.sources).toHaveLength(before);

    const pending = new RefusingContext();
    const waiting = new WebAudioEngine({ createContext: () => pending as unknown as AudioContext });
    const spoken = waiting.playNarration(clip(1));
    await waiting.resume();
    expect(await spoken).toBe(false);
    expect(pending.sources.filter((source) => source.started)).toHaveLength(0);
  });

  describe('transport', () => {
    const lastSource = (ctx: FakeContext) => {
      const source = ctx.sources.at(-1);
      if (source === undefined) throw new Error('no narration source');
      return source;
    };

    it('waits while the clip decodes, then reports the line playing as the context clock runs', async () => {
      const { engine, ctx } = await running();
      expect(engine.narrationState()).toEqual({ status: 'idle', positionS: 0, durationS: 0 });
      const spoken = engine.playNarration(clip(4));
      expect(engine.narrationState()).toEqual({ status: 'waiting', positionS: 0, durationS: 0 });
      await spoken;
      ctx.currentTime = 1.5;
      expect(engine.narrationState()).toEqual({ status: 'playing', positionS: 1.5, durationS: 4 });
    });

    it('pauses at the position reached and resumes from it', async () => {
      const { engine, ctx } = await running();
      await engine.playNarration(clip(4));
      const first = lastSource(ctx);
      ctx.currentTime = 1;
      engine.pauseNarration();
      expect(first.stoppedAt).toBe(1 + CLICK_FREE_RAMP_S);
      ctx.currentTime = 3;
      expect(engine.narrationState()).toEqual({ status: 'paused', positionS: 1, durationS: 4 });
      engine.resumeNarration();
      const second = lastSource(ctx);
      expect(second).not.toBe(first);
      expect(second.startOffset).toBe(1);
      ctx.currentTime = 4;
      expect(engine.narrationState().positionS).toBe(2);
    });

    it('seeks a playing line by restarting it at the offset, a paused one without sound', async () => {
      const { engine, ctx } = await running();
      await engine.playNarration(clip(4));
      const first = lastSource(ctx);
      engine.seekNarration(2.5);
      expect(first.stoppedAt).toBe(CLICK_FREE_RAMP_S);
      expect(lastSource(ctx).startOffset).toBe(2.5);
      expect(engine.narrationState()).toMatchObject({ status: 'playing', positionS: 2.5 });

      engine.pauseNarration();
      const sources = ctx.sources.length;
      engine.seekNarration(9);
      expect(ctx.sources).toHaveLength(sources);
      expect(engine.narrationState()).toEqual({ status: 'paused', positionS: 4, durationS: 4 });
    });

    it('ends at the clip`s length and starts over on resume', async () => {
      const { engine, ctx } = await running();
      await engine.playNarration(clip(2));
      lastSource(ctx).onended?.();
      expect(engine.narrationState()).toEqual({ status: 'ended', positionS: 2, durationS: 2 });
      engine.resumeNarration();
      expect(lastSource(ctx).startOffset).toBe(0);
      expect(engine.narrationState().status).toBe('playing');
    });

    it('starts from the asked offset and stops to idle', async () => {
      const { engine, ctx } = await running();
      await engine.playNarration(clip(3), { fromS: 1 });
      expect(lastSource(ctx).startOffset).toBe(1);
      engine.stopNarration();
      expect(engine.narrationState().status).toBe('idle');
    });

    it('keeps a line paused while it waits, paused once it starts', async () => {
      const ctx = new DecodingContext();
      const engine = new WebAudioEngine({ createContext: () => ctx as unknown as AudioContext });
      const spoken = engine.playNarration(clip(3));
      expect(engine.narrationState().status).toBe('waiting');
      engine.pauseNarration();
      await engine.resume();
      await spoken;
      expect(ctx.sources.filter((source) => source.started)).toHaveLength(0);
      expect(engine.narrationState()).toEqual({ status: 'paused', positionS: 0, durationS: 3 });
      engine.resumeNarration();
      expect(lastSource(ctx).started).toBe(true);
    });

    it('goes on from where it stands at a new tempo, on a clip stretched to its length', async () => {
      const { engine, ctx } = await running();
      await engine.playNarration(clip(4));
      ctx.currentTime = 1;
      engine.setNarrationRate(2);
      const fast = lastSource(ctx);
      expect((fast.buffer as AudioBuffer).duration).toBeCloseTo(2, 2);
      expect(fast.startOffset).toBeCloseTo(0.5);
      ctx.currentTime = 2;
      expect(engine.narrationState()).toMatchObject({ status: 'playing', positionS: 3, durationS: 4 });
      engine.seekNarration(1);
      expect(lastSource(ctx).startOffset).toBeCloseTo(0.5);
      expect(lastSource(ctx).buffer).toBe(fast.buffer);
    });

    it('takes a tempo set before audio started', async () => {
      const ctx = new DecodingContext();
      const engine = new WebAudioEngine({ createContext: () => ctx as unknown as AudioContext });
      engine.setNarrationRate(1.5);
      await engine.resume();
      await engine.playNarration(clip(3));
      expect((lastSource(ctx).buffer as AudioBuffer).duration).toBeCloseTo(2, 2);
    });
  });
});

describe('narration where the context decodes no Ogg Opus', () => {
  const OPUS_RATE = 48_000;
  const BITRATE = 32_000;
  const wasm = (specifier: string) => readFile(createRequire(import.meta.url).resolve(specifier));
  const encoder = lazyOggOpusEncoder(() => wasm(OGG_OPUS_WASM));
  const HUM_HZ = 220;
  const HUM_PEAK = 1 / 4;
  /** `seconds` of a quiet hum encoded as a map's recording is. */
  const recording = async (seconds: number) => {
    const hum = Float32Array.from(
      { length: OPUS_RATE * seconds },
      (_, i) => HUM_PEAK * Math.sin((2 * Math.PI * HUM_HZ * i) / OPUS_RATE),
    );
    return (await encoder())([hum], OPUS_RATE, BITRATE);
  };
  const peak = (samples: Float32Array) => samples.reduce((most, s) => Math.max(most, Math.abs(s)), 0);
  /** The JavaScript decoder, counting how often the engine asked for it. */
  const counted = () => {
    const asked = { loads: 0 };
    const oggOpusDecoder = async (): Promise<OggOpusDecoder> => {
      asked.loads++;
      return loadOggOpusDecoder(await wasm(OGG_OPUS_DECODER_WASM));
    };
    return { asked, oggOpusDecoder };
  };

  /** A context that decodes any Ogg file as a 20 ms clip, and so passes the Opus probe. */
  class OggContext extends DecodingContext {
    override async decodeAudioData(bytes: ArrayBuffer): Promise<AudioBuffer> {
      if (new TextDecoder().decode(new Uint8Array(bytes, 0, 4)) !== 'OggS')
        return super.decodeAudioData(bytes);
      return this.createBuffer(1, OPUS_RATE / 50, OPUS_RATE) as unknown as AudioBuffer;
    }
  }

  it('speaks a recording through the JavaScript decoder, loaded only then', async () => {
    const { asked, oggOpusDecoder } = counted();
    // The test's context decodes its wav clips and refuses Ogg Opus, as Safari before 18.4 does.
    const { engine, ctx } = await running(new DecodingContext(), { oggOpusDecoder });
    expect(await engine.playNarration(clip(1))).toBe(true);
    expect(asked.loads).toBe(0);
    expect(await engine.playNarration(await recording(2))).toBe(true);
    const buffer = ctx.sources.at(-1)?.buffer as AudioBuffer | undefined;
    expect([buffer?.sampleRate, buffer?.duration]).toEqual([OPUS_RATE, 2]);
    expect(peak(buffer?.getChannelData(0) ?? new Float32Array())).toBeCloseTo(HUM_PEAK, 1);
    expect(asked.loads).toBe(1);
    expect(engine.narrationState()).toMatchObject({ status: 'playing', durationS: 2 });
  });

  it('leaves a clip silent that a context with Ogg Opus refused, without loading the decoder', async () => {
    const { asked, oggOpusDecoder } = counted();
    const { engine } = await running(new OggContext(), { oggOpusDecoder });
    expect(await engine.playNarration(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(await engine.playNarration(await recording(1))).toBe(true);
    expect(asked.loads).toBe(0);
  });
});
