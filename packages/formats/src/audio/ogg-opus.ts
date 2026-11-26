import { asciiAt, oggStream, opensWithPacket, readOggPackets } from './ogg.js';

/**
 * Ogg Opus encapsulation (RFC 7845, channel mapping family 0) of packets an Opus encoder produced:
 * the identification header, an empty comment header and the audio pages, with granule positions in
 * 48 kHz samples and the stream's end trimmed by the last page's granule.
 */
export interface OggOpusStream {
  /** Mapping family 0 carries one or two channels. */
  readonly channelCount: number;
  /** Rate of the source before encoding, informational for decoders. */
  readonly inputSampleRate: number;
  /** 48 kHz samples the decoder drops from the start: the encoder's lookahead. */
  readonly preSkip: number;
  /** 48 kHz samples each packet decodes to. */
  readonly packetSamples: number;
  /** 48 kHz samples of audio after the pre-skip; later decoded samples are trimmed. */
  readonly samples: number;
  readonly packets: readonly Uint8Array[];
  readonly serial: number;
  readonly vendor: string;
}

/** OpusHead layout (RFC 7845 section 5.1); output gain at 16-17 stays zero. */
const OPUS_HEAD_BYTES = 19;
const HEAD_VERSION_OFFSET = 8;
const HEAD_CHANNELS_OFFSET = 9;
const HEAD_PRE_SKIP_OFFSET = 10;
const HEAD_INPUT_RATE_OFFSET = 12;
const HEAD_MAPPING_FAMILY_OFFSET = 18;
/** OpusTags layout (section 5.2): magic, vendor length, vendor, then a zero user comment count. */
const TAGS_MAGIC_BYTES = 8;
const TAGS_LENGTH_FIELD_BYTES = 4;
const OPUS_VERSION = 1;
const MAPPING_FAMILY_RTP = 0;
const MAX_FAMILY_0_CHANNELS = 2;
const MAX_PRE_SKIP = 0xffff;
/** OpusHead's version byte: a reader takes any minor version of major version 0. */
const VERSION_MAJOR_SHIFT = 4;

