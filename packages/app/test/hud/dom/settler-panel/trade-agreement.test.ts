// @vitest-environment jsdom

import { formatMessage, messages } from '@open-northland/i18n';
import { TIP_ATTRIBUTE } from '@open-northland/ui/parts/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TradeOfferModel, TradePanelModel } from '../../../../src/hud/details-panel/model/index.js';
import type { SettlerPanelDeps } from '../../../../src/hud/dom/settler-panel/actions.js';
import { createTradeAgreement } from '../../../../src/hud/dom/settler-panel/trade-agreement.js';
import { ownRoute } from '../../../support/trade-route.js';

const TRADER = 9;
const WOOD = 1;
const PLANK = 2;

function offer(
  source: 'map' | 'player',
  id: number,
  remaining: number | null,
  affordable = true,
): TradeOfferModel {
  return {
    source,
    id,
    house: 12,
    owner: source === 'player' ? 1 : 2,
    remaining,
    label: `${source}:${id}`,
    give: { amount: 1, goodType: WOOD, label: 'Wood' },
    take: { amount: 2, goodType: PLANK, label: 'Planks' },
    selected: false,
    progress: null,
    affordable,
  };
}

function setup(trade: TradePanelModel) {
  const setTradeOffer = vi.fn();
  const section = createTradeAgreement(
    {
      icons: vi.fn(),
      actions: { setTradeOffer, setTradeAgreementLimits: vi.fn() },
    } as unknown as SettlerPanelDeps,
    () => ({ entityId: TRADER, trade }) as never,
  );
  document.body.append(section.element);
  section.update(trade);
  const slots = (): HTMLElement[] => [...section.element.querySelectorAll<HTMLElement>('.on-offer-slot')];
  const chips = (): HTMLButtonElement[] => [
    ...section.element.querySelectorAll<HTMLButtonElement>('.on-offer'),
  ];
  const limits = (): HTMLElement => {
    const row = section.element.querySelector<HTMLElement>('.on-trade-agreement-limits');
    if (row === null) throw new Error('limits row missing');
    return row;
  };
  return { section, setTradeOffer, slots, chips, limits };
}

afterEach(() => document.body.replaceChildren());

describe('trader agreement chips for player offers', () => {
  it('shows remaining count or unlimited, disables one its hold cannot carry whole, and picks it', () => {
    const base = ownRoute();
    const trade: TradePanelModel = {
      ...base,
      offers: [offer('map', 0, null), offer('player', 4, 2), offer('player', 5, null, false)],
    };
    const { setTradeOffer, slots, chips } = setup(trade);
    const rests = slots().map((slot) => slot.querySelector<HTMLElement>('.on-offer__rest'));
    expect(rests[0]?.hidden).toBe(true);
    expect(rests[1]?.hidden).toBe(false);
    expect(rests[1]?.textContent).toBe(formatMessage(messages().hud.tradeOfferRemaining, { count: 2 }));
    // The compact chip shows the same ∞ its own limits counters use.
    expect(rests[2]?.textContent).toBe('∞');

    expect(chips()[2]?.getAttribute('aria-disabled')).toBe('true');
    expect(chips()[2]?.getAttribute(TIP_ATTRIBUTE)).toContain(messages().hud.settlerPanel.agreementTooSmall);
    chips()[2]?.click();
    expect(setTradeOffer).not.toHaveBeenCalled();
    chips()[1]?.click();
    expect(setTradeOffer).toHaveBeenCalledWith(TRADER, { source: 'player', id: 4 });
  });

  it('shows the limits row only for a chosen map agreement, never for a chosen player offer', () => {
    const base = ownRoute();
    const playerChosen: TradePanelModel = {
      ...base,
      offers: [{ ...offer('player', 4, 2), selected: true, progress: { given: 0, received: 0 } }],
    };
    const { section, limits } = setup(playerChosen);
    expect(limits().hidden).toBe(true);

    section.update({
      ...base,
      offers: [{ ...offer('map', 0, null), selected: true }],
    });
    expect(limits().hidden).toBe(false);
  });
});
