import { hexDistanceBetween, type MapNode, type Seat } from '@open-northland/data';
import type { BuildingHouse } from '@open-northland/editor/objects';
import {
  type BuildingGround,
  MIN_START_GAP_HEXES,
  type PlacedShape,
  type StartGround,
} from '@open-northland/editor/players';
import {
  entityById,
  GROUND_FACT,
  NODE_FACT,
  type NodeFactsAnswer,
  nodeOfPosition,
  type WorldSnapshot,
} from '@open-northland/sim';
import { ownerPlayerOf, placedPositionOf } from '@open-northland/world/game/snapshot/index';
import { type HexTaker, hexAt } from '../layers/hexes.js';

/** The editor world a start is placed on: what every node allows and what stands there. */
export interface StartWorld {
  readonly hexes: NodeFactsAnswer;
  readonly snapshot: WorldSnapshot;
}

/** The ground a building of `house` takes with its anchor on a node. */
export type FootprintOf = (house: BuildingHouse, at: MapNode) => BuildingGround | null;

/** The node facts that something stands on or keeps clear. */
const TAKEN = NODE_FACT.blocked | NODE_FACT.kept | NODE_FACT.held;

/** The ground of a world, which says where it waived a leaving unit's take. */
export interface WorldGround extends StartGround {
  waived(hx: number, hy: number): boolean;
}

/** The units an edit takes off their nodes: they are the seat's, null for units of player 20, whom the
 *  world gives no owner, and they stood on these nodes. */
export interface Leaving {
  readonly seat: Seat | null;
  readonly units: readonly MapNode[];
  /** Whether what takes node `(hx, hy)` goes with the edit too, whoever owns it: what „Zastępuj” takes
   *  off. */
  readonly clears?: (hx: number, hy: number) => boolean;
}

/** The unit that takes node `(hx, hy)` of `world`: the node it stands on and its seat, null for player
 *  20's; null where no unit takes the node. */
export function takerOn(
  world: StartWorld,
  hx: number,
  hy: number,
): { readonly node: MapNode; readonly owner: Seat | null } | null {
  const taker = hexAt(world.hexes, hx, hy)?.taker;
  const thing = taker?.kind === 'entity' ? entityById(world.snapshot, taker.id) : undefined;
  const position = thing === undefined ? undefined : placedPositionOf(thing);
  if (thing === undefined || position === undefined) return null;
  return { node: nodeOfPosition(position.x, position.y), owner: ownerPlayerOf(thing) ?? null };
}

/**
 * The ground of `world` for an edit, each node as the world answers it, as the game's placement rule
 * reads it: a building keeps a node of the facts' margin and stands its walls where they let building,
 * a person stands where a settler may and no other unit does. A node only a unit of `leaving` or a thing
 * it clears takes counts as its ground alone, since the edit moves, replaces or takes off that thing: the
 * take is waived, never what the ground itself allows.
 */
export function startGround(world: StartWorld, footprint: FootprintOf, leaving: Leaving | null): WorldGround {
  const { hexes } = world;
  const at = (hx: number, hy: number) => hy * hexes.width + hx;
  const factsAt = (hx: number, hy: number): number => hexes.facts[at(hx, hy)] ?? 0;
  const groundAt = (hx: number, hy: number): number => hexes.ground[at(hx, hy)] ?? 0;
  const left = new Set(leaving?.units.map((node) => at(node.hx, node.hy)));
  /** Whether a unit of `leaving` is what the facts name on the node. */
  const waived = (hx: number, hy: number): boolean => {
    if (leaving === null || (factsAt(hx, hy) & TAKEN) === 0) return false;
    if (leaving.clears?.(hx, hy) === true) return true;
    const taker = takerOn(world, hx, hy);
    if (taker === null || taker.owner !== leaving.seat) return false;
    return left.has(at(taker.node.hx, taker.node.hy));
  };
  const allows = (fact: number, ground: number) => (hx: number, hy: number) =>
    waived(hx, hy) ? (groundAt(hx, hy) & ground) !== 0 : (factsAt(hx, hy) & fact) !== 0;
  const walks = allows(NODE_FACT.walk, GROUND_FACT.walk);
  return {
    width: hexes.width,
    height: hexes.height,
    footprint,
    keeps: allows(NODE_FACT.zone, GROUND_FACT.build),
    walls: allows(NODE_FACT.build, GROUND_FACT.build),
    stands: (hx, hy) => walks(hx, hy) && ((factsAt(hx, hy) & NODE_FACT.held) === 0 || waived(hx, hy)),
    walks,
    water: (hx, hy) => (factsAt(hx, hy) & NODE_FACT.water) !== 0,
    plants: (hx, hy) => (groundAt(hx, hy) & GROUND_FACT.plant) !== 0,
    waived,
  };
}

