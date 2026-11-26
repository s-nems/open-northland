import type { Seat } from '@open-northland/data/map-format';
import {
  type BuildingGround,
  MIN_START_GAP_HEXES,
  type PlacedShape,
  type StartGround,
  type StartNode,
} from '@open-northland/editor/players';
import {
  entityById,
  hexDistanceBetween,
  NODE_FACT,
  type NodeFactsAnswer,
  type WorldSnapshot,
} from '@open-northland/sim';
import { ownerPlayerOf } from '../../../../game/snapshot/index.js';
import { type HexTaker, hexAt } from '../../layers/hexes.js';

/** The editor world a start is placed on: what every node allows and what stands there. */
export interface StartWorld {
  readonly hexes: NodeFactsAnswer;
  readonly snapshot: WorldSnapshot;
}

/** The ground a building of record `house` at `level` takes with its anchor on a node. */
export type FootprintOf = (house: string, level: number, at: StartNode) => BuildingGround | null;

/** The node facts that something stands on or keeps clear. */
const TAKEN = NODE_FACT.blocked | NODE_FACT.kept | NODE_FACT.held;

/**
 * The ground of `world` for an edit of `seat`'s start: each node as the world answers it, a node only
 * the seat's own things take counted open but for water, as the edit moves or replaces them. A building
 * keeps a node of the facts' margin and stands its walls where the facts let building, as the game's
 * placement rule reads them; a person stands where a settler may and no other unit does.
 */
export function startGround(world: StartWorld, footprint: FootprintOf, seat: Seat | null): StartGround {
  const { hexes, snapshot } = world;
  const factsAt = (hx: number, hy: number): number => hexes.facts[hy * hexes.width + hx] ?? 0;
  const own = (hx: number, hy: number): boolean => {
    if (seat === null || (factsAt(hx, hy) & TAKEN) === 0) return false;
    const taker = hexAt(hexes, hx, hy)?.taker;
    const thing = taker?.kind === 'entity' ? entityById(snapshot, taker.id) : undefined;
    return thing !== undefined && ownerPlayerOf(thing) === seat;
  };
  const open = (fact: number) => (hx: number, hy: number) => {
    const facts = factsAt(hx, hy);
    return (facts & fact) !== 0 || ((facts & NODE_FACT.water) === 0 && own(hx, hy));
  };
  const free = open(NODE_FACT.walk);
  return {
    width: hexes.width,
    height: hexes.height,
    footprint,
    keeps: open(NODE_FACT.zone),
    walls: open(NODE_FACT.build),
    stands: (hx, hy) => free(hx, hy) && ((factsAt(hx, hy) & NODE_FACT.held) === 0 || own(hx, hy)),
    water: (hx, hy) => (factsAt(hx, hy) & NODE_FACT.water) !== 0,
  };
}

/** Why a start may not stand on a node (UI.md "Error state"): the edge of the map, water, a thing that
 *  stands or keeps the ground clear there, ground that takes no building or nobody, or another start too
 *  near. */
export type StartRefusal =
  | { readonly kind: 'edge' }
  | { readonly kind: 'water' }
  | { readonly kind: 'taken'; readonly taker: HexTaker | null }
  | { readonly kind: 'ground'; readonly at: StartNode; readonly building: boolean }
  | { readonly kind: 'gap'; readonly seat: Seat };

/** Another seat's start, which a start keeps {@link MIN_START_GAP_HEXES} from. */
export interface OtherStart extends StartNode {
  readonly seat: Seat;
}

/**
 * Why `start`, the unit a seat starts at, may not stand on `anchor` of `ground`, read from `world`; null
 * where it may. A building takes every node of its footprint; any other start the node alone.
 */
export function startRefusal(
  ground: StartGround,
  world: StartWorld,
  start: PlacedShape,
  anchor: StartNode,
  others: readonly OtherStart[],
): StartRefusal | null {
  const shape = start.kind === 'building' ? ground.footprint(start.house, start.level, anchor) : null;
  const kept = shape?.kept ?? [anchor];
  const inMap = ({ hx, hy }: StartNode) => hx >= 0 && hy >= 0 && hx < ground.width && hy < ground.height;
  if (!kept.every(inMap)) return { kind: 'edge' };
  if (kept.some(({ hx, hy }) => ground.water(hx, hy))) return { kind: 'water' };
  const building = start.kind === 'building';
  // A building without a footprint stands anywhere on the map, as the placement takes it.
  const shut =
    shape !== null
      ? (shape.kept.find(({ hx, hy }) => !ground.keeps(hx, hy)) ??
        shape.walls.find(({ hx, hy }) => !ground.walls(hx, hy)))
      : building || ground.stands(anchor.hx, anchor.hy)
        ? undefined
        : anchor;
  if (shut !== undefined) {
    const hex = hexAt(world.hexes, shut.hx, shut.hy);
    return hex === null || hex.take === null
      ? { kind: 'ground', at: shut, building }
      : { kind: 'taken', taker: hex.taker };
  }
  let near: { readonly seat: Seat; readonly hexes: number } | null = null;
  for (const other of others) {
    const hexes = hexDistanceBetween(other.hx, other.hy, anchor.hx, anchor.hy);
    if (hexes < MIN_START_GAP_HEXES && (near === null || hexes < near.hexes))
      near = { seat: other.seat, hexes };
  }
  return near === null ? null : { kind: 'gap', seat: near.seat };
}
