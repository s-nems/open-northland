/** One fish swarm at a half-cell node. It carries no water of its own: a swarm belongs to the water of
 *  the `continents` lane under it. */
export interface MapFishSwarm {
  readonly hx: number;
  readonly hy: number;
  readonly count: number;
}
