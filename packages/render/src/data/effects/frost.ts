import { components } from '@open-northland/sim';
import { frac } from './random.js';

const { FROST_FULL, meltedFrost } = components;
const AMOUNT_STEPS = 255;
const PATTERN_SEEDS = 64;

/** A drawn body's frost points as the sim keeps them (`DrawItem.frost`, `DrawItem.frostTick`). */
export interface FrostSource {
  readonly ref: number;
  readonly frost?: number;
  readonly frostTick?: number;
}

/** The frost on `source` at `tick`, 0..1: recorded points less their melt, or held while frozen solid. */
export function frostShare(source: FrostSource, tick: number): number {
  if (source.frost === undefined) return 0;
  const points =
    source.frostTick === undefined ? source.frost : meltedFrost(source.frost, tick - source.frostTick);
  return Math.min(1, points / FROST_FULL);
}

/** Whether `source`'s frost changes between frames: melting, not gone and not held. */
export function frostMelts(source: FrostSource, tick: number): boolean {
  return source.frostTick !== undefined && frostShare(source, tick) > 0;
}

/** The `aFrost` value of a body: its coverage in a byte under a six-bit pattern seed, or 0 for none. */
export function packedFrost(source: FrostSource, tick: number): number {
  const amount = Math.round(frostShare(source, tick) * AMOUNT_STEPS);
  if (amount === 0) return 0;
  const seed = Math.floor(frac(source.ref, 0) * PATTERN_SEEDS);
  return amount + seed * (AMOUNT_STEPS + 1);
}
