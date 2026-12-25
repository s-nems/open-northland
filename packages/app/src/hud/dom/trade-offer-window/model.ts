import type { BuildingOfferModel, BuildingPanelModel } from '../../details-panel/model/index.js';

/** A draft in the offer window, in the poster's view. */
export interface TradeOfferDraft {
  readonly giveGood: number | null;
  readonly takeGood: number | null;
  readonly giveAmount: number;
  readonly takeAmount: number;
  /** Counter value: 1..TRADE_OFFER_MAX_COUNT, or the unlimited sentinel above it. */
  readonly countValue: number;
}

/** Why the draft cannot be posted, or null when it can. */
export type OfferDraftProblem = 'needsGoods' | 'sameGood' | 'needsStock' | 'limitReached';

export function emptyDraft(): TradeOfferDraft {
  return { giveGood: null, takeGood: null, giveAmount: 1, takeAmount: 1, countValue: 1 };
}

/** The open posted offers on the house, in the owner's model. */
export function postedOfferCount(model: BuildingPanelModel): number {
  return model.offers.filter((offer: BuildingOfferModel) => offer.source === 'player').length;
}

export function draftProblem(
  model: BuildingPanelModel,
  draft: TradeOfferDraft,
  maxOpen: number,
): OfferDraftProblem | null {
  if (draft.giveGood === null || draft.takeGood === null) return 'needsGoods';
  if (draft.giveGood === draft.takeGood) return 'sameGood';
  const stock = model.stock;
  if (
    !stock.some((row) => row.goodType === draft.giveGood) ||
    !stock.some((row) => row.goodType === draft.takeGood)
  ) {
    return 'needsStock';
  }
  if (postedOfferCount(model) >= maxOpen) return 'limitReached';
  return null;
}
