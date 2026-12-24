import { type Fixed, fx } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { HalfCellNode } from '../../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import { HALF_COLUMN } from '../../../nav/world-metric.js';
import { anchorNodeOf } from '../../ai-shared/node-geometry.js';
import type { SystemContext } from '../../context.js';
import { resourceStanceCells, routeRegions, workFlagPlacementTest } from '../../footprint/index.js';
import { walkBlockMask } from '../../footprint/walk-block-mask.js';
import type { NavigationLimit } from '../../signposts/index.js';
import { heldFloodsOf } from '../held-floods.js';
import {
  type AnchorGate,
  type GathererReach,
  nearestLiveResource,
  type WorkableTest,
} from '../live-resources.js';
import {
  type SeedWalkAnswers,
  SeedWalks,
  type WalkDistances,
  WalkFlood,
  walkSeedNear,
} from '../walk-distance.js';

/** A collector's flag stands 2-3 tiles from its resource (authored) - 4..6 half-cell nodes. */
export const FLAG_MIN_DISTANCE_NODES = 4;
export const FLAG_MAX_DISTANCE_NODES = 6;

/** The Manhattan rings around a resource a flag may stand on, in half-cell nodes, and how far out any
 *  legal node still serves once the whole band is blocked. */
export interface FlagBand {
  readonly min: number;
  readonly max: number;
  readonly fallbackMax: number;
}

/** The AI collector's band: 2-3 tiles, any legal node within 6 tiles when it is blocked (authored). */
const COLLECTOR_FLAG_BAND: FlagBand = {
  min: FLAG_MIN_DISTANCE_NODES,
  max: FLAG_MAX_DISTANCE_NODES,
  fallbackMax: 12,
};
/** The band of a good's first gatherer the seat posts (owner ruling: his flag stands as close to the
 *  resource as a legal node allows, so he walks least). Any ring may serve; the walk cost, which weighs the
 *  gatherer's own leg above the carriers', picks the node nearest the resource on the base side. */
export const FIRST_POST_FLAG_BAND: FlagBand = {
  min: 0,
  max: FLAG_MAX_DISTANCE_NODES,
  fallbackMax: COLLECTOR_FLAG_BAND.fallbackMax,
};
/** How many nearest resources one re-plant tries (authored): a resource whose best flag spot is taken or
 *  from which the holder could not work it gives way to the next nearest. */
const REPLANT_ATTEMPTS = 3;

/** The nodes a walk from the gatherer's origin settles before it gives up (authored): about the disc a
 *  deposit ninety nodes out lies in, so a trip that long is still measured on foot. */
const ORIGIN_WALK_BUDGET_NODES = 16384;
/** The same for a computer seat's own posts, whose aimed walks search a corridor rather than a disc
 *  (authored): a target that corridor cannot reach within it ranks by straight distance instead. */
const AIMED_WALK_BUDGET_NODES = 4096;
/** The nodes a walk on from the carriers' flood, aimed at a resource past it, settles before
 *  {@link FlagGround.walksWithin} calls it too far (authored): a corridor round a long ridge, not a disc. */
const AIMED_DETOUR_BUDGET_NODES = 8192;
/** How many such aimed walks one decision runs (authored): a far bank of rejected trees costs a handful,
 *  not one each. */
const AIMED_DETOURS_PER_DECISION = 4;
/** The nodes the flood from a resource's work cells settles (authored): a disc some thirty nodes wide,
 *  enough to walk round a ridge or a grove to the band on its far side. */
const RESOURCE_FLOOD_BUDGET_NODES = 2048;
/** How far from an origin inside a building's body the flood seed may lie, in Manhattan nodes. */
const ORIGIN_SEED_RADIUS_NODES = 8;
/** What a candidate no flood reached costs on top of its straight-line distance, in tiles (authored):
 *  past every reached one, and among the unreached the nearest as the crow flies first. */
const UNREACHED_WALK_PENALTY_TILES = 4096;
/** How many times the gatherer's own leg, flag to work cell, weighs against the carriers' leg, origin to
 *  flag (authored): he walks his for every unit he digs, while the carriers spread theirs. */
const GATHERER_LEG_WEIGHT = 2;

/** The spots a decision has already handed out, which its later posts must keep off: two flags on one
 *  node would share a single delivery yard and its per-tile pile cap. A flag that already stands is in
 *  the placement blocker set, but one whose `setWorkFlag` is still in flight is invisible to it. */
export type TakenFlagNodes = Set<number>;

/** A row's span in {@link flagNodeKey}, past any lattice width. */
const NODE_KEY_ROW_SPAN = 1 << 16;

/** A node's key in a decision's sets, for the in-bounds node `(hx, hy)`: no string per probed node. */
function flagNodeKey(hx: number, hy: number): number {
  return hy * NODE_KEY_ROW_SPAN + hx;
}

