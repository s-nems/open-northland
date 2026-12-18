import {
  Building,
  GroundDrop,
  MAX_PLAYERS,
  Owner,
  ownerOf,
  Position,
  playerBit,
  Stockpile,
  StoreSharing,
  storageMinimumOf,
  storeSharedWith,
  UnderConstruction,
  Upgrading,
} from '../../../../components/index.js';
import { ChangeFeed } from '../../../../ecs/change-feed.js';
import { JournaledCaptures } from '../../../../ecs/journaled-captures.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { ContentContext } from '../../../context.js';
import {
  accessibleStockAmounts,
  isStorehouseType,
  keepsOwnStock,
  mergedRecipeOf,
  recipeConsumes,
  refillingGoodsOf,
} from '../../../stores/index.js';

/** One store's share of the totals: its owner and the units of each good it lends a fetch. Refilled in
 *  place when the store is recaptured, so the arrays only grow and entries past the counts are stale. */
interface Contribution {
  owner: number | undefined;
  /** How many goods it lends: `units[i]` units of `goods[i]` for `i < lent`, in stock order. */
  lent: number;
  readonly goods: number[];
  readonly units: number[];
  /** How many of the lent goods hold at least one unit, the first `heldCount` of `held`; a stock map may
   *  keep a zeroed slot. */
  heldCount: number;
  readonly held: number[];
  /** The goods it tops up itself, a finished self-filling house's. */
  refilled: readonly number[];
  /** A storehouse or headquarters: its units also count toward its owner's storage minimums. */
  storage: boolean;
  /** Bitmask of the allies its owner opened it to. */
  sharedWith: number;
}

/** One good's units and self-filling houses across the stores: unowned ones count for every player. */
interface GoodTotal {
  unowned: number;
  readonly byOwner: Map<number, number>;
  unownedRefillers: number;
  readonly refillersByOwner: Map<number, number>;
  /** The owned units that lie in storehouses, the share a storage minimum holds back. */
  readonly storedByOwner: Map<number, number>;
  /** The units in storehouses opened to a player, by that player and then by the owner lending them. */
  readonly sharedTo: Map<number, Map<number, number>>;
}

const NO_HOLDERS: ReadonlySet<Entity> = new Set();

/**
 * Every good's fetchable store and pile stock: the units per owner, for the assistant's grant budget,
 * the stores holding any, for the holding band, and the finished self-filling houses of each good, which
 * the workshop input search adds since they hold the next unit within a game second. A from-scratch
 * construction site, a workshop's own input reserve and what a house keeps for itself are excluded,
 * matching {@link storeYieldsGood}; an unowned pile counts for every player.
 *
 * Kept across ticks per world, so a tick pays for the stores that changed rather than every stockpile.
 * Stock in other signpost networks and buried piles is counted too: the totals only bound the grant
 * reservation (approximation), and the holding band applies the buried check itself.
 */
export class FetchableStock {
  private readonly totals = new Map<number, GoodTotal>();
  private readonly holdersByGood = new Map<number, Set<Entity>>();
  private readonly holderFeeds = new Map<number, ChangeFeed>();
  private readonly refillersByGood = new Map<number, Set<Entity>>();
  private readonly supplierFeeds = new Map<number, ChangeFeed>();
  private readonly storagesByOwner = new Map<number, Set<Entity>>();
  private readonly captures: JournaledCaptures<Contribution>;

  private constructor(
    private readonly world: World,
    readonly content: ContentContext,
  ) {
    this.captures = new JournaledCaptures(
      world,
      {
        // GroundDrop is read by no capture: it recaptures a pile so the holding band re-judges its burial.
        membership: [
          Stockpile,
          Position,
          Owner,
          Building,
          Upgrading,
          UnderConstruction,
          GroundDrop,
          StoreSharing,
        ],
        values: [Stockpile, Owner, Building, Upgrading, StoreSharing],
      },
      () => world.canonicalQuery(Stockpile, Position),
      {
        capture: (e, spent) => contributionOf(world, content, e, spent),
        apply: (e, c) => {
          foldInto(this.totals, c, 1);
          if (c.storage && c.owner !== undefined) goodSetOf(this.storagesByOwner, c.owner).add(e);
          for (let i = 0; i < c.heldCount; i++) {
            const good = c.held[i] as number;
            goodSetOf(this.holdersByGood, good).add(e);
            this.holderFeeds.get(good)?.record(e);
            this.supplierFeeds.get(good)?.record(e);
          }
          for (const good of c.refilled) {
            goodSetOf(this.refillersByGood, good).add(e);
            this.supplierFeeds.get(good)?.record(e);
          }
        },
        withdraw: (e, c) => {
          foldInto(this.totals, c, -1);
          if (c.storage && c.owner !== undefined) this.storagesByOwner.get(c.owner)?.delete(e);
          for (let i = 0; i < c.heldCount; i++) {
            const good = c.held[i] as number;
            this.holdersByGood.get(good)?.delete(e);
            this.holderFeeds.get(good)?.record(e);
            this.supplierFeeds.get(good)?.record(e);
          }
          for (const good of c.refilled) {
            this.refillersByGood.get(good)?.delete(e);
            this.supplierFeeds.get(good)?.record(e);
          }
        },
        clear: () => {
          this.totals.clear();
          this.holdersByGood.clear();
          this.refillersByGood.clear();
          this.storagesByOwner.clear();
          for (const feed of this.holderFeeds.values()) feed.lose();
          for (const feed of this.supplierFeeds.values()) feed.lose();
        },
      },
    );
  }

