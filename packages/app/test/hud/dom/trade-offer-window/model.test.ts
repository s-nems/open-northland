import { describe, expect, it } from 'vitest';
import type {
  BuildingOfferModel,
  BuildingPanelModel,
} from '../../../../src/hud/details-panel/model/index.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';
import {
  draftProblem,
  emptyDraft,
  postedOfferCount,
} from '../../../../src/hud/dom/trade-offer-window/model.js';

const WOOD = 1;
const PLANK = 2;
const MAX_OPEN = 8;

function offer(id: number, source: 'map' | 'player'): BuildingOfferModel {
  const side = { amount: 1, goodType: WOOD, label: 'Wood' };
  return {
    source,
    id,
    house: 7,
    owner: 1,
    remaining: source === 'player' ? 2 : null,
    give: side,
    take: { ...side, goodType: PLANK, label: 'Planks' },
    canWithdraw: source === 'player',
  };
}

function model(offers: readonly BuildingOfferModel[] = []): BuildingPanelModel {
  return {
    ...warmBuildingModel([]),
    entityId: 7,
    stock: [
      { goodType: WOOD, goodId: 'wood', label: 'Wood', amount: 5, input: false, category: 1 },
      { goodType: PLANK, goodId: 'plank', label: 'Planks', amount: 3, input: false, category: 1 },
    ],
    offers,
    tradeOfferPostable: true,
  };
}

describe('trade offer draft', () => {
  it('starts empty and names the missing goods first', () => {
    expect(emptyDraft()).toEqual({
      giveGood: null,
      takeGood: null,
      giveAmount: 1,
      takeAmount: 1,
      countValue: 1,
    });
    expect(draftProblem(model(), emptyDraft(), MAX_OPEN)).toBe('needsGoods');
  });

  it('refuses the same good, a good the house does not store and a full board of open offers', () => {
    const base = { ...emptyDraft(), giveGood: WOOD, takeGood: PLANK };
    expect(draftProblem(model(), base, MAX_OPEN)).toBeNull();
    expect(draftProblem(model(), { ...base, takeGood: WOOD }, MAX_OPEN)).toBe('sameGood');
    expect(draftProblem(model(), { ...base, takeGood: 99 }, MAX_OPEN)).toBe('needsStock');

    const full = model(Array.from({ length: MAX_OPEN }, (_, index) => offer(index, 'player')));
    expect(draftProblem(full, base, MAX_OPEN)).toBe('limitReached');
    // Map agreements do not count toward the player's open offers.
    const withMap = model(Array.from({ length: MAX_OPEN }, (_, index) => offer(index, 'map')));
    expect(postedOfferCount(withMap)).toBe(0);
    expect(draftProblem(withMap, base, MAX_OPEN)).toBeNull();
  });
});