function nodeDistanceFrom(hx: number, hy: number, to: HalfCellNode): number {
  return Math.abs(hx - to.hx) + Math.abs(hy - to.hy);
}

export function claimFlagNode(taken: TakenFlagNodes, spot: HalfCellNode): void {
  taken.add(flagNodeKey(spot.hx, spot.hy));
}

/**
 * One search's ground for gatherer flags: the terrain, the walks over the live walk-block overlay, the
 * placement test, and the signpost confinement every flag must lie inside, since the engine snaps a
 * computer seat's `setWorkFlag` only within that reach and drops one aimed past it
 * (`orders/work/selection.ts`). Null while navigation is unconfined.
 */
export interface FlagGround {
  readonly terrain: TerrainGraph;
  readonly limit: NavigationLimit | null;
  readonly placeable: (node: NodeId) => boolean;
  /** The carriers' walk out from `origin`, searched toward the nodes within `reach` of `toward`: one
   *  {@link SeedWalks} per origin for the whole decision, answering as {@link flagGround} was asked. */
  readonly walkFrom: (origin: HalfCellNode, toward: HalfCellNode, reach: number) => WalkDistances;
  /** Whether the walk from `origin` to `node` costs at most `cap` (tiles); true when `origin` has no
   *  walkable ground near it or only a pocket behind its building. */
  readonly walksWithin: (origin: HalfCellNode, node: NodeId, cap: Fixed) => boolean;
  /** The gatherer's walk out from `resource`'s work cells, one lazy flood per resource for the decision. */
  readonly walkOut: (resource: Entity) => WalkDistances;
  /** Whether `node` provably lies across a sealed pocket wall from the carriers' walk out of `origin`. */
  readonly sealedFrom: (origin: HalfCellNode, node: NodeId) => boolean;
}

/** `carrierWalks` is how the carriers' walks answer: the assistant's flag follow ranks by the budgeted
 *  flood, the AI seats' own posts by each aimed walk's true cost. */
export function flagGround(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  limit: NavigationLimit | null,
  carrierWalks: SeedWalkAnswers = 'flood',
): FlagGround {
  const blocked = walkBlockMask(world, ctx, terrain);
  const held = heldFloodsOf(world, terrain, blocked);
  const regions = routeRegions(world, ctx, terrain);
  const seeds = new Map<number, { node: NodeId | null; pocketed: boolean }>();
  const seedOf = (origin: HalfCellNode): { node: NodeId | null; pocketed: boolean } => {
    const key = flagNodeKey(origin.hx, origin.hy);
    let seed = seeds.get(key);
    if (seed === undefined) {
      const node = walkSeedNear(terrain, blocked, origin, ORIGIN_SEED_RADIUS_NODES);
      seed = { node, pocketed: node !== null && regions.pocketed(node) };
      seeds.set(key, seed);
    }
    return seed;
  };
  const originBudget = carrierWalks === 'aimed' ? AIMED_WALK_BUDGET_NODES : ORIGIN_WALK_BUDGET_NODES;
  const fromOrigin = new Map<NodeId, SeedWalks>();
  let unseeded: WalkDistances | null = null;
  const walkFrom = (origin: HalfCellNode, toward: HalfCellNode, reach: number): WalkDistances => {
    const seed = seedOf(origin).node;
    if (seed === null) {
      unseeded ??= new WalkFlood(terrain, blocked, [], originBudget);
      return unseeded;
    }
    let walks = fromOrigin.get(seed);
    if (walks === undefined) {
      walks = new SeedWalks(terrain, blocked, seed, originBudget, carrierWalks, (from, budget) =>
        held.floodOf(from, budget),
      );
      fromOrigin.set(seed, walks);
    }
    return walks.toward(toward, reach);
  };
  const aimedVerdicts = new Map<string, boolean>();
  const fromResource = new Map<Entity, WalkDistances>();
  return {
    terrain,
    limit,
    placeable: workFlagPlacementTest(world, ctx.content, terrain),
    // A seed pocketed behind its building stands in for carriers who leave by the door, so it vetoes nothing.
    sealedFrom: (origin, node) => {
      const seed = seedOf(origin);
      return seed.node !== null && !seed.pocketed && regions.unroutable(seed.node, node);
    },
    walkFrom,
    walksWithin: (origin, node, cap) => {
      const seed = seedOf(origin);
      // No ground to walk from, or a pocket behind its building the carriers leave by the door: no measure.
      if (seed.node === null || seed.pocketed) return true;
      // The carriers' own held flood answers near nodes; one it has spent its budget short of gets a walk
      // on from it, aimed at the node.
      const flood = held.floodOf(seed.node, ORIGIN_WALK_BUDGET_NODES);
      if (flood.costWithin(node, cap) !== undefined) return true;
      // Settled past the cap, or every walk still open already costs more.
      if (flood.costFloor(node) !== undefined) return false;
      // A sealed pocket is told without a walk, so a grove in one leaves the decision's aimed walks alone.
      if (regions.unroutable(seed.node, node)) return false;
      const key = `${seed.node}:${node}:${cap}`;
      let verdict = aimedVerdicts.get(key);
      if (verdict === undefined) {
        // Past the decision's allowance, or the walk's own budget, a far candidate counts as too far.
        verdict =
          aimedVerdicts.size < AIMED_DETOURS_PER_DECISION &&
          flood.walkOnWithin(node, cap, AIMED_DETOUR_BUDGET_NODES) === true;
        aimedVerdicts.set(key, verdict);
      }
      return verdict;
    },
    walkOut: (resource) => {
      let flood = fromResource.get(resource);
      if (flood === undefined) {
        const cells = resourceStanceCells(world, ctx, terrain, resource);
        flood = new WalkFlood(terrain, blocked, cells, RESOURCE_FLOOD_BUDGET_NODES);
        fromResource.set(resource, flood);
      }
      return flood;
    },
  };
}