  /** `world`'s ledger, caught up to its current stock. */
  static of(world: World, ctx: ContentContext): FetchableStock {
    let ledger = ledgers.get(world);
    if (ledger === undefined || ledger.content.content !== ctx.content) {
      if (ledger === undefined) {
        world.registerCacheVerifier('fetchableStock', () => ledgers.get(world)?.verify() ?? []);
      }
      ledger = new FetchableStock(world, { content: ctx.content });
      ledgers.set(world, ledger);
    } else {
      ledger.captures.catchUp();
    }
    return ledger;
  }

  /** Whether a store on `player`'s side, its own or an unowned one, lends a unit of `goodType` or refills
   *  it. */
  sideSupplies(player: number, goodType: number): boolean {
    const total = this.totals.get(goodType);
    return (
      total !== undefined &&
      (this.lendable(total, player, goodType) > 0 ||
        total.unownedRefillers + (total.refillersByOwner.get(player) ?? 0) > 0)
    );
  }

  /** Whether `player` holds more than `units` of `goodType` it may give up. */
  exceeds(player: number, goodType: number, units: number): boolean {
    return this.lendableUnits(player, goodType) > units;
  }

  /** The units of `goodType` `player` may give up. */
  lendableUnits(player: number, goodType: number): number {
    const total = this.totals.get(goodType);
    return total === undefined ? 0 : this.lendable(total, player, goodType);
  }

  /** The units of `goodType` `player`'s storehouses and headquarters hold between them. */
  storedUnits(player: number, goodType: number): number {
    return this.totals.get(goodType)?.storedByOwner.get(player) ?? 0;
  }

  /** `player`'s storehouses and headquarters holding any good, in no particular order. The live set, as
   *  {@link holders}. */
  storagesOf(player: number): ReadonlySet<Entity> {
    return this.storagesByOwner.get(player) ?? NO_HOLDERS;
  }

  /** The units on `player`'s side less what its storage minimum holds back, with what the storehouses
   *  allies opened to it give up under their owners' minimums. */
  private lendable(total: GoodTotal, player: number, goodType: number): number {
    const side = total.unowned + (total.byOwner.get(player) ?? 0);
    const minimum = storageMinimumOf(this.world, player, goodType);
    let units = minimum === 0 ? side : side - Math.min(total.storedByOwner.get(player) ?? 0, minimum);
    const shared = total.sharedTo.get(player);
    if (shared === undefined) return units;
    for (const [lender, open] of shared) {
      const kept = storageMinimumOf(this.world, lender, goodType);
      const spare = (total.storedByOwner.get(lender) ?? 0) - kept;
      units += kept === 0 ? open : Math.max(0, Math.min(open, spare));
    }
    return units;
  }

  /** The stores lending at least one unit of `goodType`, in no particular order. The live set: read it,
   *  never keep it past the next catch-up. */
  holders(goodType: number): ReadonlySet<Entity> {
    return this.holdersByGood.get(goodType) ?? NO_HOLDERS;
  }

  /** The finished self-filling houses of `goodType`, full or empty, in no particular order. The live set,
   *  as {@link holders}. */
  refillers(goodType: number): ReadonlySet<Entity> {
    return this.refillersByGood.get(goodType) ?? NO_HOLDERS;
  }

  /** A feed of the stores entering or leaving {@link holders} of `goodType`, or recaptured while in it,
   *  from now on. One reader per good: a new watch replaces the previous feed. */
  watchHolders(goodType: number): ChangeFeed {
    const feed = new ChangeFeed();
    this.holderFeeds.set(goodType, feed);
    return feed;
  }

