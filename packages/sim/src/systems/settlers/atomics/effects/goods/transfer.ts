import {
  Carrying,
  DeliveryFlag,
  ownerOf,
  PickupClaim,
  recordBuildingOutput,
  recordGoods,
  recordGoodsShared,
  Stockpile,
  setStockAmount,
} from '../../../../../components/index.js';
import type { Entity, World } from '../../../../../ecs/world.js';
import type { SystemContext } from '../../../../context.js';
import { holdsSiteClaim, isSoloSite } from '../../../../economy/site-claim.js';
import {
  actionHomeQualityFor,
  depositHomeQuality,
  spendHomeQuality,
} from '../../../../family/home-quality.js';
import { isFood } from '../../../../readviews/index.js';
import { accessibleStockAmounts, bankedSlot, setAccessibleStockAmount } from '../../../../stores/index.js';
import { carriedGoodForm } from '../../../drives/economy/delivery-targets.js';
import { cappedByStorageMinimum } from '../../../targets/stores/storage-reserve.js';
import { addCarry, dropCarryAtOwnTile, shrinkCarry } from './carry.js';
import { reapEmptyLoosePile } from './piles.js';

/** The food units crockery adds to one delivery into a home's larder. */
export const CROCKERY_BONUS_UNITS = 1;

/**
 * Resolve one completed `pickup`: move up to `amount` of `goodType` from the source's {@link Stockpile}
 * onto the settler's back, capped by what is left there. The amount is conserved but the identity is not:
 * a dish lands on the back as the edible it becomes in this settler's hands ({@link carriedGoodForm}), so
 * the bakery loses one bread and the carrier holds one `food_simple`. A null `from` is a sourceless pickup.
 * The settler's pickup claim ends here, whatever was left to take.
 */
export function pickupFromStore(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  from: Entity | null,
  goodType: number,
  amount: number,
): void {
  world.remove(settler, PickupClaim);
  const carried = carriedGoodForm(world, ctx, settler, goodType);
  if (from === null) {
    addCarry(world, settler, carried, amount);
    return;
  }
  const stock = accessibleStockAmounts(world, from);
  if (stock === undefined) return;
  const have = stock.get(goodType) ?? 0;
  const moved = cappedByStorageMinimum(world, ctx, from, goodType, Math.min(amount, have));
  if (moved <= 0) return;
  setAccessibleStockAmount(world, from, goodType, have - moved);
  recordGoodsShared(world, ownerOf(world, from), ownerOf(world, settler), goodType, moved);
  addCarry(world, settler, carried, moved);
  reapEmptyLoosePile(world, from);
}

/**
 * Deposit a settler's carried load. A {@link DeliveryFlag} is a marker, not a store: the load drops onto a
 * ground heap on the tile the settler stands on, pinned to that tile, so relocating the flag moves nothing
 * already dropped. Any other store takes the load into its own {@link Stockpile} up to the building type's
 * per-good capacity, overflow staying on the back. Returns the units taken into a stockpile; a flag drop
 * returns 0, since a ground heap is not a delivery.
 */
export function pileupIntoStore(world: World, ctx: SystemContext, settler: Entity, store: Entity): number {
  if (world.has(store, DeliveryFlag)) {
    dropCarryAtOwnTile(world, ctx, settler);
    return 0;
  }
  const load = world.tryGet(settler, Carrying);
  if (load === undefined || load.amount <= 0) return 0;
  const qualityMoved = depositHomeQuality(world, ctx, store, load.goodType, load.amount);
  if (qualityMoved > 0) {
    recordGoodsShared(world, ownerOf(world, settler), ownerOf(world, store), load.goodType, qualityMoved);
    shrinkCarry(world, settler, load, qualityMoved);
    return qualityMoved;
  }
  if (isSoloSite(world, store) && !holdsSiteClaim(world, store, settler)) return 0;
  const stock = world.tryGet(store, Stockpile);
  if (stock === undefined) return 0;

  const slot = bankedSlot(world, ctx, store, load.goodType); // the shelf settles the good's final identity
  const have = stock.amounts.get(slot.goodType) ?? 0;
  const moved = Math.min(load.amount, Math.max(0, slot.capacity - have));
  if (moved <= 0) return 0;

  let deposited = moved;
  // A stocked home with crockery adds a unit to each food delivery before it reaches the larder, made
  // by the home. Crockery spends one durability use per delivery batch, as in the original.
  const cooking = actionHomeQualityFor(ctx, 'cooking');
  if (
    moved > 0 &&
    isFood(ctx, slot.goodType) &&
    cooking !== undefined &&
    spendHomeQuality(world, store, 'cooking', cooking.useCost)
  )
    deposited += CROCKERY_BONUS_UNITS;
  const banked = Math.min(slot.capacity, have + deposited);
  setStockAmount(world, store, slot.goodType, banked);
  const made = banked - have - moved;
  recordGoods(world, ownerOf(world, store), 'goodsProduced', slot.goodType, made);
  recordBuildingOutput(world, store, ctx.tick, slot.goodType, made);
  recordGoodsShared(world, ownerOf(world, settler), ownerOf(world, store), slot.goodType, moved);
  shrinkCarry(world, settler, load, moved);
  return moved;
}
