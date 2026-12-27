// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BuildingOfferModel,
  BuildingPanelModel,
} from '../../../../src/hud/details-panel/model/index.js';
import type { BuildingPanelDeps } from '../../../../src/hud/dom/building-panel/actions.js';
import { createStockSection } from '../../../../src/hud/dom/building-panel/stock.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';

const HOUSE = 42;

const OFFER: BuildingOfferModel = {
  source: 'player',
  id: 4,
  house: HOUSE,
  owner: 0,
  remaining: 2,
  give: { amount: 1, goodType: 1, label: 'Wood' },
  take: { amount: 2, goodType: 2, label: 'Planks' },
  canWithdraw: true,
};

function model(overrides: Partial<BuildingPanelModel> = {}): BuildingPanelModel {
  return {
    ...warmBuildingModel(['wood']),
    entityId: HOUSE,
    offers: [],
    sharing: {
      building: HOUSE,
      player: 0,
      partners: [{ player: 1, name: 'Ally', colour: '', shared: false }],
    },
    ...overrides,
  };
}

function setup() {
  const tradeOffer = vi.fn();
  const withdrawTradeOffer = vi.fn();
  const section = createStockSection(
    {
      icons: vi.fn(),
      windows: { tradeOffer },
      actions: { withdrawTradeOffer },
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
  const [offers, sharing] = [
    ...section.element.querySelectorAll<HTMLButtonElement>('.on-section__group > .on-round'),
  ];
  const fold = section.element.querySelector<HTMLElement>('.on-offer-fold');
  if (offers === undefined || sharing === undefined || fold === null) throw new Error('storage title chips');
  return { section, tradeOffer, withdrawTradeOffer, offers, sharing, fold };
}

afterEach(() => document.body.replaceChildren());

describe('building panel storage title', () => {
  it('unfolds the posted offers from their chip, to withdraw one or post another', () => {
    const { section, tradeOffer, withdrawTradeOffer, offers, fold } = setup();
    section.update(model(), true);
    expect(fold.hidden).toBe(true);
    expect(offers.classList.contains('on-title-chip--marked')).toBe(false);

    section.update(model({ offers: [OFFER] }), false);
    expect(fold.hidden).toBe(true);
    expect(offers.classList.contains('on-title-chip--marked')).toBe(true);
    offers.click();
    expect(fold.hidden).toBe(false);
    fold.querySelector<HTMLButtonElement>('.on-offer-withdraw')?.click();
    expect(withdrawTradeOffer).toHaveBeenCalledWith(HOUSE, OFFER.id);
    fold.querySelector<HTMLButtonElement>('.on-offer-add')?.click();
    expect(tradeOffer).toHaveBeenCalledWith(HOUSE);

    section.update(model({ entityId: HOUSE + 1 }), true);
    expect(fold.hidden).toBe(true);
  });

  it('refuses sharing beside an open offer, and offers in a shared storehouse', () => {
    const { section, offers, sharing, fold } = setup();
    const copy = messages().hud.buildingPanel;
    section.update(model({ offers: [OFFER] }), true);
    expect(sharing.getAttribute('aria-disabled')).toBe('true');
    expect(sharing.getAttribute('data-tip')).toContain(copy.sharingRefused);
    expect(offers.getAttribute('aria-disabled')).not.toBe('true');

    section.update(model(), false);
    offers.click();
    expect(fold.hidden).toBe(false);
    section.update(model({ tradeOfferPostable: false, sharedOut: true }), false);
    expect(fold.hidden).toBe(true);
    expect(offers.getAttribute('aria-disabled')).toBe('true');
    expect(offers.getAttribute('data-tip')).toContain(copy.offersRefused);
    expect(sharing.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('fades withdrawing and posting with the reason while the seat may give no order', () => {
    const { section, tradeOffer, withdrawTradeOffer, offers, fold } = setup();
    section.update(model({ offers: [OFFER], ordersRefused: 'Defeated' }), true);
    offers.click();
    for (const name of ['.on-offer-withdraw', '.on-offer-add']) {
      const press = fold.querySelector<HTMLButtonElement>(name);
      expect(press?.getAttribute('data-tip')).toBe('Defeated');
      press?.click();
    }
    expect(withdrawTradeOffer).not.toHaveBeenCalled();
    expect(tradeOffer).not.toHaveBeenCalled();
  });

  it('shows no offers chip where the house can carry none', () => {
    const { section, offers } = setup();
    section.update(model({ tradeOfferPostable: false }), true);
    expect(offers.classList.contains('on-round--blank')).toBe(true);
  });
});