  /** {@link watchHolders} for the stores entering or leaving {@link holders} or {@link refillers} of
   *  `goodType`, or recaptured while in either. */
  watchSuppliers(goodType: number): ChangeFeed {
    const feed = new ChangeFeed();
    this.supplierFeeds.set(goodType, feed);
    return feed;
  }

  private verify(): string[] {
    this.captures.catchUp();
    const fresh = new Map<number, GoodTotal>();
    const freshHolders = new Map<number, Set<Entity>>();
    const freshRefillers = new Map<number, Set<Entity>>();
    const freshStorages = new Map<number, Set<Entity>>();
    for (const e of this.world.canonicalQuery(Stockpile, Position)) {
      const c = contributionOf(this.world, this.content, e, undefined);
      if (c === null) continue;
      foldInto(fresh, c, 1);
      if (c.storage && c.owner !== undefined) goodSetOf(freshStorages, c.owner).add(e);
      for (let i = 0; i < c.heldCount; i++) goodSetOf(freshHolders, c.held[i] as number).add(e);
      for (const good of c.refilled) goodSetOf(freshRefillers, good).add(e);
    }
    const goods = new Set([...fresh.keys(), ...this.totals.keys()]);
    const heldGoodTypes = new Set([...freshHolders.keys(), ...this.holdersByGood.keys()]);
    const refilledGoodTypes = new Set([...freshRefillers.keys(), ...this.refillersByGood.keys()]);
    return [
      ...[...goods]
        .filter((good) => !sameTotal(this.totals.get(good), fresh.get(good)))
        .map((good) => `fetchableStock totals of good ${good} disagree with a fresh store scan`),
      ...[...heldGoodTypes]
        .filter((good) => !sameMembers(this.holders(good), freshHolders.get(good) ?? NO_HOLDERS))
        .map((good) => `fetchableStock holders of good ${good} disagree with a fresh store scan`),
      ...[...refilledGoodTypes]
        .filter((good) => !sameMembers(this.refillers(good), freshRefillers.get(good) ?? NO_HOLDERS))
        .map((good) => `fetchableStock refillers of good ${good} disagree with a fresh store scan`),
      ...[...new Set([...freshStorages.keys(), ...this.storagesByOwner.keys()])]
        .filter((owner) => !sameMembers(this.storagesOf(owner), freshStorages.get(owner) ?? NO_HOLDERS))
        .map((owner) => `fetchableStock storehouses of player ${owner} disagree with a fresh store scan`),
    ];
  }
}

const ledgers = new WeakMap<World, FetchableStock>();

/** `e`'s contribution, refilling `spent` when given. */
function contributionOf(
  world: World,
  ctx: ContentContext,
  e: Entity,
  spent: Contribution | undefined,
): Contribution | null {
  if (!world.has(e, Stockpile) || !world.has(e, Position)) return null;
  const amounts = accessibleStockAmounts(world, e);
  const refilled = refillingGoodsOf(world, ctx, e);
  if (amounts === undefined || (amounts.size === 0 && refilled.length === 0)) return null;
  const reserved = mergedRecipeOf(world, ctx, e)?.inputs;
  const c = spent ?? freshScratch;
  c.owner = ownerOf(world, e);
  const building = world.tryGet(e, Building);
  c.storage = building !== undefined && isStorehouseType(ctx.content, building.buildingType);
  c.sharedWith = storeSharedWith(world, e);
  c.lent = 0;
  c.heldCount = 0;
  c.refilled = refilled;
  // keys() plus get: destructured entries would allocate a pair per slot of every store written.
  for (const good of amounts.keys()) {
    if (recipeConsumes(reserved, good) || keepsOwnStock(world, ctx, e, good)) continue;
    const amount = amounts.get(good) ?? 0;
    c.goods[c.lent] = good;
    c.units[c.lent++] = amount;
    if (amount > 0) c.held[c.heldCount++] = good;
  }
  if (spent !== undefined) return c;
  return {
    owner: c.owner,
    lent: c.lent,
    goods: c.goods.slice(0, c.lent),
    units: c.units.slice(0, c.lent),
    heldCount: c.heldCount,
    held: c.held.slice(0, c.heldCount),
    refilled,
    storage: c.storage,
    sharedWith: c.sharedWith,
  };
}

/** A store's first contribution is derived here and copied out at its own length: a list first written by
 *  index reserves seventeen slots, for the one good a ground pile holds. */
const freshScratch: Contribution = {
  owner: undefined,
  lent: 0,
  goods: [],
  units: [],
  heldCount: 0,
  held: [],
  refilled: [],
  storage: false,
  sharedWith: 0,
};

