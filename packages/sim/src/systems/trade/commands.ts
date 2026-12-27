import {
  addTradeAgreement,
  addTradeStop,
  Building,
  clearTradeImports,
  isForeignHouse,
  removeTradeStop,
  setTradeAgreementLimits,
  setTradeImport,
  setTradeImportLimits,
  setTradeOffer,
  setTradeSettlement,
  tradeRouteOf,
} from '../../components/index.js';
import type { TradeAgreementCommand, TradeCommand, TradeOfferCommand } from '../../core/commands/trade.js';
import { contentIndex } from '../../core/content-index.js';
import { ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { ContentContext, SystemContext } from '../context.js';
import { isTrader } from '../readviews/jobs.js';
import { mutualFriends, offersAt } from './agreements.js';
import { postPlayerTradeOffer, withdrawPlayerTradeOffer } from './offers.js';
import { isSettlementAnchor, settlementsOverlap } from './settlement.js';
import { setTradeShip } from './ship.js';

/**
 * Whether `attachTradeHouse` puts `house` on the trader's route: a standing house not on it yet that
 * keeps a stock when it is the trader's own, or that offers an agreement when it is another player's.
 * Trade inside the settlement moves the goods the import marks name; with another tribe only the house's
 * agreements trade, so a house offering none is no stop (owner's choice, so the house pick lights only
 * the houses that trade).
 * Original behavior: a foreign house joins a route only while both players hold `friend` toward each
 * other; the trips after that check only the trader's side (`activeAgreement`).
 */
export function canAttachTradeHouse(
  world: World,
  ctx: ContentContext,
  trader: Entity,
  house: Entity,
): boolean {
  if (!isTrader(world, ctx.content, trader) || !world.isAlive(house)) return false;
  const building = world.tryGet(house, Building);
  if (building === undefined || building.built !== ONE) return false;
  if (tradeRouteOf(world, trader)?.stops.some((stop) => stop.house === house) === true) return false;
  if (isForeignHouse(world, trader, house)) {
    return offersAt(world, house).length > 0 && mutualFriends(world, trader, house);
  }
  return (contentIndex(ctx.content).storedGoodsByBuilding.get(building.buildingType)?.size ?? 0) > 0;
}

/** Apply one trader order. A stale house, a non-trader, or a choice the route cannot hold is skipped: an
 *  agreement is taken only from those the route's foreign stop offers. */
export function applyTradeCommand(world: World, ctx: SystemContext, command: TradeCommand): void {
  if (!isTrader(world, ctx.content, command.entity)) return;
  switch (command.kind) {
    case 'attachTradeHouse':
      if (canAttachTradeHouse(world, ctx, command.entity, command.house)) {
        addTradeStop(world, command.entity, command.house);
      }
      return;
    case 'detachTradeHouse':
      removeTradeStop(world, command.entity, command.house);
      return;
    case 'setTradeImport':
      setTradeImport(world, command.entity, command.house, command.good, command.on);
      return;
    case 'setTradeImportLimits':
      setTradeImportLimits(world, command.entity, command.house, command.good, command.upTo, command.keep);
      return;
    case 'setTradeSettlement':
      if (!command.on || isSettlementAnchor(world, ctx, command.house)) {
        const terrain = ctx.terrain;
        setTradeSettlement(
          world,
          command.entity,
          command.house,
          command.on,
          (other) =>
            terrain === undefined ||
            settlementsOverlap(world, ctx, terrain, command.entity, command.house, other),
        );
      }
      return;
    case 'clearTradeImports':
      clearTradeImports(world, command.entity);
      return;
    case 'setTradeOffer': {
      if (command.offer === null) {
        setTradeOffer(world, command.entity, null);
        return;
      }
      const foreign = tradeRouteOf(world, command.entity)?.stops.find((stop) =>
        isForeignHouse(world, command.entity, stop.house),
      );
      if (foreign === undefined) return;
      const chosen = command.offer;
      if (
        !offersAt(world, foreign.house).some(
          (offer) => offer.source === chosen.source && offer.id === chosen.id,
        )
      ) {
        return;
      }
      setTradeOffer(world, command.entity, { source: chosen.source, id: chosen.id, house: foreign.house });
      return;
    }
    case 'setTradeAgreementLimits':
      setTradeAgreementLimits(world, command.entity, command.giveKeep, command.takeUpTo);
      return;
    case 'setTradeShip':
      setTradeShip(world, ctx, command.entity, command.ship);
      return;
  }
}

/** Apply one trade-offer order a seat gives one of its own storehouses. */
export function applyTradeOfferCommand(world: World, ctx: SystemContext, command: TradeOfferCommand): void {
  switch (command.kind) {
    case 'postTradeOffer':
      postPlayerTradeOffer(world, ctx, command.house, {
        giveGood: command.giveGood,
        giveAmount: command.giveAmount,
        takeGood: command.takeGood,
        takeAmount: command.takeAmount,
        count: command.count,
      });
      return;
    case 'withdrawTradeOffer':
      withdrawPlayerTradeOffer(world, command.house, command.offer);
      return;
  }
}

/** Register a map's agreement row; a row naming an unknown good or a non-positive amount is skipped. */
export function registerTradeAgreement(
  world: World,
  ctx: SystemContext,
  command: TradeAgreementCommand,
): void {
  const goods = ctx.content.goods;
  const known = (good: number): boolean => goods.some((g) => g.typeId === good);
  if (!known(command.giveGood) || !known(command.takeGood)) return;
  addTradeAgreement(world, {
    missionId: command.missionId,
    giveGood: command.giveGood,
    giveAmount: command.giveAmount,
    takeGood: command.takeGood,
    takeAmount: command.takeAmount,
  });
}