/** The decision's legal work-flag test over `taken`: in bounds, placeable, inside the seat's confinement
 *  and not handed out yet. */
export function legalFlagNodeTest(
  ground: FlagGround,
  taken: TakenFlagNodes,
): (x: number, y: number) => boolean {
  const { terrain, limit, placeable } = ground;
  return (x, y) => {
    if (!terrain.inBounds(x, y) || taken.has(flagNodeKey(x, y))) return false;
    const node = terrain.nodeAt(x, y);
    return placeable(node) && (limit === null || limit.allowsNode(node));
  };
}

/**
 * The legal work-flag node in `band` around `resource` the shortest walk away: the gatherer's
 * leg from the spot to the resource's work cells, weighed {@link GATHERER_LEG_WEIGHT}, plus the carriers'
 * leg from `origin`, the base or workshop they walk out from, both walks over the live walk-block
 * overlay, so a spot behind a ridge or on the far side of the deposit loses to one the men reach straight.
 * A candidate a walk never reached ranks after every reached one by straight-line distance, and one
 * sealed in a pocket the carriers' walk cannot enter is never chosen. Ties go to the innermost ring, then
 * the walk order. Any nearby legal node when the band is fully blocked; null when none.
 */
export function flagSpotNear(
  world: World,
  ground: FlagGround,
  resource: Entity,
  origin: HalfCellNode,
  taken: TakenFlagNodes,
  band: FlagBand = COLLECTOR_FLAG_BAND,
): HalfCellNode | null {
  const centre = anchorNodeOf(world, resource);
  if (centre === null) return null;
  const { terrain } = ground;
  const legalNode = legalFlagNodeTest(ground, taken);
  // Last, since it may flood: a spot sealed off from the carriers is one the gatherer never walks to.
  const legal = (x: number, y: number): boolean =>
    legalNode(x, y) && !ground.sealedFrom(origin, terrain.nodeAt(x, y));
  const fromResource = ground.walkOut(resource);
  const unreached = fx.fromInt(UNREACHED_WALK_PENALTY_TILES);
  // The carriers' walk aims at the rings searched, so the band's search skips the fallback's slack.
  const costOver = (rings: number) => {
    const fromOrigin = ground.walkFrom(origin, centre, rings);
    return (x: number, y: number, beat: Fixed | null): Fixed | null => costAt(fromOrigin, x, y, beat);
  };
  const costAt = (fromOrigin: WalkDistances, x: number, y: number, beat: Fixed | null): Fixed | null => {
    const node = terrain.nodeAt(x, y);
    // A straight-line leg is measured in half columns, the lattice's own E/W step.
    const resourceLeg =
      fromResource.costTo(node) ??
      fx.add(unreached, fx.mul(fx.fromInt(nodeDistanceFrom(x, y, centre)), HALF_COLUMN));
    const weightedResourceLeg = fx.mul(fx.fromInt(GATHERER_LEG_WEIGHT), resourceLeg);
    if (beat !== null) {
      // An unreached leg costs the penalty and more, so the floor holds for it too.
      const floor = fromOrigin.costFloor(node);
      const originFloor = floor === undefined || floor > unreached ? unreached : floor;
      if (fx.add(weightedResourceLeg, originFloor) >= beat) return null;
    }
    const originLeg =
      fromOrigin.costTo(node) ??
      fx.add(unreached, fx.mul(fx.fromInt(nodeDistanceFrom(x, y, origin)), HALF_COLUMN));
    return fx.add(weightedResourceLeg, originLeg);
  };
  return (
    cheapestRingNode(centre, band.min, band.max, legal, costOver(band.max)) ??
    cheapestRingNode(centre, 0, band.fallbackMax, legal, costOver(band.fallbackMax))
  );
}

