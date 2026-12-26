/**
 * Fixed-point math for the simulation: an integer-valued double where one whole unit (one tile) is
 * ONE == 65536. Float results can differ across CPUs and engines, so every state-affecting value in
 * `sim` is fixed point; rendering may use plain floats because it never feeds back.
 *
 * A double rather than an int32, because JS doubles represent integers exactly up to 2^53 and the
 * basic ops (+ - * with Math.round/trunc over integer-valued doubles) are IEEE-deterministic across
 * platforms. Never use Math.sqrt/sin/cos/pow here; add an integer helper instead (see fx.isqrt).
 *
 * Safe range: keep magnitudes below ~2^25 units so `mul`'s intermediate product stays exact under 2^53.
 *
 * `Fixed` is branded, so a raw `number` is not assignable to it and the `fx` helpers are the only mint
 * authority: `fx.fromInt(1)`, not the literal `1`.
 */
import type { Brand } from './brand.js';
export type Fixed = Brand<number, 'Fixed'>;

const SHIFT = 16;
export const ONE: Fixed = (1 << SHIFT) as Fixed; // 65536

/** Fixed-point zero - the additive identity (a from-rest gait, a heading sentinel, the origin). */
export const ZERO: Fixed = 0 as Fixed;

/**
 * The smallest positive Fixed - one scaled-integer ulp (1/65536 of a unit). The floor for per-tick
 * quanta minted by division (`ONE/duration` truncates): a quantum truncated to 0 makes no progress
 * ever, so a consumer that must terminate floors it here instead of stalling.
 */
export const ULP: Fixed = 1 as Fixed;
const MAX_SAFE = Number.MAX_SAFE_INTEGER; // 2^53 - 1
/** The largest `wrap` period, so its mask `period - 1` fits an int32. */
const MAX_WRAP_PERIOD = 2 ** 31;

/** Build-time switch for the overflow asserts. The app's production build defines it `false`, so the
 *  minifier drops every assert branch; tests, benches and the dev server leave it undefined, asserts on. */
declare const __SIM_ASSERTS__: boolean | undefined;
const DEV: boolean = typeof __SIM_ASSERTS__ === 'boolean' ? __SIM_ASSERTS__ : true;

// A helper is inlined into its callers by bytecode size, so each one tests `DEV` itself and calls its
// assert only then, and an assert calls out to throw: with the checks and their messages in place, a
// helper was several times the size of its arithmetic and many call sites stayed real calls.
function assertSafe(n: number, op: string): void {
  if (!Number.isSafeInteger(n)) throwOverflow(n, op);
}

function throwOverflow(n: number, op: string): never {
  throw new Error(`fixed-point overflow in ${op}: ${n} exceeds the safe integer range`);
}

/** Guard the intermediate `a*b` product of `mul`/`mulDiv` (already computed as `p`) against
 *  exceeding the exact-integer range. */
function assertProductSafe(p: number, a: number, b: number, op: string): void {
  if (Math.abs(p) > MAX_SAFE) throwProductOverflow(a, b, op);
}

function throwProductOverflow(a: number, b: number, op: string): never {
  throw new Error(`fixed-point overflow in ${op}: |${a} * ${b}| exceeds 2^53; reduce magnitudes`);
}

function throwDivisionByZero(): never {
  throw new Error('fixed-point division by zero');
}