export function oggOpus(stream: OggOpusStream): Uint8Array {
  if (stream.channelCount < 1 || stream.channelCount > MAX_FAMILY_0_CHANNELS)
    throw new Error(`ogg opus: ${stream.channelCount} channels`);
  if (stream.preSkip < 0 || stream.preSkip > MAX_PRE_SKIP)
    throw new Error(`ogg opus: pre-skip ${stream.preSkip}`);
  const end = stream.preSkip + stream.samples;
  if (stream.packets.length * stream.packetSamples < end)
    throw new Error('ogg opus: packets end before the samples they should hold');
  const head = new Uint8Array(OPUS_HEAD_BYTES);
  const view = new DataView(head.buffer);
  head.set(ascii('OpusHead'));
  head[HEAD_VERSION_OFFSET] = OPUS_VERSION;
  head[HEAD_CHANNELS_OFFSET] = stream.channelCount;
  view.setUint16(HEAD_PRE_SKIP_OFFSET, stream.preSkip, true);
  view.setUint32(HEAD_INPUT_RATE_OFFSET, stream.inputSampleRate, true);
  head[HEAD_MAPPING_FAMILY_OFFSET] = MAPPING_FAMILY_RTP;
  const vendor = new TextEncoder().encode(stream.vendor);
  const vendorAt = TAGS_MAGIC_BYTES + TAGS_LENGTH_FIELD_BYTES;
  const tags = new Uint8Array(vendorAt + vendor.length + TAGS_LENGTH_FIELD_BYTES);
  tags.set(ascii('OpusTags'));
  new DataView(tags.buffer).setUint32(TAGS_MAGIC_BYTES, vendor.length, true);
  tags.set(vendor, vendorAt);
  return oggStream(stream.serial, [
    { data: head, granule: 0, flush: true },
    { data: tags, granule: 0, flush: true },
    ...stream.packets.map((data, i) => ({ data, granule: Math.min((i + 1) * stream.packetSamples, end) })),
  ]);
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

/** Opus codes 48 kHz audio; a packet's frames are counted in its samples. */
const OPUS_RATE = 48_000;
/** The longest a packet may last, 120 ms (RFC 6716 section 3.2.5). */
const MAX_PACKET_SAMPLES = 5760;
/** A packet lasts at most this long, so an encoder's last packet runs this far past its source. */
export const MAX_OPUS_PACKET_SECONDS = MAX_PACKET_SAMPLES / OPUS_RATE;
/** The TOC byte (RFC 6716 section 3.1): the configuration in its top five bits, the frame count code
 *  in its lowest two; a code 3 packet's second byte holds its frame count in its lowest six bits. */
const CONFIG_SHIFT = 3;
const COUNT_CODE_MASK = 0x03;
const ONE_FRAME = 0;
const ARBITRARY_FRAMES = 3;
const FRAME_COUNT_MASK = 0x3f;
const SILK_CONFIGS = 12;
const HYBRID_CONFIGS = 16;
/** The frame sizes, in 48 kHz samples, of each mode's configurations in turn. */
const SILK_FRAMES = [480, 960, 1920, 2880] as const;
const HYBRID_FRAMES = [480, 960] as const;
const CELT_FRAMES = [120, 240, 480, 960] as const;
/** The bytes of a packet's head this reader needs: the whole OpusHead of family 0. */
const HEAD_BYTES = OPUS_HEAD_BYTES;
const MAGIC_BYTES = 8;

/** Whether `bytes` opens as an Ogg Opus file does: an Ogg page whose first packet is an OpusHead. */
export function isOggOpus(bytes: Uint8Array): boolean {
  return opensWithPacket(bytes, 'OpusHead');
}

/** The 48 kHz samples one audio packet decodes to, or null for a packet no decoder takes. */
function packetSamples(head: readonly number[], length: number): number | null {
  const toc = head[0];
  if (toc === undefined) return null;
  const config = toc >> CONFIG_SHIFT;
  const frame =
    config < SILK_CONFIGS
      ? SILK_FRAMES[config % SILK_FRAMES.length]
      : config < HYBRID_CONFIGS
        ? HYBRID_FRAMES[config % HYBRID_FRAMES.length]
        : CELT_FRAMES[config % CELT_FRAMES.length];
  const code = toc & COUNT_CODE_MASK;
  const frames =
    code === ONE_FRAME ? 1 : code < ARBITRARY_FRAMES ? 2 : length < 2 ? 0 : (head[1] ?? 0) & FRAME_COUNT_MASK;
  const samples = (frame ?? 0) * frames;
  return samples === 0 || samples > MAX_PACKET_SAMPLES ? null : samples;
}

/** What an Ogg Opus file decodes to: its channels and its seconds before its end is trimmed. */
export interface OggOpusLength {
  readonly channels: number;
  readonly seconds: number;
}

/**
 * What an Ogg Opus file decodes to: the channels of its OpusHead, which must be of major version 0
 * and channel mapping family 0 (RFC 7845 section 5.1), so one or two; and the seconds of the frames
 * every audio packet's TOC byte names (RFC 6716 section 3.1), less the pre-skip. It counts the
 * packets a decoder reads and never trusts a granule position, which a file may set to anything.
 * Null for a file that is not one well-formed Ogg Opus stream of that head (`readOggPackets`) or
 * holds a packet no decoder takes.
 */
export function oggOpusLength(bytes: Uint8Array): OggOpusLength | null {
  let index = 0;
  let channels = 0;
  let preSkip = 0;
  let samples = 0;
  const read = readOggPackets(bytes, HEAD_BYTES, (head, length) => {
    const packet = index++;
    if (packet === 0) {
      const version = head[HEAD_VERSION_OFFSET] ?? 0;
      channels = head[HEAD_CHANNELS_OFFSET] ?? 0;
      preSkip = (head[HEAD_PRE_SKIP_OFFSET] ?? 0) | ((head[HEAD_PRE_SKIP_OFFSET + 1] ?? 0) << 8);
      return (
        asciiAt(head, 0, 'OpusHead') &&
        head.length === OPUS_HEAD_BYTES &&
        version >> VERSION_MAJOR_SHIFT === 0 &&
        head[HEAD_MAPPING_FAMILY_OFFSET] === MAPPING_FAMILY_RTP &&
        channels >= 1 &&
        channels <= MAX_FAMILY_0_CHANNELS
      );
    }
    if (packet === 1) return asciiAt(head, 0, 'OpusTags') && length >= MAGIC_BYTES;
    const counted = packetSamples(head, length);
    if (counted === null) return false;
    samples += counted;
    return true;
  });
  // A stream needs both its headers.
  if (!read || index < 2) return null;
  return { channels, seconds: Math.max(0, samples - preSkip) / OPUS_RATE };
}
