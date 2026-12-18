// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { TIP_ATTRIBUTE } from '@open-northland/ui/parts/dom';
import { describe, expect, it, vi } from 'vitest';
import type { BuildingPanelModel } from '../../../../src/hud/details-panel/model/index.js';
import type { BuildingPanelDeps } from '../../../../src/hud/dom/building-panel/actions.js';
import {
  createPortraitSection,
  MARK_SET_CLASS,
  MAX_ORDER_TILES,
  orderViews,
} from '../../../../src/hud/dom/building-panel/portrait.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';

const BUILDING = 7;

function setup(model: BuildingPanelModel) {
  let current = model;
  const setConstructionPriority = vi.fn();
  const tradeOffer = vi.fn();
  const section = createPortraitSection(
    {
      building: {
        upgrade: vi.fn(),
        cancelUpgrade: vi.fn(),
        demolish: vi.fn(),
        setConstructionPriority,
      },
      windows: { residentsFor: vi.fn(), knowledge: vi.fn(), tradeOffer },
      keyLabel: (action: string) => `<${action}>`,
    } as unknown as BuildingPanelDeps,
    () => current,
    document.createElement('button'),
  );
  section.update(model);
  return {
    section,
    setConstructionPriority,
    tradeOffer,
    update(next: BuildingPanelModel): void {
      current = next;
      section.update(next);
    },
  };
}

describe('building panel Prioritize order', () => {
  const site = { ...warmBuildingModel([]), entityId: BUILDING, tradeOfferPostable: false };
  const ordersOf = (model: BuildingPanelModel): string[] => orderViews(model).map((view) => view.order);

  it('gives a site Prioritize in place of the Upgrade it would refuse', () => {
    expect(ordersOf(site)).toEqual(['workers', 'knowledge', 'demolish', 'prioritize']);
    expect(orderViews(site)[3]).toMatchObject({ pressed: true, enabled: true });
    expect(ordersOf({ ...site, construction: null })).not.toContain('prioritize');
  });

  it('keeps Cancel on a building being upgraded and still fits the grid', () => {
    if (site.orders === null) throw new Error('warm model has no orders');
    const upgrading = { ...site, orders: { ...site.orders, cancelUpgrade: true } };
    expect(ordersOf(upgrading)).toEqual(['workers', 'demolish', 'prioritize', 'cancelUpgrade']);
    expect(ordersOf(upgrading).length).toBeLessThanOrEqual(MAX_ORDER_TILES);
  });

  it('opens the trade offer window from an own finished storehouse tile', () => {
    const finished = { ...site, construction: null, templeFire: null, tradeOfferPostable: true };
    const { section, tradeOffer, update } = setup(finished);
    const tile = (): HTMLButtonElement | undefined =>
      [...section.element.querySelectorAll<HTMLButtonElement>('.on-order--tile')].find(
        (button) => button.textContent?.trim() === messages().hud.buildingPanel.orders.tradeOffer,
      );
    tile()?.click();
    expect(tradeOffer).toHaveBeenCalledWith(BUILDING);
    expect(section.press('tradeOffer')).toBe(true);
    expect(tradeOffer).toHaveBeenCalledTimes(2);
    update({ ...finished, tradeOfferPostable: false });
    expect(tile()).toBeUndefined();
    expect(section.press('tradeOffer')).toBe(false);
  });

  it("adds a standing temple's fire order after Demolish, named for what it does next", () => {
    const temple = { ...site, construction: null };
    const fire = temple.templeFire;
    if (fire === null) throw new Error('warm model has no temple fire');
    const orders = ordersOf(temple);
    expect(orders[orders.indexOf('demolish') + 1]).toBe('templeFire');
    const tile = (model: BuildingPanelModel) => orderViews(model).find((view) => view.order === 'templeFire');
    const copy = messages().hud.buildingPanel;
    expect(tile(temple)?.label).toBe(copy.templeFireDouse);
    expect(tile({ ...temple, templeFire: { ...fire, doused: true } })?.label).toBe(copy.templeFireLight);
    expect(ordersOf({ ...temple, templeFire: null })).not.toContain('templeFire');
  });

  it('toggles the mark with each press', () => {
    const { section, setConstructionPriority, update } = setup(site);
    const prioritizeButton = (): HTMLButtonElement | undefined =>
      [...section.element.querySelectorAll<HTMLButtonElement>('.on-order--tile')].find(
        (button) => button.textContent?.trim() === messages().hud.buildingPanel.orders.prioritize,
      );

    prioritizeButton()?.click();
    expect(setConstructionPriority).toHaveBeenNthCalledWith(1, BUILDING, false);

    const construction = site.construction;
    if (construction === null) throw new Error('warm model has no construction site');
    update({ ...site, construction: { ...construction, prioritized: false } });
    expect(prioritizeButton()?.getAttribute('aria-pressed')).toBe('false');

    prioritizeButton()?.click();
    expect(setConstructionPriority).toHaveBeenNthCalledWith(2, BUILDING, true);
  });

  it('answers the priority key on a site, names it in the tip and refuses it on a finished building', () => {
    const { section, setConstructionPriority, update } = setup(site);
    const tip = [...section.element.querySelectorAll('.on-order--tile')]
      .map((tile) => tile.getAttribute(TIP_ATTRIBUTE))
      .find((text) => text?.startsWith(messages().hud.buildingPanel.buildPriorityTooltip));
    expect(tip).toContain('<prioritizeSite>');

    expect(section.press('prioritize')).toBe(true);
    expect(setConstructionPriority).toHaveBeenCalledWith(BUILDING, false);

    update({ ...site, construction: null });
    expect(section.press('prioritize')).toBe(false);
    expect(setConstructionPriority).toHaveBeenCalledTimes(1);
  });

  it('shows the asked-for mark until the sim answers, and pops the star only for a mark set on the shown site', () => {
    const construction = site.construction;
    if (construction === null) throw new Error('warm model has no construction site');
    const unmarked = { ...site, construction: { ...construction, prioritized: false } };
    const { section, update } = setup(site);
    const tile = (): Element | null => section.element.querySelector('.on-order--toggle');
    expect(tile()?.classList.contains(MARK_SET_CLASS)).toBe(false);

    section.press('prioritize');
    expect(tile()?.getAttribute('aria-pressed')).toBe('false');
    update(site);
    expect(tile()?.getAttribute('aria-pressed')).toBe('false');

    update(unmarked);
    section.press('prioritize');
    expect(tile()?.getAttribute('aria-pressed')).toBe('true');
    expect(tile()?.classList.contains(MARK_SET_CLASS)).toBe(true);
  });
});
