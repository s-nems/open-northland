/** Clamp `v` into the inclusive `[lo, hi]` range (callers pass `lo ≤ hi`). */
export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

export function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1);
}

/** Linear interpolate from `a` to `b` by `t`, unclamped - a bounded blend clamps `t` itself. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Hermite ease of `v` from 0 at `lo` to 1 at `hi`, clamped outside that range. */
export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp01((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

/** Fast at first, settling into 1. `t` runs 0 to 1. */
export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Slow at first, like a fall. `t` runs 0 to 1. */
export function easeInQuad(t: number): number {
  return t * t;
}
