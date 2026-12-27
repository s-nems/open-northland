// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BuildingOfferModel,
  BuildingPanelModel,
} from '../../../../src/hud/details-panel/model/index.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';
import { createTradeOfferWindow } from '../../../../src/hud/dom/trade-offer-window/window.js';

const HOUSE = 42;
const WOOD = 1;
const PLANK = 2;
const MAX_OPEN = 8;

function offer(id: number): BuildingOfferModel {
  const side = { amount: 1, goodType: WOOD, label: 'Wood' };
  return {
    source: 'player',
    id,
    house: HOUSE,
    owner: 0,
    remaining: 2,
    give: side,
    take: { ...side, goodType: PLANK, label: 'Planks' },
    canWithdraw: true,
  };
}

function model(overrides: Partial<BuildingPanelModel> = {}): BuildingPanelModel {
  return {
    ...warmBuildingModel([]),
    entityId: HOUSE,
    title: 'Warehouse',
    foreign: false,
    stock: [
      { goodType: WOOD, goodId: 'wood', label: 'Wood', amount: 5, input: false, category: 1 },
      { goodType: PLANK, goodId: 'plank', label: 'Planks', amount: 3, input: false, category: 1 },
    ],
    offers: [],
    tradeOfferPostable: true,
    ...overrides,
  };
}

function setup(initial = model()) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  const plane = document.createElement('div');
  document.body.append(plane);
  let current = initial;
  const postTradeOffer = vi.fn();
  const icons = vi.fn();
  const tooltip = { show: vi.fn(), hide: vi.fn() };
  const window = createTradeOfferWindow({
    plane,
    icons,
    tooltip,
    actions: { postTradeOffer },
    model: () => current,
  });
  const button = (selector: string): HTMLButtonElement => {
    const found = plane.querySelector<HTMLButtonElement>(selector);
    if (found === null) throw new Error(`missing ${selector}`);
    return found;
  };
  const column = (side: 'give' | 'take'): HTMLElement => {
    const columns = plane.querySelectorAll<HTMLElement>('.on-trade-offer-column');
    const found = columns[side === 'give' ? 0 : 1];
    if (found === undefined) throw new Error(`${side} column missing`);
    return found;
  };
  const pick = (side: 'give' | 'take', label: string): void => {
    const row = [...column(side).querySelectorAll<HTMLElement>('.on-stock-row')].find(
      (candidate) => candidate.querySelector('.on-stock-row__name')?.textContent === label,
    );
    const action = row?.querySelector<HTMLButtonElement>('.on-round');
    if (action == null) throw new Error(`missing ${side} row ${label}`);
    action.click();
  };
  const counterRows = (): HTMLButtonElement[][] =>
    [...plane.querySelectorAll<HTMLElement>('.on-trade-offer-count')].map((row) => [
      ...row.querySelectorAll<HTMLButtonElement>('.on-counter__step'),
    ]);
  return {
    plane,
    window,
    postTradeOffer,
    tooltip,
    button,
    column,
    pick,
    counterRows,
    setModel(next: BuildingPanelModel) {
      current = next;
      window.update(next);
    },
  };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('trade offer window', () => {
  it('refuses to open for a house that cannot post, then opens for a finished storehouse', () => {
    const first = setup(model({ tradeOfferPostable: false }));
    first.window.open(HOUSE);
    expect(first.window.isOpen()).toBe(false);

    const h = setup();
    h.window.open(HOUSE);
    expect(h.window.isOpen()).toBe(true);
    expect(h.plane.querySelector('.on-window__title')?.textContent).toContain('Warehouse');
    expect(h.column('give').querySelectorAll('.on-stock-row')).toHaveLength(2);
    expect(h.column('take').querySelectorAll('.on-stock-row')).toHaveLength(2);
    expect(h.column('give').querySelector('.on-tabs--icons')?.children.length).toBeGreaterThan(0);
    // Nothing picked yet: the submit button is disabled and the status names what is missing.
    const submit = h.button('.on-trade-offer-footer .on-button--accent');
    expect(submit.disabled).toBe(true);
    expect(h.plane.querySelector('.on-trade-offer-status')?.textContent).toBe(
      messages().hud.tradeOfferWindow.needsGoods,
    );
  });

  it('posts two different goods with the chosen amounts and finite count', () => {
    const h = setup();
    h.window.open(HOUSE);

    h.pick('give', 'Wood');
    h.pick('take', 'Planks');
    h.button('.on-trade-offer-footer .on-button--accent').click();

    expect(h.postTradeOffer).toHaveBeenCalledWith(HOUSE, {
      giveGood: WOOD,
      giveAmount: 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    expect(h.window.isOpen()).toBe(false);
  });

  it('refuses the same good twice and sends an unlimited count when the count wraps past one', () => {
    const h = setup();
    h.window.open(HOUSE);

    h.pick('give', 'Wood');
    h.pick('take', 'Wood');
    const submit = h.button('.on-trade-offer-footer .on-button--accent');
    expect(submit.disabled).toBe(true);
    expect(h.plane.querySelector('.on-trade-offer-status')?.textContent).toBe(
      messages().hud.tradeOfferWindow.sameGood,
    );

    h.pick('take', 'Planks');
    expect(submit.disabled).toBe(false);
    // Raise the give amount once, then wrap the count below one to unlimited.
    const [giveRow, , countRow] = h.counterRows();
    giveRow?.[1]?.click();
    countRow?.[0]?.click();
    submit.click();

    expect(h.postTradeOffer).toHaveBeenCalledWith(HOUSE, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 0,
    });
  });

  it('names the chosen goods in the summary and toggles unlimited with the infinity button', () => {
    const h = setup();
    h.window.open(HOUSE);
    h.pick('give', 'Wood');
    h.pick('take', 'Planks');
    const names = [...h.plane.querySelectorAll('.on-trade-offer-pick__good')].map((node) => node.textContent);
    expect(names).toEqual(['Wood', 'Planks']);

    const infinity = h.button('.on-trade-offer-unlimited');
    expect(infinity.getAttribute('aria-pressed')).toBe('false');
    infinity.click();
    expect(infinity.getAttribute('aria-pressed')).toBe('true');
    infinity.click();
    expect(infinity.getAttribute('aria-pressed')).toBe('false');
    infinity.click();
    h.button('.on-trade-offer-footer .on-button--accent').click();
    expect(h.postTradeOffer).toHaveBeenCalledWith(HOUSE, {
      giveGood: WOOD,
      giveAmount: 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: 0,
    });
  });

  it('closes when the house stops being postable and names the open-offer limit when it is full', () => {
    const h = setup();
    h.window.open(HOUSE);
    h.setModel(model({ offers: Array.from({ length: MAX_OPEN }, (_, id) => offer(id)) }));
    h.pick('give', 'Wood');
    h.pick('take', 'Planks');
    expect(h.plane.querySelector('.on-trade-offer-status')?.textContent).toBe(
      messages().hud.tradeOfferWindow.limitReached.replace('{max}', String(MAX_OPEN)),
    );
    expect(h.button('.on-trade-offer-footer .on-button--accent').disabled).toBe(true);

    h.setModel(model({ tradeOfferPostable: false }));
    expect(h.window.isOpen()).toBe(false);
  });
});
