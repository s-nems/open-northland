/** The most fish swarms a map holds: the records of the original map file's fish table, which the
 *  fullest shipped maps fill. */
export const MAX_FISH_SWARMS = 500;
/** The most fish one swarm holds (original behavior). */
export const MAX_FISH_PER_SWARM = 30;

/** One fish swarm at a half-cell node. It carries no water of its own: a swarm belongs to the water of
 *  the `continents` lane under it. */
export interface MapFishSwarm {
  readonly hx: number;
  readonly hy: number;
  readonly count: number;
}
