// @vitest-environment jsdom

import { formatMessage, messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BuildingOfferModel,
  BuildingPanelModel,
} from '../../../../src/hud/details-panel/model/index.js';
import type { BuildingPanelDeps } from '../../../../src/hud/dom/building-panel/actions.js';
import { createOffersSection } from '../../../../src/hud/dom/building-panel/offers.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';

const HOUSE = 42;
const WOOD = 1;
const PLANK = 2;

function offer(
  source: 'map' | 'player',
  id: number,
  remaining: number | null,
  canWithdraw = source === 'player',
): BuildingOfferModel {
  return {
    source,
    id,
    house: HOUSE,
    owner: 1,
    remaining,
    give: { amount: 1, goodType: WOOD, label: 'Wood' },
    take: { amount: 2, goodType: PLANK, label: 'Planks' },
    canWithdraw,
  };
}

function model(offers: readonly BuildingOfferModel[], tradeOfferPostable = true): BuildingPanelModel {
  return {
    ...warmBuildingModel([]),
    entityId: HOUSE,
    offers,
    tradeOfferPostable,
  };
}

function setup() {
  const withdrawTradeOffer = vi.fn();
  const icons = vi.fn();
  const section = createOffersSection({
    actions: { withdrawTradeOffer },
    icons,
  } as unknown as BuildingPanelDeps);
  document.body.append(section.element);
  return { section, withdrawTradeOffer };
}

afterEach(() => document.body.replaceChildren());

describe('building panel offers section', () => {
  it('stays hidden until the house lists an offer, and keeps no posting button of its own', () => {
    const { section } = setup();
    section.update(model([], false));
    expect(section.element.hidden).toBe(true);

    section.update(model([], true));
    expect(section.element.hidden).toBe(true);

    section.update(model([offer('player', 4, 2)]));
    expect(section.element.hidden).toBe(false);
    expect(section.element.querySelector('.on-offer-add')).toBeNull();
  });

  it('lists player offers with remaining count or unlimited, and withdraws from the poster view', () => {
    const { section, withdrawTradeOffer } = setup();
    section.update(model([offer('player', 4, 2), offer('player', 5, null), offer('map', 0, null, false)]));

    const rows = [...section.element.querySelectorAll('.on-offer-row')];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.querySelector('.on-offer__rest')?.textContent).toBe(
      formatMessage(messages().hud.tradeOfferRemaining, { count: 2 }),
    );
    expect(rows[1]?.querySelector('.on-offer__rest')?.textContent).toBe(messages().hud.tradeOfferUnlimited);
    expect(rows[2]?.querySelector('.on-offer__rest')).toBeNull();
    const withdraw = [...section.element.querySelectorAll<HTMLButtonElement>('.on-offer-withdraw')];
    expect(withdraw).toHaveLength(2);
    withdraw[0]?.click();
    expect(withdrawTradeOffer).toHaveBeenCalledWith(HOUSE, 4);
  });
});
