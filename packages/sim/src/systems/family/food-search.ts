import type { ContentSet } from '@open-northland/data';
import { ownerOf, ownersCompatible, Position, Stockpile } from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../nav/halfcell.js';
import type { SpatialGate, WalkLengths } from '../../nav/node-circle.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import { pileUnderEnemyTowers } from '../conflict/tower-reach.js';
import type { SystemContext } from '../context.js';
import { edibleGoodFormOf, isFoodIn } from '../readviews/index.js';
import { hasRoom } from '../settlers/drives/economy/store-policy.js';
import { allowedInteractionCell, interactionCell, unclaimedGoodsAt } from '../settlers/targets/index.js';
import { type RankFrom, rankWalk } from '../spatial/walk-rank.js';
import { accessibleStockAmounts, mayFetchGoodFrom, type SupplyTally } from '../stores/index.js';
import { type FoodSources, foodSourcesOf, meatGoodOf } from './food-sources.js';
import {
  type HaulSource,
  liftMayLieIn,
  nearestSourceByWalk,
  type RankedSource,
  sourceDistance,
} from './walk-nearest.js';

/**
 * The greatest Manhattan ring radius (half-cell nodes) {@link ExternalFoodIndex.nearest} expands to before
 * falling back to the linear scan. Authored performance cap: the fallback reproduces the exact linear
 * winner.
 */
const RING_MAX_RADIUS = 48;

/**
 * Count of the seeker's own side's candidates at or below which {@link ExternalFoodIndex.nearest} goes
 * straight to the linear scan over that side. Performance knob with an identical winner: the ring and the
 * linear scan share the (distance, entity-id) order, and the ring rejects every other side's candidate. A
 * full sweep reads about 2 * {@link RING_MAX_RADIUS}^2 nodes, more than a few hundred candidates judged
 * nearest-first.
 */
const RING_MIN_CANDIDATES = 256;

/**
 * One pass's view of the shared {@link FoodSources}, caught up when the pass makes it: each seeker pays a
 * bounded ring search over it, with her own side, signpost gate and failed goals applied per query. A
 * placement mid-pass may destroy a listed pile; every read of a candidate tolerates that, and `accept`
 * rejects it through its missing Position or stock.
 */
export class ExternalFoodIndex {
  private readonly sources: FoodSources;
  private readonly roomy: number[] = [];

  constructor(
    private readonly world: World,
    private readonly ctx: SystemContext,
    private readonly terrain: TerrainGraph | undefined,
    private readonly supply: SupplyTally,
  ) {
    this.sources = foodSourcesOf(world, ctx.content);
  }

  /**
   * The external food source a seeker at `from` hauls from: the nearest animal farm holding an unclaimed unit
   * of meat, else the nearest source holding an unclaimed unit of any food, either one a food `home`'s larder
   * has room for; null when none exists anywhere. A food whose slot is full is skipped, since the delivery
   * would be refused and the unit carried straight back. `gate` is the seeker's signpost confinement (null
   * when unlimited), `avoid` her failed-goal veto, probed at the source's interaction cell, the node
   * `fetchFrom` walks to. `owner` is her player: she hauls only out of her own side's stores, and never off a
   * pile under an enemy tower. The shared candidate list is owner-blind, so her side is checked per seeker.
   * Nearest is by the Manhattan distance of the source's own node, or under a walk `rank`, measured from
   * `from`, by the steps to the cell she lifts at.
   *
   * Departure (owner ruling): the original takes the nearest source of any food. A farm's meat goes first,
   * the reason at `MEAT_GOOD_ID`.
   */
  nearest(
    from: { hx: number; hy: number },
    owner: number | undefined,
    home: Entity,
    gate: SpatialGate | null,
    /** Her walk from `from`, or undefined to rank by distance: a mapless sim, a seeker nothing confines. */
    rank: RankFrom | undefined,
    avoid?: (cell: NodeId) => boolean,
  ): HaulSource | null {
    const walk = rank === undefined ? undefined : rankWalk(rank);
    const { candidates, buckets } = this.sources;
    if (candidates.length === 0) return null;
    if (!this.world.has(home, Stockpile)) return null;
    const roomy = this.foodsWithRoomAt(home);
    // No store can then offer her a unit, so the scan over every candidate is skipped.
    if (roomy.length === 0) return null;
    // The area test goes before the stock read: on islands most of a side's stores stand on other land.
    const usable = (e: Entity, only: number | undefined): boolean =>
      ownersCompatible(owner, ownerOf(this.world, e)) &&
      this.inArea(e, from, gate) &&
      this.liftableFood(e, roomy, only) !== null &&
      !pileUnderEnemyTowers(this.world, this.ctx, owner, e) &&
      !this.standRetired(e, from, avoid);
    const meat = meatGoodOf(this.ctx.content);
    if (meat !== null && roomy.includes(meat)) {
      // Scanned whole without the ring: a side has few farms.
      const withMeat = this.sources.farmMeatOn(owner);
      const hasMeat = (e: Entity): boolean => usable(e, meat);
      const held = this.linearNearest(withMeat, from, hasMeat, -1);
      if (held !== null) return this.liftAt(this.ranked(held, withMeat, from, hasMeat, walk), roomy, meat);
    }
    const accept = (e: Entity): boolean => usable(e, undefined);
    const side = this.onSide(owner);
    const ringed = side.length > RING_MIN_CANDIDATES;
    const hit = ringed ? buckets.nearest(from.hx, from.hy, 0, RING_MAX_RADIUS, accept) : null;
    // A ring sweep that missed rejected every candidate inside its radius already.
    const store = hit?.entity ?? this.linearNearest(side, from, accept, ringed ? RING_MAX_RADIUS : -1);
    return store === null
      ? null
      : this.liftAt(this.ranked(store, side, from, accept, walk), roomy, undefined);
  }