function goodSetOf(byGood: Map<number, Set<Entity>>, good: number): Set<Entity> {
  let set = byGood.get(good);
  if (set === undefined) {
    set = new Set();
    byGood.set(good, set);
  }
  return set;
}

function foldInto(totals: Map<number, GoodTotal>, contribution: Contribution, sign: 1 | -1): void {
  const owner = contribution.owner;
  for (let i = 0; i < contribution.lent; i++) {
    const total = totalOf(totals, contribution.goods[i] as number);
    const units = contribution.units[i] as number;
    if (owner === undefined) total.unowned += sign * units;
    else {
      total.byOwner.set(owner, (total.byOwner.get(owner) ?? 0) + sign * units);
      if (contribution.storage)
        total.storedByOwner.set(owner, (total.storedByOwner.get(owner) ?? 0) + sign * units);
      if (contribution.sharedWith !== 0)
        foldShared(total.sharedTo, contribution.sharedWith, owner, sign * units);
    }
  }
  for (const good of contribution.refilled) {
    const total = totalOf(totals, good);
    if (owner === undefined) total.unownedRefillers += sign;
    else total.refillersByOwner.set(owner, (total.refillersByOwner.get(owner) ?? 0) + sign);
  }
}

/** Add `units` lent by `lender` to every player of the `sharedWith` mask; a pair back at zero is dropped,
 *  so the totals compare equal to a fresh scan's. */
function foldShared(
  sharedTo: Map<number, Map<number, number>>,
  sharedWith: number,
  lender: number,
  units: number,
): void {
  for (let player = 0; player < MAX_PLAYERS; player++) {
    if ((sharedWith & playerBit(player)) === 0) continue;
    let byLender = sharedTo.get(player);
    if (byLender === undefined) {
      byLender = new Map();
      sharedTo.set(player, byLender);
    }
    const next = (byLender.get(lender) ?? 0) + units;
    if (next === 0) byLender.delete(lender);
    else byLender.set(lender, next);
    if (byLender.size === 0) sharedTo.delete(player);
  }
}

function totalOf(totals: Map<number, GoodTotal>, good: number): GoodTotal {
  let total = totals.get(good);
  if (total === undefined) {
    total = {
      unowned: 0,
      byOwner: new Map(),
      unownedRefillers: 0,
      refillersByOwner: new Map(),
      storedByOwner: new Map(),
      sharedTo: new Map(),
    };
    totals.set(good, total);
  }
  return total;
}

/** Equal totals, reading a missing good or owner as zero units and refillers. */
function sameTotal(a: GoodTotal | undefined, b: GoodTotal | undefined): boolean {
  if ((a?.unowned ?? 0) !== (b?.unowned ?? 0)) return false;
  if ((a?.unownedRefillers ?? 0) !== (b?.unownedRefillers ?? 0)) return false;
  const owners = new Set([
    ...(a?.byOwner.keys() ?? []),
    ...(b?.byOwner.keys() ?? []),
    ...(a?.storedByOwner.keys() ?? []),
    ...(b?.storedByOwner.keys() ?? []),
    ...(a?.refillersByOwner.keys() ?? []),
    ...(b?.refillersByOwner.keys() ?? []),
  ]);
  const ownersAgree = [...owners].every(
    (o) =>
      (a?.byOwner.get(o) ?? 0) === (b?.byOwner.get(o) ?? 0) &&
      (a?.storedByOwner.get(o) ?? 0) === (b?.storedByOwner.get(o) ?? 0) &&
      (a?.refillersByOwner.get(o) ?? 0) === (b?.refillersByOwner.get(o) ?? 0),
  );
  return ownersAgree && sameShared(a?.sharedTo, b?.sharedTo) && sameShared(b?.sharedTo, a?.sharedTo);
}

/** Whether every pair of `a` holds the same units in `b`; a pair is never kept at zero. */
function sameShared(
  a: ReadonlyMap<number, ReadonlyMap<number, number>> | undefined,
  b: ReadonlyMap<number, ReadonlyMap<number, number>> | undefined,
): boolean {
  if (a === undefined) return true;
  for (const [player, byLender] of a) {
    for (const [lender, units] of byLender) {
      if (b?.get(player)?.get(lender) !== units) return false;
    }
  }
  return true;
}

function sameMembers(a: ReadonlySet<Entity>, b: ReadonlySet<Entity>): boolean {
  if (a.size !== b.size) return false;
  for (const e of a) if (!b.has(e)) return false;
  return true;
}
