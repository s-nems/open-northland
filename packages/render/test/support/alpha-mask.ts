import { type AlphaMask, lazyAlphaMask } from '../../src/gpu/sprite-pool/picking/alpha-mask.js';

const RGBA = 4;
const ALPHA = 3;

/** The mask of a page whose RGBA pixels are `rgba`, its coverage in `channel`. */
export function pixelMask(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  channel = ALPHA,
): AlphaMask {
  const rowBytes = width * RGBA;
  return lazyAlphaMask(width, height, { channel, stride: RGBA }, (y0, rows) =>
    rgba.subarray(y0 * rowBytes, (y0 + rows) * rowBytes),
  );
}
