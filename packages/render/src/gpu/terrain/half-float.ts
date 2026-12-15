/** IEEE 754 half precision: 10 mantissa bits, exponent bias 15, the smallest normal exponent -14. */
const MANTISSA_BITS = 10;
const MANTISSA_SCALE = 1 << MANTISSA_BITS;
const EXPONENT_BIAS = 15;
const MIN_NORMAL_EXPONENT = -14;
const MAX_EXPONENT = 15;
const SIGN_BIT = 0x8000;
/** A subnormal is a whole number of these. */
const SUBNORMAL_STEP = 2 ** (MIN_NORMAL_EXPONENT - MANTISSA_BITS);

/** The value of half-float `bits`, a finite number. */
export function fromHalfBits(bits: number): number {
  const sign = bits & SIGN_BIT ? -1 : 1;
  const exponent = (bits >> MANTISSA_BITS) & ((1 << 5) - 1);
  const mantissa = bits & (MANTISSA_SCALE - 1);
  if (exponent === 0) return sign * mantissa * SUBNORMAL_STEP;
  return sign * (1 + mantissa / MANTISSA_SCALE) * 2 ** (exponent - EXPONENT_BIAS);
}

/** The half-float bits holding exactly `value`, or null when no half float does: a vertex attribute of
 *  half floats then reads the value its float did. */
export function exactHalfBits(value: number): number | null {
  if (value === 0) return Object.is(value, -0) ? SIGN_BIT : 0;
  if (!Number.isFinite(value)) return null;
  const sign = value < 0 ? SIGN_BIT : 0;
  const magnitude = Math.abs(value);
  let exponent = Math.max(MIN_NORMAL_EXPONENT - 1, Math.floor(Math.log2(magnitude)));
  if (exponent > MAX_EXPONENT) return null;
  let bits: number;
  if (exponent < MIN_NORMAL_EXPONENT) {
    bits = sign | Math.round(magnitude / SUBNORMAL_STEP);
  } else {
    let mantissa = Math.round((magnitude / 2 ** exponent - 1) * MANTISSA_SCALE);
    // A logarithm rounded below a power of two leaves a full mantissa: the next exponent's zero.
    if (mantissa === MANTISSA_SCALE) {
      mantissa = 0;
      exponent++;
      if (exponent > MAX_EXPONENT) return null;
    }
    bits = sign | ((exponent + EXPONENT_BIAS) << MANTISSA_BITS) | mantissa;
  }
  return fromHalfBits(bits) === value ? bits : null;
}
