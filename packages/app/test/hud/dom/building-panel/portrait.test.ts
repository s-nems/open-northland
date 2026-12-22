// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { TIP_ATTRIBUTE } from '@open-northland/ui/parts/dom';
import { describe, expect, it, vi } from 'vitest';
import type { BuildingPanelModel } from '../../../../src/hud/details-panel/model/index.js';
import type { BuildingPanelDeps } from '../../../../src/hud/dom/building-panel/actions.js';
import {
  createPortraitSection,
  MAX_ORDER_TILES,
  orderViews,
} from '../../../../src/hud/dom/building-panel/portrait.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';

const BUILDING = 7;

/** `takes` is false for a viewer whose seat may give no orders. */
function setup(model: BuildingPanelModel, takes = true) {
  let current = model;
  const setConstructionPriority = vi.fn(() => takes);
  const section = createPortraitSection(
    {
      building: {
        upgrade: vi.fn(),
        cancelUpgrade: vi.fn(),
        demolish: vi.fn(),
        setConstructionPriority,
      },
      windows: { residentsFor: vi.fn(), knowledge: vi.fn() },
      keyLabel: (action: string) => `<${action}>`,
    } as unknown as BuildingPanelDeps,
    () => current,
    document.createElement('button'),
  );
  section.update(model);
  return {
    section,
    setConstructionPriority,
    update(next: BuildingPanelModel): void {
      current = next;
      section.update(next);
    },
  };
}

describe('building panel Prioritize order', () => {
  const site = { ...warmBuildingModel([]), entityId: BUILDING };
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

  const prioritizeTile = (section: ReturnType<typeof setup>['section']): HTMLButtonElement | undefined =>
    [...section.element.querySelectorAll<HTMLButtonElement>('.on-order--tile')].find(
      (button) => button.textContent?.trim() === messages().hud.buildingPanel.orders.prioritize,
    );

  it('shows a press at once, and nothing for one the seat may not give', () => {
    const markAfterPress = (takes: boolean): string | null | undefined => {
      const { section } = setup(site, takes);
      prioritizeTile(section)?.click();
      return prioritizeTile(section)?.getAttribute('aria-pressed');
    };
    expect(site.construction?.prioritized).toBe(true);
    expect(markAfterPress(true)).toBe('false');
    expect(markAfterPress(false)).toBe('true');
  });

  it('toggles the mark with each press', () => {
    const { section, setConstructionPriority, update } = setup(site);
    const prioritizeButton = (): HTMLButtonElement | undefined => prioritizeTile(section);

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
});
