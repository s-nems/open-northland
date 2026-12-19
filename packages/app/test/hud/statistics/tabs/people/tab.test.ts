// @vitest-environment jsdom

import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BuildingStaffing } from '../../../../../src/hud/statistics/buildings.js';
import type { SeatPerson } from '../../../../../src/hud/statistics/seat-people.js';
import type { StatisticsTab, StatisticsTabId } from '../../../../../src/hud/statistics/tab.js';
import { createPeopleTab } from '../../../../../src/hud/statistics/tabs/people/tab.js';
import { historyOf, seatStatistics } from '../../../../support/statistics.js';

const locale = currentLocale();
const MINUTE = TICKS_PER_MINUTE;
const content = sandboxContent();
const typeOf = (rows: readonly { readonly typeId: number; readonly id: string }[], id: string): number => {
  const found = rows.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no '${id}'`);
  return found.typeId;
};
const CARRIER = typeOf(content.jobs, 'carrier');
const BUILDER = typeOf(content.jobs, 'builder');
const COLLECTOR = typeOf(content.jobs, 'collector');
const HEADQUARTERS = typeOf(content.buildings, 'headquarters');
const HQ_ID = 500;
const STORE_ID = 501;
const STORE = typeOf(content.buildings, 'stock_00');

const worker = (id: number, jobType: number): SeatPerson => ({
  id,
  kind: 'worker',
  jobType,
  monster: false,
  female: false,
  fightPct: null,
  housed: true,
  held: [],
});
const CARRIERS = [worker(1, CARRIER), worker(2, CARRIER)];
const STAFFING: BuildingStaffing[] = [
  { id: HQ_ID, type: HEADQUARTERS, staff: [CARRIER, CARRIER] },
  { id: STORE_ID, type: STORE, staff: [] },
];

let tab: StatisticsTab | null = null;
const selections: [readonly number[], boolean][] = [];
const shownTabs: StatisticsTabId[] = [];

function mount(people: readonly SeatPerson[]): StatisticsTab {
  const made = createPeopleTab({
    naming: {
      jobLabel: (job) => `job ${job}`,
      goodLabel: () => undefined,
      buildingLabel: () => undefined,
      goodIdOf: () => undefined,
    },
    content,
    buildings: {
      states: () => [],
      counts: () => new Map(),
      staffing: () => STAFFING,
      version: () => 0,
    },
    tick: () => 0,
    peopleIn: () => 0,
    liveStock: () => new Map(),
    people: () => people,
    buildingsReport: () => Promise.resolve(null),
    showTab: (id) => shownTabs.push(id),
    pickRange: () => undefined,
    select: (ids, show) => selections.push([ids, show]),
    seats: { name: (player) => `Seat ${player}`, colour: () => 0 },
    peaceEnd: () => null,
    centreOn: () => undefined,
    deadName: (entry) => `#${entry.settler}`,
    cue: () => undefined,
  });
  document.body.append(made.element);
  made.show?.();
  tab = made;
  return made;
}

const rowsOf = (root: HTMLElement): HTMLElement[] => [
  ...(root.querySelector('.on-grid')?.querySelectorAll<HTMLElement>('.on-grid__row') ?? []),
];
const rowNamed = (root: HTMLElement, name: string): HTMLElement => {
  const row = rowsOf(root).find((r) => r.firstElementChild?.textContent === name);
  if (row === undefined) throw new Error(`no row '${name}'`);
  return row;
};

beforeEach(() => setActiveLocale('eng'));
afterEach(() => {
  tab?.dispose();
  tab = null;
  selections.length = 0;
  shownTabs.length = 0;
  document.body.replaceChildren();
  setActiveLocale(locale);
});

describe('people tab', () => {
  it('layers the men and the women apart and keys the running births and deaths switched off', () => {
    const people = mount(CARRIERS);
    const ticks = [MINUTE, 2 * MINUTE];
    people.update({
      stats: seatStatistics({
        history: historyOf(ticks, {
          adultMen: [2, 3],
          adultWomen: [1, 2],
          housedPeople: [3, 5],
          settlersBorn: [0, 1],
          humansDied: [0, 0],
        }),
      }),
      range: null,
      shown: null,
      nowTick: 2 * MINUTE + 1,
    });
    const keys = [...people.element.querySelectorAll<HTMLButtonElement>('.on-chart__key')].map((key) => [
      key.textContent,
      key.getAttribute('aria-pressed'),
    ]);
    expect(keys).toEqual([
      ['Soldiers', 'true'],
      ['Children', 'true'],
      ['Men', 'true'],
      ['Women', 'true'],
      ['Living in homes', 'true'],
      ['Total born', 'false'],
      ['Total died', 'false'],
    ]);
  });

  it('keeps the trades no building employs or that gather from a flag under a rule, without a meter', () => {
    const people = mount([...CARRIERS, worker(3, BUILDER), worker(4, COLLECTOR)]);
    const rows = rowsOf(people.element);
    const rule = rows.findIndex((row) => row.classList.contains('on-grid__row--ruled'));
    expect(rule).toBeGreaterThan(0);
    for (const trade of [BUILDER, COLLECTOR]) {
      const below = rowNamed(people.element, `job ${trade}`);
      expect(rows.indexOf(below)).toBeGreaterThanOrEqual(rule);
      expect(below.querySelector<HTMLElement>('.on-stats-posts__bar')?.hidden).toBe(true);
    }
  });

  it('selects a row as the residents window does', () => {
    const people = mount(CARRIERS);
    const carriers = rowNamed(people.element, `job ${CARRIER}`);
    carriers.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    carriers.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selections).toEqual([
      [[1, 2], false],
      [[1, 2], true],
    ]);
  });

  it("shows a trade's buildings with a free post in turn from its free posts", () => {
    const people = mount(CARRIERS);
    const vacant = (): HTMLElement | null =>
      rowNamed(people.element, `job ${CARRIER}`).querySelector<HTMLElement>('.on-stats-vacant');
    for (let press = 0; press < 3; press++)
      vacant()?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selections).toEqual([
      [[HQ_ID], true],
      [[STORE_ID], true],
      [[HQ_ID], true],
    ]);
  });

  it('opens the dead from their count and says so when the seat has nobody', () => {
    const people = mount(CARRIERS);
    const died = [...people.element.querySelectorAll<HTMLButtonElement>('button.on-stats-figure')].find(
      (figure) => figure.textContent?.startsWith('Died'),
    );
    died?.click();
    expect(shownTabs).toEqual(['dead']);
    tab?.dispose();
    const empty = mount([]);
    expect(empty.element.querySelector<HTMLElement>('.on-stats-empty')?.hidden).toBe(false);
    expect(empty.element.querySelector<HTMLElement>('.on-stats-people__lower')?.hidden).toBe(true);
  });
});
