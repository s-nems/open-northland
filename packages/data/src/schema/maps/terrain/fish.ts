/** One fish swarm at a half-cell node, labelled with the continent at that node. */
export interface MapFishSwarm {
  readonly hx: number;
  readonly hy: number;
  readonly count: number;
  readonly continent: number;
}