  /** `nearest`, the pick by distance among `candidates`, with its distance, or under `walk` the pick by
   *  walk with its steps. */
  private ranked(
    nearest: Entity,
    candidates: readonly Entity[],
    from: { hx: number; hy: number },
    accept: (e: Entity) => boolean,
    walk: WalkLengths | undefined,
  ): RankedSource {
    if (walk === undefined || this.terrain === undefined) {
      return { store: nearest, length: sourceDistance(this.world, from, nearest) };
    }
    return nearestSourceByWalk(this.world, this.ctx, this.terrain, walk, candidates, nearest, accept);
  }

  /** The unit the query lifts at its winner. A null here would mean a mid-pass mutation drained the
   *  winner: fail the query rather than guess. */
  private liftAt(
    source: RankedSource,
    roomy: readonly number[],
    only: number | undefined,
  ): HaulSource | null {
    const goodType = this.liftableFood(source.store, roomy, only);
    return goodType === null ? null : { ...source, goodType };
  }

  /** The candidates `owner` may haul from, ascending id; `accept` still checks the side. */
  private onSide(owner: number | undefined): readonly Entity[] {
    return this.sources.onSide(owner);
  }

  /** The family foods, ascending, that `home`'s larder has room for: one scratch list, valid until the
   *  next query. */
  private foodsWithRoomAt(home: Entity): readonly number[] {
    const roomy = this.roomy;
    roomy.length = 0;
    const foods = familyFoods(this.ctx.content);
    for (let i = 0; i < foods.length; i++) {
      const goodType = foods[i] as number;
      if (hasRoom(this.world, this.ctx, home, goodType)) roomy.push(goodType);
    }
    return roomy;
  }

  /** The lowest of the ascending `roomy` foods, or `only` among them when given, that `store` holds a unit
   *  of no walker has claimed: the `lowestStockedFood` pick, probed per food rather than over the store's
   *  whole inventory. */
  private liftableFood(store: Entity, roomy: readonly number[], only: number | undefined): number | null {
    const { world, supply } = this;
    const amounts = accessibleStockAmounts(world, store);
    if (amounts === undefined) return null;
    let unclaimed: ((goodType: number) => boolean) | undefined | null = null;
    for (let i = 0; i < roomy.length; i++) {
      const goodType = roomy[i];
      if (goodType === undefined || (amounts.get(goodType) ?? 0) <= 0) continue;
      if (only !== undefined && goodType !== only) continue;
      if (!mayFetchGoodFrom(world, this.ctx, store, goodType)) continue;
      if (unclaimed === null) unclaimed = unclaimedGoodsAt(world, this.ctx, supply, store);
      if (unclaimed === undefined || unclaimed(goodType)) return goodType;
    }
    return null;
  }

  /** Whether the seeker's `avoid` veto retires this source's interaction cell, her own stand exempt. */
  private standRetired(
    e: Entity,
    from: { hx: number; hy: number },
    avoid: ((cell: NodeId) => boolean) | undefined,
  ): boolean {
    if (avoid === undefined || this.terrain === undefined) return false;
    const here = this.terrain.nodeAtClamped(from.hx, from.hy);
    const cell = interactionCell(this.world, this.ctx, this.terrain, e, here);
    return cell !== here && avoid(cell);
  }

  /** Whether the cell the seeker would lift at lies inside her allowed area (no gate/terrain =
   *  everywhere): a store's own node is buried in its body, where no walk is measured. A pile displaced
   *  mid-pass has no Position and reads as outside, as its missing stock would reject it. Most sources lie
   *  out of her area, so the cheap bound answers for them before the cell is resolved. */
  private inArea(e: Entity, from: { hx: number; hy: number }, gate: SpatialGate | null): boolean {
    if (gate === null || this.terrain === undefined) return true;
    if (!liftMayLieIn(this.world, this.ctx, this.terrain, e, gate)) return false;
    const here = this.terrain.nodeAtClamped(from.hx, from.hy);
    return allowedInteractionCell(this.world, this.ctx, this.terrain, e, gate, here) !== null;
  }

  /** The strictly-nearer pick over the ascending-id candidates beyond Manhattan distance `swept`. The
   *  distance is read first, so a candidate that could not win is never judged. */
  private linearNearest(
    candidates: readonly Entity[],
    from: { hx: number; hy: number },
    accept: (e: Entity) => boolean,
    swept: number,
  ): Entity | null {
    let best: Entity | null = null;
    let bestDist = 0;
    for (const e of candidates) {
      // A pile a placement earlier in this pass displaced is gone from the world but not from the list.
      const p = this.world.tryGet(e, Position);
      if (p === undefined) continue;
      const dist =
        Math.abs(nodeHxOfPosition(p.x, p.y) - from.hx) + Math.abs(nodeHyOfPosition(p.x, p.y) - from.hy);
      if (dist <= swept || (best !== null && dist >= bestDist)) continue;
      if (accept(e)) {
        best = e;
        bestDist = dist;
      }
    }
    return best;
  }
}

/** Every good a family takes away as food (see `lowestStockedFood`), ascending, per content set. */
const familyFoodsByContent = new WeakMap<ContentSet, readonly number[]>();

function familyFoods(content: ContentSet): readonly number[] {
  let foods = familyFoodsByContent.get(content);
  if (foods === undefined) {
    foods = [...contentIndex(content).goods.keys()]
      .filter((goodType) => isFoodIn(content, edibleGoodFormOf(content, goodType)))
      .sort((a, b) => a - b);
    familyFoodsByContent.set(content, foods);
  }
  return foods;
}
