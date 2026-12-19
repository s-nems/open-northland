// @vitest-environment jsdom

import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import { type DeathLogEntry, type Entity, type HalfCellNode, TICKS_PER_MINUTE } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BuildingStaffing } from '../../../../../src/hud/statistics/buildings.js';
import { LIVE_READ_TICKS, type StatisticsTab } from '../../../../../src/hud/statistics/tab.js';
import { createDeadTab } from '../../../../../src/hud/statistics/tabs/dead/tab.js';
import { combatSummary, seatStatistics, tabDeps } from '../../../../support/statistics.js';

const locale = currentLocale();
const content = sandboxContent();
const MINUTE = TICKS_PER_MINUTE;
const typeOf = (rows: readonly { readonly typeId: number; readonly id: string }[], id: string): number => {
  const found = rows.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no '${id}'`);
  return found.typeId;
};
const CARRIER = typeOf(content.jobs, 'carrier');
const HEADQUARTERS = typeOf(content.buildings, 'headquarters');
const HQ_ID = 500;
const PLACE: HalfCellNode = { hx: 12, hy: 30 };

let nextSettler = 1;
const death = (tick: number, parts: Partial<DeathLogEntry> = {}): DeathLogEntry => ({
  tick,
  settler: nextSettler++ as Entity,
  tribe: 0,
  jobType: CARRIER,
  kind: 'civilian',
  cause: 'combat',
  killer: 1,
  at: PLACE,
  ...parts,
});

let tab: StatisticsTab | null = null;
const selections: [readonly number[], boolean][] = [];
const centred: HalfCellNode[] = [];

interface Mounted {
  readonly tab: StatisticsTab;
  readonly staff: (jobs: (number | null)[]) => void;
}

function mount(deaths: readonly DeathLogEntry[], totals = deaths.length): Mounted {
  let tick = 10 * MINUTE;
  let staffing: BuildingStaffing[] = [{ id: HQ_ID, type: HEADQUARTERS, staff: [] }];
  const made = createDeadTab(
    tabDeps(content, {
      tick: () => tick,
      buildings: { states: () => [], counts: () => new Map(), staffing: () => staffing, version: () => 0 },
      select: (ids, show) => selections.push([ids, show]),
      centreOn: (at) => centred.push(at),
    }),
  );
  document.body.append(made.element);
  made.show?.();
  made.update({
    stats: seatStatistics({
      deaths,
      combat: combatSummary({ deaths: { combat: totals, starvation: 0, drowned: 0, other: 0 } }),
    }),
    range: null,
    shown: null,
    nowTick: tick,
  });
  tab = made;
  return {
    tab: made,
    staff: (jobs) => {
      staffing = [{ id: HQ_ID, type: HEADQUARTERS, staff: jobs }];
      tick += LIVE_READ_TICKS;
      made.refresh?.();
    },
  };
}

/** The rows of the dead tab's table named by its accessible name's start. */
const grid = (root: HTMLElement, name: string): HTMLElement[] => {
  const table = [...root.querySelectorAll<HTMLElement>('.on-grid')].find((node) =>
    node.getAttribute('aria-label')?.startsWith(name),
  );
  return [...(table?.querySelectorAll<HTMLElement>('.on-grid__row') ?? [])];
};
const switchTo = (root: HTMLElement, name: string): void => {
  const option = [...root.querySelectorAll<HTMLButtonElement>('.on-stats-switch > button')].find((button) =>
    button.textContent?.startsWith(name),
  );
  option?.click();
};
const visible = (root: HTMLElement, selector: string): boolean => {
  const node = root.querySelector<HTMLElement>(selector);
  return node !== null && !node.hidden;
};

beforeEach(() => setActiveLocale('eng'));
afterEach(() => {
  tab?.dispose();
  tab = null;
  selections.length = 0;
  centred.length = 0;
  document.body.replaceChildren();
  setActiveLocale(locale);
});

describe('dead tab', () => {
  it('opens on a post a death left free, lists it until someone takes it, and opens the building', () => {
    const { tab: dead, staff } = mount([
      death(MINUTE, { workplace: HQ_ID as Entity, workplaceType: HEADQUARTERS }),
    ]);
    expect(visible(dead.element, '[aria-label^="Vacated"]')).toBe(true);
    const [row] = grid(dead.element, 'Vacated');
    expect(row?.textContent).toContain('0:01');
    row?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selections).toEqual([[[HQ_ID], true]]);
    staff(Array(10).fill(CARRIER));
    expect(grid(dead.element, 'Vacated')).toEqual([]);
    expect(visible(dead.element, '[aria-label^="Vacated"] .on-grid__empty')).toBe(true);
  });

  it('counts two dead of one building as two posts, on the caption as on the switch', () => {
    const vacated = { workplace: HQ_ID as Entity, workplaceType: HEADQUARTERS };
    const { tab: dead } = mount([death(MINUTE, vacated), death(2 * MINUTE, vacated)]);
    expect(grid(dead.element, 'Vacated')).toHaveLength(1);
    expect(dead.alert?.()).toBe(2);
    expect(dead.element.querySelector('.on-stats-switch > button')?.textContent).toBe('Vacated posts: 2');
  });

  it('picks its table from the read made after it came into view, not from the one it held', () => {
    const { tab: dead } = mount([death(MINUTE)]);
    expect(visible(dead.element, '[aria-label^="All the dead"]')).toBe(true);
    dead.show?.();
    const deaths = [death(2 * MINUTE, { workplace: HQ_ID as Entity, workplaceType: HEADQUARTERS })];
    dead.update({
      stats: seatStatistics({
        deaths,
        combat: combatSummary({ deaths: { combat: 1, starvation: 0, drowned: 0, other: 0 } }),
      }),
      range: null,
      shown: null,
      nowTick: 10 * MINUTE,
    });
    expect(visible(dead.element, '[aria-label^="Vacated"]')).toBe(true);
  });

  it('opens a minute of three deaths, centres on a place of death and closes on a note when cut', () => {
    const { tab: dead } = mount(
      [death(5 * MINUTE), death(5 * MINUTE + 1), death(5 * MINUTE + 2), death(MINUTE)],
      9,
    );
    const rows = (): HTMLElement[] => grid(dead.element, 'All the dead');
    expect(visible(dead.element, '[aria-label^="All the dead"]')).toBe(true);
    expect(rows().map((row) => row.className.includes('group'))).toEqual([true, false, false]);
    expect(rows().at(-1)?.textContent).toContain('Older deaths are no longer listed');
    rows()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(rows().length).toBe(6);
    rows()[4]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(centred).toEqual([PLACE]);
  });

  it('shows the empty log under its head when nobody has died, and the empty posts on a switch', () => {
    const { tab: dead } = mount([]);
    expect(visible(dead.element, '[aria-label^="All the dead"]')).toBe(true);
    expect(visible(dead.element, '[aria-label^="All the dead"] .on-grid__head')).toBe(true);
    expect(visible(dead.element, '[aria-label^="All the dead"] .on-grid__empty')).toBe(true);
    switchTo(dead.element, 'Vacated');
    expect(visible(dead.element, '[aria-label^="All the dead"]')).toBe(false);
    expect(visible(dead.element, '[aria-label^="Vacated"] .on-grid__empty')).toBe(true);
  });
});
