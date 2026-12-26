// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuildingPanelModel } from '../../../../src/hud/details-panel/model/index.js';
import type { BuildingPanelDeps } from '../../../../src/hud/dom/building-panel/actions.js';
import { createStockSection } from '../../../../src/hud/dom/building-panel/stock.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';

const HOUSE = 42;

function model(overrides: Partial<BuildingPanelModel> = {}): BuildingPanelModel {
  return {
    ...warmBuildingModel(['wood']),
    entityId: HOUSE,
    tradeOfferPostable: true,
    ...overrides,
  };
}

function setup() {
  const tradeOffer = vi.fn();
  const section = createStockSection(
    {
      icons: vi.fn(),
      windows: { tradeOffer },
      building: {
        setStoreSharing: vi.fn(),
        setStorageMinimum: vi.fn(),
        setStorePriority: vi.fn(),
      },
      keyLabel: () => '',
    } as unknown as BuildingPanelDeps,
    () => {},
  );
  document.body.append(section.element);
  return { section, tradeOffer };
}

afterEach(() => document.body.replaceChildren());

describe('building panel storage title', () => {
  it('puts the Offer chip left of the sharing chip and opens the offer window', () => {
    const { section, tradeOffer } = setup();
    section.update(model(), true);

    const group = section.element.querySelector('.on-section__group');
    const chips = [...(group?.querySelectorAll<HTMLButtonElement>('.on-round') ?? [])];
    expect(chips).toHaveLength(2);
    expect(chips[0]?.getAttribute('aria-label')).toBe(messages().hud.buildingPanel.offerNew);
    expect(chips[1]?.getAttribute('aria-label')).toBe(messages().hud.buildingPanel.sharing);
    chips[0]?.click();
    expect(tradeOffer).toHaveBeenCalledWith(HOUSE);

    section.update(model({ tradeOfferPostable: false }), false);
    expect(chips[0]?.classList.contains('on-round--blank')).toBe(true);
  });
});
