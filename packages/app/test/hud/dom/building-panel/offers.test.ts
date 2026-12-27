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

function model(offers: readonly BuildingOfferModel[], foreign: boolean): BuildingPanelModel {
  return { ...warmBuildingModel([]), entityId: HOUSE, offers, foreign };
}

function setup() {
  const section = createOffersSection({ icons: vi.fn() } as unknown as BuildingPanelDeps);
  document.body.append(section.element);
  return section;
}

afterEach(() => document.body.replaceChildren());

describe('building panel offers section', () => {
  it("lists another player's offers with what is left of them, and none of an own house", () => {
    const section = setup();
    section.update(model([], true));
    expect(section.element.hidden).toBe(true);
    section.update(model([offer('player', 4, 2)], false));
    expect(section.element.hidden).toBe(true);

    section.update(
      model(
        [offer('player', 4, 2, false), offer('player', 5, null, false), offer('map', 0, null, false)],
        true,
      ),
    );
    expect(section.element.hidden).toBe(false);
    const rows = [...section.element.querySelectorAll('.on-offer-row')];
    expect(rows.map((row) => row.querySelector('.on-offer__rest')?.textContent)).toEqual([
      formatMessage(messages().hud.tradeOfferRemaining, { count: 2 }),
      messages().hud.tradeOfferUnlimited,
      undefined,
    ]);
    expect(section.element.querySelector('.on-offer-withdraw')).toBeNull();
  });
});
