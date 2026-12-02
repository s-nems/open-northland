/** 16-bit PCM full scale. */
export const INT16_SCALE = 2 ** 15;
const INT16_MAX = 32767;

/** Float samples in the decoders' -1..1 scale as signed 16-bit integers, rounded and clamped; a
 *  decoded 16-bit wav comes back bit for bit. */
export function toInt16(channel: Float32Array): Int16Array {
  const out = new Int16Array(channel.length);
  for (let i = 0; i < channel.length; i++)
    out[i] = Math.max(-INT16_SCALE, Math.min(INT16_MAX, Math.round((channel[i] ?? 0) * INT16_SCALE)));
  return out;
}

/** The channels mixed down to one, each weighted equally. */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const [first] = channels;
  if (first === undefined) return new Float32Array(0);
  if (channels.length === 1) return first;
  const mono = new Float32Array(first.length);
  for (const channel of channels)
    for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / channels.length;
  return mono;
}
