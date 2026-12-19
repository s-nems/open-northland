// @vitest-environment jsdom

import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LiveBuilding } from '../../../../../src/hud/statistics/buildings.js';
import type { GoodLinks } from '../../../../../src/hud/statistics/tabs/economy/chain.js';
import { createGoodPanel, type GoodPanel } from '../../../../../src/hud/statistics/tabs/economy/panel.js';
import type { GoodRow } from '../../../../../src/hud/statistics/tabs/economy/rows.js';

const locale = currentLocale();
const SWORD = 1;
const MAIL = 2;
const SWORD_OUTPUTS = [10, 11, 12, 13, 14, 15, 16, 17, 18];
const MAIL_OUTPUTS = [20, 21, 22, 23, 24, 25, 26, 27, 28];
const SMITHY = 40;
const ARMORY = 41;
/** Enough buildings of each type that the panel folds them into one group per type. */
const SMITHIES = 7;
const ARMORIES = 2;
const ARMORY_FIRST_ID = 100;
const BUILDING_NAMES: ReadonlyMap<number, string> = new Map([
  [SMITHY, 'Smithy'],
  [ARMORY, 'Armory'],
]);

const NO_LINKS: GoodLinks = {
  inputs: [],
  outputs: [],
  producers: [],
  gatherers: [],
  consumers: [],
  buildsWith: false,
  becomes: null,
  eaten: false,
};
const LINKS: ReadonlyMap<number, GoodLinks> = new Map([
  [SWORD, { ...NO_LINKS, outputs: SWORD_OUTPUTS, producers: [SMITHY, ARMORY] }],
  [MAIL, { ...NO_LINKS, outputs: MAIL_OUTPUTS, producers: [SMITHY] }],
]);

function buildings(type: number, count: number, firstId: number): LiveBuilding[] {
  return Array.from({ length: count }, (_, at) => ({
    id: firstId + at,
    type,
    state: { kind: 'working' as const },
    status: 'Working',
  }));
}
const STANDING: readonly LiveBuilding[] = [
  ...buildings(SMITHY, SMITHIES, 1),
  ...buildings(ARMORY, ARMORIES, ARMORY_FIRST_ID),
];

const rowOf = (goodType: number): GoodRow => ({
  goodType,
  goodId: undefined,
  name: `good ${goodType}`,
  stock: 1,
  trend: [1],
  flow: null,
  lasts: { kind: 'steady' },
  alert: null,
  inactive: false,
});

function mount(): GoodPanel {
  const panel = createGoodPanel({
    naming: {
      jobLabel: () => undefined,
      goodLabel: (good) => `good ${good}`,
      buildingLabel: (type) => BUILDING_NAMES.get(type),
      goodIdOf: () => undefined,
    },
    index: { linksOf: (good) => LINKS.get(good) ?? NO_LINKS },
    buildings: {
      states: (types) => STANDING.filter((building) => types.includes(building.type)),
      counts: () => new Map(),
      staffing: () => [],
      version: () => 0,
    },
    peopleIn: () => 0,
    onPickGood: () => undefined,
    onBuilding: () => undefined,
    flat: 'Nothing made or used',
  });
  document.body.append(panel.element);
  return panel;
}

function show(panel: GoodPanel, goodType: number): void {
  panel.update({
    row: rowOf(goodType),
    rowOf,
    ticks: [1],
    produced: [null],
    consumed: [null],
    nowTick: 1,
    shown: 60,
  });
}

const texts = (root: HTMLElement, selector: string): string[] =>
  [...root.querySelectorAll(selector)].map((node) => node.textContent ?? '');

beforeEach(() => setActiveLocale('eng'));
afterEach(() => {
  document.body.replaceChildren();
  setActiveLocale(locale);
});

describe('good panel', () => {
  it("opens the picked good's producers on a group button it kept from the good shown before", () => {
    const panel = mount();
    show(panel, SWORD);
    const smithy = panel.element.querySelector<HTMLElement>('.on-stats-bld--group');
    expect(smithy?.textContent).toContain('Smithy');
    show(panel, MAIL);
    expect(panel.element.querySelector('.on-stats-bld--group')).toBe(smithy);
    smithy?.click();
    const listed = texts(panel.element, '.on-stats-bld');
    expect(listed.some((text) => text.includes('Armory'))).toBe(false);
    expect(panel.element.querySelectorAll('.on-stats-bld--member')).toHaveLength(SMITHIES);
  });

  it("shows the rest of the picked good's links on a button it kept from the good shown before", () => {
    const panel = mount();
    show(panel, SWORD);
    const more = panel.element.querySelector<HTMLElement>('.on-stats-link--more');
    show(panel, MAIL);
    expect(panel.element.querySelector('.on-stats-link--more')).toBe(more);
    more?.click();
    expect(texts(panel.element, '.on-stats-link__name')).toEqual(MAIL_OUTPUTS.map((good) => `good ${good}`));
  });
});
