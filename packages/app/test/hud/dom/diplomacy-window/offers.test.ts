// @vitest-environment jsdom
import { formatMessage, messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOffers } from '../../../../src/hud/dom/diplomacy-window/details.js';
import type { DiplomacyOffer } from '../../../../src/hud/dom/diplomacy-window/model.js';

afterEach(() => document.body.replaceChildren());

const OFFER: DiplomacyOffer = {
  source: 'map',
  id: 0,
  house: 1,
  remaining: null,
  give: { goodType: 8, label: 'Coins', amount: 5 },
  take: { goodType: 3, label: 'Wood', amount: 10 },
};

function mount() {
  const onBefriend = vi.fn();
  const view = createOffers(() => undefined, onBefriend);
  document.body.append(view.element);
  const find = <T extends HTMLElement>(selector: string) => view.element.querySelector<T>(selector);
  return {
    view,
    onBefriend,
    lock: () => find('.on-dip-trade-lock'),
    list: () => find('.on-dip-offer-list'),
    hint: () => find('.on-dip-trade-lock__hint'),
    befriend: () => find<HTMLButtonElement>('.on-dip-trade-lock button'),
  };
}

describe('diplomacy trade offers lock', () => {
  it('greys the offers and offers the friendly declaration while your stance shuts trade', () => {
    const { view, onBefriend, lock, list, hint, befriend } = mount();

    view.update([OFFER], { yours: 'neutral', theirs: 'friend', canBefriend: true, befriending: false });
    expect(lock()?.hidden).toBe(false);
    expect(list()?.classList.contains('on-dip-offer-list--locked')).toBe(true);
    expect(hint()?.hidden).toBe(true);
    befriend()?.click();
    expect(onBefriend).toHaveBeenCalledOnce();

    view.update([OFFER], null);
    expect(lock()?.hidden).toBe(true);
    expect(list()?.classList.contains('on-dip-offer-list--locked')).toBe(false);
  });

  it('keeps the offers grey with no button while only their stance shuts trade', () => {
    const { view, lock, hint, befriend } = mount();

    view.update([OFFER], { yours: 'friend', theirs: 'enemy', canBefriend: true, befriending: false });
    expect(lock()?.hidden).toBe(false);
    expect(befriend()?.hidden).toBe(true);
    expect(hint()?.hidden).toBe(false);
  });

  it('names the house and the remaining exchanges or unlimited count of a player offer', () => {
    const { view } = mount();
    const playerOffer: DiplomacyOffer = {
      ...OFFER,
      source: 'player',
      id: 4,
      house: 12,
      houseLabel: 'Warehouse',
      remaining: 3,
    };
    view.update([playerOffer], null);
    const meta = (): string | null | undefined =>
      view.element.querySelector('.on-dip-offer__meta')?.textContent;
    expect(meta()).toBe(`Warehouse · ${formatMessage(messages().hud.tradeOfferRemaining, { count: 3 })}`);

    view.update([{ ...playerOffer, remaining: null }], null);
    expect(meta()).toBe(`Warehouse · ${messages().hud.tradeOfferUnlimited}`);

    const { houseLabel: _omitted, ...withoutLabel } = playerOffer;
    view.update([{ ...withoutLabel, remaining: 3 }], null);
    expect(meta()).toBe(
      `${formatMessage(messages().hud.diplomacyWindow.houseNumber, { house: 12 })} · ${formatMessage(messages().hud.tradeOfferRemaining, { count: 3 })}`,
    );
  });
});