/** The accepted node of least `cost` over the Manhattan rings `minRadius..maxRadius` around `centre`,
 *  the first walked on ties (innermost ring first, then the ring walk). `cost` is handed the cost to beat
 *  and may answer null for a node that provably cannot, so a far candidate floods no walk. */
function cheapestRingNode(
  centre: HalfCellNode,
  minRadius: number,
  maxRadius: number,
  accept: (x: number, y: number) => boolean,
  cost: (x: number, y: number, beat: Fixed | null) => Fixed | null,
): HalfCellNode | null {
  let bestX = 0;
  let bestY = 0;
  let bestCost: Fixed | null = null;
  for (let r = minRadius; r <= maxRadius; r++) {
    for (let dx = -r; dx <= r; dx++) {
      const dy = r - Math.abs(dx);
      for (let side = dy === 0 ? 1 : 0; side < 2; side++) {
        const x = centre.hx + dx;
        const y = side === 0 ? centre.hy - dy : centre.hy + dy;
        if (!accept(x, y)) continue;
        const c = cost(x, y, bestCost);
        if (c === null || (bestCost !== null && c >= bestCost)) continue;
        bestX = x;
        bestY = y;
        bestCost = c;
      }
    }
  }
  return bestCost === null ? null : { hx: bestX, hy: bestY };
}

/** The {@link WorkableTest} that drops a resource whose every stance cell lies sealed in a pocket the
 *  carriers' walk out of `origin` cannot enter: no gatherer from there reaches it, so no flag search aims
 *  at it. A resource with no stance cell passes. */
export function unsealedResourceTest(
  world: World,
  ctx: SystemContext,
  ground: FlagGround,
  origin: HalfCellNode,
): WorkableTest {
  return (e) => {
    const cells = resourceStanceCells(world, ctx, ground.terrain, e);
    return cells.length === 0 || cells.some((cell) => !ground.sealedFrom(origin, cell));
  };
}

/** The flag spot beside the good's workable live resource nearest `anchor`, or null when the map holds
 *  none (or no legal flag node stands near it). `gate` is `workable`'s anchor gate, when it has one. */
export function collectorSpot(
  world: World,
  ground: FlagGround,
  anchor: HalfCellNode,
  goodType: number,
  taken: TakenFlagNodes,
  workable: WorkableTest,
  band: FlagBand = COLLECTOR_FLAG_BAND,
  gate?: AnchorGate,
): HalfCellNode | null {
  const resource: Entity | null = nearestLiveResource(world, goodType, anchor, workable, gate);
  return resource === null ? null : flagSpotNear(world, ground, resource, anchor, taken, band);
}

/** A re-plant: the resource the flag moves after and the spot beside it, `dry` when the map holds no
 *  candidate at all, or null when none of the nearest {@link REPLANT_ATTEMPTS} was one the holder could
 *  work. On either miss the flag stays and the assistant's flag follow retries on a backoff; the AI retires
 *  its holder only after several misses, since retiring him at once would churn (hire, dead patch, retire,
 *  hire) every decision. */
export type Replant = { readonly target: HalfCellNode; readonly spot: HalfCellNode } | 'dry' | null;

/**
 * Where `holder` re-plants a flag of `radius`: beside the resource `nearest` picks, the shortest walk from
 * `origin` (the anchor the search runs from) and to the resource, checked with the gatherer's own filters
 * from the new spot, trying the next nearest after a miss. `nearest` must honour the `open` test it is
 * given, which drops the resources already tried. Up to {@link REPLANT_ATTEMPTS} spot searches per call;
 * the callers pay them only for a holder not mid-action or on the periodic upkeep.
 */
export function replantSpot(
  world: World,
  ground: FlagGround,
  holder: Entity,
  radius: number,
  nearest: (open: WorkableTest) => Entity | null,
  origin: HalfCellNode,
  reach: GathererReach,
  taken: TakenFlagNodes,
  band: FlagBand = COLLECTOR_FLAG_BAND,
): Replant {
  const tried = new Set<Entity>();
  const open = (e: Entity): boolean => !tried.has(e);
  for (let attempt = 0; attempt < REPLANT_ATTEMPTS; attempt++) {
    const resource = nearest(open);
    if (resource === null) return attempt === 0 ? 'dry' : null;
    const target = anchorNodeOf(world, resource);
    const spot = target === null ? null : flagSpotNear(world, ground, resource, origin, taken, band);
    if (target !== null && spot !== null && reach.canWork(holder, spot, radius, resource)) {
      return { target, spot };
    }
    tried.add(resource);
  }
  return null;
}
