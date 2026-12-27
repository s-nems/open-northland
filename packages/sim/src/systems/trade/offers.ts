import { TRADE_OFFER_MAX_AMOUNT, TRADE_OFFER_MAX_COUNT, TRADE_OFFER_MAX_OPEN } from '@open-northland/data';
import {
  addPlayerTradeOffer,
  alliedPlayers,
  Building,
  MAX_PLAYERS,
  ownerOf,
  type PlayerTradeOffer,
  playerBit,
  playerTradeOffers,
  removePlayerTradeOffer,
  removePlayerTradeOffers,
  storeSharedWith,
  TRADE_LIMIT_NONE,
  UnderConstruction,
  Upgrading,
} from '../../components/index.js';
import { ONE } from '../../core/fixed.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import type { ContentContext, SystemContext } from '../context.js';
import { typeStoresGood } from '../missions/stock.js';
import { isStorehouseType } from '../stores/index.js';

export interface PostTradeOffer {
  readonly giveGood: number;
  readonly giveAmount: number;
  readonly takeGood: number;
  readonly takeAmount: number;
  readonly count: number;
}

/** Whether a posted offer still belongs to its house, ignoring content validation the tick cleanup
 *  runs. A house being upgraded pauses its offers until it stands finished again. */
export function playerOfferActive(world: World, offer: DeepReadonly<PlayerTradeOffer>): boolean {
  if (offer.remaining !== null && offer.remaining <= 0) return false;
  if (!world.isAlive(offer.house)) return false;
  if (!world.has(offer.house, Building)) return false;
  if (world.has(offer.house, UnderConstruction)) return false;
  return ownerOf(world, offer.house) === offer.owner;
}

/** The cleanup state of one posted offer: `ok`, `pause` while its house upgrades, or `drop` when the
 *  house is gone, changed owner, stopped storing either good, or is no finished storehouse. */
export function playerOfferState(
  world: World,
  ctx: ContentContext,
  offer: DeepReadonly<PlayerTradeOffer>,
): 'ok' | 'pause' | 'drop' {
  if (offer.remaining !== null && offer.remaining <= 0) return 'drop';
  if (!world.isAlive(offer.house)) return 'drop';
  const building = world.tryGet(offer.house, Building);
  if (building === undefined) return 'drop';
  if (ownerOf(world, offer.house) !== offer.owner) return 'drop';
  // An upgrade carries both markers; it pauses the offer instead of ending it.
  if (world.has(offer.house, Upgrading)) return 'pause';
  if (world.has(offer.house, UnderConstruction)) return 'drop';
  if (building.built !== ONE) return 'drop';
  const type = building.buildingType;
  if (!isStorehouseType(ctx.content, type)) return 'drop';
  if (!typeStoresGood(ctx, type, offer.giveGood) || !typeStoresGood(ctx, type, offer.takeGood)) {
    return 'drop';
  }
  return 'ok';
}

function knownGood(ctx: ContentContext, good: number): boolean {
  return ctx.content.goods.some((entry) => entry.typeId === good);
}

function offerCount(world: World, house: Entity, owner: number): number {
  let count = 0;
  for (const offer of playerTradeOffers(world)) {
    if (offer.house === house && offer.owner === owner && playerOfferActive(world, offer)) count += 1;
  }
  return count;
}

/** Whether a seat's finished storehouse `house` could post `spec` right now. */
export function canPostPlayerTradeOffer(
  world: World,
  ctx: ContentContext,
  house: Entity,
  spec: PostTradeOffer,
): boolean {
  if (!world.isAlive(house)) return false;
  const building = world.tryGet(house, Building);
  if (building === undefined || building.built !== ONE) return false;
  if (world.has(house, UnderConstruction) || world.has(house, Upgrading)) return false;
  const owner = ownerOf(world, house);
  if (owner === undefined) return false;
  const type = building.buildingType;
  if (!isStorehouseType(ctx.content, type)) return false;
  if (!knownGood(ctx, spec.giveGood) || !knownGood(ctx, spec.takeGood)) return false;
  if (spec.giveGood === spec.takeGood) return false;
  if (!typeStoresGood(ctx, type, spec.giveGood) || !typeStoresGood(ctx, type, spec.takeGood)) {
    return false;
  }
  if (!Number.isSafeInteger(spec.giveAmount) || !Number.isSafeInteger(spec.takeAmount)) return false;
  if (spec.giveAmount < 1 || spec.giveAmount > TRADE_OFFER_MAX_AMOUNT) return false;
  if (spec.takeAmount < 1 || spec.takeAmount > TRADE_OFFER_MAX_AMOUNT) return false;
  if (!Number.isSafeInteger(spec.count) || spec.count < TRADE_LIMIT_NONE) return false;
  if (spec.count > TRADE_OFFER_MAX_COUNT) return false;
  if (offerCount(world, house, owner) >= TRADE_OFFER_MAX_OPEN) return false;
  return true;
}

/** Post `spec` at `house`, or refuse when the house cannot carry it. Each mutual friend of the owner
 *  who does not already have the house shared gets one `tradeOfferPosted` notice naming the new offer;
 *  a friend the house is shared with works it as an own house and cannot pick the offer. */
export function postPlayerTradeOffer(
  world: World,
  ctx: SystemContext,
  house: Entity,
  spec: PostTradeOffer,
): boolean {
  if (!canPostPlayerTradeOffer(world, ctx, house, spec)) return false;
  const owner = ownerOf(world, house);
  if (owner === undefined) return false;
  const added = addPlayerTradeOffer(world, {
    house,
    owner,
    giveGood: spec.giveGood,
    giveAmount: spec.giveAmount,
    takeGood: spec.takeGood,
    takeAmount: spec.takeAmount,
    remaining: spec.count === TRADE_LIMIT_NONE ? null : spec.count,
  });
  if (added === undefined) return false;
  for (let player = 0; player < MAX_PLAYERS; player += 1) {
    if (player === owner) continue;
    if (!alliedPlayers(world, owner, player)) continue;
    if ((storeSharedWith(world, house) & playerBit(player)) !== 0) continue;
    ctx.events.emit({
      kind: 'tradeOfferPosted',
      player,
      from: owner,
      house,
      offer: added.id,
    });
  }
  return true;
}

/** Withdraw `offerId` from `house` when it is the offer posted there. */
export function withdrawPlayerTradeOffer(world: World, house: Entity, offerId: number): boolean {
  const offer = playerTradeOffers(world).find((entry) => entry.id === offerId);
  if (offer === undefined || offer.house !== house) return false;
  if (ownerOf(world, house) !== offer.owner) return false;
  return removePlayerTradeOffer(world, offerId);
}

/** Every posted offer at `house` valid for its current owner, trader's view not applied. */
export function postedOffersAt(world: World, house: Entity): DeepReadonly<PlayerTradeOffer>[] {
  return playerTradeOffers(world).filter((offer) => offer.house === house && playerOfferActive(world, offer));
}

/** Remove every posted offer whose house no longer carries it; walks the offer table alone. */
export function tradeOfferSystem(world: World, ctx: SystemContext): void {
  const drop: number[] = [];
  for (const offer of playerTradeOffers(world)) {
    if (playerOfferState(world, ctx, offer) === 'drop') drop.push(offer.id);
  }
  if (drop.length > 0) removePlayerTradeOffers(world, drop);
}
