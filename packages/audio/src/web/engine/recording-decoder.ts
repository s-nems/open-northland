import type { DecodedOggOpus, OggOpusDecoder } from '@open-northland/formats/audio/opus';
import type { OpusProbe } from './opus-probe.js';

/**
 * Decodes a map's Ogg Opus recordings: through the context, and where the context decodes no Ogg Opus
 * at all, through the JavaScript decoder, loaded only then. A clip neither decodes is null.
 */
export class RecordingDecoder {
  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly decodesOpus: OpusProbe,
    /** The JavaScript decoder of a context without Ogg Opus, or null to leave such a clip silent. */
    private readonly oggOpus: (() => Promise<OggOpusDecoder>) | null,
  ) {}

  async decode(clip: Uint8Array): Promise<AudioBuffer | null> {
    try {
      // The context takes the bytes it decodes, so it gets a copy and the caller keeps the clip.
      const decoded = await this.ctx.decodeAudioData(clip.slice().buffer);
      if (decoded.duration > 0) return decoded;
    } catch {
      // Answered below: a context with Ogg Opus refused this clip itself.
    }
    if (this.oggOpus === null || (await this.decodesOpus())) return null;
    try {
      const pcm = (await this.oggOpus())(clip);
      return pcm === null ? null : this.bufferOf(pcm);
    } catch {
      return null;
    }
  }

  private bufferOf({ channels, sampleRate }: DecodedOggOpus): AudioBuffer | null {
    const length = channels[0]?.length ?? 0;
    if (length === 0) return null;
    const buffer = this.ctx.createBuffer(channels.length, length, sampleRate);
    channels.forEach((samples, channel) => {
      buffer.getChannelData(channel).set(samples);
    });
    return buffer;
  }
}
