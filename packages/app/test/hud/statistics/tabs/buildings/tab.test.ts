// @vitest-environment jsdom

import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import {
  type BuildingReport,
  type Entity,
  type PlayerBuildingsView,
  TICKS_PER_MINUTE,
} from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StatisticsTab } from '../../../../../src/hud/statistics/tab.js';
import { createBuildingsTab } from '../../../../../src/hud/statistics/tabs/buildings/tab.js';
import { seatStatistics, tabDeps } from '../../../../support/statistics.js';

const locale = currentLocale();
const content = sandboxContent();
const BAKERY = content.buildings.find((building) => building.id === 'work_bakery_00')?.typeId ?? -1;
const STORE = content.buildings.find((building) => building.id === 'stock_00')?.typeId ?? -1;
const BREAD = 19;
const MINUTE = TICKS_PER_MINUTE;
const NOW = 60 * MINUTE;

const bakery = (entity: number, units: number): BuildingReport => ({
  entity: entity as Entity,
  buildingType: BAKERY,
  stage: 'standing',
  finishedTick: 0,
  standingSince: 0,
  refills: false,
  staffed: 1,
  posts: 2,
  home: false,
  idle: null,
  output: [
    {
      goodType: BREAD,
      recent: [units, units, units, units],
      total: units,
      recentSinceStanding: [units, units, units, units],
      totalSinceStanding: units,
    },
  ],
});

let tab: StatisticsTab | null = null;
const selections: [readonly number[], boolean][] = [];

async function mount(view: PlayerBuildingsView | null): Promise<StatisticsTab> {
  const made = createBuildingsTab(
    tabDeps(content, {
      tick: () => NOW,
      buildingsReport: () => Promise.resolve(view),
      select: (ids, show) => selections.push([ids, show]),
    }),
  );
  document.body.append(made.element);
  made.update({ stats: seatStatistics(), range: null, shown: null, nowTick: NOW });
  made.show?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  tab = made;
  return made;
}

const rows = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.on-grid__row')];
const cells = (row: HTMLElement | undefined): string[] =>
  [...(row?.querySelectorAll('.on-grid__td') ?? [])].map((cell) => cell.textContent ?? '');

beforeEach(() => setActiveLocale('eng'));
afterEach(() => {
  tab?.dispose();
  tab = null;
  selections.length = 0;
  document.body.replaceChildren();
  setActiveLocale(locale);
});

describe('buildings tab', () => {
  it('lists a type with its count, staff and output, opens it onto its buildings and shows one', async () => {
    const view: PlayerBuildingsView = {
      player: 0,
      tick: NOW,
      windows: [10, 30, 60, 120].map((minutes) => ({ minutes, fromTick: NOW - minutes * MINUTE })),
      buildings: [bakery(1, 60), bakery(2, 12)],
    };
    const buildings = await mount(view);
    expect(cells(rows(buildings.element)[0]).slice(0, 4)).toEqual([`building ${BAKERY}`, '2', '2/4', '1.2']);
    rows(buildings.element)[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(rows(buildings.element).map((row) => cells(row)[0])).toEqual([
      `building ${BAKERY}`,
      'building 1',
      'building 2',
    ]);
    // The weak one's bar stands in the problem tone, and its row warns.
    const weak = rows(buildings.element)[2];
    expect(weak?.querySelector('.on-stats-bldg__bar--below')).not.toBeNull();
    expect(weak?.querySelector<HTMLElement>('.on-stats-bldg__warn')?.hidden).toBe(false);
    weak?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selections).toEqual([[[2], true]]);
    expect(buildings.onKey?.(new KeyboardEvent('keydown', { key: 'Home' }))).toBe(true);
    expect(buildings.onKey?.(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))).toBe(true);
    expect(rows(buildings.element)).toHaveLength(1);
  });

  it('calls a fresh workplace new, never a building whose output is not judged', async () => {
    const fresh = (entity: number, makes: boolean): BuildingReport => ({
      ...bakery(entity, 6),
      buildingType: makes ? BAKERY : STORE,
      standingSince: NOW - MINUTE,
      output: makes ? bakery(entity, 6).output : [],
    });
    const view: PlayerBuildingsView = {
      player: 0,
      tick: NOW,
      windows: [10, 30, 60, 120].map((minutes) => ({ minutes, fromTick: NOW - minutes * MINUTE })),
      buildings: [fresh(1, true), fresh(2, true), fresh(3, false), fresh(4, false)],
    };
    const buildings = await mount(view);
    for (const row of rows(buildings.element)) row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const marked = rows(buildings.element)
      .filter((row) => row.querySelector<HTMLElement>('.on-stats-bldg__young')?.hidden === false)
      .map((row) => cells(row)[0]);
    expect(marked).toEqual(['building 1', 'building 2']);
  });

  it('keeps its head and table, saying the seat has no buildings yet', async () => {
    const buildings = await mount(null);
    const grid = buildings.element.querySelector<HTMLElement>('.on-grid');
    expect(grid?.querySelector('.on-grid__head')).not.toBeNull();
    expect(grid?.querySelector<HTMLElement>('.on-grid__empty')?.textContent).toBe('No buildings yet.');
  });
});