/** Why a start may not stand on a node: the edge of the map, water, a thing that
 *  stands or keeps the ground clear there, ground that takes no building or nobody under the anchor, the
 *  walls or the margin, or another start too near; `at` is the node in the way. */
export type StartRefusal =
  | { readonly kind: 'edge' }
  | { readonly kind: 'water' }
  | { readonly kind: 'taken'; readonly taker: HexTaker | null; readonly at: MapNode }
  | {
      readonly kind: 'ground';
      readonly part: 'anchor' | 'walls' | 'margin';
      readonly at: MapNode;
      readonly building: boolean;
    }
  | { readonly kind: 'gap'; readonly seat: Seat };

/** Another seat's start, which a start keeps {@link MIN_START_GAP_HEXES} from. */
export interface OtherStart extends MapNode {
  readonly seat: Seat;
}

/**
 * Why `start`, the unit a seat starts at, may not stand on `anchor` of `ground`, read from `world`; null
 * where it may. A building takes every node of its footprint; any other start the node alone.
 */
export function startRefusal(
  ground: WorldGround,
  world: StartWorld,
  start: PlacedShape,
  anchor: MapNode,
  others: readonly OtherStart[],
): StartRefusal | null {
  const shape = start.kind === 'building' ? ground.footprint(start, anchor) : null;
  const kept = shape?.kept ?? [anchor];
  const inMap = ({ hx, hy }: MapNode) => hx >= 0 && hy >= 0 && hx < ground.width && hy < ground.height;
  if (!kept.every(inMap)) return { kind: 'edge' };
  if (kept.some(({ hx, hy }) => ground.water(hx, hy))) return { kind: 'water' };
  const building = start.kind === 'building';
  // A building without a footprint stands anywhere on the map, as the placement takes it.
  // The hovered node first, which the hex line reads: its refusal never contradicts the line.
  const anchorShut = !ground.keeps(anchor.hx, anchor.hy) || !ground.walls(anchor.hx, anchor.hy);
  const shut =
    shape !== null
      ? ((anchorShut && shape.walls.some(({ hx, hy }) => hx === anchor.hx && hy === anchor.hy)
          ? anchor
          : undefined) ??
        shape.kept.find(({ hx, hy }) => !ground.keeps(hx, hy)) ??
        shape.walls.find(({ hx, hy }) => !ground.walls(hx, hy)))
      : building || ground.stands(anchor.hx, anchor.hy)
        ? undefined
        : anchor;
  if (shut !== undefined) {
    const hex = hexAt(world.hexes, shut.hx, shut.hy);
    const same = (node: MapNode) => node.hx === shut.hx && node.hy === shut.hy;
    // The hex line reads the anchor, so ground elsewhere says which part of the building it is.
    const part = same(anchor) ? 'anchor' : shape?.walls.some(same) ? 'walls' : 'margin';
    const at = { hx: shut.hx, hy: shut.hy };
    // What a leaving unit took is its ground's refusal, never the unit's.
    return hex === null || hex.take === null || ground.waived(shut.hx, shut.hy)
      ? { kind: 'ground', part, at, building }
      : { kind: 'taken', taker: hex.taker, at };
  }
  let near: { readonly seat: Seat; readonly hexes: number } | null = null;
  for (const other of others) {
    const hexes = hexDistanceBetween(other.hx, other.hy, anchor.hx, anchor.hy);
    if (hexes < MIN_START_GAP_HEXES && (near === null || hexes < near.hexes))
      near = { seat: other.seat, hexes };
  }
  return near === null ? null : { kind: 'gap', seat: near.seat };
}
