/**
 * 20 ms of digital silence as Ogg Opus (mono, 48 kHz), 163 bytes encoded for this repository by
 * ffmpeg's libopus with bit-exact flags. A browser decodes it exactly when it decodes Ogg Opus at all,
 * which tells a browser without the codec from one corrupt clip.
 */
const OPUS_PROBE_BASE64 =
  'T2dnUwACAAAAAAAAAAAAAAAAAAAAAAIotXIBE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAAAAAAAABAAAASZW+VAEu' +
  'T3B1c1RhZ3MGAAAAZmZtcGVnAQAAABQAAABlbmNvZGVyPUxhdmMgbGlib3B1c09nZ1MABPgEAAAAAAAAAAAAAAIAAADbWnPVAgcG' +
  'CAvmOyOrYAgIrLMOxg==';

/** Whether a context's decoder takes Ogg Opus: asked of it once, on the first call, and shared after. */
export type OpusProbe = () => Promise<boolean>;

/** The probe over `decode`, a context's `decodeAudioData`. A decoder can answer bytes it does not
 *  understand with an empty buffer instead of a rejection; that counts as no. */
export function opusProbe(decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>): OpusProbe {
  let answer: Promise<boolean> | null = null;
  return () => {
    answer ??= decode(Uint8Array.from(atob(OPUS_PROBE_BASE64), (c) => c.charCodeAt(0)).buffer).then(
      (buffer) => buffer.length > 0,
      () => false,
    );
    return answer;
  };
}
