import type { TradeOfferChoice } from '../../components/trade.js';
import type { Entity } from '../../ecs/world.js';

/**
 * The orders a player gives one of its traders (the original's human commands 0x24, 0x25, 0x31, 0x32
 * and 0x33). Every one names the trader as `entity`; an entity that is no trader of the seat's is
 * skipped. The trade agreements themselves are content, registered at world assembly.
 */
export type TradeCommand =
  | {
      /** Put `house` on the trader's route: its second stop, or its first. A house of another player
       *  is the stop the trader exchanges goods at. */
      readonly kind: 'attachTradeHouse';
      readonly entity: Entity;
      readonly house: Entity;
    }
  | {
      readonly kind: 'detachTradeHouse';
      readonly entity: Entity;
      readonly house: Entity;
    }
  | {
      /** Mark `good` for import into `house` (a stop of the route), or clear the mark. A new mark sets
       *  no limit. */
      readonly kind: 'setTradeImport';
      readonly entity: Entity;
      readonly house: Entity;
      readonly good: number;
      readonly on: boolean;
    }
  | {
      /** Set the limits of the import mark on `good` at `house`, in units: fill `house` up to `upTo` and
       *  leave `keep` in the other stop (`TRADE_LIMIT_NONE` sets no limit). A missing mark is skipped. */
      readonly kind: 'setTradeImportLimits';
      readonly entity: Entity;
      readonly house: Entity;
      readonly good: number;
      readonly upTo: number;
      readonly keep: number;
    }
  | {
      /** Load at the own storehouse `house` (a stop of the route) out of its whole settlement, or out of
       *  the house alone again. */
      readonly kind: 'setTradeSettlement';
      readonly entity: Entity;
      readonly house: Entity;
      readonly on: boolean;
    }
  | {
      /** Clear every import mark on the trader's route. */
      readonly kind: 'clearTradeImports';
      readonly entity: Entity;
    }
  | {
      /** Trade on `offer` at the route's foreign stop; null drops the choice. */
      readonly kind: 'setTradeOffer';
      readonly entity: Entity;
      readonly offer: TradeOfferChoice | null;
    }
  | {
      /** Limit the chosen agreement, in units: keep `giveKeep` of the give good at home and start no
       *  batch once home holds `takeUpTo` of the take good (`TRADE_LIMIT_NONE` sets no limit). */
      readonly kind: 'setTradeAgreementLimits';
      readonly entity: Entity;
      readonly giveKeep: number;
      readonly takeUpTo: number;
    }
  | {
      /** Pin `ship` to the trader's route, a ship `canPinTradeShip` admits, or drop the pin with null. */
      readonly kind: 'setTradeShip';
      readonly entity: Entity;
      readonly ship: Entity | null;
    };

/** One of a seat's own storehouses posts a trade offer, or takes one back. */
export type TradeOfferCommand =
  | {
      /** Post an offer at the seat's finished storehouse `house`: it gives `giveAmount` of `giveGood`
       *  for `takeAmount` of `takeGood`, up to `count` full exchanges (`0` unlimited). */
      readonly kind: 'postTradeOffer';
      readonly house: Entity;
      readonly giveGood: number;
      readonly giveAmount: number;
      readonly takeGood: number;
      readonly takeAmount: number;
      readonly count: number;
    }
  | {
      /** Withdraw offer `offer` from the seat's storehouse `house`. */
      readonly kind: 'withdrawTradeOffer';
      readonly house: Entity;
      readonly offer: number;
    };

/** Register one of the map's `tradeagreement` rows (trusted setup). The houses it applies to are the
 *  ones stamped with `missionId`, resolved live, so a house placed later still qualifies. */
export type TradeAgreementCommand = {
  readonly kind: 'addTradeAgreement';
  readonly missionId: number;
  readonly giveGood: number;
  readonly giveAmount: number;
  readonly takeGood: number;
  readonly takeAmount: number;
};
