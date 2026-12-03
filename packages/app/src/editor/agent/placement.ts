import type { PlacementGround, PlacementPort } from '@open-northland/editor-agent/ports';
import { GROUND_FACT, NODE_FACT } from '@open-northland/sim';
import { type FootprintOf, type StartWorld, startGround, type WorldGround } from '../units/start-ground.js';

/** An editor world as the agent's placement reads it: what every node allows and its ground lattice. */
export interface PlacementWorld extends StartWorld {
  readonly groundEdges: ArrayLike<number>;
}

/** The ground of `world` the agent places on: the editor's own start ground, nobody leaving. */
export interface WorldPlacementGround extends PlacementGround {
  readonly start: WorldGround;
}

/**
 * The placement ground of `world`: the start ground the editor's placement reads, the walks of its
 * ground lattice over the nodes a walk may enter, and the bare ground under whatever stands there.
 */
export function placementGround(world: PlacementWorld, footprint: FootprintOf): WorldPlacementGround {
  const { width, height, facts, ground } = world.hexes;
  const bare = (fact: number) => (hx: number, hy: number) => ((ground[hy * width + hx] ?? 0) & fact) !== 0;
  return {
    start: startGround(world, footprint, null),
    walking: {
      width,
      height,
      edges: world.groundEdges,
      enters: (node) => ((facts[node] ?? 0) & NODE_FACT.walk) !== 0,
    },
    bare: { walks: bare(GROUND_FACT.walk), builds: bare(GROUND_FACT.build) },
  };
}

/** The placement of a host that builds no world yet: every terrain tool answers that it is unavailable. */
export const UNBUILT_PLACEMENT: PlacementPort = {
  ground: async () => null,
  unavailable: 'The editor has not built the ground of this scope yet.',
  houseOf: () => undefined,
  sails: () => false,
};
