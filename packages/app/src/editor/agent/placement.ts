import type { ContentSet, MapNode } from '@open-northland/data';
import type { NodeTaker, PlacementGround, PlacementPort } from '@open-northland/editor-agent/ports';
import { GROUND_FACT, NODE_FACT } from '@open-northland/sim';
import { hexAt } from '../layers/hexes.js';
import {
  type FootprintOf,
  type StartWorld,
  startGround,
  takerOn,
  type WorldGround,
} from '../units/start-ground.js';
import { type EntityValues, entityValue } from '../view/world/entity-values.js';

/** An editor world as the agent's placement reads it: what every node allows and its ground lattice. */
export interface PlacementWorld extends StartWorld {
  readonly groundEdges: ArrayLike<number>;
  /** The landscape graphic of each resource node the snapshot leaves out, by entity id. */
  readonly resourceGraphics?: EntityValues;
}

/** The name the terrain gives a landscape graphic, by its content index; null for none. */
export type ObjectNameOf = (graphic: number) => string | null;

/** The `EditName` of each landscape graphic of `content`, by its index. */
export function objectNames(content: Pick<ContentSet, 'landscapeGfx'>): ObjectNameOf {
  const names = new Map<number, string>();
  for (const graphic of content.landscapeGfx)
    if (graphic.editName !== undefined && !names.has(graphic.index))
      names.set(graphic.index, graphic.editName);
  return (graphic) => names.get(graphic) ?? null;
}

/** What takes node `(hx, hy)` of `world`: a landscape object by its name, else the unit standing there. */
function takerOf(world: PlacementWorld, objectName: ObjectNameOf, hx: number, hy: number): NodeTaker | null {
  const taker = hexAt(world.hexes, hx, hy)?.taker ?? null;
  if (taker === null) return null;
  const graphic =
    taker.kind === 'landscape'
      ? taker.typeId
      : world.resourceGraphics === undefined
        ? undefined
        : entityValue(world.resourceGraphics, taker.id);
  if (graphic !== undefined) {
    const name = objectName(graphic);
    return name === null ? null : { kind: 'object', name };
  }
  const unit = takerOn(world, hx, hy);
  return unit === null ? null : { kind: 'unit', at: unit.node };
}

/** The ground of `world` the agent places on: the editor's own start ground, nobody leaving, and the
 *  same ground without the units standing on some nodes. */
export interface WorldPlacementGround extends PlacementGround {
  readonly start: WorldGround;
  without(units: readonly MapNode[]): WorldGround;
}

/**
 * The placement ground of `world`: the start ground the editor's placement reads, the walks of its
 * ground lattice over the nodes a walk may enter, the bare ground under whatever stands there, and with
 * `objectName` what takes each node. The ground without some units waives what a unit standing on one
 * of their nodes takes, whoever owns it.
 */
export function placementGround(
  world: PlacementWorld,
  footprint: FootprintOf,
  objectName?: ObjectNameOf,
): WorldPlacementGround {
  const { width, height, facts, ground } = world.hexes;
  const bare = (fact: number) => (hx: number, hy: number) => ((ground[hy * width + hx] ?? 0) & fact) !== 0;
  const without = (units: readonly MapNode[]): WorldGround => {
    const left = new Set(units.map(({ hx, hy }) => hy * width + hx));
    const clears = (hx: number, hy: number): boolean => {
      const taker = takerOn(world, hx, hy);
      return taker !== null && left.has(taker.node.hy * width + taker.node.hx);
    };
    return startGround(world, footprint, { seat: null, units: [], clears });
  };
  return {
    without,
    start: startGround(world, footprint, null),
    walking: {
      width,
      height,
      edges: world.groundEdges,
      enters: (node) => ((facts[node] ?? 0) & NODE_FACT.walk) !== 0,
    },
    bare: { walks: bare(GROUND_FACT.walk), builds: bare(GROUND_FACT.build) },
    ...(objectName === undefined ? {} : { taker: (hx, hy) => takerOf(world, objectName, hx, hy) }),
  };
}

/** The placement of a host that builds no world yet: every terrain tool answers that it is unavailable. */
export const UNBUILT_PLACEMENT: PlacementPort = {
  ground: async () => null,
  unavailable: 'The editor has not built the ground of this scope yet.',
  houseOf: () => undefined,
  sails: () => false,
};
