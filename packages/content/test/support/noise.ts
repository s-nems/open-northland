const LCG_MULTIPLIER = 1_664_525;
const LCG_INCREMENT = 1_013_904_223;
const LCG_HIGH_BITS = 24;

/** `length` bytes of a linear congruential generator from `seed`, which gzip cannot shrink. */
export function noise(length: number, seed = 1): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    bytes[i] = state >>> LCG_HIGH_BITS;
  }
  return bytes;
}

/** A run of text gzip can barely shrink: letters and digits picked by `noise`. */
export function incompressibleText(length: number): string {
  const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return new TextDecoder().decode(noise(length).map((byte) => LETTERS.charCodeAt(byte % LETTERS.length)));
}
