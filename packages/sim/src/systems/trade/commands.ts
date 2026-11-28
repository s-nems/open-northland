import {
  addTradeAgreement,
  addTradeStop,
  Building,
  clearTradeImports,
  isForeignHouse,
  removeTradeStop,
  setTradeAgreement,
  setTradeAgreementLimits,
  setTradeImport,
  setTradeImportLimits,
  setTradeSettlement,
  tradeRouteOf,
} from '../../components/index.js';
import type { TradeAgreementCommand, TradeCommand } from '../../core/commands/trade.js';
import { contentIndex } from '../../core/content-index.js';
import { ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { ContentContext, SystemContext } from '../context.js';
import { isTrader } from '../readviews/jobs.js';
import { agreementsAt, mutualFriends } from './agreements.js';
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
    return agreementsAt(world, house).length > 0 && mutualFriends(world, trader, house);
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
    case 'setTradeAgreement': {
      if (command.agreement < 0) {
        setTradeAgreement(world, command.entity, -1);
        return;
      }
      const foreign = tradeRouteOf(world, command.entity)?.stops.find((stop) =>
        isForeignHouse(world, command.entity, stop.house),
      );
      if (foreign === undefined) return;
      if (!agreementsAt(world, foreign.house).some((offer) => offer.index === command.agreement)) return;
      setTradeAgreement(world, command.entity, command.agreement);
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