export const fx = {
  fromInt(n: number): Fixed {
    const v = n * ONE;
    if (DEV) assertSafe(v, 'fromInt');
    return v as Fixed;
  },
  /** Truncate toward zero to an integer. */
  toInt(a: Fixed): number {
    return Math.trunc(a / ONE);
  },
  /** Use only at boundaries (e.g. parsing content). */
  fromFloat(f: number): Fixed {
    return Math.round(f * ONE) as Fixed;
  },
  /** Use only for rendering/inspection. */
  toFloat(a: Fixed): number {
    return a / ONE;
  },
  add(a: Fixed, b: Fixed): Fixed {
    const v = a + b;
    if (DEV) assertSafe(v, 'add');
    return v as Fixed;
  },
  sub(a: Fixed, b: Fixed): Fixed {
    const v = a - b;
    if (DEV) assertSafe(v, 'sub');
    return v as Fixed;
  },
  /** Multiply two Fixeds. Intermediate `a*b` must stay < 2^53 (see safe range above). */
  mul(a: Fixed, b: Fixed): Fixed {
    const p = a * b;
    if (DEV) assertProductSafe(p, a, b, 'mul');
    // Deterministic rounding toward zero of the scaled product.
    return Math.trunc(p / ONE) as Fixed;
  },
  /** A Fixed times an integer count: `mul(fromInt(n), a)` exactly, without the scaled intermediate. */
  mulInt(a: Fixed, n: number): Fixed {
    const v = a * n;
    if (DEV) assertSafe(v, 'mulInt');
    return v as Fixed;
  },
  min(a: Fixed, b: Fixed): Fixed {
    return Math.min(a, b) as Fixed;
  },
  max(a: Fixed, b: Fixed): Fixed {
    return Math.max(a, b) as Fixed;
  },
  /** Divide two Fixeds. */
  div(a: Fixed, b: Fixed): Fixed {
    if (b === 0) throwDivisionByZero();
    const scaled = a * ONE;
    if (DEV) assertSafe(scaled, 'div');
    return Math.trunc(scaled / b) as Fixed;
  },
  /**
   * Divide two Fixeds, rounding the quotient up. For minting per-tick step quanta from a duration:
   * `divCeil(ONE, ticks)` guarantees `ticks` steps cover the whole unit, where plain `div` truncates
   * and leaves an ulp-scale remainder that costs a nearly-stationary extra step. Positive divisor only,
   * and integer-exact through the same float guess plus correction as {@link fx.isqrt}.
   */
  divCeil(a: Fixed, b: Fixed): Fixed {
    if (b <= 0) throw new Error('fixed-point divCeil requires a positive divisor');
    const scaled = a * ONE;
    if (DEV) assertSafe(scaled, 'divCeil');
    let q = Math.trunc(scaled / b); // float guess; corrected to the exact ceiling below
    while (q * b < scaled) q++;
    while ((q - 1) * b >= scaled) q--;
    return q as Fixed;
  },
  /**
   * `a·b/c` with a single truncation toward zero: the scales cancel, so there is no intermediate
   * fixed-point rounding, unlike `mul` then `div`, which truncates twice and can shave several ulps.
   * When `a === c` the result is exactly `b`. Intermediate `a*b` must stay < 2^53, dev-asserted like
   * {@link fx.mul}.
   */
  mulDiv(a: Fixed, b: Fixed, c: Fixed): Fixed {
    if (c === 0) throwDivisionByZero();
    const p = a * b;
    if (DEV) assertProductSafe(p, a, b, 'mulDiv');
    return Math.trunc(p / c) as Fixed;
  },
  /**
   * `a`'s place in a cycle of a power-of-two `period`, floored into `[0, period)` for negative `a` too:
   * the low bits of its two's-complement value, exact for every safe integer since the period divides
   * 2^32. Integer operations only, unlike `%`, whose double path V8 falls to once one input is not a Smi.
   */
  wrap(a: Fixed, period: Fixed): Fixed {
    if (DEV && (period <= 0 || period > MAX_WRAP_PERIOD || (period & (period - 1)) !== 0)) {
      throw new Error(`fixed-point wrap period ${period} is not a power of two up to 2^31`);
    }
    return (a & (period - 1)) as Fixed;
  },
  /** Deterministic integer square root of a Fixed; for distances. */
  isqrt(a: Fixed): Fixed {
    if (a <= 0) return 0 as Fixed;
    // sqrt(a/ONE) * ONE  ==  sqrt(a * ONE)
    const scaled = a * ONE;
    if (DEV) assertSafe(scaled, 'isqrt');
    return intSqrt(scaled) as Fixed;
  },
} as const;

/** `floor(sqrt(n))` of a non-negative safe integer, exact on every engine: a float root guess corrected
 *  by integer comparisons. The one place the sim may call `Math.sqrt`. */
export function intSqrt(n: number): number {
  if (n <= 0) return 0;
  let x = Math.floor(Math.sqrt(n));
  while ((x + 1) * (x + 1) <= n) x++;
  while (x * x > n) x--;
  return x;
}
