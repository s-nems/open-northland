import { z } from 'zod';

/** One populated `lafm` fish-swarm slot, at half-cell resolution like the sim grid. The record's own
 *  continent number is not imported: a swarm belongs to the `continents` lane's water under it. */
export const MapFishSwarm = z.strictObject({
  hx: z.number().int().nonnegative(),
  hy: z.number().int().nonnegative(),
  count: z.number().int().min(1).max(30),
});
export type MapFishSwarm = z.infer<typeof MapFishSwarm>;
